# Feature Specification: Linear patterns

**Feature Branch**: `015-linear-patterns` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-12-01
**Status**: Draft, for agreement on #97
**Input**: #97 "Linear pattern generator", and the answers on it (comment 7322530437). Spacing
options are #98 (constant pitch) and #100 (explicit array); breaking a pattern is #101.

The decisions still open are listed under [Open questions](#open-questions). Everything else
follows the answers on #97 and holds unless one of those changes it.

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
pattern of 1 × 1 appears around it and is selected; the properties show its settings:

- **Count X** and **Count Y**: whole numbers, at least 1.
- **Spacing X** and **Spacing Y**: in mm, along +X (right) and +Y (up) in the frame shown to the
  person (`position-frame.ts`). How spacing is measured is #98 / #100.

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
Editing the source bin (size, height, pockets) changes every copy.

### User Story 4 - Unlock a pattern (P2, #101)

**Unlock** turns the pattern into separate items at the same places and removes the pattern.
It is one undo step.

### Warnings

Instances may overlap each other or hang outside their bin. Neither is refused: the pattern is
marked with a warning in the sidebar and the properties, saying which.

There is no minimum or maximum count beyond "at least 1". The count field may cap what one
step adds, only to keep the app responsive.

## Decisions (from #97)

| # | Question | Decision |
|---|----------|----------|
| 1 | Persistence | A pattern node in the layout snapshot: schema version bump, a migration step, validator and `repairLayout` support. |
| 2 | Source | An existing item in the project; the pattern points to it. |
| 3 | Instances | Locked members of the pattern, shown under it in the tree. The source is the editable one. Unlock flattens. |
| 4 | Engine | Left to the implementation, behind good interfaces. Proposal below. |
| 5 | Selection | Clicking any member of a locked pattern selects the whole pattern. |
| 6 | Bins | The pattern moves with its bin, like any child of a bin: one more level in the tree. |
| 7 | Undo | Adding a pattern is one step; one undo removes it whole. |
| 8 | 3D and export | Every instance is baked as a pocket. |
| 9 | What can be patterned | rect, circle, polygon, svgPath, meshImport, and bins with their pockets. |
| 10 | Directions and controls | X and Y with a count in each for now. Anticipate arbitrary axes and per-instance parameters (table view, CSV import and reload). |
| 11 | Limits | None within reason; overlap and hanging off the bin are warnings. |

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
  spacing: PatternSpacing // #98 / #100
}
```

- Instances are **not stored**. They are worked out from the source and the axes whenever the
  layout changes (`expandPattern(pattern, source) → instances`), so a file cannot hold
  instances that disagree with their pattern, and editing the source needs no fan-out.
- `axes` with a direction vector, rather than fixed X/Y fields, lets arbitrary axes come later
  without another schema change.
- `overrides` is reserved for per-instance parameters; nothing writes it yet.
- Schema: raise `CURRENT_SCHEMA_VERSION` to 0.6.0 and add a `MIGRATIONS['0.5.0']` step that
  adds `patterns: []`. The validator checks ids are unique, `sourceId` names an item, counts
  are whole numbers ≥ 1. `repairLayout` drops a pattern whose source is gone and moves it to
  its source's bin if they disagree. `docs/PROJECT_SCHEMA.md` gains a Patterns section.

### Engine

Expansion is a pure module (`layout-engine/patterns.ts`) the engine and the CSG converter
both use, so the 2D view and the baked pockets come from the same instances. The
`LayoutEngine` interface gains pattern methods (`addPattern`, `updatePattern`,
`removePattern`, `unlockPattern`, `getPatterns`) and selects patterns by id like groups.
The Konva adapter draws instances as non-interactive copies of the source; a hit on one
selects the pattern. Nothing Konva-specific is saved.

Moving the pattern moves its source; instances follow because they are derived. Dragging a
pattern out of its bin reassigns the pattern (centroid of the source, the rule in
`containment.ts`).

### Undo

Every pattern change goes through the snapshot undo stack as one step, named by
`describe-change.ts` ("Add pattern", "Change pattern", "Unlock pattern"). Dragging a count or
spacing field commits once on release.

## Open questions

These belong to #98 and #100 and must be settled before spacing is built:

1. One spacing setting shared by both modes, or independent options?
2. Pitch: center-to-center, or the gap between items?
3. Explicit array: gaps between neighbours or offsets from the source? Edited how? What
   happens when the list's length and the count disagree?

## Delivery

1. Data model, schema 0.6.0 migration, validator, `repairLayout`, `expandPattern` with tests.
2. Engine methods and Konva drawing, selection of the whole pattern, sidebar tree level.
3. Pattern command and properties (count, constant spacing), undo naming, warnings.
4. CSG and export of instances; e2e: pattern a pocket, preview, export.
5. Patterns of bins.
6. Unlock (#101); explicit spacing (#100).
7. Later: arbitrary axes, per-instance table, CSV import and reload.
