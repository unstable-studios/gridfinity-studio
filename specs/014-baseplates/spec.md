# Feature Specification: Baseplates

**Feature Branch**: `014-baseplates` (built in several PRs, see [Delivery](#delivery))
**Created**: 2026-11-28
**Status**: Agreed on 2026-12-22. Steps 1 to 4 of [Delivery](#delivery) are built; the rest is not.
**Input**: #601 "Generate baseplates", and the direction on it: modular and extensible, magnets
and screw holes to start; baseplates handled like artboards in Illustrator, in their own mode;
moving, copying or deleting a baseplate optionally takes its contents, set per project; drawer
bounds shown on the canvas (in baseplate mode only at first, at all times since #895), with
alignment of the baseplates inside them; export like bins; cut by print bed size.

The five questions this spec started with are answered under [Decisions](#decisions).

Since #913 the window says "space" for what this spec calls the drawer: what the project has to
fit in may be a drawer, a shelf or a box. The code and the project file keep `drawer`, and so does
this spec for the thing itself. What a person reads in the window is given here as the window
has it: the row "Size" under Space, "No size set" with Set size, Space properties, Fill space,
Pad to space, "In the space" and Mounting screw holes.

2027-01-01: phase 1 of `docs/design/app-structure.md` is built, and it replaced parts of the window
that steps 1 and 4 of [Delivery](#delivery) built. The left panel is one outline of the whole project and
no longer swaps with the Baseplate tool (#895). The drawer's and a baseplate's controls are in the
properties (#894). A baseplate is added by a width and a depth, and the grid of squares for picking
a size is gone from Add and from a baseplate's properties (#896). A number there changes by a drag
on it, never by the mouse wheel (#915). The tools are a rail beside the left panel that follows the
selection, not a toolbar (#897). The stories below are corrected for that; Delivery keeps what
each step built at the time.

## What a baseplate is

A baseplate is the grid the bins stand on: a plate of whole Gridfinity cells, each with the
socket a bin's foot drops into. In the app it is a rectangle of `widthUnits × depthUnits` cells
on the canvas, under the bins, with:

- **Features**: what is cut into or added to the plate. Magnet holes and screw holes to start,
  each with its own settings. More can be added later, each as one module (see
  [Modularity](#modularity)).
- **Padding**: solid frame added outside the cells on each side (left, right, front, back), in
  mm, so the plate fills a drawer that is not a whole number of cells.
- **Cuts**: where the plate is split into pieces that fit the print bed, if it is split.

A project has any number of baseplates, like a document has any number of artboards. Bins are
not owned by a baseplate: a bin is "on" a baseplate when its center is inside it, using the same
centroid rule as pockets in bins (`containment.ts`).

## User Scenarios & Testing

### User Story 1 - Add and edit baseplates in baseplate mode (P1)

A Baseplate tool joins the tools, which since #897 are a rail beside the left panel: it holds
Baseplate with nothing selected and while baseplates are worked on, and More lists it otherwise.
Choosing it starts work on baseplates ("baseplate mode" in
this spec and in the code), which is a state of its own and not the active tool (issue #894,
`docs/design/app-structure.md` M5, M8 and M9):

- Bins and pockets are dimmed on the canvas and cannot be selected or moved there. Baseplates
  can.
- The work starts when the Baseplate tool is picked, or when a baseplate or the drawer is
  selected, which a click on its row in the left panel does at any time (#895). It ends with
  Escape, when a bin, a pocket or a pattern is selected, when a tool that
  draws a bin or a pocket is picked, on leaving Design, or when another project takes the open
  one's place (New, Open, Open recent). Picking Select does not end it, and neither do an
  emptied selection, undo or redo. Starting or ending it by a tool or by Escape
  clears the selection.
- The Baseplate tool only draws. A drag anywhere, also from a baseplate or from a handle of one,
  draws a new baseplate, snapped to whole cells, and the tool then goes back to Select with the
  new baseplate selected. A click with it selects nothing and clears the selection (Shift+click
  leaves it as it is). Its press takes the keyboard as any press on the canvas does: a name or
  number being typed is entered first, and so it is for a press that pans. Either closes a menu
  of the menu bar that is open, as a press with Select does, and draws or pans all the same.
- Every other way of adding a baseplate ends as drawing does, with it selected and the Select
  tool active: Add at Baseplates in the left panel, Fill space, Paste, Paste here and
  Duplicate.
- Select does the rest. A baseplate can be selected (click, Shift+click, a rubber band from empty
  canvas, or its row in the left panel), moved, which snaps the corner of its cells to the grid as a bin's does while others
  selected keep their distance from it, and resized from its handles (whole cells only). It is
  copied, pasted and deleted with the usual shortcuts and menus. Clicking a bin that is on a
  baseplate selects the baseplate under it.
- The drawer can be selected too, alone, under the fixed id `DRAWER_ID`, which no file may use.
  Selected, its outline takes the selection color. It has no handles and still takes no clicks,
  and of the commands only Delete applies to it. Its row in the left panel selects it, and so
  does adding it. A right-click on the canvas clears the selection first, so the drawer's menu
  is on its row.
- A copy goes to the right of the baseplates, at least one cell clear of them. **Paste here**
  is refused where the copy would overlap another baseplate. Either way it goes on the grid as it
  is by then, which aligning can have moved since the baseplate was copied.
- The left panel is the outline of the whole project (#895), the same whatever tool is active
  and whichever side is worked on: Space, with the drawer's row, "Size" (or "No size set" with Set
  size); Baseplates, with its count, Add, which shows and hides a width, a depth and a button
  that adds a baseplate, and a row for each baseplate; then Bins, Not in a bin and the pocket
  library. At
  first it listed only the first two, and only in baseplate mode. No row is dimmed. A click on a
  baseplate's row or the drawer's selects it and so starts the work, and a click on the row of
  a bin, a pocket, a pattern or a group ends it. A baseplate and a bin are never selected
  together: a Shift, Cmd or Ctrl click on a row of the other side selects that row alone.
  Among the baseplates' rows Shift reaches along them and Cmd or Ctrl adds or removes one, and
  the drawer's row always selects the drawer alone. Set size and Add at Baseplates work from
  either side, and select what they add. The properties show the
  selected baseplate's name and size in cells, and from the steps that build them its features
  (step 2) and padding (step 4), then "In the space": the alignment, Pad to space and "Move
  contents with baseplate". The drawer's properties, Space properties, show its width, depth and
  clearance, then "Fill": the alignment and Fill space. Both end with Delete selected (issue #894).
- Escape goes back to the bins: a baseplate being drawn is called off first, and a baseplate
  that is held stays held. When the work ends with the Baseplate tool active, or starts with a
  tool for bins or pockets active, the tool becomes Select.
- The hint under the canvas says what the tool does there: with Select, "Click to select. Drag
  to move.", and with the Baseplate tool, "Drag to draw a baseplate.". Both name Esc as the way
  back to the bins.
- The project's base unit can't be changed while it has baseplates, as with bins.

Outside baseplate mode baseplates are drawn under everything else, outlined with their cell
grid, and cannot be selected, so they never get in the way of bins. The drawer's outline is
drawn under everything else then too (#895), under the baseplates and as it looks in baseplate
mode when it is not selected. It takes no clicks in either: a click on it reaches the bin, the
pocket or the empty canvas there, and a rubber band starts on it as anywhere.

Every change is one undo step, named in History ("Add Baseplate 1", "Move Baseplate 1", and from step 3 "Move Baseplate 1
and 3 bins").

**Acceptance**:

1. **Given** an empty project, **When** the person chooses the Baseplate tool and drags out a
   rectangle 3 × 2 cells, **Then** a 3 × 2 baseplate appears, is listed in the left panel and is
   selected, and the tool is Select.
2. **Given** baseplate mode, **When** the person clicks a bin that is on no baseplate,
   **Then** nothing is selected.
3. **Given** a baseplate, **When** the person leaves baseplate mode and clicks on it,
   **Then** it is not selected and a bin drawn there lands on top of it.
4. **Given** baseplate mode, **When** the person picks Select, **Then** baseplates are still what
   is worked on, and Escape goes back to the bins.
5. **Given** the Baseplate tool and a selected baseplate, **When** the person drags from its
   middle or from a handle, **Then** it neither moves nor changes size, and a new baseplate is
   drawn.
6. **Given** bins being worked on with Select, **When** the person clicks a baseplate's row or
   the drawer's in the left panel, **Then** it is selected, baseplates are what is worked on and
   the bins are dimmed; **When** they then click a bin's row, **Then** the bin is selected and
   bins are worked on again (#895).
7. **Given** any tool, **When** the person picks another, **Then** the left panel lists the same
   sections and rows (#895).

### User Story 2 - Contents follow the baseplate (P1)

A checkbox in a baseplate's properties, "Move contents with baseplate", one setting for the whole
project, saved with it and on by default (Illustrator's "Move/Copy Artwork with Artboard").
Changing it is not an undo step.

- When it is on, moving a baseplate moves the bins on it, with their pockets; copying a
  baseplate copies them too. Deleting a baseplate leaves its bins ([decision 5](#decisions)).
- When it is off, only the baseplate changes.
- Which bins are "on" it is decided when the gesture starts, so a bin is not picked up or
  dropped halfway through a drag. For a paste that is when the baseplate was cut or copied, and
  the paste adds what was on it then, whatever the checkbox says by now. The padding counts as part
  of the baseplate.
- Cutting a baseplate with the checkbox on cuts its bins too. The first paste puts them back under
  their own names, so nothing is lost and no bin is there twice. With it off, the bins stay and the
  paste brings back only the baseplate.
- Bins that go along keep their arrangement and never land on a bin that stays. A drag that would do
  that puts everything back and says so, as a drag of several bins does. **Paste here** is
  unavailable there. Any other paste goes to the right of every baseplate and every bin, and is
  refused with a notice when the limits on a baseplate's place leave no room.
- A paste is refused as a whole, baseplates too, when its bins would take the layout past 50,000
  pockets or make a second bin over the size limit.
- Resizing a baseplate moves no bins. A loose pocket lying over a bin stays, as when the bin itself
  is dragged.
- Escape during a drag puts the baseplates and bins back. Baseplates, like bins, can't be moved with
  the arrow keys or by typing a position.

**Acceptance**:

1. **Given** the checkbox on and two bins on a baseplate, **When** the baseplate is moved one
   cell right, **Then** both bins move one cell right, and one undo puts all three back.
2. **Given** the checkbox off, **When** the same move is made, **Then** the bins stay.

### User Story 3 - Drawer bounds and alignment (P2)

The person can add the drawer (or tray) with Set size under Space in the left panel, in baseplate mode
or outside it (#895), which selects it and so starts baseplate mode, and set its size in
its properties: width and depth in mm, and the clearance. The drawer is drawn as an outline on
the canvas, which stays there outside baseplate mode (#895), and listed under Space with
its size. With a drawer set:

- An alignment control with left / center / right and front / middle / back, in a baseplate's
  properties, aligns the selected baseplates, taken together, inside the drawer. With "Move
  contents" on, their bins go with them. The same control in the drawer's properties moves
  nothing: it chooses where Fill space puts the baseplate. It is one choice, shown in both.
- **Fill space**, in the drawer's properties, creates the largest baseplate that fits (less a
  clearance, 0.5 mm per side by default), placed by the current alignment. If it is larger than
  the print bed it is offered for splitting (Story 5).
- **Pad to space**, in a baseplate's properties, sets the selected baseplates' padding so
  that, with the alignment, they fill the drawer less the clearance. This is "where the extra
  space goes": aligned left, the padding is all on the right.

Without a drawer set, the alignment and Pad to space in a baseplate's properties are disabled
and say why ("Set a size under Space to align and pad to it."), and Fill space is not shown, since
it is in the drawer's properties.

- Set size and Fill space each take away the button they were started from, so the keyboard
  goes to the row of what was added: the drawer's, or the new baseplate's. Delete then removes
  it.
- The drawer is deleted as anything selected is: Delete selected in its properties, the Delete
  key, or Delete in its row's right-click menu. It is one step, "Delete space", and the
  baseplates stay.

- A new drawer starts at the lower-left corner of the baseplates there are, or else at the canvas
  origin. Changing its size keeps that corner. Changing the drawer moves no baseplate.
- Choosing an alignment moves the selected baseplates along that axis only, with their padding
  counted. The choice stays for Fill and Pad, and isn't saved. Choosing the one that is chosen
  lines the baseplates up again.
- Pad to space places the cells by the alignment and replaces the padding there was. With several
  baseplates, only the sides along the outside of them all get padding. It is refused with the
  reason when they are larger than the drawer, or a side would need more than 1,000 mm.
- Aligning, filling and padding move the canvas grid to the baseplate when it is off the grid
  ([decision 2](#decisions)). What isn't selected stays where it is, so other baseplates and bins
  can end up off the grid.
- An alignment or pad that would put a bin that goes along on one that stays changes nothing and
  says so, as a drag does.

**Acceptance**:

1. **Given** a drawer 300 × 200 mm, **When** the person chooses Fill space with center
   alignment, **Then** a 7 × 4 baseplate appears centered in the drawer outline.
2. **Given** that baseplate, **When** the person chooses Pad to space, **Then** its padding is
   about 2.5 mm left and right and 15.5 mm front and back, and its outline meets the drawer
   less the clearance.

### User Story 4 - Baseplates in the 3D preview and export (P1)

In the preview, baseplates are listed with the bins, each with a checkbox, and shown under the
bins that stand on them, with the bins raised to sit in the sockets. Export works as for bins:
the checked items in one file (3MF with one object per item, or one STL) or one file each.
A split baseplate exports as its pieces, plus any loose joint parts.

**Acceptance**:

1. **Given** a baseplate with magnet holes and a bin on it, **When** the person opens the
   preview, **Then** both are shown, the bin in the plate's sockets, and the magnet holes are
   visible in the sockets.
2. **Given** the baseplate checked and the bin unchecked, **When** the person exports 3MF,
   **Then** the file holds only the baseplate, and it is watertight.

### User Story 5 - Split a baseplate for the print bed (P2)

With a print bed chosen (the setting from #507), a baseplate larger than the bed is marked on
the canvas as bins are (#584), and offers "Split for print bed". Splitting:

- Cuts along cell boundaries only, so every piece is whole cells (plus the padding on its
  outer sides).
- The app proposes the fewest cuts that fit the bed, spread so the pieces are as even as
  possible. The cuts are drawn on the baseplate and can be dragged to another cell boundary;
  a cut that would make a piece too large for the bed is refused.
- Adds an interlocking joint at each cut: jigsaw tabs in the base ([decision 1](#decisions)).
- Keeps the baseplate as one item on the canvas; the cuts are a setting of it, saved with the
  project, so the file opens the same on another computer whose bed is different. Changing the
  bed later marks baseplates whose pieces no longer fit.
- Is one undo step.

The cut logic is shared with splitting bins (#585, `lib/split-bin.ts`).

**Acceptance**:

1. **Given** a 256 × 256 mm bed and an 8 × 5 baseplate (336 × 210 mm), **When** the person
   chooses Split for print bed, **Then** one cut is made, between cells 4 and 5, and each piece
   fits the bed with its joint.
2. **Given** the split baseplate, **When** it is exported as one file each, **Then** there is
   one file per piece.

### Edge cases

- A bin across two baseplates belongs to the one its center is on, or neither if the center is
  on neither. Where overlapping baseplates both hold the center, it belongs to the one whose
  center is nearest, as `findContainingBinGroup` breaks ties for pockets, so a bin is never
  the contents of two baseplates at once.
- Baseplates may overlap; they are not pushed apart like bins. Overlap is marked, since the
  plates could not both be printed and laid there.
- A bin larger than any baseplate is fine: baseplates do not constrain bins.
- A drawer smaller than one cell: Fill space is disabled and says why.
- Resizing a baseplate so that a cut falls outside it removes that cut.

## Requirements

### Data model

New in the project file, as format 0.11.0. The migration from 0.10.0 adds the empty parts. The
drawer and the grid's origin are used from 0.12.0 on:

```ts
// layoutSnapshot.baseplates — engine-agnostic, like groups
interface LayoutBaseplateData {
  id: string
  name?: string
  x: number // lower-left corner of the cells, as for groups
  y: number
  widthUnits: number
  depthUnits: number
  padding: { left: number; right: number; front: number; back: number } // mm
  features: BaseplateFeature[] // see Modularity
  cuts?: { x: number[]; y: number[] } // cell boundaries, counted from the left / front
}

// layoutSnapshot.drawer — in the snapshot, so aligning or filling the drawer and the change
// it causes to baseplates are one undo step
interface DrawerData {
  x: number
  y: number
  width: number
  depth: number
  clearance: number
}

// layoutSnapshot.gridConfig.origin — a corner of the canvas grid (decision 2). In the snapshot
// for the same reason. The one nearest the canvas origin.
type GridOrigin = { x: number; y: number }

// project.baseplates — project-wide baseplate preferences, not part of undo
interface BaseplateSettings {
  moveContents: boolean // default true
}
```

The features of the first version, each at most once on a baseplate. Lengths are in mm and above 0:

```ts
type BaseplateFeature =
  | { type: 'magnetHoles'; diameter: number; depth: number }
  | {
      type: 'drawerScrewHoles'
      diameter: number
      headDiameter: number
      cells: 'all' | 'alternate'
    }
  | { type: 'binScrewHoles'; diameter: number }
```

- The validator checks baseplates as it checks groups (unique ids, numbers, known feature
  types), and the ids are unique across bins, shapes, patterns and baseplates. An unknown feature type makes the file invalid: a new feature module raises the
  schema version (with a migration that has nothing to convert), because an older app that
  ignored the feature would export a different plate. An older app then refuses the file as
  `too-new`, which is what the format already does.
- A baseplate has limits, well past what anyone could build. A file past one is refused with the
  field named, and nothing in the app makes a baseplate past one: typing, drawing, resizing and
  moving stop at them, and a new or pasted baseplate goes as near as they allow, even onto
  another. They are `BASEPLATE_LIMITS` in `src/shared/baseplates.ts`. Raising one needs a new
  format version, and lowering one would refuse files people have saved.

  | Limit           | Value                 | Why                                                         |
  | --------------- | --------------------- | ----------------------------------------------------------- |
  | Cells on a side | 100                   | 4.2 m at 42 mm: longer than a workbench, in one baseplate   |
  | `x` and `y`     | 100,000 mm either way | 100 m: more than 20 of the largest baseplates in a row      |
  | Padding a side  | 1,000 mm              | Padding fills what is left of a drawer, mostly under a cell |

- **Steps 4 and 5 raise the format version**, each with a migration that has nothing to convert:
  step 4 for the grid's origin and the drawer, step 5 for cuts. The app before step 4 draws the
  grid from 0, 0 whatever the origin is, and the app before step 5 would export a split baseplate
  whole. With the version raised, those apps refuse the file and say to update. Until step 5 the
  app writes no cuts, so only a file changed by hand has them.
- The whole new format (baseplates with padding, features and cuts, the drawer and the
  preference) is defined, validated and saved from the first PR, even before the controls that
  set each part exist, so no release in between drops a part it does not know yet.
- `docs/PROJECT_SCHEMA.md` and `docs/HELP.md` are updated in the PRs that build each part.

### Layout engine

- `LayoutEngine` gains baseplate operations (add, update, remove, list, hit testing in
  baseplate mode) and a mode switch that changes what can be selected. Konva draws baseplates
  in a layer under the bins. It also gains drawer operations (set, update, remove), and Konva
  draws the drawer outline on the baseplates' layer, in baseplate mode and outside it (#895).
  Baseplates and the drawer are part of `LayoutSnapshot`, so undo and redo, save and open cover
  them with no extra work.
- "Contents" is computed outside the adapter, from snapshots (`containment.ts`), so it is the
  same for any engine.
- Positions shown in the properties use `position-frame.ts`, like everything else.

### Geometry

- Cells follow the published Gridfinity baseplate profile: 0.7 mm at 45°, 1.8 mm vertical and
  2.15 mm at 45°, 4.65 mm in all, at 42 mm pitch, with an outer corner of 4 mm radius. A bin has
  0.25 mm around it. The numbers are those of the Gridfinity Design Reference on
  <https://gridfinity.xyz/specification/>, and
  [gridfinity-rebuilt-openscad](https://github.com/kennetek/gridfinity-rebuilt-openscad) has the
  same (both read on 2026-12-23). They are `BASEPLATE_PROFILE` in `gridfinity-dimensions.ts`, next
  to the bin foot's `BASE_PROFILE` and not derived from it (steps 0.8 / 1.8 / 2.35 mm high, 4.95 mm
  tall). Tests put a bin of the specification and the app's own in built plates, at base units of
  42, 25.4 and 50 mm.
- A base unit under 6 mm leaves no room for a socket. Such a baseplate isn't built, and the app
  says why.
- A plain plate is the profile alone, open at the bottom. A feature can ask for a solid layer
  under the profile (magnets need their depth, and a screw's head its recess). What
  is cut from above and from below in the same place adds up, with 1 mm between.
- A baseplate is refused, not built, past the same `BUILD_CELL_LIMIT` as a bin (1,024 cells).
- Built in the geometry worker with Manifold, as bins are, by a `buildBaseplateCSG` behind the
  same interface the bin builder uses, from 2D profiles and extrusions, so it moves to replicad
  with the bins when #224 lands. A baseplate bakes and caches like a bin.

### Modularity

Each feature is a module registered in one list, holding everything about it:

```ts
interface BaseplateFeatureModule<Feature> {
  type: string // stored in the file, never renamed
  label: string
  defaults(project: GridfinityConfig): Feature
  fields: FeatureField[] // each setting: a length with its range, or a choice
  place: 'corners' | 'middle' // where its holes are in a cell
  depth(feature: Feature): { above: number; below: number } // how deep it cuts into the base
  cut(feature: Feature, base: number): HolePart[] // one hole, from the bottom up
  isIn?(feature: Feature, column: number, row: number): boolean // absent: in every cell
}
```

A module is plain data and arithmetic, in `src/shared/baseplate-features.ts`, because three places
go by the list: the file check in the main process and the properties read `fields`, and the
geometry worker reads `cut`, which gives how
wide a hole is at each height. The
builder makes one cell's holes and copies them, which keeps a large plate quick. A feature that
adds material gets an `add` of the same kind when the first one needs it.

Magnet holes and the two kinds of screw holes are the first modules. A weighted base, a lightweight plate,
a different joint or a label tab are later modules, each added as one module. Joints follow the
same pattern (`BaseplateJointModule`), so a second kind of joint can be added later.

- **Magnet holes**: at the four corners of each cell, 8 mm in from its edges (as on bins), open
  to the socket with 1 mm under the magnet, so nothing is between it and the bin's; diameter and
  depth default to the project's magnet settings (6.5 × 2.4 mm).
- **Mounting screw holes** (`drawerScrewHoles` in the file): a hole with a 90° countersink in the
  middle of each cell, or of every other one, to screw the plate to the drawer. It starts at
  3.4 mm, the normal fit for M3 in
  [ASME B18.2.8](https://amesweb.info/screws/Metric-Clearance-Hole-Chart.aspx), and 8 mm at the
  top, as in gridfinity-rebuilt-openscad.
- **Bin screw holes**: M3 holes, 3.4 mm, under each bin's screw positions, so bins can be screwed
  down from below. A recess takes the head of a cap screw, so the plate lies flat: as deep as the
  hole is wide, rounded up to a whole number of 0.2 mm layers, and 1.8 times as wide, 3.4 × 6.1 mm
  for M3, whose head is 3 × 5.5 mm
  ([ISO 4762](https://www.roymech.co.uk/Useful_Tables/Screws/cap_screws.htm)). It follows from the
  diameter, so the file doesn't have it.
- The recess's ceiling closes in two steps of 0.2 mm, so it prints without support: a slot as wide
  as the hole, across the whole recess, then a square of that width, then the round hole. Every
  bridge ends on solid plastic, as with `make_hole_printable` in
  [gridfinity-rebuilt-openscad](https://github.com/kennetek/gridfinity-rebuilt-openscad/blob/main/src/core/gridfinity-rebuilt-holes.scad).
  The steps are above the room for the head and under the 1 mm floor. Layers of 0.2 mm or thinner
  always get both. At 0.28 mm a layer can skip one, depending on the hole and the first layer.

With the sizes they start with, the base is 3.4 mm for magnets, 4.8 mm for bin screws, 3.3 mm for
mounting screws, and 7.2 mm for magnets and bin screws together.

Holes that would break into a socket's walls or each other, or leave a wall under 0.4 mm, are not
cut (`baseplateCuts`). The properties and Preview say which and why. Where two features don't go
together, the first in the list stays.

Bin screw holes sit at the magnet positions, so with both on, each corner gets the magnet pocket
and the narrower screw hole through its floor, the usual Gridfinity design. A solid magnet blocks
the screw in its corner, which the properties say.

Adding a feature module touches the registry and one more place: the schema version is raised
with a migration that has nothing to convert (see Data model). The cost is that an older app
refuses every file a newer one saves, even one that does not use the new feature.

### Export

- `export-plan.ts` takes items that are bins or baseplates (or baseplate pieces). Today's
  naming stays for bins: the project's name when everything is checked, the item's name when
  one is, and "project - N bins" otherwise. New rules for baseplates: one unnamed baseplate
  is "project - baseplate"; several baseplates and no bins are "project - N baseplates"; a piece
  of a split one is "<baseplate name, or project - baseplate> - piece 2 of 3"; a mix of bins
  and baseplates is "project - N items".
- A 3MF file with a baseplate in it has an object for each item, named after it. Bins alone are one
  object, as before.
- In one file a bin stands on the highest of the baseplates under it that are in the file too, and
  otherwise on the ground. In line with the cells it sits in the sockets. A bin that isn't, or that
  reaches over padding, rests on top. Export says that such a file shows bins in place, and to
  print from print plates.
- An export that can't be made says why and what to do.
- Baseplates go on print plates with the bins. One too large for the bed is named; it can't be
  split until step 5.

### Tests

- Unit: cell and padding geometry, fill and pad maths, cut proposal and refusal, contents
  selection, the migration to the new schema version, validation, watertight export of every feature and
  of split pieces.
- Contract: the engine's baseplate operations and mode.
- End-to-end (`e2e/`): baseplate mode → draw a baseplate → move it with a bin on it →
  set a drawer and fill it → preview → export → reopen. Extended in each PR that adds a flow.

## Delivery

One PR per step, each usable on its own and passing `pnpm verify`:

1. **Built.** The schema version and migration (the whole format, see Data model), baseplates in
   the engine and snapshot, baseplate mode: draw, select, move, resize, copy, delete, sidebar.
   (2027-01-01: that sidebar, sections the left panel showed only in baseplate mode, is gone. The
   left panel is one outline of the project whatever is worked on: `docs/design/app-structure.md`.)
2. **Built.** Geometry: plain plate, magnet holes, screw holes; preview and export.
3. **Built.** "Move contents with baseplate": moving, cutting, copying and pasting baseplates with
   the bins on them.
4. **Built.** Drawer bounds, alignment, Fill space, Pad to space, as format 0.12.0 (see Data
   model).
5. Split for print bed and the joint (with #585's cut logic). Raises the format version.
6. Move the builder to replicad when #224 lands.

## Decisions

Answered on #601 on 2026-12-22. The options not taken are kept short, for the reasons.

1. **Joint between split pieces: jigsaw tabs in the base.** Tabs and sockets cut through the
   solid layer under the profile along each cut. They print in place with no extra parts. The
   plate is thin (4.65 mm, and the cell walls come to a point at the top), so a split plate gets
   a base layer of about 2.5 mm even without magnets. Not taken: separate dovetail or butterfly
   clips, which are more parts to print and fit. The joint is a module, so they can come later.
2. **A baseplate aligned off the grid: the canvas grid follows.** Centering in a drawer usually
   puts the plate a fraction of a cell off the grid. The grid gets an origin, and aligning moves
   it with the baseplates, so bins keep snapping to one grid that matches the plates. All
   baseplates in a project share it. Not taken: a grid for each baseplate, whose snapping is
   harder to predict.
3. **Drawers per project: one for now**, set in baseplate mode (since #895, added from the left
   panel at any time, which starts baseplate mode).
4. **Screw holes: both kinds, as two features**, `drawerScrewHoles` and `binScrewHoles`.
5. **Deleting a baseplate leaves its bins**, also with "Move contents with baseplate" on, as
   Illustrator does when an artboard is deleted. The checkbox covers move and copy.
