# Feature Specification: Grouping items

**Feature Branch**: `016-item-groups` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-04
**Status**: Agreed on #94; rules marked "(proposal)", the data model and the engine are proposals
**Input**: #94 "Group entities", and the answers on it (comment 7419199095).

In the code a `LayoutGroup` is a bin. To keep the two apart, this spec calls the new thing a
**group** in the UI and `ItemGroup` in the code.

Anything not settled on #94 is marked "(proposal)" or sits under [Proposal](#proposal). Open
questions, each with a proposed default, are in [Open questions](#open-questions).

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

Groups are editor-only: the 3D preview and 3MF/STL exports are the same with or without them.

## User Scenarios & Testing

### User Story 1 - Group and ungroup pockets (P1)

The person selects two or more pockets in one bin and presses **Cmd/Ctrl+G**. A group appears
in the sidebar under the bin, holding them, and is selected. **Cmd/Ctrl+Shift+G** ungroups:
the members are back in the bin directly. Each is one undo step.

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

- **Click** on any member selects the group. The selection box, align and distribute treat the
  group as one item.
- **Double-click** on the canvas enters the group (in the sidebar, double-click still renames):
  the member under the pointer is selected and can be edited, moved or resized on its own.
  Clicking outside the group, or Escape, leaves it.
- **Dragging** the group moves every member by the same amount.
- **Rotating** a group of pockets turns every member about the group's center (the center of
  its members' bounding box). Bins are never rotated today, so a group of bins can't be
  rotated either.
- (proposal) A member moved on its own while the group is entered, and dropped over another bin
  (or off every bin), **leaves the group**; a group left with fewer than two members is
  removed. Both are part of that one undo step.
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
keeps them together as a 'pockets' group with `groupId: null`. This depends on the first open
question.

### User Story 4 - Group bins (P2)

Two or more bins selected on the canvas group the same way. Moving the group moves the bins and
their pockets; collision against other bins applies to the group as a whole, as it does to a
multi-bin drag today.

### User Story 5 - Grouping a group (P2)

There are no nested groups for now. Grouping a selection that includes a group merges it: the
new group holds that group's members and the other selected items, and the old group is gone.

### Copy, paste and duplicate (proposal)

These follow what `lib/clipboard.ts` does today, with groups carried along:

- Copying, cutting or duplicating a selected group copies every member and the group. The
  paste or duplicate is a new group, with new ids for it and every member, holding the copies.
  A group of pockets pasted into a bin joins that bin, as copied pockets do today.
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

1. **Can loose canvas pockets be grouped at all?** Proposed default: yes, as a 'pockets' group
   with `groupId: null`. User Story 3's drop off every bin relies on this.
2. **Does a member dragged out of an entered group leave it?** Proposed default: yes when it is
   dropped over another bin or off every bin; it stays in the group when dropped in its own
   bin (User Story 2).
3. **Where do Group and Ungroup appear besides the shortcuts, and what does the hint say?**
   Proposed default: the Edit menu, the context menu and the toolbar; the hint reads "Group
   pockets in one bin at a time" (User Story 1).
4. **What do delete, copy, paste and duplicate do with groups?** Proposed default: the rules
   in User Story 2 and [Copy, paste and duplicate](#copy-paste-and-duplicate-proposal).

## Proposal

### Data model

A new list in `LayoutSnapshot`, and one optional field on shapes, bins and patterns:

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
  itemGroupId?: string
}
interface LayoutGroup {
  // ...
  itemGroupId?: string
}
interface LayoutPattern {
  // ... (spec 015)
  itemGroupId?: string
}
```

- `LayoutPattern` is defined in spec 015 (#619); its type gains `itemGroupId` here. Whichever
  spec lands second adds the field to the other's type.
- Membership lives on the member (`itemGroupId`), like a pocket's bin (`groupId`), so a member
  can only be in one group and moving a pocket between bins has one field to keep in step.
- No transform is stored on the group: members keep their own positions and rotation, so
  export and the CSG pipeline need no change. Moving or rotating a group rewrites its members.
- Ids are unique across shapes, bins, item groups and patterns: one set, as shapes and bins
  share one today, so a lookup by id never needs to know the kind.
- Schema: raise `CURRENT_SCHEMA_VERSION` to the next version (0.6.0, or 0.7.0 if patterns,
  #97, land first) and add a `MIGRATIONS` step from the version before it that adds
  `itemGroups: []`. The validator checks types only, as it does today: ids are text, not empty
  and unique across all four lists, `kind` is one of the two values, `groupId`, `parentId` and
  `itemGroupId` are ids or null (or absent for `itemGroupId`). `docs/PROJECT_SCHEMA.md` gains a
  Groups section.

### Repair on open

References are put back in step on open, not refused. `repairLayout` already fixes shapes'
`groupId` and bins' `childIds` first; pattern repair (spec 015) runs next, so a pattern whose
source is gone is already dropped. Then, in this order:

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
   - it is in a 'pockets' group and its `groupId` (bin) differs from the group's `groupId`;
   - it is the source of a pattern (see [Groups and patterns](#groups-and-patterns)).
3. **Remove groups with fewer than two members.**
4. **Clear the members they leave behind**: the one remaining member of each removed group
   has its `itemGroupId` cleared.

Steps 3 and 4 run after 2, so a group that loses members to step 2 is removed in the same pass.
`repairLayout` still returns the same layout when nothing needed repair.

Tests: one case per rule above, and an idempotence test: for each case,
`repairLayout(repairLayout(layout))` is the very object `repairLayout(layout)` returned
(`toBe`), so a second pass finds nothing to change.

### Groups and patterns

Patterns (#97, `specs/015-linear-patterns/spec.md`) add the other level under a bin.

- A pattern counts as one item, so it can be a group member: the **pattern** is the member
  (`itemGroupId` on the pattern) and moves with the group. Its kind is its source's: a pattern
  of pockets can be in a 'pockets' group with the same `groupId`, a pattern of bins in a 'bins'
  group.
- The source's `itemGroupId` is always cleared. Moving a pattern moves its source (spec 015),
  so a source that was also a member would move twice when the group moves.
- A group's member can be a pattern's source only once the group is entered. Making the
  pattern puts the pattern in the member's place: the pattern takes the member's
  `itemGroupId` and the source's is cleared, in the same undo step. The group's member count
  doesn't change.
- Unlocking a pattern that is in a group puts every unlocked item, the former source
  included, in that group.
- `repairLayout` treats a pattern like any other member (steps 2 to 4 above). A source that
  still has an `itemGroupId` loses it; if its pattern has none, the pattern takes it first, so a
  file that put the source in the group keeps the grouping.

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

Group, ungroup, and every move or rotation of a group are one step each through the snapshot
undo stack, named by `describe-change.ts` ("Group", "Ungroup", "Move group", "Rotate group").

## Delivery

1. Data model, schema migration, validator, `repairLayout` with per-rule and idempotence tests.
2. Engine: group and ungroup, selection of the whole group, move and rotate (`item-groups.ts`
   with unit tests), undo naming.
3. UI: shortcuts, Edit and context menus, toolbar, sidebar tree level, double-click to enter.
4. Drag a group of pockets to another bin; edge warnings.
5. Groups of bins.
6. Delete, cut, copy, paste and duplicate of groups and entered members.
7. HELP.md and an e2e spec: group, move, ungroup, save and reopen, STL export unchanged.
