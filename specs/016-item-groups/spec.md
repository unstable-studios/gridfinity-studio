# Feature Specification: Grouping items

**Feature Branch**: `016-item-groups` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-04, corrected 2026-12-24 for what was built since (#786, #795, #797, #802, #804,
#806)
**Status**: Agreed on #94. Being built
**Input**: #94 "Group entities", and the answers on it: comment 7419199095, and on 2026-12-14
[comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794)
and
[comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479).

In the code a `LayoutGroup` is a bin. To keep the two apart, this spec calls the new thing a
**group** in the UI and an item group (`LayoutItemGroup`, `itemGroupId`) in the code.

## What a group is

A group holds items that are selected and moved as one. It holds either:

- **pockets**, in a bin or loose on the canvas, patterns of pockets included; or
- **whole bins** on the canvas.

Never a mix of the two, and never a divider, which is part of its bin.

Groups are for editing only: Preview and 3MF and STL files are the same with or without them.

### The bin of a group of pockets

**A group's pockets are never cut in two bins.** Dragged as a whole, the group joins the bin
under its center, as a pattern does. A member left outside that bin isn't blocked, and isn't cut
anywhere: it is in no bin, is drawn with the mark of a loose pocket and gets its warning (#802), and
stays in the group.

So the group's bin is the one its members in a bin share. It is worked out, not stored. The first
draft of this spec stored it on the group, and let a member that landed in a second bin be cut there.
Two other ways to keep it were looked at:

- **Every member has the group's bin as its own, wherever it lies.** The canvas draws a bin's pockets
  inside the bin, so a member lying over a bin drawn later would be hidden under it. The app would
  need a second kind of pocket, in a bin and not cut by it, in the cutter, the wall check, Preview's
  warnings, Split and the resize of a bin, which today lets go of a pocket whose center is outside.
- **The group stores its bin.** It would say nothing more: a bin that holds none of the members cuts
  none of them. It could disagree with the members, so every change to either has to keep them in
  step.

A member in no bin is a state all of that already handles. The cost is that it stays where it is when
the bin is dragged on its own.

Where a change moves members, in any way, their bins are settled once, at the end of it:

1. The group keeps its bin while a member is still in it: one that didn't move, or one that moved and
   still has its own center there, or a copy there when it is a pattern. When none is left in it, or
   the group had no bin, it goes in the bin under the group's center. The center is that of the box
   around the members, every copy of a pattern included.

   The center decides at once, whatever is still in the bin, only where the person puts the whole
   group somewhere: when they drag all of it on the canvas, and with **Paste here**. A command that
   names a bin or makes one, such as **Move to bin**, puts the group in that bin, whatever is still
   in the old one: the person chose the bin. Every other change of a whole group keeps the bin:
   paste and duplicate, the align, center and distribute commands, the number fields, and the
   handles. Without this, centering a group in its bin or nudging a pocket there could stop cutting
   a pocket that never left, because the rest of the group lies outside.

   Those commands and fields keep to what is cut, not to the group's middle, which can lie outside
   the bin. **Center** is off when a pocket, or a copy of a pattern, whose center is in the bin would
   leave it. X and Y relative to the bin stop where the last pocket whose center is in the bin, or
   the last of a pattern's copies that reach it now, would leave, wherever the group's middle is. So
   right after a move, a field can always go back to the value from before it, if the group had such a
   center or copy then. A pocket that only reaches over the edge doesn't count: it leaves the bin when it
   moves, unless its center is then in it. With no center and no copy in the bin, no pocket says where
   to stop, and the middle does, on each axis by itself: where it is outside the bin it can only move
   toward it, and where it is in the bin it stays there. Such a group can leave the bin when it moves:
   unless a member that was cut in the bin then has its center there, or a copy that reaches it, the
   group goes by its center, as described above. **Move to bin** is grayed out for a bin that no
   pocket of the group would be in, and offered when some would.

   A member that moves with the group's bin counts as one that didn't move, in the bin or outside
   it, whether both are dragged or a baseplate carries the bin. Bins snap to the grid, and in a drag
   with its bin a group moves as far as that does. So dragging a bin and its group together changes
   nothing that is cut, also with a member left just outside the wall. A group whose bin isn't in
   the drag, or that is in none, lands where it was let go of, as a pocket in no group does.

2. A member that moved is in that bin when its own center is, and a pattern when one of its copies
   reaches it. Otherwise it is in no bin, also over another bin. A member that didn't move stays as
   it was, in the bin or in none: nudging one pocket never starts or stops cutting another. Only
   where the group goes by its center does every member go by its own place, moved or not.
3. Where the group goes by its center, a hollow bin there, which can't hold pockets, refuses the drop:
   everything goes back, unless the center was over that bin already. Only moving the group is
   refused. When a bin is resized and lets go of every member, or a hollow bin is added or resized
   over a loose group, nothing is undone, and the members are in no bin and have the mark. A member
   over a hollow bin refuses nothing. It is in no bin, as over any bin that isn't the group's, and
   has the mark.
4. A member the bin lets go of when it is resized counts as moved. While another member is still in the
   bin, that is the group's bin. A pattern with a copy still in it stays in it, and every other member
   let go of is in none, even when its center, or the middle of its pattern, is over another bin. When
   the bin lets go of all of them, the group goes by its center.
5. A pattern in the group's bin whose count, spacing or list changes, or the size or angle of its
   pocket, keeps it when it would keep a bin of its own. Where it would go to another bin, it is in
   none while another member is in the group's bin, and goes there when it is the only member in one.
   The group's center decides nothing here. A pattern in no bin stays in none until it is moved, as
   one on its own does.
6. Turning the bin, or joining or splitting it, moves no member: each stays in the bin it was in, or
   in the one that takes its place.
7. A pasted group, or a duplicate, stays in the bin the copied one was in, if that bin is still there,
   isn't hollow now, and a pasted member lands in it: with its center, or with a copy when it is a
   pattern. Otherwise it goes by its center. The first paste after a cut puts the group back, so no
   member counts as moved: one that was outside the bin stays outside, even over it. In every other
   paste each member goes by its own place. **Paste here** goes by the center. A group copied with its
   bin keeps its places around it.

## Selecting

There is no selected group apart from its members: **a group is selected when all of its members
are**, so everything that works on a selection works on a group.

- **Click** on a member selects the whole group. **Shift+click** adds or takes out the whole group.
- **Double-click** enters the group: it selects the member under the pointer, and from then on a click
  or Shift+click on a member takes that member only. Another double-click on a pattern steps into it
  (spec 015, [Nesting](../015-linear-patterns/spec.md#nesting)).
- **Esc** goes one step out: from a level of a pattern to the one around it, and from a member to the
  whole group.
- Selecting anything outside the group, or nothing, leaves it.
- The **selection box** and **Select all** take whole groups. The box takes a group when it touches
  one member.
- A **right-click** selects what a click would, unless it is selected already.
- In the **sidebar**, a click on the group's row selects the group, and one on a member's row that
  member alone, to edit it.

**A group isn't pulled apart by accident.** Only a double-click on the canvas enters a group. A member
selected in the sidebar can be edited and resized on its own, but its group is not entered: dragging
it, or any member, on the canvas moves the whole group, and a click selects the group. The same goes
for a selection of a member and something outside its group.

What is selected together with its bin goes with the bin. A pocket that has left the bin since, as
when the bin was made smaller, stays where it is, unless it is in a group that goes.

## Grouping

**Group** (Cmd/Ctrl+G) and **Ungroup** (Cmd/Ctrl+Shift+G) are in the Edit menu and the right-click
menu, each one undo step. Group takes what is selected:

- two or more pockets of one bin. Loose ones may be among them, and stay loose until the group is
  moved;
- two or more loose pockets;
- two or more bins.

A pattern counts as one item. **Selected members bring their whole group along, and it is merged into
the new one:** groups don't nest. When only one group is among them, the new one keeps its name. The
file has a parent field, so groups can nest later without a new format.

When Group can't be used it is grayed out, and a hint says why and what to do. Like every grayed-out
menu item with a hint, it still takes the keyboard focus, with the hint as its description:

| Selected                         | Hint                                             |
| -------------------------------- | ------------------------------------------------ |
| Pockets and bins                 | Group pockets or bins, not both.                 |
| Pockets of two bins              | Group pockets of one bin at a time.              |
| A divider among them             | Dividers can't be grouped. Select only pockets.  |
| One item                         | Select two or more pockets, or two or more bins. |
| Items of one group, nothing else | These are grouped already.                       |

Ungroup takes apart every group with a member selected. The members stay where they are, and stay
selected.

A group left with fewer than two members is removed in the same change.

## Every action

Each one either treats a group as one, or clearly takes it apart. "One" means that it works on every
member, whether or not they are all selected. A group is "selected" when all of its members are.

| Action                                                          | With a group                                                                                                                                               | Its members stay grouped                      |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Drag                                                            | One. In an entered group only the members selected                                                                                                         | Yes                                           |
| Resize with the handles                                         | The selected members, as any selection                                                                                                                     | Yes                                           |
| Turn with the handles                                           | A selected group of pockets turns about its center. One with a pattern in it has no turning handle, and its properties say why. Bins aren't turned by hand | Yes                                           |
| X and Y                                                         | A selected group moves as one, by the box around it. One member on its own: that member                                                                    | Yes                                           |
| Size, depth, top edge, angle                                    | The selected members, as any selection                                                                                                                     | Yes                                           |
| Align, distribute, arrange in rows                              | A selected group is one block, and rows don't turn it. Inside an entered group: the members selected                                                       | Yes                                           |
| Center, distribute, arrange in rows, with the bin selected      | A group in the bin is one block, its members outside the bin included                                                                                      | Yes                                           |
| Move to bin, Put in a bin, Take out of bin                      | One, whichever members are selected. Put in a bin is for a group with no member in a bin                                                                   | Yes                                           |
| Auto-arrange                                                    | A group of bins is one block, also when only some of its bins are selected                                                                                 | Yes                                           |
| Rotate with Auto-arrange                                        | A group of bins isn't turned                                                                                                                               | Yes                                           |
| Delete, Cut                                                     | The selected members                                                                                                                                       | Yes, while two are left                       |
| Copy, paste, Duplicate                                          | A selected group: a new group. Some members, from an entered group or the sidebar: ordinary copies in no group                                             | Yes                                           |
| Copy or duplicate a bin                                         | Its groups of pockets are copied as new groups, with the members in the bin and any others that are selected                                               | Yes                                           |
| Pattern a member                                                | The pattern takes the member's place                                                                                                                       | Yes                                           |
| Pattern a group                                                 | Not offered: it says to double-click a member to pattern it                                                                                                | -                                             |
| Change a pattern in a group, or the size or angle of its pocket | It keeps the group's bin, or is in none. Only the one member in a bin goes to another, as on its own                                                       | Yes                                           |
| Unlock a pattern in a group                                     | Every pocket it becomes is in the group                                                                                                                    | Yes                                           |
| Drag or delete the bin it is in                                 | As for its pockets on their own. A member outside the bin stays where it is                                                                                | Yes, while two are left                       |
| Resize the bin it is in                                         | A member the bin lets go of is in no bin. When it lets go of all of them, the group goes by its center                                                     | Yes                                           |
| A bin added, or resized, over a loose group                     | The group goes in the bin when its center is in it                                                                                                         | Yes                                           |
| A bin added, or resized, over a loose member                    | Only the group's own bin takes it                                                                                                                          | Yes                                           |
| Join the bin it is in                                           | Its members in the bin are in the joined bin, and so is one outside with its center in the joined bin                                                      | Yes                                           |
| Join bins over a loose member                                   | It goes in the joined bin only when its group is in no other bin. A group in no bin goes by its center                                                     | Yes                                           |
| Join bins, one or more of them in a group                       | The joined bin is in the group of the first one that is in one                                                                                             | Yes, while two are left                       |
| Split the bin it is in                                          | **Takes it apart:** every piece keeps its members as a group of its own. A pocket cut in two is in both. A piece with one member has no group              | In each piece. Loose ones go with the largest |
| Split a bin of a group of bins                                  | Every piece is in the group                                                                                                                                | Yes                                           |
| Move or line up a baseplate with its contents                   | The bins on it move, as today, also when others of their group aren't on it                                                                                | Yes                                           |
| Cut a baseplate with its contents                               | As Cut with the bins on it selected                                                                                                                        | Yes, while two are left                       |
| Copy or duplicate a baseplate, contents too                     | As Copy with the bins on it selected: a whole group is a new group, some of its bins are in no group                                                       | Yes                                           |
| Ungroup                                                         | **Takes it apart**                                                                                                                                         | No                                            |
| Undo, redo                                                      | Each of the above is one step                                                                                                                              | As it was                                     |

**Drops onto a copy of a bin.** Copies in a pattern of bins can't hold pockets of their own (spec 015,
[User Story 3](../015-linear-patterns/spec.md#user-story-3---pattern-a-bin-p2)). A group whose center
lands on one is refused as a whole and goes back, as a single pocket is. A member over a copy is in no
bin and has the mark, which tells it from the copy's own pockets. Bins can't be patterned yet, so this
comes with that.

**Joining bins of different groups.** The joined bin keeps the first bin's name and settings, unless
other ones are picked, and its group with them. A first bin in no group has none to keep, so the next
one's counts: without that, joining a loose bin with a grouped one would take the bin out of the group
or not, by which was selected first.

## The sidebar and the properties

- A group's row is in the list of what it holds, Shapes or Bins, where its first member was, with its
  members' rows indented under it. A member outside the bin is listed with its group, with the
  warning of a loose pocket.
- The row shows the group's name and how many items it holds. Double-click, or **Rename** in its menu,
  renames it. New groups are named "Group 1", "Group 2" and so on.
- With a group selected, the properties show its name above the fields of the selection.
- The warning on a member that isn't in the bin: "Not in its group's bin, so it isn't cut." On one
  in a group that is in no bin: the one every loose pocket has.

## Data model

Format 0.13.0. A new list in the layout, and one optional field on shapes, bins and patterns:

```ts
interface ItemGroupData {
  id: string
  name?: string
  kind: 'pockets' | 'bins'
  /** Always null today. Kept so groups can nest without a new format. */
  parentId: string | null
}

// On LayoutShapeData, LayoutGroupData and LayoutPatternData. Null or absent: in none.
itemGroupId?: string | null
```

- Membership is on the member, so an item is in one group at most.
- A pattern is the member, not what it repeats: moving a pattern moves its source, so a source that
  was a member too would move twice. In a nested pattern it is the outermost one.
- Nothing about places is stored on the group. Its members keep their own, so the export doesn't
  change.
- Ids are unique across bins, shapes, patterns, item groups and baseplates.
- The migration from 0.12.0 adds `itemGroups: []`. An older app refuses the file and says to update.

### Repair on open

`repairLayout` puts shapes, bins and patterns in step first, and then calls `settleItemGroups`
(`src/shared/item-groups.ts`), in this order:

1. A `parentId` is set to null.
2. The outermost pattern takes the `itemGroupId` of its source, or of a pattern inside it, unless it
   has one. When those name different groups, the nearest to the outermost pattern counts: an inner
   pattern's before the source's. Theirs are cleared.
3. An `itemGroupId` that names no group, or a group of the other kind, is cleared, and a divider's.
4. A group of pockets in several bins, which the app never writes, stays with the bin that holds the
   most of its members, on a tie the first one's. The members in the others leave the group, and are
   still cut where they were.
5. A group with fewer than two members is removed, and the last member's `itemGroupId` is cleared.

A layout with nothing to repair comes back as the same object, and so does one that was repaired. The
engine uses the same function at the end of a change, so editing and opening leave the same state.

## Undo

One step each, named by `describe-change.ts`: "Group 3 pockets", "Ungroup", "Rename group", "Move
group", "Delete group".

## Decisions (from #94)

| #   | Question       | Decision                                                                                                                                   |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Members        | Any pockets, loose ones included, or any bins. Never a mix of pockets and bins.                                                            |
| 2   | Drag to a bin  | The whole group joins the bin under the group's center, like a pattern, and never spans bins. Members over the edge get the usual warning. |
| 2b  | Member outside | A member left outside the bin is flagged, not blocked. The group stays together.                                                           |
| 3   | Interaction    | Click selects the group; double-click enters it; Cmd/Ctrl+G groups; Cmd/Ctrl+Shift+G ungroups.                                             |
| 3b  | Nesting        | None for now; grouping a group merges it. The file keeps a parent field.                                                                   |
| 4   | Export         | Editor-only: nothing changes in Preview or in 3MF and STL files.                                                                           |
| 4b  | Rotation       | About the group's center, for pockets only.                                                                                                |
| 5   | Patterns       | A pattern made from a member joins the group in the member's place. Patterning a whole group is discussed later.                           |

## Delivery

Five PRs, stacked and merged together:

1. **File format**: 0.13.0, its migration, the checks and the repair on open. The app keeps the groups
   a file has. `docs/PROJECT_SCHEMA.md`.
2. **Engine**: group and ungroup, selecting, entering, moving and turning a group, the bin rule, and
   patterns, Join, Split and Unlock with groups.
3. **Commands and sidebar**: the shortcuts, menus and hints, the group's row, its name, the
   properties, and cut, copy, paste and duplicate.
4. **Arranging a group as one**: X and Y, align, distribute, arrange in rows, Auto-arrange, Move to
   bin, Put in a bin and Take out of bin.
5. **Help and app tests**: `docs/HELP.md`, and end-to-end tests that group, move, ungroup, save and
   open, and compare the STL with and without a group.
