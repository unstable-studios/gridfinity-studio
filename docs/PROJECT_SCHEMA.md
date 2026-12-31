# Project file format

A Gridfinity Studio project is one JSON file with the `.gfstudio` extension. This describes schema version `0.13.0`.

The types in [`src/shared/types/project.ts`](../src/shared/types/project.ts) are the source of truth. If this document and the types disagree, the types are right.

## Top level

```typescript
interface ProjectData {
  schemaVersion: string // "0.13.0"
  settings: GlobalSettings
  gridfinity: GridfinityConfig
  baseplates: BaseplateSettings
  layoutSnapshot: LayoutSnapshotData
}
```

All lengths are in millimeters.

## `settings`

| Field         | Type                     | Notes                                                                                              |
| ------------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| `name`        | string                   | Required, not empty. The project's name until it is saved; after that the app shows the file name. |
| `description` | string                   | Optional.                                                                                          |
| `author`      | string                   | Optional.                                                                                          |
| `createdAt`   | string                   | ISO 8601. Set once, when the project is created.                                                   |
| `modifiedAt`  | string                   | ISO 8601.                                                                                          |
| `units`       | `"mm"`, `"cm"` or `"in"` | Set in Preferences. It has no effect yet: lengths are shown and stored in millimeters.             |

## `gridfinity`

Settings for every bin in the project.

