# Feature Specification: Grouping items

**Feature Branch**: `016-item-groups` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-04
**Status**: Agreed on #94; data model and engine are proposals
**Input**: #94 "Group entities", and the answers on it (comment 7419199095).

In the code a `LayoutGroup` is a bin. To keep the two apart, this spec calls the new thing a
**group** in the UI and `ItemGroup` in the code.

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

The person selects two or more pockets in one bin and presses **Cmd/Ctrl+G** (or **Group** in
the Edit menu, context menu and toolbar). A group appears in the sidebar under the bin, holding
them, and is selected. **Cmd/Ctrl+Shift+G** (**Ungroup**) puts the members back in the bin
directly. Each is one undo step.

**Acceptance**:

1. **Given** three pockets in a bin, **When** the person selects two and presses Cmd/Ctrl+G,
   **Then** the sidebar shows one group under the bin holding those two, and the group is
   selected.
2. **Given** pockets selected in two different bins, **Then** Group is unavailable (greyed in
   the menus, the shortcut does nothing) and a hint says groups of pockets stay in one bin.
3. **Given** pockets and a bin selected together, **Then** Group is unavailable.
4. **Given** a group, **When** the person ungroups it, **Then** its members are ordinary pockets
   in the bin at the same places, and one undo brings the group back.

### User Story 2 - Select, move and rotate a group (P1)

- **Click** on any member selects the group. The selection box, align and distribute treat the
  group as one item.
- **Double-click** on the canvas enters the group (in the sidebar, double-click still renames): the member under the pointer is selected and can be
  edited, moved or resized on its own. Clicking outside the group, or Escape, leaves it.
- **Dragging** the group moves every member by the same amount.
- **Rotating** a group of pockets turns every member about the group's center (the center of
  its members' bounding box). Bins are never rotated today, so a group of bins can't be
  rotated either.
- A member moved on its own while the group is entered, and dropped over another bin (or off
  every bin), **leaves the group**; a group left with fewer than two members is removed. Both
  are part of that one undo step.

**Acceptance**:

1. **Given** a group of two pockets, **When** the person clicks one, **Then** both are selected
   as the group.
2. **Given** that group, **When** the person double-clicks one member and changes its width,
   **Then** only that member changes, and it stays in the group.
3. **Given** that group, **When** the person rotates it 90°, **Then** each member turns 90° and
   its center turns 90° about the group's center.

### User Story 3 - Drag a group of pockets to another bin (P1)

Dropping a group of pockets moves the whole group into the bin under the **group's center**
(the rule in `containment.ts`, applied to the group as a unit; a pattern uses the same rule).
The group stays together. Members hanging over the edge of the new bin get the usual wall/lip
warning. Dropped with its center on no bin, the group leaves its bin and its pockets become loose
pockets on the canvas, as a single pocket does today (`reassignByCentroid`); the group keeps
them together.

### User Story 4 - Group bins (P2)

Two or more bins selected on the canvas group the same way. Moving the group moves the bins and
their pockets; collision against other bins applies to the group as a whole, as it does to a
multi-bin drag today.

### User Story 5 - Grouping a group (P2)

There are no nested groups for now. Grouping a selection that includes a group merges it: the
new group holds that group's members and the other selected items, and the old group is gone.

### Persistence and export

- Saving and reopening keeps every group, its name and members.
- The 3D preview and 3MF/STL exports are identical with and without groups (e2e: export
  before and after grouping, compare).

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

## Proposal

### Data model

A new list in `LayoutSnapshot`, and one optional field on shapes and bins:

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
```

- Membership lives on the member (`itemGroupId`), like a pocket's bin (`groupId`), so a member
  can only be in one group and moving a pocket between bins has one field to keep in step.
- No transform is stored on the group: members keep their own positions and rotation, so
  export and the CSG pipeline need no change. Moving or rotating a group rewrites its members.
- Schema: raise `CURRENT_SCHEMA_VERSION` to the next version (0.6.0, or 0.7.0 if patterns,
  #97, land first) and add a `MIGRATIONS` step from the version before it that adds
  `itemGroups: []`. The validator checks types only, as it does today: ids are unique, `kind` is one
  of the two values, ids are strings or null. References are put back in step on open, not
  refused: `repairLayout` clears the `itemGroupId` of a member whose group is gone (the pocket
  or bin itself is kept), clears it on pockets of a group that sit in a bin other than its
  `groupId`, and removes groups left with fewer than two members. `docs/PROJECT_SCHEMA.md` gains a Groups
  section.

### Groups and patterns

Patterns (#97, `specs/015-linear-patterns/spec.md`) add the other level under a bin. Proposal:
a pattern counts as one item, so it can be a group member (`itemGroupId` on the pattern) and
moves with the group. A group's member can be a pattern's source only once the group is
entered; the pattern then joins the same group. Unlocking a pattern that is in a group puts
every unlocked item in that group.

### Engine

The `LayoutEngine` interface gains `groupItems(ids)`, `ungroup(id)`, `getItemGroups()` and an
entered-group state for double-click. Selection resolves a hit on a member to its group unless
that group is entered. Moving and rotating a group are pure functions over the members
(`layout-engine/item-groups.ts`) the Konva adapter calls; the drop rule reuses
`findContainingBinGroup` with the group's center. Nothing Konva-specific is saved.

### Undo

Group, ungroup, and every move or rotation of a group are one step each through the snapshot
undo stack, named by `describe-change.ts` ("Group", "Ungroup", "Move group", "Rotate group").

## Delivery

1. Data model, schema migration, validator, `repairLayout` with tests.
2. Engine: group and ungroup, selection of the whole group, move and rotate, undo naming.
3. UI: shortcuts, Edit and context menus, toolbar, sidebar tree level, double-click to enter.
4. Drag a group of pockets to another bin; edge warnings.
5. Groups of bins.
6. HELP.md and an e2e spec: group, move, ungroup, save and reopen, export unchanged.
