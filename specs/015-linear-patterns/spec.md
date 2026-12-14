# Feature Specification: Linear patterns

**Feature Branch**: `015-linear-patterns` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-01
**Status**: Agreed on #97; the create flow, data model and engine are proposals
**Input**: #97 "Linear pattern generator", and the answers on it (comment 7322530437). Spacing
options are #98 (constant pitch) and #100 (explicit array); breaking a pattern is #101.

Questions 1–11 are answered on #97 in comment 7322530437, and spacing (12–14, which also settle
#98 and #100) in comment 7419198456. Two more were asked in comment 7685824498 and are still
open. Anything not settled on #97 is marked "(proposal)" or sits under [Proposal](#proposal),
and is listed in [Open questions](#open-questions) with its proposed default.

## What a pattern is

A pattern repeats one item, its **source**, along X, along Y, or both. The source is an item
the person already made: a pocket shape (rect, circle, polygon, svgPath, meshImport) or a bin
with all its pockets. The person makes the item first, then patterns it.

In the layout tree the pattern is an extra level above the items it repeats:

```
Bin
└─ Pattern "Socket × 6"
   ├─ Socket          ← the source, editable
   ├─ Socket 2        ← locked instance
   └─ ...
```

- **The source stays editable.** Changing its size, shape, depth or name changes every
  instance. (Proposal) The person reaches it from its row in the sidebar tree, or by
  double-clicking any member of the pattern on the canvas, which selects the source, as
  double-click enters a group (`specs/016-item-groups/spec.md`). Clicking outside the pattern,
  or Escape, goes back to selecting the pattern as a whole.
- **Instances are locked.** They belong to the pattern, are drawn and baked like any pocket,
  and cannot be edited on their own.
- **The pattern's own settings stay editable**: direction, count in each direction, spacing.
- **Unlocking flattens it.** The instances become ordinary, unrelated items in the pattern's
  place, and the pattern is gone (#101).
- **(Proposal) One pattern per source.** An item can be the source of at most one pattern.
- **(Proposal) No nesting in v1.** A pattern never contains another pattern. See
  [Nesting](#nesting).

A pattern inside a bin moves with that bin like any pocket. A pattern of bins sits on the
canvas like a bin.

## User Scenarios & Testing

### User Story 1 - Pattern a pocket (P1)

(Proposal) The person selects one pocket and chooses **Pattern** (toolbar, Edit menu, context
menu). A dialog opens with the pattern's settings (Mike's answers call this "the dialog"):

- **Count X** and **Count Y**: whole numbers, at least 1.
- **Spacing X** and **Spacing Y**: in mm, along +X (right) and +Y (up) in the frame shown to the
  person (`position-frame.ts`). Each axis has its own mode and measure option; see
  [Spacing](#spacing).

The canvas shows the pattern while the dialog is open. **Create** adds it as one undo step,
"Add pattern", and selects it; **Cancel** leaves the layout and the undo history as they were.
Afterwards the same settings are in the pattern's properties panel, and each change made there
is its own undo step. Pattern is unavailable when the selection is not exactly one pocket or
one bin, or when the item is already a pattern's source.

A member of a group (#94) can be patterned only while its group is entered. The pattern takes
the member's place in the group, in the same undo step (see [Groups](#groups-94)).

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
5. **Given** that pattern, **When** the person changes Count X to 5 in the properties panel and
   undoes once, **Then** the pattern is back to four rects.
6. **Given** a group of two pockets, **When** the person enters the group, patterns one member
   and undoes once, **Then** the group holds the pattern in that member's place, and the undo
   brings back the group with the plain member.

### User Story 2 - Patterns in the 3D preview and exports (P1)

Every instance is a pocket: the 3D preview and 3MF/STL exports cut all of them, exactly as if
the person had drawn each one.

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
pockets. (Proposal) Spacing defaults to the bin's size, so the copies sit side by side on the
grid. Editing the source bin (size, height, pockets) changes every copy.

Bins differ from pockets: today they snap to the bin grid and a bin that would overlap another
is refused (`collision.ts`). (Proposal, to confirm before this story is built)

- Bin pattern spacing is in whole grid units, and is stored that way (see
  [Data model](#data-model)).
- Copies that would overlap another bin are shown with the overlap warning rather than
  refused.
- Copies are derived, so nothing can be dropped onto one: a pocket dropped on a copy, or a bin
  dragged onto a copy, is refused and goes back where it was. The source bin takes drops as
  any bin does.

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
that group, as the 016 spec says.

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
  and so the pattern. Each is one undo step.
- Copying, cutting or duplicating a selected pattern copies its source and the pattern. The
  paste or duplicate is a new pattern with a new id, and its `sourceId` names the new copy of
  the source. A pocket pattern pasted into a bin joins that bin, as copied pockets do today.
- Copying a bin copies the pocket patterns inside it the same way: new ids, `sourceId`
  remapped to the copied pockets.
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
- (Proposal) No spacing is negative. A center-to-center pitch and every offset after the first
  row are greater than 0, so no copy lands on the source. A gap may be 0, which puts copies
  edge to edge. The fields refuse other values, and a file holding them is refused on open
  (see [Data model](#data-model)), so the app and the file agree.

**Acceptance**:

1. **Given** a 10 mm wide rect, **When** X is pitch 15 mm center to center with Count 3,
   **Then** the copies' centers are at +0, +15 and +30 mm; switched to gap, at +0, +25 and
   +50 mm.
2. **Given** X in array mode with offsets 0, 12, 40, **Then** Count X shows 3 and is read-only,
   and the copies' centers are at +0, +12 and +40 mm. Switched to gaps between neighbors,
   the same rows leave 12 mm and then 40 mm between neighboring copies (the first row is the
   source and has no gap).
3. **Given** X in pitch mode and Y in array mode, **Then** both apply at once, giving a grid.
4. **Given** X in array mode, **When** the person tries to edit the first row, or enter a
   negative value or a 0 offset after the first row (proposal), **Then** the row keeps its
   value and the entry is refused with a hint.

### Warnings

Instances may hang outside their bin, and (proposal: Mike's answer says "maybe") overlap each
other. Neither is refused: the pattern is marked with a warning in the sidebar and the
properties, saying which.

There is no minimum or maximum count beyond "at least 1". (Proposal) The count fields cap how
many instances one pattern holds, only to keep the app responsive; the cap is measured once
the engine work exists.

**Acceptance**:

1. **Given** a pattern whose last instance reaches past the bin's wall, **Then** the pattern
   shows a warning in the sidebar and the properties saying an instance is outside the bin, and
   the pattern is kept.
2. **Given** a pattern whose spacing is smaller than its source (proposal), **Then** the
   pattern shows a warning saying instances overlap, and the pattern is kept.
3. **Given** the dialog (proposal), **When** the person enters counts above the cap, **Then**
   Create is unavailable and a hint gives the most the pattern can hold.

### Nesting

(Proposal) Patterns don't nest in v1. Pattern is refused, with a notice, when:

- the selected bin holds a pattern ("A bin with a pattern in it can't be patterned. Unlock the
  pattern first."), or
- the selected pocket sits in a bin that is a pattern's source ("Pockets in a patterned bin
  can't be patterned. Unlock the bin's pattern first.").

Dropping a pocket pattern into a patterned bin is refused the same way; the pattern goes back
where it was.

## Decisions (from #97)

| #   | Question                | Decision                                                                                                                                          |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Persistence             | A pattern node in the layout snapshot: schema version bump, a migration step, validator and `repairLayout` support.                               |
| 2   | Source                  | An existing item in the project; the pattern points to it.                                                                                        |
| 3   | Instances               | Locked members of the pattern, shown under it in the tree. The source is the editable one. Unlock flattens.                                       |
| 4   | Engine                  | Left to the implementation, behind good interfaces. Proposal below.                                                                               |
| 5   | Selection               | Clicking any member of a locked pattern selects the whole pattern.                                                                                |
| 6   | Bins                    | The pattern moves with its bin, like any child of a bin: one more level in the tree.                                                              |
| 7   | Undo                    | Adding a pattern is one step; one undo removes it whole.                                                                                          |
| 8   | 3D and export           | Every instance is baked as a pocket.                                                                                                              |
| 9   | What can be patterned   | rect, circle, polygon, svgPath, meshImport, and bins with their pockets.                                                                          |
| 10  | Directions and controls | X and Y with a count in each for now. Anticipate arbitrary axes and per-instance parameters (table view, CSV import and reload).                  |
| 11  | Limits                  | None within reason. Hanging off the bin is a warning; overlap "maybe" one too.                                                                    |
| 12  | Spacing settings        | One per axis with a mode, pitch or array; axes may differ.                                                                                        |
| 13  | Pitch                   | Center to center by default; switchable to gap. In mm, +X right, +Y up.                                                                           |
| 14  | Array                   | Offsets from the source by default; switchable to gaps between neighbors. A table, one row per copy; the count follows the list and is read-only. |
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
  /** The item repeated: a shape id or a bin (group) id. */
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
  frame), so a gap of 0 puts copies edge to edge.
- A pattern of bins stores its spacing as whole grid units (integers), multiplied by
  `gridfinity.baseUnit` when it is expanded (`gridSpacing` is kept equal to it). The base unit
  can change only while the project has no bins, so no bin pattern exists when it does; if that
  rule is ever lifted, copies stay on the grid at the new size because they are stored in
  units. The fields take whole numbers only, and `repairLayout` rounds a value that isn't one
  to the nearest whole unit.

```ts
// expandPattern places copy i on each axis at:
//   pitch/center: i × value        pitch/gap: i × (extent + value)
//   array/offset: values[i]        array/gap: Σ_{k=1..i} (extent + values[k])
```

- Instances are **not stored**. They are worked out from the source and the axes whenever the
  layout changes (`expandPattern(pattern, source) → instances`), so a file cannot hold
  instances that disagree with their pattern, and editing the source needs no fan-out.
- `axes` with a direction vector, rather than fixed X/Y fields, lets arbitrary axes come later
  without another schema change.
- Per-instance parameters (decision 10) have no field yet. One is added, with its own
  migration, once the table view and CSV import are designed.
- <a id="groups-94"></a>**Groups (#94).** The pattern, not its source, is the group member:
  `itemGroupId` sits on the pattern, and the source's own is cleared, so moving the group moves
  the source once rather than twice. A pocket pattern counts as a pocket member, a bin pattern
  as a bin member, and the 016 rules apply to it as to any member. A group member can be
  patterned only while its group is entered; making the pattern moves the member's
  `itemGroupId` to the pattern and clears it on the source, in the same undo step, so the
  group's member count doesn't change.
- **One pattern per source.** No two patterns share a `sourceId`.
- Schema: raise `CURRENT_SCHEMA_VERSION` to the next version (0.6.0, or 0.7.0 if groups, #94,
  land first) and add a `MIGRATIONS` step from the version before it that adds
  `patterns: []`. The validator checks types only, as it does today:
  - pattern ids join the one set of ids shared by bins, shapes and item groups, and none is
    used twice;
  - `sourceId` is a string; `groupId` is a string or null; `itemGroupId` is a string or null,
    or absent;
  - counts are whole numbers ≥ 1;
  - spacing values are numbers and an array has at least one value. Leaving out `values[0]`,
    which repair resets: no value is negative, a center pitch is greater than 0, and no offset
    after the first row is 0. A file that breaks one of these is refused, as for any other
    invalid field, since the app never writes one.
- References are put back in step on open, not refused. `repairLayout`, before the group
  repair in spec 016:
  - drops a pattern whose `sourceId` names no shape or bin;
  - drops every pattern after the first that names the same `sourceId`;
  - drops a bin's pattern when a pocket pattern sits in that bin (no nesting);
  - moves a pattern to its source's bin if they disagree;
  - when the pattern has no `itemGroupId` and its source has one, moves it to the pattern;
    then clears the source's `itemGroupId`, so a file that put the source in a group keeps
    the grouping (016 checks the pattern's membership after this);
  - sets an array axis's `count` from its list and `values[0]` to 0;
  - rounds a bin pattern's spacing to whole units.
- The source stays where it is today: a pocket stays in its bin's `childIds` with its own
  `groupId`, a bin stays in `groups`. The tree level "Bin → Pattern → Source" is drawn from
  `pattern.sourceId`; nothing else in the file changes. `groupId` on the pattern matches the
  source's and uses the same name shapes use.
- `docs/PROJECT_SCHEMA.md` gains a Patterns section, and its "What is checked" summary is
  updated: `patterns` is a list, ids are unique across bins, shapes, patterns and item groups,
  the pattern checks above, and what is put back in step on open.

### Engine

Expansion is a pure module (`layout-engine/patterns.ts`) the engine and the CSG converter
both use, so the 2D view and the baked pockets come from the same instances. The
`LayoutEngine` interface gains pattern methods (`addPattern`, `updatePattern`,
`removePattern`, `unlockPattern`, `getPatterns`) and selects patterns by id like bins.
The Konva adapter draws instances as non-interactive copies of the source; a hit on one
selects the pattern, and a double-click selects the source. Nothing Konva-specific is saved.

Moving the pattern moves its source; instances follow because they are derived. The
pattern's center is the center of the bounding box of all its instances, the source
included. Dropping a pattern moves the whole pattern into the bin under that center (the rule
in `containment.ts`, applied to the pattern as a unit, the same rule a group of pockets uses,
#94). Dropped with its center on no bin, the pattern leaves its bin and its source becomes a
loose pocket on the canvas, as a single pocket does today (`reassignByCentroid`); the pattern
keeps its instances with it. Instances hanging over the edge get the usual warning. A center
that lands on a copy in a pattern of bins is refused (User Story 3).

### Undo

Every pattern change goes through the snapshot undo stack as one step, named by
`describe-change.ts`: "Add pattern" (the whole create dialog), "Change pattern" (each change
in the properties panel), "Unlock pattern". Dragging a count or spacing field commits once on
release.

## Delivery

Each step that adds or changes a user flow extends the e2e smoke suite (`e2e/`) and
`docs/HELP.md` in the same step.

1. Data model, schema migration, validator, `repairLayout`, `expandPattern` with tests;
   `docs/PROJECT_SCHEMA.md`. No user flow.
2. Engine methods and Konva drawing, selection of the whole pattern, double-click to the
   source, sidebar tree level. Contract tests; the e2e flow comes with step 3, which is the
   first way to make a pattern.
3. Pattern command and create dialog (count, pitch spacing with center or gap), properties
   panel, undo naming, warnings, nesting refusals. e2e: pattern a pocket, click an instance to
   select the pattern, edit the source, undo removes the pattern.
4. CSG and export of instances. e2e: preview, export 3MF and STL, save and reopen.
5. Patterns of bins. e2e: pattern a bin, preview lists each copy.
6. Unlock (#101); array spacing in a table (#100); delete, cut, copy, paste and duplicate of
   patterns. e2e: unlock and edit one item; an array axis; copy and paste a bin with a pattern.
7. Later: arbitrary axes, per-instance table, CSV import and reload.

## Open questions

### Asked on #97

Posted in comment 7685824498; the defaults below stand until Mike answers.

1. **Create flow.** Is the create dialog committed as one undo step, or are later panel edits
   merged into the add step? Default: a dialog, committed as one "Add pattern" step; later
   panel edits are their own steps.
2. **One source, no nesting.** Can an item be the source of only one pattern, and are nested
   patterns left out of v1? Default: yes to both. `repairLayout` drops later patterns with a
   duplicate `sourceId`; patterning a bin that holds a pattern, or a pocket in a patterned bin,
   is refused with a notice, and `repairLayout` drops the bin's pattern.

### Claude's defaults (proposal)

Used unless Mike objects.

1. **Reaching the source** (proposal): its sidebar tree row, or double-click on the canvas, as
   for groups.
2. **Zero and negative spacing** (proposal): no negative values; center pitch and offsets after
   the first row greater than 0; a gap of 0 allowed. The fields refuse the rest and so does the
   validator; a wrong `values[0]` is reset to 0 on open.
3. **Overlap warning** (proposal): Mike's answer is "maybe". Warn when instances overlap.
4. **Count cap** (proposal): a cap on instances per pattern, set once the engine's cost is
   measured; Create is unavailable above it.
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