| Field         | Type   | Default       | Notes                                                                                                                                                      |
| ------------- | ------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUnit`    | number | 42            | Size of one grid square. Greater than 0.                                                                                                                   |
| `gridSpacing` | number | 42            | Kept equal to `baseUnit`.                                                                                                                                  |
| `unitHeight`  | number | 7             | Height of one height unit. Greater than 0.                                                                                                                 |
| `tolerance`   | number | 0.5           | Gap left on each side of a bin: a 1×1 bin is `baseUnit - 2 × tolerance` wide. The presets are 0.5 (standard), 0.6 (loose) and 0.3 (tight).                 |
| `magnetHoles` | object | on, 6.5 × 2.4 | `enabled`, `diameter`, `depth`. Holes in the bottom of every bin. None are cut when a size is 0.                                                           |
| `screwHoles`  | object | off, 3 × 6    | `enabled`, `diameter`, `depth`. As `magnetHoles`.                                                                                                          |
| `newBin`      | object | 3 high, lip   | Optional. What a bin added to the project starts with: `heightUnits` (a whole number, 1 or more) and `hasLip`. Bins already in the project keep their own. |

## `baseplates`

Choices about baseplates that hold for the whole project. The baseplates themselves are in the layout.

| Field          | Type    | Default | Notes                                                              |
| -------------- | ------- | ------- | ------------------------------------------------------------------ |
| `moveContents` | boolean | true    | Moving, cutting or copying a baseplate takes the bins on it along. |

## `layoutSnapshot`

The 2D layout: bins, the shapes drawn in and around them, the patterns that repeat them, the item groups that hold them together, the baseplates under them, and the grid. It holds nothing specific to the canvas library.

```typescript
interface LayoutSnapshotData {
  version: string // "1.0.0"
  shapes: LayoutShapeData[]
  groups: LayoutGroupData[]
  patterns: LayoutPatternData[]
  itemGroups: ItemGroupData[]
  baseplates: LayoutBaseplateData[]
  drawer?: DrawerData
  gridConfig: {
    size: number
    enabled: boolean
    visible: boolean
    origin: { x: number; y: number }
  }
}
```

`gridConfig.size` is the grid the canvas draws and snaps bins to. The app writes it equal to `gridfinity.baseUnit`, and on open uses `gridfinity.baseUnit` when the two differ. `gridConfig.origin` is where a corner of the grid is: 0, 0 until a baseplate is lined up with the drawer, which takes the grid along.

### Coordinates

X grows to the right and **Y grows downward**, as on screen. The app shows positions with Y growing upward; that conversion happens only for display.

### Groups: bins

Each group is a bin. Bins or pockets grouped by the person are [item groups](#item-groups).

| Field             | Type           | Notes                                                                                                                                |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `id`              | string         | Unique.                                                                                                                              |
| `x`, `y`          | number         | The **lower-left corner**: the smallest x and the largest y. The bin reaches right by `width` and up, toward smaller y, by `height`. |
| `width`, `height` | number         | `widthUnits × baseUnit` and `depthUnits × baseUnit`.                                                                                 |
| `rotation`        | number         | Always 0. Bins are not rotated. Up to 1.34.0 the app could save ±180: see [What is put right](#what-is-put-right).                   |
| `childIds`        | string[]       | The ids of the shapes in the bin.                                                                                                    |
| `itemGroupId`     | string or null | Optional. The [item group](#item-groups) the bin is in.                                                                              |
| `style`           | object         | `fill`, `stroke`, `strokeWidth`, and optionally `cornerRadius`. How the bin is drawn on the canvas.                                  |
| `metadata`        | object         | See below.                                                                                                                           |

Bin `metadata`:

| Field                      | Type    | Notes                                                                            |
| -------------------------- | ------- | -------------------------------------------------------------------------------- |
| `widthUnits`, `depthUnits` | number  | Size in grid squares.                                                            |
| `heightUnits`              | number  | Height in height units. New bins get 3.                                          |
| `hasLip`                   | boolean | Whether the bin has a stacking lip.                                              |
| `hollow`                   | boolean | Optional. Walls and floor only, no pockets; it can hold dividers. Absent: solid. |
| `name`                     | string  | Optional. Shown in the left panel and used for export file names.                |

### Shapes

A shape in a bin is a pocket cut into it, or, in a hollow bin, a divider added to it. A shape in no bin is only a drawing. A divider is always in a hollow bin.

Fields every shape has:

| Field                           | Type                   | Notes                                                                                                                                                          |
| ------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                            | string                 | Unique.                                                                                                                                                        |
| `type`                          | string                 | `"rect"`, `"circle"`, `"polygon"`, `"svgPath"`, `"meshImport"` or `"divider"`.                                                                                 |
| `x`, `y`                        | number                 | The shape's center, or for an `svgPath` the path's origin. For a shape in a bin, measured **from the center of the bin**. Otherwise, a position on the canvas. |
| `rotation`                      | number                 | Degrees, clockwise as seen on screen, about the shape's center.                                                                                                |
| `groupId`                       | string or null         | The bin the shape is in, or null. A bin's `childIds` follows from it.                                                                                          |
| `itemGroupId`                   | string or null         | Optional. The [item group](#item-groups) the shape is in.                                                                                                      |
| `fill`, `stroke`, `strokeWidth` | string, string, number | How the shape is drawn on the canvas.                                                                                                                          |
| `metadata`                      | object                 | Optional. See below.                                                                                                                                           |
| `lockAspectRatio`               | boolean                | Optional. Keeps the shape's proportions when it is resized.                                                                                                    |

Fields by type:

| Type         | Fields                                                   | Notes                                                                                                                           |
| ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `rect`       | `width`, `height`, optional `cornerRadius`               | The corner radius is drawn on the canvas but not cut. The app has no control for it.                                            |
| `circle`     | `radiusX`, `radiusY`                                     | An ellipse. Equal radii make a circle.                                                                                          |
| `polygon`    | `points`                                                 | `{ x, y }` pairs. The shape's `x`, `y` is the center of the box around the points. The points do not have to be centered on it. |
| `svgPath`    | `pathData`, optional `fillRule`, `scaleX`, `scaleY`      | One or more outlines. See below.                                                                                                |
| `meshImport` | `meshRef`, optional `silhouettePath`, `scaleX`, `scaleY` | Not cut into bins yet.                                                                                                          |
| `divider`    | `length`, `thickness`                                    | A wall in a hollow bin. See below.                                                                                              |

A path's `pathData` is [SVG path data](https://www.w3.org/TR/SVG2/paths.html) in millimeters, Y down, around the shape's `x`, `y`, with at most 200,000 commands. Every outline in it is closed. `fillRule` says what they enclose where they overlap, as in SVG: `"nonzero"`, which is what it is when absent, or `"evenodd"`. An outline inside another can so be a hole, which is left standing in the pocket. `scaleX` and `scaleY` stretch the path before it is turned. When it is cut, its curves become straight segments no farther than 0.005 mm from them.

A divider is stored as its line. `x`, `y` is the middle of the line, from the center of its bin; `rotation` is its angle; `length` runs from end to end of the line, in mm; and `thickness` is across, in mm, from 0.8 to 10. Each end is rounded, half the thickness past the end of the line. It is added to the bin from the floor to the top of the bin's walls, and cut off halfway into the outer wall. An end snapped to another divider is on that divider's center line; a divider that ends on a thinner one is cut off at the thinner one's far face.

Shape `metadata`:

| Field              | Type   | Notes                                                                                                                                                                                                                                                                     |
| ------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | string | Optional. Shown in the left panel.                                                                                                                                                                                                                                        |
| `pocket.depth`     | number | Optional. How deep the pocket is cut from the top of the bin. When absent, the pocket goes down to the bin's floor, or to 1 mm above a deeper magnet or screw hole it is over.                                                                                            |
| `pocket.clearance` | number | Optional. Extra room around the shape. 0.25 when absent, and what a shape drawn in a bin is given.                                                                                                                                                                        |
| `pocket.edge`      | object | Optional. The edge around the pocket's top: `style`, `"chamfer"` or `"fillet"`, and `size`, in mm, how far it reaches out from the pocket and down its walls. When absent, the edge is sharp. It is stored as it was set; when a pocket has less room, it is cut smaller. |

### Patterns

A pattern repeats one item, its **source**, along one or more axes. The source is a shape, a bin, or another pattern, which nests them. Only the source and the axes are stored: the copies are worked out from them each time ([`src/shared/patterns.ts`](../src/shared/patterns.ts)), so editing the source changes every copy. The source is stored where it would be without the pattern: a shape in its bin's `childIds`, a bin in `groups`, an inner pattern in `patterns`.

| Field         | Type           | Notes                                                                                                                                   |
| ------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | string         | Unique across bins, shapes, patterns, item groups and baseplates.                                                                       |
| `name`        | string         | Optional. Shown in the left panel.                                                                                                      |
| `sourceId`    | string         | The item repeated: a shape, a bin or a pattern. No two patterns repeat the same item.                                                   |
| `groupId`     | string or null | The bin the pattern is in: its root source's (the shape or bin at the end of the chain). Null for a pattern of bins or of loose shapes. |
| `itemGroupId` | string or null | Optional. The [item group](#item-groups) the pattern is in. A pattern's source is never in one: the outermost pattern is the member.    |
| `axes`        | object[]       | One per direction, each `direction`, `count` and `spacing`, below. Two axes make a grid.                                                |

Each axis:

| Field       | Type   | Notes                                                                                                                                                                                  |
| ----------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `direction` | object | `{ x, y }`, in the frame the app shows: `{ "x": 1, "y": 0 }` is right, `{ "x": 0, "y": 1 }` is **up**. Rotating a bin rotates the directions of its patterns, so they can be negative. |
| `count`     | number | Copies along the axis, the source included. A whole number, 1 or more. For an array, the number of values.                                                                             |
| `spacing`   | object | `{ "mode": "pitch", "value", "measure": "center" or "gap" }` or `{ "mode": "array", "values", "measure": "offset" or "gap" }`.                                                         |

Spacing is in mm for a pattern of pockets, and in whole grid units for a pattern of bins (multiplied by `gridfinity.baseUnit`). Copy `i` along an axis sits at:

| Mode and measure | Place of copy `i`                                 |
| ---------------- | ------------------------------------------------- |
| pitch, center    | `i × value`                                       |
| pitch, gap       | `i × (extent + value)`                            |
| array, offset    | `values[i]`                                       |
| array, gap       | `(extent + values[1]) + … + (extent + values[i])` |

`extent` is the source's size along the axis: its bounding box as shown, rotation included, or for a pattern source the box around all its copies, so a gap of 0 puts copies edge to edge. `values[0]` is the source and is always 0. With two axes the copies are counted row by row, the first axis fastest. A pattern whose source is a pattern repeats all of the inner pattern's copies at each of its places; the offsets add up.

When a file is opened, patterns are put back in step, in this order:

1. Of two patterns that repeat the same item, the first is kept.
2. A pattern whose chain loops back to itself, or ends at an id that names no pocket or bin, is dropped, with every pattern that repeats it. A divider can't be patterned, so a pattern of one is dropped.
3. Every pattern's `groupId` is set to its root source's: the shape's bin, or null for a bin.
4. An array axis's `count` is set to its number of values, and `values[0]` to 0.
5. A pattern of bins' spacing is rounded to whole units, and to at least 1 where it must be above 0.

### Item groups

Pockets, or whole bins, that are selected and moved as one. An item says which group it is in with its own `itemGroupId`, so it is in one at most. Item groups change nothing in Preview or in what is exported.

| Field      | Type   | Notes                                                                                                                              |
| ---------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | string | Unique across bins, shapes, patterns, item groups and baseplates.                                                                  |
| `name`     | string | Optional. Shown in the left panel.                                                                                                 |
| `kind`     | string | `"pockets"` or `"bins"`: what it holds, never both. A pattern counts as what it repeats in the end. A divider is in no item group. |
| `parentId` | null   | The item group this one is in. The app doesn't nest them, and writes null.                                                         |

The bin a group of pockets is in is not stored: it is the one its members in a bin share. Members left outside that bin are in none (`groupId` null), and aren't cut.

When a file is opened, item groups are put back in step ([`src/shared/item-groups.ts`](../src/shared/item-groups.ts)), after its patterns and in this order:

1. A `parentId` is set to null.
2. The `itemGroupId` of a pattern's source, or of a pattern inside another, moves to the outermost pattern, unless that has one. When they name different item groups, the nearest to the outermost pattern counts: an inner pattern's before the source's.
3. An `itemGroupId` that names no item group, or one of the other kind, is cleared, and so is a divider's.
4. Of a group of pockets in several bins, those in the bin that holds the most of them stay, on a tie the first one's. The pockets in other bins leave the group and stay where they are.
5. An item group with fewer than two members is removed, and the last member's `itemGroupId` is cleared.

### Baseplates

A baseplate is the grid bins stand on: a plate of whole cells, `gridfinity.baseUnit` in size, drawn under the bins. Bins aren't tied to it. The types are in [`src/shared/baseplates.ts`](../src/shared/baseplates.ts), and the design in [spec 014](../specs/014-baseplates/spec.md).

| Field                      | Type     | Notes                                                                                                                          |
| -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`                       | string   | Unique across bins, shapes, patterns, item groups and baseplates.                                                              |
| `name`                     | string   | Optional. Shown in the left panel.                                                                                             |
| `x`, `y`                   | number   | The lower-left corner of the cells, as for a bin. The padding is outside it. From -100,000 to 100,000.                         |
| `widthUnits`, `depthUnits` | number   | Size in cells. Whole numbers from 1 to 100.                                                                                    |
| `padding`                  | object   | `{ left, right, front, back }`: solid frame outside the cells, in mm, each from 0 to 1,000.                                    |
| `features`                 | object[] | What is cut into the plate, at most one of each type, below.                                                                   |
| `cuts`                     | object   | Optional. `{ x, y }`: where the plate is split, as lists of whole cells from its left and front edges, in order and inside it. |

