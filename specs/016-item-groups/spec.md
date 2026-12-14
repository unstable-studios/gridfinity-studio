# Feature Specification: Grouping items

**Feature Branch**: `016-item-groups` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-04
**Status**: Agreed on #94, with three questions asked there and not yet answered; rules marked
"(proposal)", the data model and the engine are proposals
**Input**: #94 "Group entities", and the answers on it (comment 7419199095).

In the code a `LayoutGroup` is a bin. To keep the two apart, this spec calls the new thing a
**group** in the UI and `ItemGroup` in the code.

Anything not settled on #94 is marked "(proposal)" or sits under [Proposal](#proposal). The
questions asked on #94, and Claude's defaults for every other open choice, are in
[Open questions](#open-questions).

## What a group is

A group holds items that move, rotate and are selected as one. It holds either:

- **pockets that share one bin**: one level under the bin in the tree, like a pattern
  (`specs/015-linear-patterns/spec.md`, #97), or
- **whole bins** on the canvas.

Never a mix, and a group of pockets never spans bins.

```
Bin                         Canvas
└─ Group "Sockets"          └─ Group "Drawer 1"
   ├─ Socket 10                ├─ Bin A
   └─ Socket 12                └─ Bin B
```

(proposal) **A member that changes bin, or is deleted, leaves its group** in the same change,
whatever caused it, and a group left with fewer than two members is removed in that change
too. The one exception is a whole group of pockets moved together by the group drop rule
(User Story 3): it stays a group in its new bin. See [Membership rule](#membership-rule) for
the paths this covers.

Groups are editor-only: the 3D preview and 3MF/STL exports are the same with or without them.

## User Scenarios & Testing

### User Story 1 - Group and ungroup pockets (P1)

The person selects two or more pockets in one bin and presses **Cmd/Ctrl+G**. A group appears
in the sidebar under the bin, holding them, and is selected. **Cmd/Ctrl+Shift+G** ungroups:
the members are back in the bin directly. (proposal) Each is one undo step.

(proposal) The same commands appear as **Group** and **Ungroup** in the Edit menu, the context
menu and the toolbar.

**Acceptance**:

1. **Given** three pockets in a bin, **When** the person selects two and presses Cmd/Ctrl+G,
   **Then** the sidebar shows one group under the bin holding those two, and the group is
   selected.
2. **Given** pockets selected in two different bins, **Then** Group is unavailable: the
   shortcut does nothing. (proposal) Group is greyed in the menus and toolbar, and a hint
   reads "Group pockets in one bin at a time".
3. **Given** pockets and a bin selected together, **Then** Group is unavailable.
4. **Given** a group, **When** the person ungroups it, **Then** its members are ordinary pockets
   in the bin at the same places, and one undo brings the group back.

### User Story 2 - Select, move and rotate a group (P1)

- **Click** on any member selects the group. (proposal) The selection box, align and
  distribute treat the group as one item.
- **Double-click** on the canvas enters the group: the member under the pointer is selected
  and can be edited, moved or resized on its own. (proposal) In the sidebar, double-click
  still renames. (proposal) Clicking outside the group, or Escape, leaves it.
- (proposal) When the member under the pointer is a pattern, the first double-click enters the
  group with the pattern selected, and a second double-click reaches the pattern's source, as
  in spec 015.
- **Dragging** the group moves every member by the same amount.
- **Rotating** a group of pockets turns every member about the group's center. (proposal) The
  group's center is the center of its members' bounding box. (proposal) Bins are never
  rotated today, so a group of bins can't be rotated either.
- (proposal) A member moved on its own while the group is entered, and dropped over another bin
  (or off every bin), **leaves the group**; a group left with fewer than two members is
  removed. Both are part of that one undo step. This is the general
  [membership rule](#membership-rule) applied to a drag.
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
   center and its own `rotation` has grown by 90. Rotation is clockwise as seen on screen
   (`docs/PROJECT_SCHEMA.md`, `lib/pocket-vertices.ts`), so a point right of the center ends
   below it. In stored coordinates (Y down) the same turn takes (+10, 0) to (0, +10).
4. (proposal) **Given** a group of three pockets, **When** the person enters it and deletes one
   member, **Then** the group holds the other two. Deleting a second member removes the group,
   and the remaining pocket is an ordinary pocket in the bin.

### User Story 3 - Drag a group of pockets to another bin (P1)

Dropping a group of pockets moves the whole group into the bin under the **group's center**
(the rule in `containment.ts`, applied to the group as a unit; a pattern uses the same rule).
The group stays together. Members hanging over the edge of the new bin get the usual wall/lip
warning.

(proposal) Dropped with its center on no bin, the group leaves its bin and its pockets become
loose pockets on the canvas, as a single pocket does today (`reassignByCentroid`); the group
keeps them together as a 'pockets' group with `groupId: null`. This is asked on #94 (question 2) and depends on question 1.

(proposal) Spec 015 refuses a pocket pattern dropped into a bin that is a pattern's source (no
nesting). A group holding such a pattern is refused as a whole: every member goes back where it
was, with 015's notice.

### User Story 4 - Group bins (P2)

Two or more bins selected on the canvas group the same way. Moving the group moves the bins and
their pockets. (proposal) Collision against other bins applies to the group as a whole, as it
does to a multi-bin drag today.

### User Story 5 - Grouping a group (P2)

There are no nested groups for now. Grouping a selection that includes a group merges it: the
new group holds that group's members and the other selected items, and the old group is gone.

### Copy, paste and duplicate (proposal)

These follow what `lib/clipboard.ts` does today, with groups carried along:

- Copying, cutting or duplicating a selected group copies every member and the group. The
  paste or duplicate is a new group, with new ids for it and every member, holding the copies.
  The bin under the pasted group's center decides where a group of pockets goes, as for a
  drop (User Story 3); the whole group joins that bin, or none.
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

| #   | Question       | Decision                                                                                                             |
| --- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | Members        | Pockets that share one bin, or whole bins on the canvas. Never a mix; never across bins.                             |
| 2   | Drag to a bin  | The whole group joins the bin under the group's center, like a pattern. Members over the edge get the usual warning. |
| 3   | Interaction    | Click selects the group; double-click enters it; Cmd/Ctrl+G groups; Cmd/Ctrl+Shift+G ungroups.                       |
| 3b  | Nesting        | None for now; grouping a group merges it. The file keeps a parent field so nesting needs no format change later.     |
| 4   | Export         | Editor-only: nothing changes in the 3D preview or 3MF/STL.                                                           |
| 4b  | Rotation       | About the group's center.                                                                                            |
| —   | Schema version | Patterns (#97) also change the format. Whichever of the two lands second takes the next version after the first.     |

## Open questions

### Asked on #94

Posted in comment 7685825141. Each has a proposed default, used until Mike answers.

1. **Can loose canvas pockets be grouped?** Proposed default: yes, as a 'pockets' group with
   `groupId: null`.
2. **Does dragging a member out leave the group, and does a group dropped on no bin become
   loose pockets?** Proposed default: yes to both. A member dragged out of an entered group
   and dropped over another bin or off every bin leaves it (User Story 2); a group dropped
   with its center on no bin becomes a group of loose pockets on the canvas (User Story 3).
3. **Does the pattern become the group member in place of its source?** Proposed default: yes.
   The pattern carries `itemGroupId` and the source's is cleared
   ([Groups and patterns](#groups-and-patterns)).

### Claude's defaults (proposal)

Every other open choice. Each is used unless Mike objects.

- (proposal) Group and Ungroup appear in the Edit menu, the context menu and the toolbar; when
  Group is unavailable it is greyed and a hint reads "Group pockets in one bin at a time".
- (proposal) Group, ungroup, and every move or rotation of a group are one undo step each.
- (proposal) The selection box, align and distribute treat a group as one item.
- (proposal) In the sidebar, double-click still renames. Clicking outside an entered group, or
  Escape, leaves it. On a grouped pattern, the first double-click enters the group with the
  pattern selected and the second reaches the source.
- (proposal) A group's center is the center of its members' bounding box.
- (proposal) Bins are never rotated, so a group of bins can't be rotated.
- (proposal) Collision against other bins applies to a group of bins as a whole.
- (proposal) A member that changes bin or is deleted leaves its group, by any path
  ([Membership rule](#membership-rule)).
- (proposal) A group drop that would nest a pattern (spec 015) is refused as a whole.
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
  /** What the group holds: pockets of one bin, or bins. */
  kind: 'pockets' | 'bins'
  /** For kind 'pockets': the bin the members sit in, or null for loose pockets on the
   *  canvas. Always null for kind 'bins'. Same name and meaning as a shape's groupId. */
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
  can only be in one group and moving a pocket between bins has one field to keep in step.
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
   - A 'pockets' group whose `groupId` names no bin is removed, and its members'
     `itemGroupId` is cleared.
   - A non-null `parentId` is set to null.
2. **Clear mismatched memberships.** A member's `itemGroupId` is cleared (the item itself is
   kept) when:
   - it names no group;
   - the member's kind doesn't match the group's: a bin, or a pattern of bins, in a 'pockets'
     group; a pocket, or a pattern of pockets, in a 'bins' group;
   - it is in a 'pockets' group and its `groupId` (bin) differs from the group's `groupId`.
3. **Remove groups with fewer than two members.**
4. **Clear the members they leave behind**: the one remaining member of each removed group
   has its `itemGroupId` cleared.

Steps 3 and 4 run after 2, so a group that loses members to step 2 is removed in the same pass.
`repairLayout` still returns the same layout when nothing needed repair.

Tests: one case per rule above, and an idempotence test: for each case,
`repairLayout(repairLayout(layout))` is the very object `repairLayout(layout)` returned
(`toBe`), so a second pass finds nothing to change.

### Groups and patterns

Patterns (#97, `specs/015-linear-patterns/spec.md`) add the other level under a bin. Whether
the pattern takes its source's place in the group is asked on #94 (question 3); this is the
proposed default.

- A pattern counts as one item, so it can be a group member: the **pattern** is the member
  (`itemGroupId` on the pattern) and moves with the group. Its kind is its source's: a pattern
  of pockets can be in a 'pockets' group with the same `groupId`, a pattern of bins in a 'bins'
  group.
- The source's `itemGroupId` is always null. Moving a pattern moves its source (spec 015), so a
  source that was also a member would move twice when the group moves.
- A group's member can be a pattern's source only once the group is entered. Making the
  pattern puts the pattern in the member's place: the pattern takes the member's
  `itemGroupId` and the source's is cleared, in the same undo step. The group's member count
  doesn't change.
- Unlocking a pattern that is in a group puts every unlocked item, the former source
  included, in that group.
- On open, spec 015's repair moves a source's `itemGroupId` to its pattern; after that
  `repairLayout` treats a pattern like any other member (steps 2 to 4 above).

### Membership rule

(proposal) Whenever an operation changes a member's bin or deletes it, the engine clears that
member's `itemGroupId` in the same change, and removes any group left with fewer than two
members (clearing its last member) in that change too, so it stays one undo step. Repair on
open would catch the same cases, but only at the next open; the engine keeps the layout right
as it is edited.

It covers every path that changes a shape's bin or removes an item today:

- drags and handle transforms (`reassignByCentroid`, `finishShapeTransform`,
  `finalizeMultiSelectDrag` in `konva-engine.ts`);
- `translateShapes`, which reassigns by center and is used by arrange (align and distribute,
  `lib/arrange-commands.ts`), position edits in the sidebar, **Move to bin** and **Take out of
  bin** (`EditContextMenu.tsx`), and Wrap in bins;
- bin resize (`reassignShapesAfterResize`), which takes pockets out of a bin that shrank and
  adopts loose ones it now covers;
- a new bin adopting loose shapes (`addBin` with `adoptShapes`, `lib/new-bin.ts`), and **Wrap
  in bins** (`lib/wrap-in-bins.ts`);
- deletes (`lib/remove-items.ts`), including a bin delete, which removes the bin's pockets with
  it, so a group of pockets in that bin goes too.

The exception is a whole group of pockets moved together by the group drop rule: every member
changes bin at once, the group's `groupId` follows, and the group is kept. A group of loose
pockets that a new or resized bin adopts only in part loses the members left outside.

Simplest place to put it: the engine's attach and detach of a shape to a bin
(`attachToGroup`, `detachFromGroup`, `addToGroup`, `removeFromGroup`) and its remove methods
call one helper from `item-groups.ts`.

### Engine

The `LayoutEngine` interface gains `groupItems(ids)`, `ungroup(id)`, `getItemGroups()` and an
entered-group state for double-click. Selection resolves a hit on a member to its group unless
that group is entered.

Moving and rotating a group are pure functions in `layout-engine/item-groups.ts` that the Konva
adapter calls. They take the members' ids, positions, rotations and world-space bounds as plain
data and return the members' new positions and rotations; the module imports nothing from
Konva. Rotation works in the shown frame (`position-frame.ts`) about the center of the members'
bounds, with the clockwise-on-screen sign the rest of the app uses. The drop rule reuses
`findContainingBinGroup` with the group's center. Nothing Konva-specific is saved.

### Undo

(proposal) Group, ungroup, and every move or rotation of a group are one step each through the
snapshot undo stack, named by `describe-change.ts` ("Group", "Ungroup", "Move group", "Rotate
group").

## Delivery

1. Data model, schema migration, validator, `repairLayout` with per-rule and idempotence tests.
2. Engine: group and ungroup, selection of the whole group, move and rotate (`item-groups.ts`
   with unit tests), the membership rule on every path above, undo naming.
3. UI: shortcuts, Edit and context menus, toolbar, sidebar tree level, double-click to enter.
4. Drag a group of pockets to another bin; edge warnings; refusal when it would nest a pattern.
5. Groups of bins.
6. Delete, cut, copy, paste and duplicate of groups and entered members.
7. HELP.md and an e2e spec: group, move, ungroup, save and reopen, STL export unchanged.
