# Feature Specification: Linear patterns

**Feature Branch**: `015-linear-patterns` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-01
**Status**: Agreed on #97, including undo and nesting
([comment 7687977102](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7687977102));
the create flow, data model, engine and nesting limits are proposals
**Input**: #97 "Linear pattern generator", and the answers on it (comment 7322530437). Spacing
options are #98 (constant pitch) and #100 (explicit array); breaking a pattern is #101.

Questions 1–11 are answered on #97 in comment 7322530437, and spacing (12–14, which also settle
#98 and #100) in comment 7419198456. The two asked in comment 7685824498, undo and nesting, are
answered in
[comment 7687977102](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7687977102).
How patterns join groups is answered on #94
([comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794),
[comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479)).
Review points from
[comment 7686725002](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7686725002)
are applied. Anything not settled on #97 or #94 is marked "(proposal)" or sits under
[Proposal](#proposal), and is listed in [Open questions](#open-questions) with its proposed
default.

## What a pattern is

A pattern repeats one item, its **source**, along X, along Y, or both. The source is an item
the person already made: a pocket shape (rect, circle, polygon, svgPath, meshImport), a bin
with all its pockets, or another pattern (see [Nesting](#nesting)). The person makes the item
first, then patterns it.

In the layout tree the pattern is an extra level above the items it repeats:

```
Bin
└─ Pattern "Socket × 6"
   ├─ Socket          ← the source, editable
   ├─ Socket 2        ← locked instance
   └─ ...
```

- **The pattern consumes its source.** The source becomes the pattern's first copy, and
  clicking any copy, the source included, selects the pattern (#97).
- **The source stays editable.** Changing its size, shape, depth or name changes every
  instance. (Proposal) The person reaches it from its row in the sidebar tree, or by
  double-clicking any member of the pattern on the canvas, as double-click enters a group
  (`specs/016-item-groups/spec.md`). A nested pattern takes one double-click per level (see
  [Nesting](#nesting)). Clicking outside the pattern goes back to selecting the pattern as a
  whole; Escape steps out one level.
- **Instances are locked.** They belong to the pattern, are drawn and baked like any pocket,
  and cannot be edited on their own.
- **The pattern's own settings stay editable**: direction, count in each direction, spacing.
- **Unlocking flattens it.** The instances become ordinary, unrelated items in the pattern's
  place, and the pattern is gone (#101).
- **One source per pattern, one pattern per source** (#97). A pattern repeats exactly one item,
  and an item is the source of at most one pattern. Patterning an item that is already a
  pattern's source patterns that pattern instead, which nests it.
- **Patterns nest** (#97). Any item can be patterned, a pattern included. See
  [Nesting](#nesting).

A pattern's **kind** is its root source's: the shape or bin at the end of its source chain. A
pattern whose root is a pocket is a pattern of pockets; one whose root is a bin is a pattern of
bins, at every level. A pattern inside a bin moves with that bin like any pocket. A pattern of
bins sits on the canvas like a bin.

## User Scenarios & Testing

### User Story 1 - Pattern a pocket (P1)

(Proposal) The person selects one pocket and chooses **Pattern** (Edit menu, context menu;
the toolbar holds only the drawing tools). A dialog opens with the pattern's settings (Mike's answers call this "the dialog"):

- **Count X** and **Count Y**: whole numbers, at least 1.
- **Spacing X** and **Spacing Y**: in mm, along +X (right) and +Y (up) in the frame shown to the
  person (`position-frame.ts`). Each axis has its own mode and measure option; see
  [Spacing](#spacing).

The canvas shows the pattern while the dialog is open. **Create** adds it as one undo step,
"Add pattern", and selects it; one undo removes the whole pattern (#97,
[comment 7687977102](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7687977102)).
**Cancel** leaves the layout and the undo history as they were. (Proposal) Afterwards the same
settings are in the pattern's properties panel, and each change made there is its own undo
step. Pattern is unavailable when the selection is not exactly one pocket, one bin or one
pattern. On an item that is already a pattern's source, Pattern patterns that item's outermost
pattern, the one selected by a click.

A member of a group (#94) can be patterned only while its group is entered. The pattern joins
the group in the member's place, in the same undo step (#94,
[comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794);
see [Groups](#groups-94)).

**Acceptance**:

1. **Given** a 10 × 10 mm rect in a bin, **When** the person patterns it with Count X = 4 and
   spacing 15 mm, **Then** four rects appear with centers 15 mm apart, left to right from the
   source, and the sidebar lists one pattern holding them.
2. **Given** that pattern, **When** the person makes the source 12 mm wide, **Then** all four
   become 12 mm wide.
3. **Given** that pattern, **When** the person clicks the third rect, **Then** the whole pattern
   is selected.
4. **Given** a rect patterned through the dialog with Count X = 4, **When** the person undoes
   once, **Then** the pattern is gone and the single rect is back as it was.
5. **Given** that pattern (proposal), **When** the person changes Count X to 5 in the
   properties panel and undoes once, **Then** the pattern is back to four rects.
6. **Given** a group of two pockets, **When** the person enters the group, patterns one member
   and undoes once, **Then** the group holds the pattern in that member's place, and the undo
   brings back the group with the plain member. Decided on #94
   ([comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794)).

### User Story 2 - Patterns in the 3D preview and exports (P1)

Every instance is a pocket: the 3D preview and 3MF/STL exports cut all of them, exactly as if
the person had drawn each one. Nested instances are cut the same way (see
[Nesting](#nesting)).

(Proposal) Each copy in a pattern of bins is its own bin in Preview and export, as if the
person had drawn it: Preview's sidebar lists it under its instance name ("Bin 1 2", "Bin 1 3",
...), it can be unchecked to leave it out, and **File per bin** writes one file for it.

**Acceptance**:

1. **Given** a bin with a pocket patterned 4 × 1, **When** the person opens Preview, **Then**
   the bin shows four pockets cut, the same as a bin with four drawn rects at those places.
2. **Given** that bin, **When** the person exports 3MF or STL, **Then** the file has the four
   pockets.
3. **Given** a bin patterned 3 × 1 (proposal), **When** the person opens Preview, **Then** the
   sidebar lists three bins, and **File per bin** writes three files.

### User Story 3 - Pattern a bin (P2)

The person selects a bin and patterns it. Each instance is a whole copy of the bin and its
pockets, pocket patterns included. (Proposal) Spacing defaults to the bin's size, so the copies
sit side by side on the grid. Editing the source bin (size, height, pockets) changes every
copy.

Bins differ from pockets: today they snap to the bin grid and a bin that would overlap another
is refused (`collision.ts`). (Proposal, to confirm before this story is built)

- Bin pattern spacing is in whole grid units, and is stored that way (see
  [Data model](#data-model)).
- Copies that would overlap another bin are shown with the overlap warning rather than
  refused.
- Copies are derived, so nothing can be dropped onto one: a pocket dropped on a copy, or a bin
  dragged onto a copy, is refused and goes back where it was. The source bin takes drops as
  any bin does, pocket patterns included. For a group (spec 016), one member on a copy, or the
  group's center, refuses the whole drop, and every member goes back.

**Acceptance**:

1. **Given** a 2 × 1 unit bin with one pocket, **When** the person patterns it with Count X = 3
   and the default spacing, **Then** three bins sit side by side, each with the pocket, and the
   sidebar lists one pattern holding them.
2. **Given** that pattern, **When** the person adds a pocket to the source bin, **Then** every
   copy shows it.
3. **Given** that pattern (proposal), **When** the person sets Spacing X to 1 unit, **Then** the
   copies overlap and the pattern shows the overlap warning; nothing is refused.
4. **Given** that pattern (proposal), **When** the person drops a loose pocket on the second
   copy, **Then** the pocket goes back where it was and the copy is unchanged.

### User Story 4 - Unlock a pattern (P2, #101)

**Unlock** turns the pattern into separate items at the same places and removes the pattern.
It is one undo step, named "Unlock pattern" (proposal).

(Proposal) The source keeps its id and name. Each other instance becomes a new item with a new
id, named after the source with its place in the pattern counted from 2: "Socket 2",
"Socket 3", ... (row by row for a grid). A pattern in a group (#94) puts every unlocked item in
that group, as the 016 spec says. Unlocking a nested pattern is described under
[Nesting](#nesting).

The items stay in the source's bin, where their copies were cut, so Preview and the exports
don't change. (Proposal) A copy outside the bin that cut none of it becomes a loose pocket
on the canvas. The items are selected afterwards, as pasted ones are. **Unlock pattern** is in
the Edit menu and the context menu.

**Acceptance**:

1. **Given** a rect "Socket" patterned 3 × 1, **When** the person unlocks it, **Then** the
   sidebar shows three ordinary pockets, "Socket", "Socket 2" and "Socket 3", at the same
   places, and no pattern.
2. **Given** those pockets, **When** the person makes "Socket" wider, **Then** only "Socket"
   changes.
3. **Given** the unlocked pattern, **When** the person undoes once, **Then** the pattern is
   back with its three instances.

### Delete, copy, paste and duplicate (proposal)

These follow what `lib/clipboard.ts` does today, with patterns carried along, as the 016 spec
does for groups:

- **Delete** on a selected pattern removes the pattern and its source: everything shown as
  selected goes. Delete on the source (reached by double-click or the tree) removes the source
  and so the pattern. In a nested pattern, deleting any level removes it, its source chain and
  every pattern around it. Each is one undo step.
- Copying, cutting or duplicating a selected pattern copies its source and the pattern, and for
  a nested pattern every pattern in its source chain. The paste or duplicate is a new pattern
  with a new id, and its `sourceId` names the new copy of the source. A pocket pattern pasted
  into a bin joins that bin, as copied pockets do today: the bin under the center of the box
  around all its copies, as when it is dragged. Pasted beside the original, its pocket and any
  named level get "copy" after their names. A paste after a cut keeps them.
- A selected inner level is copied with what it repeats, without the patterns around it.
- Copying a bin copies the pocket patterns inside it the same way: new ids, `sourceId`
  remapped to the copied pockets. Names stay, as those of the bin's pockets do.
- Copying the source on its own copies only the source. Its copy is an ordinary item, not a
  pattern's source.

**Acceptance**:

1. **Given** a bin with a pocket patterned 3 × 1, **When** the person copies the bin and
   pastes, **Then** the new bin has its own pattern of three pockets, and changing the new
   source changes only the new pattern.
2. **Given** a selected pattern, **When** the person presses Delete and undoes once, **Then**
   the pattern and its source are gone, then back.

### Spacing

Each axis has one spacing setting with a **mode**, chosen per axis: X can use pitch while Y uses
an array. Values are in mm, along +X right and +Y up (in whole grid units for a pattern of bins).

- **Pitch** (#98): one value. An option in the dialog says how it is measured: **center to
  center** (the default) or **gap**, the space between neighboring items.
- **Array** (#100): a list, edited in a table with one row per copy. An option says what the
  values mean: **offsets from the source** (datum offsets, the default) or **gaps between
  neighbors**. In array mode the count follows the list: the Count field is read-only and
  shows the number of rows. The list has at least one row. (Proposal) The first row is the
  source: its value is fixed at 0 and can't be edited.
- (Proposal) Switching from pitch to array, or switching what an axis measures, keeps the
  copies where they are and changes the values. A gap can't be below 0, so a copy that overlaps
  the one before it moves to its edge. Switching from array to pitch takes the second row as the
  pitch and keeps the count.
- (Proposal) No spacing is negative. A center-to-center pitch and every offset after the first
  row are greater than 0, so no copy lands on the source. A gap may be 0, which puts copies
  edge to edge. The fields refuse other values, and a file holding them is refused on open
  (see [Data model](#data-model)), so the app and the file agree.

**Acceptance**:

1. **Given** a 10 mm wide rect, **When** X is pitch 15 mm center to center with Count 3,
   **Then** the copies' centers are at +0, +15 and +30 mm; switched to gap, at +0, +25 and
   +50 mm.
2. **Given** X in array mode with offsets 0, 12, 40, **Then** Count X shows 3 and is read-only,
   and the copies' centers are at +0, +12 and +40 mm. With gaps between neighbors, the same
   values leave 12 mm and then 40 mm between neighboring copies (the first row is the source
   and has no gap).
3. **Given** X in pitch mode and Y in array mode, **Then** both apply at once, giving a grid.
4. **Given** X in array mode, **When** the person tries to edit the first row, or enter a
   negative value or a 0 offset after the first row (proposal), **Then** the first row can't be
   edited, and the entry becomes the smallest value the row takes: 0 for a gap, 0.1 mm for an
   offset, as in the pitch field.

### Warnings

Instances may hang outside their bin, and (proposal: Mike's answer says "maybe") overlap each
other. Neither is refused: the pattern is marked with a warning in the sidebar and the
properties, saying which. A pattern in no bin is marked the same way, as none of it is cut, and
Preview counts the copies that are wholly outside their bin.

There is no minimum or maximum count beyond "at least 1". (Proposal) The count fields cap how
many instances one outermost pattern holds, nested levels multiplied, only to keep the app
responsive; the cap is measured once the engine work exists, and is never above the file
limits in [Nesting](#nesting).

**Acceptance**:

1. **Given** a pattern whose last instance reaches past the bin's wall, **Then** the pattern
   shows a warning in the sidebar and the properties saying an instance is outside the bin, and
   the pattern is kept.
2. **Given** a pattern whose spacing is smaller than its source (proposal), **Then** the
   pattern shows a warning saying instances overlap, and the pattern is kept.
3. **Given** the dialog (proposal), **When** the person enters counts above the cap, **Then**
   Create is unavailable and a hint gives the most the pattern can hold.

### Nesting

Patterns nest (#97,
[comment 7687977102](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7687977102)).
A pattern's source can be another pattern, and patterning an item that is already a pattern's
source patterns that pattern. Nothing is refused for nesting: a bin holding a pocket pattern
can be patterned, a pocket in a patterned bin can be patterned, and a pocket pattern can be
dropped into a patterned bin's source.

```
Bin
└─ Pattern "Row × 3"          ← outer: repeats the inner pattern along Y
   └─ Pattern "Socket × 4"    ← inner: repeats Socket along X; outer's source
      ├─ Socket               ← root source, editable
      └─ ...
```

- **Expansion.** `expandPattern` expands recursively: the instances of a pattern whose source
  is a pattern are the inner pattern's instances, repeated as a set at each of the outer
  pattern's places. Offsets add up; patterns only translate, so no level turns the one inside
  it. For a gap measure the inner pattern's extent is the bounding box of all its instances.
- **Limits (proposal).** The limits bound what is drawn and baked:
  - a source chain is at most 4 patterns deep;
  - one outermost pattern holds at most 10,000 instances, counts multiplied across levels;
  - a layout holds at most 50,000 pocket instances in all.

  The layout's count is one function, `layoutInstanceCount(snapshot)`, which both the edit
  check and the validator call:
  - only outermost pocket patterns count, as their full expansion, copy 0 included once: a
    4 × 1 pattern inside a 1 × 3 pattern gives 12. A pattern's source is not counted again on
    its own, and an inner pattern is not counted apart from the outer one;
  - every pocket in no pattern counts once, in a bin or loose on the canvas;
  - a bin in a bin pattern counts its pockets (as above) times the bin pattern's copies, and
    nested bin patterns multiply; a bin in no bin pattern counts its pockets once;
  - an array axis counts `values.length`, not `count`, so a later repair that sets `count`
    from the list cannot change the total.

  Every edit that would raise the layout's total past the cap is refused with a hint giving
  the limit, so a file the app saves is never over it: drawing a pocket, a drop or a move into
  a bin (including reassignment after a resize), paste, duplicate, a group drop (016), making
  a pattern, and editing a pattern's counts or array. The depth and per-pattern limits are
  refused the same way when Pattern or a count field would pass them.

- **A file over the limits is refused on open (proposal)**, with the `over-limits` reason: the
  notice says the patterns hold more than the app allows, not that the file is damaged. The app refuses every edit that would pass them, so it never writes such
  a file, and dropping levels on repair would lose the person's copies without saying so. The
  validator walks each `sourceId` chain (stopping at an id it has already seen, which repair
  handles as a cycle) for the depth and per-pattern limits, and calls `layoutInstanceCount`
  for the layout's.
- **CSG and export.** The converter never sees a pattern. Before `buildBinParams`
  (`lib/bin-params.ts`) turns a bin's shapes into `PocketSpec[]`, the bake loop
  (`hooks/useBinBaker.ts`) adds the instances of the bin's pocket patterns, fully expanded to
  plain `LayoutShape`s. The source is copy 0 and is already among the bin's shapes, so only the
  other instances are added. `geometry.worker.ts` and `bin-csg-builder.ts` are unchanged.
  An instance is cut wherever its box overlaps the bin, even with its center outside the bin,
  so Preview matches the copies drawn on the canvas (a copy is its source moved, never moved
  to another bin, decision 8 and 11); the bin solid clips it at the wall. An instance wholly
  outside the bin is left out.
- **Bin copies in preview and export (proposal).** Copies of a bin have the same geometry, so
  each source bin is baked once, under its own id as today, and placed once per copy. The bake
  loop's `liveBinIds` cleanup in `useBinBaker` keeps the source bin's id while it has copies,
  and drops it with the bin.
  - **One widened bin list.** `hooks/useExport.ts` builds its bin list from
    `getAllGroups().filter(isBinGroup)`. That list is widened with one entry per bin copy.
    - A copy's `id` is the outermost bin pattern's id plus its full index tuple, counted from
      0 at every level (for example `pattern-id:2` or `pattern-id:1,0`). It is never stored.
      The all-zero tuple is the source bin itself, which keeps its real id.
    - Every entry carries a `bakeId`: the source bin's id (for the source bin, its own id).
      Every bake lookup uses `bakeId`, never `id`.
    - Its placement is the source bin's position plus the copy's offset.
  - **What reads the list.** Each of these takes the widened list, so copies appear and are
    exported wherever bins are:
    - Preview: `ReviewScene` (`components/review/ReviewCanvas.tsx`) builds its placements,
      `onPick` and `sceneBounds` from the list, one mesh per entry, each reusing its
      `bakeId`'s bake result. Today it places one mesh per `bakeResults` entry through
      `engine.getGroup(binId)`, so copies would never appear.
    - Bake lookups by `bakeId`: `canExport` (`bakeStatus.get` in `useExport`), the
      `PreviewSidebar` status badge (`Sidebar.tsx`), `anyError` (`Sidebar.tsx` and
      `ExportMenu.tsx`), the bake warnings (`Sidebar.tsx`), and the meshes map in
      `useExport`'s `build()` that `combineBakedMeshes` (`lib/export-baked.ts`) joins.
    - The export checkboxes: `useExportChoiceReset` and `setAllChecked` build their lists from
      the widened list, so **Export this bin** checks only that entry and leaves its copies
      unchecked.
    - **File per bin** naming: copies are named in the order `expandPattern` returns them, as
      in User Story 4, and `placementsFromGroups` places each entry for 3MF and STL.
- **Selection.** A click on any instance selects the outermost pattern. (Proposal) Each
  double-click steps in one level: the first selects the pattern one level in, the next the
  one inside that, and the last the root source.
- **Selection across chains (proposal).** A pocket pattern can sit in a bin that is itself the
  source of a bin pattern, so a pocket on the canvas can belong to two chains. The bin pattern
  wins: a click on a pocket, in any bin copy or in the source bin, selects the bin pattern.
  Each double-click then steps one level: bin pattern → bin (the source bin, whichever copy was
  clicked) → pocket pattern → pocket (its root source). A pocket that is in no pocket pattern
  stops at the bin's pocket. Double-clicking a derived copy selects the
  real item at that level, so an edit there changes every copy. Escape steps out one level;
  clicking outside the outermost pattern ends it. In a group (016), entering the group comes
  first, then one double-click per pattern level.
- **Unlock (proposal).** Unlock is available on an outermost pattern only. Unlocking it turns
  each of its copies into a plain copy of its source: the inner pattern keeps its id and stays
  at the first place, and each other place gets a new pattern with the inner one's settings and
  a new copy of its source chain, new ids throughout, named as in User Story 4 ("Row 2",
  "Row 3", ...; the new sources "Socket 2", "Socket 3", ...). Each new pattern is independent:
  editing one changes only its own copies. On an inner pattern, Unlock is unavailable with a
  hint: "Unlock the outer pattern first."
- **Groups.** The outermost pattern is the group member. Patterning a pattern that is a group
  member moves its `itemGroupId` to the new pattern, in the same undo step, as for any source.

**Acceptance**:

1. **Given** a rect patterned 4 × 1, **When** the person clicks one rect and patterns the
   selection 1 × 3, **Then** twelve rects appear, the sidebar shows the new pattern holding the
   first, and one undo removes only the new pattern.
2. **Given** that nested pattern, **When** the person clicks any rect, **Then** the outer
   pattern is selected; one double-click selects the inner pattern, a second the source rect.
3. **Given** that nested pattern, **When** the person makes the source rect wider, **Then** all
   twelve change, and Preview and the 3MF and STL exports cut twelve pockets.
4. **Given** a bin holding a pocket pattern, **When** the person patterns the bin 3 × 1,
   **Then** each of the three bins shows the pocket pattern, and Preview lists three bins.
   (Proposal) A click on a pocket in any of the three bins selects the bin pattern; three
   double-clicks then select the source bin, the pocket pattern and the source pocket.
5. **Given** the nested pattern from 1 (proposal), **When** the person unlocks the outer
   pattern, **Then** the sidebar shows three patterns of four rects, and widening the second
   one's source changes only its four.
6. **Given** a pattern whose next level would pass the limits (proposal), **When** the person
   chooses Pattern or raises a count, **Then** the change is refused with a hint giving the
   limit.

## Decisions (from #97)

| #   | Question                | Decision                                                                                                                                          |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Persistence             | A pattern node in the layout snapshot: schema version bump, a migration step, validator and `repairLayout` support.                               |
| 2   | Source                  | An existing item in the project; the pattern points to it.                                                                                        |
| 3   | Instances               | Locked members of the pattern, shown under it in the tree. The source is the editable one. Unlock flattens.                                       |
| 4   | Engine                  | Left to the implementation, behind good interfaces. Proposal below.                                                                               |
| 5   | Selection               | Clicking any member of a locked pattern selects the whole pattern.                                                                                |
| 6   | Bins                    | The pattern moves with its bin, like any child of a bin: one more level in the tree.                                                              |
| 7   | Undo                    | Adding a pattern is one step; one undo removes it whole. Confirmed in comment 7687977102.                                                         |
| 8   | 3D and export           | Every instance is baked as a pocket.                                                                                                              |
| 9   | What can be patterned   | rect, circle, polygon, svgPath, meshImport, bins with their pockets, and patterns.                                                                |
| 10  | Directions and controls | X and Y with a count in each for now. Anticipate arbitrary axes and per-instance parameters (table view, CSV import and reload).                  |
| 11  | Limits                  | None within reason. Hanging off the bin is a warning; overlap "maybe" one too.                                                                    |
| 12  | Spacing settings        | One per axis with a mode, pitch or array; axes may differ.                                                                                        |
| 13  | Pitch                   | Center to center by default; switchable to gap. In mm, +X right, +Y up.                                                                           |
| 14  | Array                   | Offsets from the source by default; switchable to gaps between neighbors. A table, one row per copy; the count follows the list and is read-only. |
| 15  | Nesting                 | Allowed (comment 7687977102). The pattern consumes its source; patterning a patterned item patterns its pattern. One source per pattern.          |
| —   | Groups (#94)            | A pattern made from a group member joins the group; groups never mix bins and pockets (#94 comments 7687977794, 7688098479).                      |
| —   | Schema version          | Groups (#94) also change the format. Whichever of the two lands second takes the next version after the first.                                    |

## Proposal

### Data model

A new list in the snapshot, `patterns`, in both places it is typed: `LayoutSnapshotData`
(`src/shared/types/project.ts`, the file format) and the renderer's `LayoutSnapshot`
(`src/renderer/src/layout-engine/types.ts`).

```ts
interface LayoutPattern {
  id: string
  name?: string
  /** The item repeated: a shape id, a bin (group) id, or another pattern's id. */
  sourceId: string
  /** The bin the pattern sits in, or null for a pattern of bins / on the canvas. */
  groupId: string | null
  /** The item group (#94) the pattern belongs to; null or absent when it is in none.
   *  Same type and meaning as on shapes and bins (spec 016). */
  itemGroupId?: string | null
  /** One entry per direction. Today [x] or [x, y]; later any axis. */
  axes: PatternAxis[]
}

interface PatternAxis {
  /** Unit direction in the person's frame: {1,0} is X, {0,1} is Y. */
  direction: { x: number; y: number }
  count: number
  spacing: PatternSpacing
}

/** In mm for a pattern of pockets; in whole grid units for a pattern of bins. */
type PatternSpacing =
  | { mode: 'pitch'; value: number; measure: 'center' | 'gap' }
  | { mode: 'array'; values: number[]; measure: 'offset' | 'gap' }
```

- In array mode `count` is `values.length` (where a file has them differ, `repairLayout` sets
  `count` from the list). `values[0]` is the source row and is always 0; `repairLayout` resets
  it to 0 whatever a file says, negative included.
- Gap measures use the source's extent along the axis (its bounding box in the person's
  frame; for a pattern source, the box of all its instances), so a gap of 0 puts copies edge
  to edge.
- A pattern of bins (root source a bin) stores its spacing as whole grid units (integers),
  multiplied by `gridfinity.baseUnit` when it is expanded (`gridSpacing` is kept equal to it).
  The base unit can change only while the project has no bins, so no bin pattern exists when it
  does; if that rule is ever lifted, copies stay on the grid at the new size because they are
  stored in units. The fields take whole numbers only, and `repairLayout` rounds a value that
  isn't one to the nearest whole unit, and up to 1 where the value must be above 0 (a center
  pitch, an offset after the first row).

```ts
// expandPattern places copy i on each axis at:
//   pitch/center: i × value        pitch/gap: i × (extent + value)
//   array/offset: values[i]        array/gap: Σ_{k=1..i} (extent + values[k])
// A pattern source is expanded first; each of its instances is placed at each offset.
```

- Instances are **not stored**. They are worked out from the source and the axes whenever the
  layout changes (`expandPattern(pattern, layout, options) → instances`, recursive for a
  pattern source; `options` give the base unit and a shape's extent for gaps), so a file cannot
  hold instances that disagree with their pattern, and editing the source needs no fan-out.
- `axes` with a direction vector, rather than fixed X/Y fields, lets arbitrary axes come later
  without another schema change.
- Per-instance parameters (decision 10) have no field yet. One is added, with its own
  migration, once the table view and CSV import are designed.
- <a id="groups-94"></a>**Groups (#94).** Decided on #94
  ([comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794),
  [comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479)):
  a pattern made from a group member joins the group, and groups never mix bins and pockets.
  The pattern, not its source, is the group member: `itemGroupId` sits on the outermost
  pattern, and its source's is cleared (an inner pattern's too), so moving the group moves the
  source once rather than twice. A pocket pattern counts as a pocket member, a bin pattern as
  a bin member, and the 016 rules apply to it as to any member. A group member can be
  patterned only while its group is entered; making the pattern moves the member's
  `itemGroupId` to the pattern and clears it on the source, in the same undo step, so the
  group's member count doesn't change.
- **One pattern per source.** No two patterns share a `sourceId`.
- Schema: raise `CURRENT_SCHEMA_VERSION` to 0.7.0 (0.6.0 is hollow bins, #632) and add a
  `MIGRATIONS` step from 0.6.0 that adds `patterns: []`. The validator checks types only, as it does today, plus the nesting limits:
  - pattern ids join the one set of ids shared by bins, shapes and item groups, and none is
    used twice;
  - `sourceId` is a string; `groupId` is a string or null; `itemGroupId` is a string or null,
    or absent;
  - counts are whole numbers ≥ 1;
  - spacing values are numbers and an array has at least one value. Leaving out `values[0]`,
    which repair resets: no value is negative, a center pitch is greater than 0, and no offset
    after the first row is 0. A file that breaks one of these is refused, as for any other
    invalid field, since the app never writes one;
  - (proposal) no `sourceId` chain is more than 4 patterns deep, no outermost pattern holds
    more than 10,000 instances and the layout holds no more than 50,000 pocket instances,
    counted by `layoutInstanceCount` (see [Nesting](#nesting)); a file over any is refused.
- References are put back in step on open, not refused. `repairLayout`, before the group
  repair in spec 016, in this order:
  1. drops every pattern after the first that names the same `sourceId`;
  2. drops a pattern whose source chain loops back to itself (a cycle), and a pattern whose
     chain ends at an id that names no shape or bin, including one that names a pattern
     dropped in step 1 or this step;
  3. moves a pattern to its source's bin if they disagree, innermost pattern first, so every
     level ends with its root source's `groupId` (null for a pattern of bins). It runs once the
     chains are known to end at a shape or bin, and before anything reads `groupId`;
  4. sets an array axis's `count` from its list and `values[0]` to 0;
  5. rounds a bin pattern's spacing to whole units, at least 1 where the value must be above 0.

  Each step only removes patterns or sets fields from ones that earlier steps have settled, so
  a second pass changes nothing. The group a source is in moves to its outermost pattern in the
  group repair (spec 016).

- The source stays where it is today: a pocket stays in its bin's `childIds` with its own
  `groupId`, a bin stays in `groups`, an inner pattern stays in `patterns`. The tree levels
  "Bin → Pattern → ... → Source" are drawn from `pattern.sourceId`; nothing else in the file
  changes. `groupId` on the pattern matches its root source's and uses the same name shapes
  use.
- `docs/PROJECT_SCHEMA.md` gains a Patterns section, and its "What is checked" summary is
  updated: `patterns` is a list, ids are unique across bins, shapes, patterns and item groups,
  the pattern checks and nesting limits above, and what is put back in step on open.

### Engine

Expansion is a pure module (`src/shared/patterns.ts`, in `shared` so the validator can count
copies too) the engine and the bake loop both use, so the 2D view and the baked pockets come
from the same instances. The `LayoutEngine`
interface gains pattern methods (`addPattern`, `updatePattern`, `removePattern`,
`unlockPattern`, `getPatterns`) and selects patterns by id like bins. The Konva adapter draws
instances as non-interactive copies of the source; a hit on one selects the outermost pattern,
and each double-click steps in one level toward the root source. Nothing Konva-specific is
saved.

Moving the pattern moves its root source; instances follow because they are derived. The
pattern's center is the center of the bounding box of all its instances, the source and
nested instances included. Dropping a pattern moves the whole pattern into the bin under that
center (the rule in `containment.ts`, applied to the pattern as a unit, the same rule a group
of pockets uses, #94). Dropped with its center on no bin, the pattern leaves its bin and its
root source becomes a loose pocket on the canvas, as a single pocket does today
(`reassignByCentroid`); the pattern keeps its instances with it, and every level's `groupId`
follows. When no copy is over the bin under that center, the bin the source's center is in is
used instead, so a pattern is never in a bin it doesn't cut (`binForCopies`). The source moved
on its own stays in its bin while its own center or the pattern's is in it. Otherwise it goes to
the solid bin its own center is in, or else to the one the pattern's center is in. A
finished change to a pattern, or to its source's size, keeps the bin while a copy is over it.
Otherwise the pattern goes, in the same undo step, to a solid bin with room that a copy is
over: the one the middle of the copies is in, or else the one the most copies are over, the
leftmost and then the topmost of equals (`binsUnderCopies`). When there is none it stays, with
the usual warning. Only moving it, or removing the pattern, can leave the source in no bin.
**Move to bin** puts the pattern in the bin that is named, with the center of all its instances in
the middle. When they don't fit inside the walls, it goes only as near to that as keeps the root
source inside them, or centers a source that is itself too large. With instances on both sides of
the source, or of the sources that go together, along either axis, that can push the source to a wall and the instances near it out:
on an axis where they don't all fit, the source is centered instead when that leaves more instances
wholly inside the walls, or as many and more that are cut at all. Items selected together keep
their arrangement when their root sources fit in the bin together, and go by the center of all
their instances. A pattern in an item group goes by the center of the whole group (spec 016),
and a group counts with all its instances.
**Take out of bin** moves every instance clear of all bins.
Instances hanging over the edge get the usual warning. A center that lands on a copy
in a pattern of bins is refused (User Story 3).

### Undo

Every pattern change goes through the snapshot undo stack as one step, named by
`describe-change.ts`: "Add pattern" (the whole create dialog, nested patterns included),
"Change pattern" (each change in the properties panel), "Unlock pattern". Dragging a count or
spacing field commits once on release.

## Delivery

Each step that adds or changes a user flow extends the e2e smoke suite (`e2e/`) and
`docs/HELP.md` in the same step.

1. Data model, schema migration, validator with the nesting limits, `repairLayout` with cycle
   repair, recursive `expandPattern`, with tests (one per repair rule, and an idempotence
   test); `docs/PROJECT_SCHEMA.md`. No user flow.
2. Engine methods and Konva drawing, selection of the outermost pattern, double-click stepping
   one level in, sidebar tree levels. Contract tests; the e2e flow comes with step 3, which is
   the first way to make a pattern.
3. Pattern command and create dialog (count, pitch spacing with center or gap), properties
   panel, undo naming, warnings, nesting and its limits. e2e: pattern a pocket, click an
   instance to select the pattern, edit the source, undo removes the pattern; pattern that
   pattern, click selects the outer one, double-click steps to the inner one and the source,
   undo removes only the outer one.
4. CSG and export of instances, nested ones included. e2e: preview, export 3MF and STL, save
   and reopen, for a plain and a nested pattern.
5. Patterns of bins. e2e: pattern a bin, preview lists each copy; pattern a bin holding a
   pocket pattern, each copy shows it.
6. Unlock (#101), nested unlock included; array spacing in a table (#100); delete, cut, copy,
   paste and duplicate of patterns. e2e: unlock and edit one item; unlock an outer pattern and
   edit one of the resulting patterns; an array axis; copy and paste a bin with a pattern.
7. Later: arbitrary axes, per-instance table, CSV import and reload.

## Open questions

### Asked on #97

Posted in comment 7685824498. Both are answered in
[comment 7687977102](https://github.com/unstable-studios/gridfinity-studio/issues/97#issuecomment-7687977102).

1. **Create flow.** Answered: creating a pattern is one undo step, and undo removes the whole
   pattern. (Proposal) Later panel edits stay their own steps.
2. **One source, no nesting.** Answered: one source per pattern holds, and nesting is allowed.
   The pattern consumes its source, so patterning a patterned item patterns its pattern. See
   [Nesting](#nesting).

### Asked on #94

1. **Does a pattern made from a group member join the group?** Answered: yes, and groups never
   mix bins and pockets
   ([comment 7687977794](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7687977794),
   [comment 7688098479](https://github.com/unstable-studios/gridfinity-studio/issues/94#issuecomment-7688098479)).

### Claude's defaults (proposal)

Used unless Mike objects.

1. **Reaching the source** (proposal): its sidebar tree row, or double-click on the canvas, as
   for groups, one double-click per nested level; Escape steps out one level.
2. **Zero and negative spacing** (proposal): no negative values; center pitch and offsets after
   the first row greater than 0; a gap of 0 allowed. The fields refuse the rest and so does the
   validator; a wrong `values[0]` is reset to 0 on open.
3. **Overlap warning** (proposal): Mike's answer is "maybe". Warn when instances overlap.
4. **Count cap** (proposal): a cap on instances per outermost pattern, set once the engine's
   cost is measured and never above the file limit; Create is unavailable above it.
5. **Bin patterns** (proposal): spacing defaults to the bin's size and is stored in whole grid
   units; overlapping copies are warned, not refused; drops onto a copy are refused; each copy
   is its own bin in Preview and its own file with File per bin.
6. **Unlocked names** (proposal): the source keeps its id and name; the others are "<name> 2",
   "<name> 3", ... with new ids. The undo step is "Unlock pattern".
7. **Delete, copy, paste and duplicate** (proposal): Delete on a pattern removes it and its
   source; copies get new ids with `sourceId` remapped; see
   [Delete, copy, paste and duplicate](#delete-copy-paste-and-duplicate-proposal).
8. **Source as the first array row** (proposal): fixed at 0, not editable.
9. **Per-instance parameters** (proposal): out of scope for v1, with no field in the file.
   Design the field with the table view and CSV import (decision 10), not keyed by "i,j"
   strings.
10. **Nesting limits** (proposal): at most 4 patterns deep, 10,000 instances per outermost
    pattern and 50,000 pocket instances per layout (`layoutInstanceCount`). Every edit that would
    pass one is refused with a hint, and a file over any is refused on open, not repaired.
11. **Nested unlock** (proposal): only an outermost pattern unlocks; each of its copies becomes
    an independent copy of the inner pattern with new ids.
12. **Bin copies in preview and export** (proposal): each source bin is baked once and placed
    once per copy. A copy's id is the outermost bin pattern's id plus its index tuple from 0,
    never stored, with the all-zero tuple the source bin's own id; every bake lookup uses the
    entry's `bakeId`, the source bin's id.