| Feature `type`     | Fields                              | What it is                                                                                  |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `magnetHoles`      | `diameter`, `depth`                 | Holes for magnets at the corners of each cell.                                              |
| `drawerScrewHoles` | `diameter`, `headDiameter`, `cells` | Countersunk holes that screw the plate to a drawer, in `"all"` cells or `"alternate"` ones. |
| `binScrewHoles`    | `diameter`                          | Holes under the screws of the bins on the plate.                                            |

`drawer` is the drawer the baseplates go in, absent when none is set: `{ x, y, width, depth, clearance }` in mm, with `x`, `y` its lower-left corner and `clearance` what is left free on every side. `x`, `y`, `width` and `depth` go as far as a baseplate's position, and `clearance` as far as its padding. The diameters and depths of `features` are above 0 and go up to 1,000 mm: a file with a 0 there is refused.

The app has no controls yet for `cuts`: it writes none, and keeps what a file has. The version that starts to use them raises the schema version, so an app that would ignore them refuses the file. A base unit under 6 mm leaves no room for the sockets: such a file opens, and its baseplates can't be built.

## Example

A 2×1 bin with one rectangular pocket in the middle of its left half.

```json
{
  "schemaVersion": "0.13.0",
  "settings": {
    "name": "Workbench drawer",
    "description": "",
    "author": "",
    "createdAt": "2026-11-24T17:00:00.000Z",
    "modifiedAt": "2026-11-24T17:05:00.000Z",
    "units": "mm"
  },
  "gridfinity": {
    "baseUnit": 42,
    "gridSpacing": 42,
    "unitHeight": 7,
    "tolerance": 0.5,
    "magnetHoles": { "enabled": true, "diameter": 6.5, "depth": 2.4 },
    "screwHoles": { "enabled": false, "diameter": 3, "depth": 6 }
  },
  "baseplates": { "moveContents": true },
  "layoutSnapshot": {
    "version": "1.0.0",
    "shapes": [
      {
        "id": "8d2c0e7a-5a41-4f0e-9d2b-0d7f3c1a9e10",
        "type": "rect",
        "x": -21,
        "y": 0,
        "width": 20,
        "height": 12,
        "rotation": 0,
        "fill": "rgba(168, 85, 247, 0.12)",
        "stroke": "#a855f7",
        "strokeWidth": 1,
        "groupId": "3f6b1a52-7c1d-4c55-b0f1-5f8f0a6d2c44",
        "metadata": { "name": "Rectangle 1", "pocket": { "clearance": 0.25 } }
      }
    ],
    "groups": [
      {
        "id": "3f6b1a52-7c1d-4c55-b0f1-5f8f0a6d2c44",
        "x": 0,
        "y": 0,
        "width": 84,
        "height": 42,
        "rotation": 0,
        "childIds": ["8d2c0e7a-5a41-4f0e-9d2b-0d7f3c1a9e10"],
        "style": {
          "fill": "rgba(96, 165, 250, 0.05)",
          "stroke": "#60a5fa",
          "strokeWidth": 1,
          "cornerRadius": 4
        },
        "metadata": {
          "widthUnits": 2,
          "depthUnits": 1,
          "heightUnits": 3,
          "hasLip": true,
          "name": "Bin 1"
        }
      }
    ],
    "patterns": [],
    "itemGroups": [],
    "baseplates": [],
    "gridConfig": { "size": 42, "enabled": true, "visible": true, "origin": { "x": 0, "y": 0 } }
  }
}
```

