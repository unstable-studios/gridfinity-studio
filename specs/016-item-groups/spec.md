# Feature Specification: Grouping items

**Feature Branch**: `016-item-groups` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-04
**Status**: Agreed on #94, and every question asked there is answered; rules marked
"(proposal)", the data model and the engine are proposals
**Input**: #94 "Group entities", and the answers on it: comment 7419199095, and on 2026-12-14
[comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794)
and
[comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479).

In the code a `LayoutGroup` is a bin. To keep the two apart, this spec calls the new thing a
**group** in the UI and `ItemGroup` in the code.

Anything not settled on #94 is marked "(proposal)" or sits under [Proposal](#proposal). Claude's
defaults for every open choice, and the one question left for later, are in
[Open questions](#open-questions).

## What a group is

A group holds items that move, rotate and are selected as one. It holds either:

- **pockets**: pockets of one bin, one level under the bin in the tree, like a pattern
  (`specs/015-linear-patterns/spec.md`, #97), or loose pockets on the canvas; or
- **whole bins** on the canvas.

Never a mix of pockets and bins.

```
Bin                         Canvas
└─ Group "Sockets"          └─ Group "Drawer 1"
   ├─ Socket 10                ├─ Bin A
   └─ Socket 12                └─ Bin B
```

**A member stays in its group when it changes bin.** A move that leaves a member pocket outside
any bin is not refused: the pocket becomes loose, stays in the group, and is flagged with a
warning. (proposal) A member that lands in another bin takes that bin and is flagged too.
Members leave a group only by Ungroup or by being deleted, and a group left with fewer than two
members is removed in that change. See [Membership rule](#membership-rule) for the paths this
covers.

Groups are editor-only: the 3D preview and 3MF/STL exports are the same with or without them.

## User Scenarios & Testing

### User Story 1 - Group and ungroup pockets (P1)

The person selects two or more pockets in one bin, or two or more loose pockets on the canvas,
and presses **Cmd/Ctrl+G**. A group appears in the sidebar holding them, under the bin or on
the canvas, and is selected. **Cmd/Ctrl+Shift+G** ungroups: the members are back in the bin,
or on the canvas, directly. (proposal) Each is one undo step.

(proposal) The same commands appear as **Group** and **Ungroup** in the Edit menu, the context
menu and the toolbar.

**Acceptance**:

1. **Given** three pockets in a bin, **When** the person selects two and presses Cmd/Ctrl+G,
   **Then** the sidebar shows one group under the bin holding those two, and the group is
   selected.
2. **Given** two loose pockets on the canvas, **When** the person selects both and presses
   Cmd/Ctrl+G, **Then** the sidebar shows one group on the canvas holding them, and the group
   is selected.
3. (proposal) **Given** pockets selected in two different bins, or loose pockets and pockets in
   a bin, **Then** Group is unavailable: the shortcut does nothing. Group is greyed in the
   menus and toolbar, and a hint reads "Group pockets in one bin at a time".
4. **Given** pockets and a bin selected together, **Then** Group is unavailable. (proposal) The
   hint reads "Group pockets or bins, not both".
5. **Given** a group, **When** the person ungroups it, **Then** its members are ordinary pockets
   in the bin, or on the canvas, at the same places, and one undo brings the group back.

### User Story 2 - Select, move and rotate a group (P1)

- **Click** on any member selects the group. (proposal) The selection box, align and
  distribute treat the group as one item.
- **Double-click** on the canvas enters the group: the member under the pointer is selected
  and can be edited, moved or resized on its own. (proposal) In the sidebar, double-click
  still renames. (proposal) Escape steps out one level, as in spec 015: from a pattern level to
  the one outside it, and from an entered member to the group. Clicking outside the group
  leaves it.
- (proposal) When the member under the pointer is a pattern, the first double-click enters the
  group with the pattern selected, and each double-click after that steps one pattern level in,
  down to the root source, as in spec 015 ([Nesting](../015-linear-patterns/spec.md#nesting)).
- **Dragging** the group moves every member by the same amount.
- **Rotating** a group turns every member about the group's center. (proposal) The group's
  center is the center of its members' bounding box. (proposal) A group of bins rotates in
  quarter turns only, as `placeGroups` rotates a bin with its pockets (#664): each bin swaps
  its width and depth, and the group as a whole is checked against other bins.
- A member moved on its own while the group is entered, and dropped off every bin, **stays in
  the group**: it becomes a loose pocket and is flagged. (proposal) Dropped over another bin,
  it takes that bin, stays in the group and is flagged as outside the group's bin. This is the
  general [membership rule](#membership-rule) applied to a drag.
- (proposal) **Delete** while the group is selected deletes the group and every member. Delete
  on an entered member deletes only that member; a group left with fewer than two members is
  removed and the last member becomes an ordinary pocket or bin, in the same undo step.

**Acceptance**:

1. **Given** a group of two pockets, **When** the person clicks one, **Then** both are selected
   as the group.
2. **Given** that group, **When** the person double-clicks one member and changes its width,
   **Then** only that member changes, and it stays in the group.
3. **Given** a group of pockets and a member whose center is at (+10, 0) mm from the group's
   center, in the shown frame (`position-frame.ts`: X right, Y up), **When** the person
   rotates the group by +90°, **Then** that member's center is at (0, −10) mm from the group's
   center and it is turned 90° with it. A rectangle or ellipse swaps its width and height
   and keeps its `rotation`, so a square-cornered pocket gets no angle; any other shape's
   `rotation` grows by 90 (`quarterTurnShape` in `quarter-turn.ts`). A turn by any other
   angle adds that angle to every member's `rotation`. Rotation is clockwise as seen on screen
   (`docs/PROJECT_SCHEMA.md`, `lib/pocket-vertices.ts`), so a point right of the center ends
   below it. In stored coordinates (Y down) the same turn takes (+10, 0) to (0, +10).
4. (proposal) **Given** a group of two pockets in bin A, **When** the person enters it and drags
   one member onto bin B, **Then** that member is in bin B, still in the group, and shows the
   warning that it is outside the group's bin. The group stays under bin A. One undo puts the
   member back.
5. (proposal) **Given** a group of three pockets, **When** the person enters it and deletes one
   member, **Then** the group holds the other two. Deleting a second member removes the group,
   and the remaining pocket is an ordinary pocket in the bin.
6. (proposal) **Given** a group of two pockets in bin A, **When** the person enters it, drags
   both members onto bin B one at a time, and then deletes bin A, **Then** the group is under
   bin B, it holds both members, and neither shows the warning.

### User Story 3 - Drag a group of pockets to another bin (P1)

Dropping a group of pockets moves the whole group into the bin under the **group's center**
(the rule in `containment.ts`, applied to the group as a unit; a pattern uses the same rule):
that bin becomes the group's bin. Each member takes the bin under its own center, as a single
pocket does today (`reassignByCentroid`). The group stays together. Members hanging over the
edge of the new bin get the usual wall/lip warning.

A drop that leaves a member pocket outside any bin is not refused. The group stays together,
that member becomes a loose pocket (`groupId: null`), and it is flagged with a warning in the
sidebar and the properties. (proposal) A member whose center lands on another bin takes that
bin and is flagged the same way. (proposal) The warning reads "Outside the group's bin".

(proposal) In the sidebar, a flagged member's row shows the warning icon and stays under its
group, which stays under the group's bin (or on the canvas). The member does not appear under
the bin it is in.

Dropped with its center on no bin, the group leaves its bin: it becomes a group of loose
pockets on the canvas (`groupId: null`), and members whose centers are on no bin become loose
pockets, as a single pocket does today. (proposal) A member whose center still lands on a bin
takes that bin and is flagged.

**Drops onto a bin copy.** Copies in a pattern of bins are derived and can't hold pockets, so
spec 015 refuses a drop onto one
([User Story 3](../015-linear-patterns/spec.md#user-story-3---pattern-a-bin-p2)). (proposal)
A group follows the same rule as a unit:

- A group drop whose **group center** lands on a bin copy is refused: every member goes back
  where it was, as 015 does for a single item.
- A member whose **own center** lands on a copy, while the group's center does not, is not
  refused: it gets `groupId: null`, stays in the group, and is flagged.

Otherwise patterns may nest (spec 015, [Nesting](../015-linear-patterns/spec.md#nesting)): a
group drop that puts a pocket pattern into a patterned bin follows 015's rules, and 016 adds
no refusal beyond the copy rule above.

**Acceptance**:

1. **Given** a group of two pockets in bin A, **When** the person drags the group so that its
   center and both members' centers are on bin B, **Then** both members are in bin B and the
   sidebar shows the group under bin B.
2. **Given** that group, **When** the person drops it with its center on bin B and one member's
   center off every bin, **Then** the group is under bin B, that member is a loose pocket still
   in the group, and it shows the warning. Nothing is refused (the layout stays under spec
   015's instance cap).
3. **Given** that group, **When** the person drops it with its center on no bin, **Then** the
   sidebar shows the group on the canvas, and its members are loose pockets.
4. **Given** a member flagged after a drop, **When** the person drags the group so that every
   member's center is on the group's bin, **Then** no member shows the warning.
5. (proposal) **Given** a group of two pockets in bin A and a pattern of bins, **When** the
   person drops the group with its center on a copy in that pattern, **Then** both members go
   back where they were and the copy is unchanged.
6. (proposal) **Given** that group, **When** the person drops it with its center on bin B and
   one member's center on a copy, **Then** the group is under bin B, that member is a loose
   pocket still in the group, and it shows the warning.

### User Story 4 - Group bins (P2)

Two or more bins selected on the canvas group the same way. Moving the group moves the bins and
their pockets. (proposal) Collision against other bins applies to the group as a whole, as it
does to a multi-bin drag today.

### User Story 5 - Grouping a group (P2)

There are no nested groups for now. Grouping a selection that includes a group merges it: the
new group holds that group's members and the other selected items, and the old group is gone.

Under the proposal that grouping takes pockets of one bin, or loose pockets only (User Story 1,
acceptance 3), a group whose members span bins, or mix loose and in-bin pockets, after a
flagged move can't be merged with another pocket: Group is unavailable with the usual hint
until its members are back in one bin, or all loose.

### Copy, paste and duplicate (proposal)

These follow what `lib/clipboard.ts` does today, with groups carried along:

- Copying, cutting or duplicating a selected group copies every member and the group. The
  paste or duplicate is a new group, with new ids for it and every member, holding the copies.
  Where a group of pockets goes follows the drop rule (User Story 3): the group's bin is the
  bin under the pasted group's center, or none, and each member takes the bin under its own
  center, or none, flagged when that is not the group's bin.
- Copying a bin copies the groups of pockets inside it, the same way.
- Copying an entered member copies only that member. Its copy is an ordinary item, not in any
  group.
- A copy of part of a group (some members selected while entered) is a set of ordinary items.

### Persistence and export

- Saving and reopening keeps every group, its name and members.
- The 3D preview and 3MF/STL exports are identical with and without groups. e2e: export STL
  before and after grouping and compare the STL bytes (or, if the writer is not byte-stable,
  each mesh's vertex and triangle counts). The 3MF zip is not compared: its archive metadata
  can differ between runs.

## Decisions (from #94)

| #   | Question       | Decision                                                                                                                                        |
| --- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Members        | Any pockets, loose ones included, or any bins. Never a mix of pockets and bins.                                                                 |
| 2   | Drag to a bin  | The whole group joins the bin under the group's center, like a pattern. Members over the edge get the usual warning.                            |
| 2b  | Member outside | A member pocket left outside any bin is flagged, not blocked. The group stays together and that pocket shows a warning.                         |
| 3   | Interaction    | Click selects the group; double-click enters it; Cmd/Ctrl+G groups; Cmd/Ctrl+Shift+G ungroups.                                                  |
| 3b  | Nesting        | None for now; grouping a group merges it. The file keeps a parent field so nesting needs no format change later.                                |
| 4   | Export         | Editor-only: nothing changes in the 3D preview or 3MF/STL.                                                                                      |
| 4b  | Rotation       | About the group's center.                                                                                                                       |
| 5   | Patterns       | A pattern made from a group member joins the group in the member's place. Patterning one member rather than the whole group is discussed later. |
| —   | Schema version | Patterns (#97) also change the format. Whichever of the two lands second takes the next version after the first.                                |

## Open questions

### Asked on #94

Posted in comment 7685825141. All three are answered, on 2026-12-14, in
[comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794)
and
[comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479):

1. **Can loose canvas pockets be grouped?** Yes. Any pocket, loose ones included, or any bin
   can be grouped, and a group never mixes pockets and bins (decision 1).
2. **Does dragging a member out leave the group?** No. A move that would put a member pocket
   outside a bin is flagged, not refused: the group stays together and that pocket gets a
   warning (decision 2b). A group dropped with its center on no bin becomes a group of loose
   pockets (User Story 3).
3. **Does the pattern become the group member in place of its source?** Yes (decision 5,
   [Groups and patterns](#groups-and-patterns)).

Left for its own discussion, later:

- **Patterning one member rather than the whole group.** Today only one member can be
  patterned, while the group is entered. Whether a selected group can be patterned as a whole,
  and what that pattern holds, is not designed here.

### Claude's defaults (proposal)

Every other open choice. Each is used unless Mike objects.

- (proposal) Group and Ungroup appear in the Edit menu, the context menu and the toolbar; when
  Group is unavailable it is greyed and a hint reads "Group pockets in one bin at a time", or
  "Group pockets or bins, not both" when both are selected.
- (proposal) Grouping takes pockets of one bin, or loose pockets only. A group spans bins only
  after a move puts a member elsewhere.
- (proposal) Group, ungroup, and every move or rotation of a group are one undo step each.
- (proposal) The selection box, align and distribute treat a group as one item.
- (proposal) In the sidebar, double-click still renames. Escape steps out one level, as in
  spec 015; clicking outside an entered group leaves it. On a grouped pattern, the first
  double-click enters the group with the pattern selected and each one after that steps one
  pattern level in.
- (proposal) A group's center is the center of its members' bounding box.
- (proposal) A group of bins rotates in quarter turns only, through `quarter-turn.ts`.
- (proposal) Collision against other bins applies to a group of bins as a whole.
- (proposal) A member that lands in another bin, not only one left outside every bin, stays in
  the group and is flagged.
- (proposal) A member outside the group's bin shows "Outside the group's bin" in the sidebar
  and the properties. Its sidebar row stays under its group, under the group's bin, with the
  warning icon.
- (proposal) A group drop whose center lands on a bin copy is refused as a unit; a member whose
  own center lands on a copy becomes loose, stays in the group and is flagged (User Story 3).
- (proposal) Removing a bin re-points every 'pockets' group whose bin it was, with the rule of
  [Repair on open](#repair-on-open) step 5 ([Membership rule](#membership-rule)).
- (proposal) Move to bin on a group moves it as one box, keeping the members' layout.
- (proposal) Wrap in bins puts a group's loose members in one bin, as one cluster.
- (proposal) Splitting a bin keeps its groups: see [Membership rule](#membership-rule).
- (proposal) On open, a 'pockets' group whose bin is gone takes the bin most of its members
  are in ([Repair on open](#repair-on-open)).
- (proposal) Delete, cut, copy, paste and duplicate follow User Story 2 and
  [Copy, paste and duplicate](#copy-paste-and-duplicate-proposal).

## Proposal

### Data model

A new list in the layout snapshot (`LayoutSnapshot` in `layout-engine/types.ts`, and its saved
form `LayoutSnapshotData` in `src/shared/types/project.ts`), and one optional field on shapes,
bins and patterns:

```ts
interface ItemGroup {
  id: string
  name?: string
  /** What the group holds: pockets, or bins. */
  kind: 'pockets' | 'bins'
  /** For kind 'pockets': the group's bin, the one under the group's center when it was last
   *  placed, or null for a group on the canvas. A member whose own groupId differs is
   *  flagged, not removed. Always null for kind 'bins'. Same name as a shape's groupId. */
  groupId: string | null
  /** Always null today. Kept so nested groups can come without a format change. */
  parentId: string | null
}

interface LayoutShape {
  // ...
  /** The item group this shape is in; null or absent when it is in none. */
  itemGroupId?: string | null
}
interface LayoutGroup {
  // ...
  itemGroupId?: string | null
}
interface LayoutPattern {
  // ... (spec 015)
  itemGroupId?: string | null
}
```

- `LayoutPattern` is defined in spec 015 (#619), which gives it the same `itemGroupId` field.
- Membership lives on the member (`itemGroupId`), like a pocket's bin (`groupId`), so a member
  can only be in one group.
- A member's bin and its group's bin are separate fields on purpose: a member outside the
  group's bin is a state the layout can be in, shown with a warning. The warning is worked out
  from the two fields and not stored. (proposal) A member whose center is on a bin copy is
  flagged too, worked out from its position, so the warning holds when its group is loose as
  well.
- No transform is stored on the group: members keep their own positions and rotation, so
  export and the CSG pipeline need no change. Moving or rotating a group rewrites its members.
- Ids are unique across shapes, bins, item groups and patterns: one set, as shapes and bins
  share one today, so a lookup by id never needs to know the kind.
- Schema: raise `CURRENT_SCHEMA_VERSION` to the next version (0.6.0, or 0.7.0 if patterns,
  #97, land first) and add a `MIGRATIONS` step from the version before it that adds
  `itemGroups: []`. The validator checks types only, as it does today: ids are text, not empty
  and unique across all four lists, `kind` is one of the two values, `groupId` and `parentId`
  are ids or null, and `itemGroupId`, where present, is an id or null.
  `docs/PROJECT_SCHEMA.md` gains a Groups section.

### Repair on open

References are put back in step on open, not refused. `repairLayout` already fixes shapes'
`groupId` and bins' `childIds` first. Pattern repair (spec 015) runs next: it drops a pattern
whose source is gone, and moves a source's `itemGroupId` to its pattern (or clears it); see
015 for those rules. Then, in this order:

1. **Fix the groups' own fields.**
   - A 'bins' group with a non-null `groupId` gets `groupId: null`.
   - A non-null `parentId` is set to null.
2. **Clear mismatched memberships.** A member's `itemGroupId` is cleared (the item itself is
   kept) when:
   - it names no group;
   - the member's kind doesn't match the group's: a bin, or a pattern of bins, in a 'pockets'
     group; a pocket, or a pattern of pockets, in a 'bins' group.

   A member of a 'pockets' group whose `groupId` (bin) differs from the group's, or is null, is
   kept: loose members, or (proposal) members in different bins, are what a flagged move
   leaves, and the warning covers them.

3. **Remove groups with fewer than two members.**
4. **Clear the members they leave behind**: the one remaining member of each removed group
   has its `itemGroupId` cleared.
5. **Point each 'pockets' group at a bin that exists.** (proposal) A group whose `groupId`
   names no bin gets the bin most of its members are in (on a tie, the first such member's in
   file order), or null when none is in a bin. The group is kept.

Steps 3 and 4 run after 2, so a group that loses members to step 2 is removed in the same pass.
Step 5 runs last, so it counts only the members that are kept. `repairLayout` still returns the
same layout when nothing needed repair.

Tests: one case per rule above, including a 'pockets' group whose members are in two bins and
one whose members are partly loose (both kept unchanged), and an idempotence test: for each
case, `repairLayout(repairLayout(layout))` is the very object `repairLayout(layout)` returned
(`toBe`), so a second pass finds nothing to change.

### Groups and patterns

Patterns (#97, `specs/015-linear-patterns/spec.md`) add the other level under a bin. A pattern
made from a group member joins the group in the member's place (decided on #94, comment
7687977794).

- A pattern counts as one item, so it can be a group member: the **pattern** is the member
  (`itemGroupId` on the pattern) and moves with the group. Its kind is its source's (for a
  pattern of a pattern, the innermost source's): a pattern of pockets can be in a 'pockets'
  group, a pattern of bins in a 'bins' group. Its bin is the pattern's `groupId`, and the
  [membership rule](#membership-rule) treats it as any member.
- The source's `itemGroupId` is always null. Moving a pattern moves its source (spec 015), so a
  source that was also a member would move twice when the group moves.
- A group's member can be a pattern's source only once the group is entered. Making the
  pattern puts the pattern in the member's place: the pattern takes the member's
  `itemGroupId` and the source's is cleared, in the same undo step. The group's member count
  doesn't change. The same holds when the member is itself a pattern: the new pattern takes
  its place.
- Patterning a selected group as a whole is not designed yet (see
  [Open questions](#open-questions)).
- Unlocking a pattern that is in a group puts every unlocked item, the former source
  included, in that group.
- Nesting follows 015's rules ([Nesting](../015-linear-patterns/spec.md#nesting)). (proposal)
  The only refusal a pattern causes is 015's: a group whose center lands on a bin copy goes
  back as a unit, and a member whose own center lands on one becomes loose and is flagged
  (User Story 3).
- On open, spec 015's repair moves a source's `itemGroupId` to its pattern; after that
  `repairLayout` treats a pattern like any other member (steps 2 to 5 above).

### Membership rule

Changing bin never takes a member out of its group. Whenever an operation moves members or
changes their bin, the engine, in the same change, so it stays one undo step:

1. gives each member it moved the bin under that member's center (`containment.ts`), or null,
   as for a single pocket today;
2. then, **once per operation**, gives each group it moved as a whole the bin under the group's
   center, or null. It does this after every member has moved, never per member, so no step in
   the middle of an operation sees a group as broken. (proposal) A member moved on its own,
   while its group is entered, leaves the group's bin as it was (User Story 2, acceptance 4).

A member whose bin is not its group's bin shows the warning (User Story 3). No group is removed
by a move. A group drop is refused, and goes back as a unit, in two cases only (proposal): its
center lands on a bin copy (User Story 3, following spec 015's
[drop rule](../015-linear-patterns/spec.md#user-story-3---pattern-a-bin-p2)), or it would raise
the layout past spec 015's 50,000 pocket-instance cap
([Nesting](../015-linear-patterns/spec.md#nesting)), as when it moves pockets into a bin that
has copies. A member whose
own center lands on a copy is not refused: it gets `groupId: null`, stays in the group, and is
flagged.

A member leaves its group only when it is deleted (or the group is ungrouped). The member is
gone, and a group left with fewer than two members is removed, its last member cleared, in the
same change.

**Removing a bin** (delete or cut; for a split, see below) re-points every 'pockets' group whose `groupId` is that bin, in the same change. (proposal) It
uses the rule of [Repair on open](#repair-on-open) step 5: the bin most of the group's
remaining members are in, on a tie the first such member's in file order, or null when none is
in a bin. So live editing and repair on open leave a layout in the same state; the engine
keeps the layout right as it is edited rather than waiting for the next open.

It covers every path that changes a shape's bin or removes an item today:

- drags and handle transforms (`reassignByCentroid`, `finishShapeTransform`,
  `finalizeMultiSelectDrag` in `konva-engine.ts`), including an entered member dragged on its
  own;
- `translateShapes`, which reassigns by center and is used by arrange (align and distribute,
  `lib/arrange-commands.ts`), position edits in the sidebar, **Move to bin** and **Take out of
  bin** (`EditContextMenu.tsx`), and Wrap in bins;
- rotating a group (`item-groups.ts`);
- bin resize (`reassignShapesAfterResize`), which takes pockets out of a bin that shrank and
  adopts loose ones it now covers;
- a new bin adopting loose shapes (`addBin` with `adoptShapes`, `lib/new-bin.ts`), and **Wrap
  in bins** (`lib/wrap-in-bins.ts`);
- split bin (`splitBin` in `lib/split-bin.ts`, from `components/SplitControls.tsx`);
- paste and duplicate (`lib/clipboard.ts`);
- deletes and cuts (`lib/remove-items.ts`), including a bin delete, which removes the bin's
  pockets with it, so members in that bin leave their group, and re-points every group whose
  bin it was (above).

**Operations that move a whole group** apply the rule once for the operation, not once per
member: dragging or rotating the group, **Move to bin** and **Take out of bin** on a selected
group, align and distribute (which treat the group as one item), paste and duplicate of a
group, Wrap in bins over a group's loose members, and a new or resized bin adopting a group's
loose members. Each moves or reassigns every member first, then sets the group's bin, in one
change. (proposal) Wrap in bins puts a group's loose members in one cluster, so they share a
bin. A new or resized bin that covers only some of a loose group's members adopts those; the
rest stay loose, in the group, and are flagged.

(proposal) **Move to bin** on a selected group moves the group as one box, centered on the bin,
keeping the members' layout. It does not use `movesIntoBin`'s fallback (`lib/menu-actions.ts`),
which centers each box on its own when together they don't fit. A member that then overhangs
the bin with its center off it becomes loose, or takes the bin it lands on, and gets the
outside warning; one that only hangs over the edge gets the usual wall/lip warning.

**Split bin** replaces a bin with pieces in one change, and is not a delete for this rule:

- (proposal) A split bin that is in a 'bins' group: every piece takes its `itemGroupId`, so the
  group holds the pieces in its place.
- A 'pockets' group in the split bin stays together. Each member takes the piece under it, as
  `splitBin` places pockets today, and the group takes the piece under its center. (proposal)
  Members in other pieces are flagged.
- A 'pockets' group whose `groupId` is the split bin but none of whose members are in it (all
  moved elsewhere earlier) touches no piece. The split still removes its bin, so the group is
  re-pointed by the removal rule above.
- (proposal) A member pocket that crosses a cut is cut into parts with new ids, one per piece
  (`splitBin`). Every part takes the pocket's `itemGroupId`, so the group gains members rather
  than losing one.

Simplest place to put it: the engine's attach and detach of a shape to a bin
(`attachToGroup`, `detachFromGroup`, `addToGroup`, `removeFromGroup`) records which groups a
change touched, its remove methods clear deleted members, and the end of the change (the
engine's `batch`, or the single call) runs one helper from `item-groups.ts` that sets the bins
of groups moved as a whole, re-points groups whose bin was removed, and removes groups left
with fewer than two members.

### Engine

The `LayoutEngine` interface gains `groupItems(ids)`, `ungroup(id)`, `getItemGroups()` and an
entered-group state for double-click. Selection resolves a hit on a member to its group unless
that group is entered.

Moving and rotating a group are pure functions in `layout-engine/item-groups.ts` that the Konva
adapter calls. They take the members' ids, positions, rotations and world-space bounds as plain
data and return the members' new positions and rotations; the module imports nothing from
Konva. Rotation works in the shown frame (`position-frame.ts`) about the center of the members'
bounds, with the clockwise-on-screen sign the rest of the app uses. The drop rule reuses
`findContainingBinGroup` with the group's center for the group's bin, and with each member's
center for that member's. Which members are outside their group's bin is worked out from the
layout, for the sidebar and properties warning. Nothing Konva-specific is saved.

A quarter turn reuses `layout-engine/quarter-turn.ts`, which `placeGroups` already uses for
bins: the point, rotation and size mapping, and the swap form for rectangles and ellipses.

### Undo

(proposal) Group, ungroup, and every move or rotation of a group are one step each through the
snapshot undo stack, named by `describe-change.ts` ("Group", "Ungroup", "Move group", "Rotate
group").

## Delivery

1. Data model, schema migration, validator, `repairLayout` with per-rule and idempotence tests.
2. Engine: group and ungroup, selection of the whole group, move and rotate (`item-groups.ts`
   with unit tests), the membership rule on every path above, once per operation, undo naming.
3. UI: shortcuts, Edit and context menus, toolbar, sidebar tree level, double-click to enter.
4. Drag a group of pockets to another bin; edge warnings; the warning on members outside the
   group's bin; drops onto a bin copy; re-pointing a group when its bin is removed.
5. Groups of bins.
6. Delete, cut, copy, paste and duplicate of groups and entered members.
7. HELP.md and an e2e spec: group, move, ungroup, save and reopen, STL export unchanged.
