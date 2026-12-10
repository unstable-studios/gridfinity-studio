# Feature Specification: Linear patterns

**Feature Branch**: `015-linear-patterns` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-01
**Status**: Agreed on #97; data model and engine are proposals
**Input**: #97 "Linear pattern generator", and the answers on it (comment 7322530437). Spacing
options are #98 (constant pitch) and #100 (explicit array); breaking a pattern is #101.

Every question is now answered on #97: 1–11 in comment 7322530437, spacing (12–14, which also
settle #98 and #100) in comment 7419198456. The data model and engine below are proposals.

## What a pattern is

A pattern repeats one item, its **source**, along X, along Y, or both. The source is an item
the person already made: a pocket shape (rect, circle, polygon, svgPath, meshImport) or a bin
with all its pockets. The person makes the item first, then patterns it.

In the layout tree the pattern is an extra level above the items it repeats:

```
Bin
└─ Pattern "Socket × 6"
   ├─ Socket          ← the source, editable
   ├─ Socket (copy)   ← locked instance
   └─ ...
```

- **The source stays editable.** Changing its size, shape, depth or name changes every
  instance.
- **Instances are locked.** They belong to the pattern, are drawn and baked like any pocket,
  and cannot be edited on their own.
- **The pattern's own settings stay editable**: direction, count in each direction, spacing.
- **Unlocking flattens it.** The instances become ordinary, unrelated items in the pattern's
  place, and the pattern is gone (#101).

A pattern inside a bin moves with that bin like any pocket. A pattern of bins sits on the
canvas like a bin.

## User Scenarios & Testing

### User Story 1 - Pattern a pocket (P1)

The person selects one pocket and chooses **Pattern** (toolbar, Edit menu, context menu). A
pattern of 1 × 1 appears around it and is selected; the properties show its settings (Mike's answers call
this "the dialog"; it is the pattern's properties panel, with no separate dialog unless that
proves too cramped):

- **Count X** and **Count Y**: whole numbers, at least 1.
- **Spacing X** and **Spacing Y**: in mm, along +X (right) and +Y (up) in the frame shown to the
  person (`position-frame.ts`). Each axis has its own mode and measure option; see
  [Spacing](#spacing).

Each change shows at once on the canvas and is one undo step.

**Acceptance**:

1. **Given** a 10 × 10 mm rect in a bin, **When** the person patterns it with Count X = 4 and
   spacing 15 mm, **Then** four rects appear 15 mm apart, left to right from the source, and
   the sidebar lists one pattern holding them.
2. **Given** that pattern, **When** the person makes the source 12 mm wide, **Then** all four
   become 12 mm wide.
3. **Given** that pattern, **When** the person clicks the third rect, **Then** the whole pattern
   is selected.
4. **Given** that pattern, **When** the person undoes once, **Then** the pattern is gone and the
   single rect is back as it was.

### User Story 2 - Patterns in the 3D preview and exports (P1)

Every instance is a pocket: the 3D preview and 3MF/STL exports cut all of them, exactly as if
the person had drawn each one.

### User Story 3 - Pattern a bin (P2)

The person selects a bin and patterns it. Each instance is a whole copy of the bin and its
pockets. Spacing defaults to the bin's size, so the copies sit side by side on the grid.

Bins differ from pockets: today they snap to the bin grid and a bin that would overlap another
is refused (`collision.ts`). Proposal, to confirm before this story is built: bin pattern
spacing is in whole grid units, and copies that would overlap another bin are shown with the
overlap warning rather than refused (the pattern answer on #97 says overlap is a warning).
Editing the source bin (size, height, pockets) changes every copy.

### User Story 4 - Unlock a pattern (P2, #101)

**Unlock** turns the pattern into separate items at the same places and removes the pattern.
It is one undo step.

### Spacing

Each axis has one spacing setting with a **mode**, chosen per axis: X can use pitch while Y uses
an array. Values are in mm, along +X right and +Y up.

- **Pitch** (#98): one value. An option in the dialog says how it is measured: **center to
  center** (the default) or **gap**, the space between neighbouring items.
- **Array** (#100): a list, edited in a table with one row per copy. An option says what the
  values mean: **offsets from the source** (datum offsets, the default) or **gaps between
  neighbours**. In array mode the count follows the list: the Count field is read-only and
  shows the number of rows.

**Acceptance**:

1. **Given** a 10 mm wide rect, **When** X is pitch 15 mm center to center with Count 3,
   **Then** the copies' centers are at +0, +15 and +30 mm; switched to gap, at +0, +25 and
   +50 mm.
2. **Given** X in array mode with offsets 0, 12, 40, **Then** Count X shows 3 and is read-only,
   and the copies' centers are at +0, +12 and +40 mm. Switched to gaps between neighbours,
   the same rows leave 12 mm and then 40 mm between neighbouring copies (the first row is the
   source and has no gap).
3. **Given** X in pitch mode and Y in array mode, **Then** both apply at once, giving a grid.

### Warnings

Instances may overlap each other or hang outside their bin. Neither is refused: the pattern is
marked with a warning in the sidebar and the properties, saying which.

There is no minimum or maximum count beyond "at least 1". The count field may cap what one
step adds, only to keep the app responsive.

## Decisions (from #97)

| #   | Question                | Decision                                                                                                                                           |
| --- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Persistence             | A pattern node in the layout snapshot: schema version bump, a migration step, validator and `repairLayout` support.                                |
| 2   | Source                  | An existing item in the project; the pattern points to it.                                                                                         |
| 3   | Instances               | Locked members of the pattern, shown under it in the tree. The source is the editable one. Unlock flattens.                                        |
| 4   | Engine                  | Left to the implementation, behind good interfaces. Proposal below.                                                                                |
| 5   | Selection               | Clicking any member of a locked pattern selects the whole pattern.                                                                                 |
| 6   | Bins                    | The pattern moves with its bin, like any child of a bin: one more level in the tree.                                                               |
| 7   | Undo                    | Adding a pattern is one step; one undo removes it whole.                                                                                           |
| 8   | 3D and export           | Every instance is baked as a pocket.                                                                                                               |
| 9   | What can be patterned   | rect, circle, polygon, svgPath, meshImport, and bins with their pockets.                                                                           |
| 10  | Directions and controls | X and Y with a count in each for now. Anticipate arbitrary axes and per-instance parameters (table view, CSV import and reload).                   |
| 11  | Limits                  | None within reason; overlap and hanging off the bin are warnings.                                                                                  |
| 12  | Spacing settings        | One per axis with a mode, pitch or array; axes may differ.                                                                                         |
| 13  | Pitch                   | Center to center by default; switchable to gap. In mm, +X right, +Y up.                                                                            |
| 14  | Array                   | Offsets from the source by default; switchable to gaps between neighbours. A table, one row per copy; the count follows the list and is read-only. |
| —   | Schema version          | Groups (#94) also change the format. Whichever of the two lands second takes the next version after the first.                                     |

## Proposal

### Data model

A new entry in `LayoutSnapshot`:

```ts
interface LayoutPattern {
  id: string
  name?: string
  /** The item repeated: a shape id or a bin (group) id. */
  sourceId: string
  /** The bin the pattern sits in, or null for a pattern of bins / on the canvas. */
  groupId: string | null
  /** One entry per direction. Today [x] or [x, y]; later any axis. */
  axes: PatternAxis[]
  /** Later: per-instance overrides keyed by instance index (table view, CSV). */
  overrides?: Record<string, Record<string, unknown>>
}

interface PatternAxis {
  /** Unit direction in the person's frame: {1,0} is X, {0,1} is Y. */
  direction: { x: number; y: number }
  count: number
  spacing: PatternSpacing
}

type PatternSpacing =
  | { mode: 'pitch'; value: number; measure: 'center' | 'gap' }
  | { mode: 'array'; values: number[]; measure: 'offset' | 'gap' }
```

- In array mode `count` is `values.length` (where a file has them differ, `repairLayout` sets
  `count` from the list). In offset mode the first row is the source
  itself, so its value is 0.
- Gap measures use the source's extent along the axis (its bounding box in the person's
  frame), so a gap of 0 puts copies edge to edge.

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
- `overrides` is reserved for per-instance parameters; nothing writes it yet.
- Schema: raise `CURRENT_SCHEMA_VERSION` to the next version (0.6.0, or 0.7.0 if groups, #94,
  land first) and add a `MIGRATIONS` step from the version before it that adds
  `patterns: []`. The validator checks types only, as it does today: ids are unique,
  `sourceId` is a string, counts are whole numbers ≥ 1, spacing values are numbers. References
  are put back in step on open, not refused: `repairLayout` drops a pattern whose source is
  gone, moves it to its source's bin if they disagree, and sets an array axis's `count` from
  its list.
- The source stays where it is today: a pocket stays in its bin's `childIds` with its own
  `groupId`, a bin stays in `groups`. The tree level "Bin → Pattern → Source" is drawn from
  `pattern.sourceId`; nothing else in the file changes. `groupId` on the pattern matches the
  source's and uses the same name shapes use. `docs/PROJECT_SCHEMA.md` gains a Patterns section.

### Engine

Expansion is a pure module (`layout-engine/patterns.ts`) the engine and the CSG converter
both use, so the 2D view and the baked pockets come from the same instances. The
`LayoutEngine` interface gains pattern methods (`addPattern`, `updatePattern`,
`removePattern`, `unlockPattern`, `getPatterns`) and selects patterns by id like bins.
The Konva adapter draws instances as non-interactive copies of the source; a hit on one
selects the pattern. Nothing Konva-specific is saved.

Moving the pattern moves its source; instances follow because they are derived. Dragging a
pattern over another bin moves the whole pattern into the bin under the pattern's center (the
rule in `containment.ts`, applied to the pattern as a unit, the same rule a group of pockets
uses, #94). Instances hanging over the edge get the usual warning.

### Undo

Every pattern change goes through the snapshot undo stack as one step, named by
`describe-change.ts` ("Add pattern", "Change pattern", "Unlock pattern"). Dragging a count or
spacing field commits once on release.

## Delivery

1. Data model, schema migration, validator, `repairLayout`, `expandPattern` with tests.
2. Engine methods and Konva drawing, selection of the whole pattern, sidebar tree level.
3. Pattern command and properties (count, pitch spacing with center or gap), undo naming, warnings.
4. CSG and export of instances; e2e: pattern a pocket, preview, export.
5. Patterns of bins.
6. Unlock (#101); array spacing in a table (#100).
7. Later: arbitrary axes, per-instance table, CSV import and reload.