The bin's lower-left corner is at (0, 0), so it covers x from 0 to 84 and y from -42 to 0. Its center is (42, -21), and the pocket's center is 21 mm to the left of that.

## What is checked

[`project-validator.ts`](../src/shared/validation/project-validator.ts) runs when a file is opened and again before it is saved. It checks:

- The five top-level fields exist.
- `schemaVersion` is three numbers, such as `0.5.0`.
- `settings`: a name, two dates as text, and a known unit.
- `gridfinity`: the four numbers, both hole settings, and `newBin` if it is there.
- `baseplates`: `moveContents` is `true` or `false`.
- `layoutSnapshot`: `version` is text, `gridConfig` has a size greater than 0, its two switches and its origin, and `shapes`, `groups`, `patterns`, `itemGroups` and `baseplates` are lists.
- Every bin, shape, pattern, item group and baseplate has an id, and no id is used twice across them. None is `__drawer__`, which the app keeps for the drawer while it is selected and never writes.
- Positions, sizes and rotations are numbers. A shape has a known `type` and the fields that type needs.
- A bin's `hollow`, if it is there, is `true` or `false`.
- A bin's `rotation` is 0, or half a turn, which is put right. No version of the app saved any other.
- Every number is within the limits [below](#how-far-numbers-can-go).
- A pattern's `sourceId` is an id, and `groupId` an id or null. It has at least one axis, each with a direction, a whole `count` of 1 or more, and spacing the app writes: no value below 0, a center pitch and every offset after the first above 0. The first array value must be a number; its sign is not checked.
- An item group's `kind` is one of the two, its `parentId` an id or null, and its `name`, if it is there, text. The `itemGroupId` of a bin, shape or pattern is an id, null or absent.
- Patterns stay within the nesting limits: no source chain more than 4 patterns deep, no outermost pattern holding more than 10,000 copies, and no more than 50,000 pockets in the layout, every copy counted. Dividers don't count.
- A divider's `length` and `thickness` are numbers.
- A baseplate's fields are as [Baseplates](#baseplates-1) describes, and so are the drawer's if there is one. A feature of a type the app doesn't know makes the file invalid: the plate would come out different from what the file says.
- A path's `pathData` can be read, its `fillRule`, if it is there, is one of the two, and `scaleX` and `scaleY`, if they are there, are numbers.

A file that fails is not opened. The notice gives the first problem found, and the console has the rest. A file whose only problem is a nesting limit is called over the limits, not damaged.

### How far numbers can go

A number past these limits makes the file invalid. They are in [`file-limits.ts`](../src/shared/file-limits.ts), far past what the app's fields allow in any version, so a file someone made still opens. A limit can be raised, but never lowered. The app's fields stop at these limits or sooner, so what can be typed can also be saved.

| Number                                                    | Limit                       |
| --------------------------------------------------------- | --------------------------- |
| `gridfinity.baseUnit`, `gridSpacing`, and the grid's size | 1 to 100,000 mm             |
| `gridfinity.unitHeight`                                   | 0.01 to 100,000 mm          |
| `gridfinity.tolerance`                                    | -100 to 100 mm              |
| `gridfinity.magnetHoles` and `screwHoles` sizes           | 0 to 1,000 mm               |
| A bin's `widthUnits` and `depthUnits`                     | at most 1,000,000           |
| `pocket.edge.size`                                        | above 0, at most 1,000 mm   |
| Every other length and position                           | 1,000,000,000,000 mm from 0 |
| Every other number, such as a rotation or a bin's height  | 1,000,000,000,000 from 0    |

A baseplate's and a drawer's own limits are tighter: see [Baseplates](#baseplates-1). The app makes bins up to 100 × 100 units and 1,000 units high. A larger one, from before the app had that limit, opens as it is and a notice says so. The app offers no magnet or screw hole of size 0. In a file, `gridfinity.magnetHoles` or `gridfinity.screwHoles` with a `diameter` or `depth` of 0 cuts no holes, as if `enabled` were `false`, and the values are kept. The sizes of a baseplate's `features` must be above 0. A bin's two sides need not be whole numbers: a part of a unit counts as a whole one.

Copies of a pattern can lie on each other. In Preview, a bin with more than 50,000 pairs of overlapping pockets gets those pockets without their top edges, and a warning says so. When so many pockets are near each other or in one line that finding the pairs takes too long, every pocket in the bin loses its top edges, with the same warning. They also lose them when an edge is set larger than 10 mm, the most the app offers, its pocket on its own has room for more than 10 mm, and the pockets have so many walls that fitting it takes too long. That warning says to set each edge to 10 mm or less.

### What is put right

Apart from the nesting limits, bins, shapes, patterns and item groups are not checked against each other. When a file is opened they are put back in step:

- A shape whose `groupId` names no bin is in no bin, and each bin's `childIds` is rebuilt from its shapes.
- Patterns are repaired as [Patterns](#patterns) describes, and then item groups as [Item groups](#item-groups) does.
- A hollow bin with pockets in it is made solid, so its pockets are kept. A solid bin holding only dividers is made hollow, so its dividers are kept.
- A divider in no bin, or in a bin with pockets, is removed.
- A divider that reaches past its bin's edge is cut back to it, keeping its angle, and one with less than 2 mm inside the bin is removed.
- A divider's thickness is brought into 0.8 to 10 mm, and a negative length is made positive by turning the divider half a turn, so it is the same line.
- A bin at half a turn (±180) is set to 0. The canvas turned such a bin about its center, and Preview and the export did not, so everything in it goes where the canvas showed it: each shape's `x` and `y` change sign, a `polygon`, `svgPath` or `meshImport` takes 180° more, and the directions of the bin's pocket patterns are reversed. This is not a step between versions, since a `0.11.0` file can have such a bin too.

## Other versions

A file's `schemaVersion` decides what happens when it is opened.

| The file is            | What happens                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| The current version    | Opened as it is                                                                                                                    |
| Older, from `0.5.0` on | Converted to the current version, one step at a time, then checked. It is written in the current version the next time it is saved |
| Older than `0.5.0`     | Not opened. The notice says it was made with an early version                                                                      |
| Newer than the app     | Not opened. The notice says to update the app                                                                                      |

`0.5.0` is the first format with a `layoutSnapshot`. Earlier ones kept bins and entities in their own lists. `0.6.0` added `hollow` to bin `metadata`; a `0.5.0` bin has none and opens solid, as it was. `0.7.0` adds `patterns`; an older file opens with none. `0.8.0` adds dividers, shapes of type `divider` in hollow bins; a `0.7.0` file has none and opens as it was. `0.9.0` cuts `svgPath` shapes into bins and gives them a `fillRule`; the app made none before, so a `0.8.0` file opens as it was. `0.10.0` adds `edge` to a shape's `metadata.pocket`; a `0.9.0` pocket has none and stays sharp. `0.11.0` adds baseplates, with the grid's `origin`, the `drawer` and the `baseplates` settings; an older file opens with none, and its grid at 0, 0. `0.12.0` moves the grid to its `origin` and shows the `drawer`; the app wrote neither before, so a `0.11.0` file opens as it was. `0.13.0` adds item groups; an older file opens with none.

### Changing the format

1. Raise `CURRENT_SCHEMA_VERSION` in `src/shared/types/project.ts`.
2. Add a step to `MIGRATIONS` in [`migrations.ts`](../src/shared/validation/migrations.ts), keyed by the version it converts from. It takes a project of that version and returns it as the next one.
3. Add a test for the step with a project of the old version.
4. Update this document.

A test checks that the steps lead from `0.5.0` to the current version, so raising the version without adding a step fails.

Raise the version only when the format changes in a way an older app would misread. It is not the app's version, and an app that meets a newer file refuses to open it. Adding a field that older apps can ignore does not need a new version.
