/**
 * The example projects listed on the welcome screen and under File > New from example. Each is
 * built in code, in the form a saved project has, and opens as a new project with no file.
 *
 * What the window makes for a person is made here by the functions it makes them with, so an
 * example holds what the app would have made: a space and its baseplate as New project plans
 * them (`new-project-space.ts`), and pockets from the pocket library as Fill bin plans them
 * (`library-pockets.ts`). Only the ids differ: an example's are the same each time it is built.
 */
import type { BinMetadata, LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { createEmptyProject } from '../../../shared/types/project'
import type {
  GridfinityConfig,
  LayoutSnapshotData,
  ProjectData
} from '../../../shared/types/project'
import { STARTING_ALIGN } from './drawer'
import { MIN_SPACING, aroundEmptyBin, planPocketsIn, plannedItems } from './library-pockets'
import { withSpace } from './new-project-space'
import { POCKET_LIBRARY } from './pocket-library'
import { SHAPE_STYLE } from './shape-style'

export interface ExampleProject {
  id: string
  name: string
  /** One line saying what the example shows. */
  description: string
  build: () => ProjectData
}

// The look the app gives a bin when it is drawn.
const BIN_STYLE = {
  fill: 'rgba(96, 165, 250, 0.05)',
  stroke: '#60a5fa',
  strokeWidth: 1,
  cornerRadius: 4
}
const POCKET = { clearance: 0.25 }

/** A pocket, placed from the middle of its bin. X grows to the right and Y grows downward. */
type Pocket = { name: string; x: number; y: number } & (
  | { type: 'rect'; width: number; height: number }
  | { type: 'circle'; diameter: number }
  | { type: 'polygon'; points: Array<{ x: number; y: number }> }
)

interface Bin {
  name: string
  /**
   * The cell its lower-left corner is in, counted to the right and toward the back. The first
   * cell is the front left one of the baseplate the space is filled with, and with no space the
   * one at the canvas origin.
   */
  column: number
  row: number
  widthUnits: number
  depthUnits: number
  heightUnits: number
  /** Walls and floor only, which takes no pockets. */
  hollow?: true
  pockets: Pocket[]
  /**
   * An item of the pocket library, by its id: the bin gets as many pockets for it as fit, as
   * Fill bin adds them. The bin has no other pockets, since Fill bin takes an empty one.
   */
  fill?: string
}

/** The inside of what the bins go in, in mm. */
interface Space {
  width: number
  depth: number
}

/** A bin as the layout holds it. */
type BinGroup = LayoutGroup & { metadata: BinMetadata }

/**
 * `layout` with a space of this size and the baseplate that fills it, both as New project makes
 * them when it is given the size with "Fill with a baseplate" checked.
 */
function withFilledSpace(id: string, layout: LayoutSnapshotData, space: Space): LayoutSnapshotData {
  const filled = withSpace(layout, { ...space, fill: true, align: STARTING_ALIGN })
  // New project gives its baseplate an id of the moment.
  const baseplates = filled.baseplates.map((plate, index) => ({
    ...plate,
    id: `${id}-baseplate-${index + 1}`
  }))
  return { ...filled, baseplates }
}

/**
 * What Fill bin adds to `bin`, which is empty, for an item of the pocket library: one pocket
 * and the pattern of it, at the spacing the library starts with. `shapes` is every shape the
 * layout has so far, which the pocket is named after.
 */
function fillFromLibrary(
  bin: BinGroup,
  itemId: string,
  shapes: LayoutShape[],
  config: GridfinityConfig
): { shape: LayoutShape; pattern: LayoutPattern | null } {
  const item = POCKET_LIBRARY.find((entry) => entry.id === itemId)
  if (!item) throw new Error(`The pocket library has no item with the id ${itemId}.`)
  const layout = { kind: 'fill', spacing: MIN_SPACING } as const
  const result = planPocketsIn(bin, item, layout, config, aroundEmptyBin(shapes))
  if (!result.ok) throw new Error(`${bin.metadata.name}: ${result.problem}`)
  return plannedItems(result.plan, bin, {
    shape: `${bin.id}-shape-${bin.childIds.length + 1}`,
    pattern: `${bin.id}-pattern-1`
  })
}

function project(
  id: string,
  name: string,
  description: string,
  bins: Bin[],
  space?: Space
): ProjectData {
  const data = createEmptyProject(name)
  data.settings.description = description
  if (space) data.layoutSnapshot = withFilledSpace(id, data.layoutSnapshot, space)
  const unit = data.gridfinity.baseUnit
  // The lower-left corner of the first cell. A baseplate's is off the canvas origin, and the
  // grid is in line with it, so the bins stand in its cells.
  const first: { x: number; y: number } = data.layoutSnapshot.baseplates[0] ?? { x: 0, y: 0 }
  const groups: BinGroup[] = []
  const shapes: LayoutShape[] = []
  const patterns: LayoutPattern[] = []

  bins.forEach((bin, binIndex) => {
    const binId = `${id}-bin-${binIndex + 1}`
    const group: BinGroup = {
      id: binId,
      x: first.x + bin.column * unit,
      // Toward the back is up the canvas, where y is smaller.
      y: first.y - bin.row * unit,
      width: bin.widthUnits * unit,
      height: bin.depthUnits * unit,
      rotation: 0,
      childIds: [],
      style: { ...BIN_STYLE },
      metadata: {
        name: bin.name,
        widthUnits: bin.widthUnits,
        depthUnits: bin.depthUnits,
        heightUnits: bin.heightUnits,
        hasLip: true,
        ...(bin.hollow && { hollow: true })
      }
    }
    bin.pockets.forEach((pocket, pocketIndex) => {
      const shapeId = `${binId}-shape-${pocketIndex + 1}`
      group.childIds.push(shapeId)
      const common = {
        id: shapeId,
        x: pocket.x,
        y: pocket.y,
        ...SHAPE_STYLE,
        groupId: binId,
        metadata: { name: pocket.name, pocket: { ...POCKET } }
      }
      if (pocket.type === 'rect') {
        shapes.push({ ...common, type: 'rect', width: pocket.width, height: pocket.height })
      } else if (pocket.type === 'circle') {
        const radius = pocket.diameter / 2
        shapes.push({ ...common, type: 'circle', radiusX: radius, radiusY: radius })
      } else {
        shapes.push({ ...common, type: 'polygon', points: pocket.points.map((p) => ({ ...p })) })
      }
    })
    if (bin.fill) {
      const { shape, pattern } = fillFromLibrary(group, bin.fill, shapes, data.gridfinity)
      group.childIds.push(shape.id)
      shapes.push(shape)
      if (pattern) patterns.push(pattern)
    }
    groups.push(group)
  })

  data.layoutSnapshot.groups = groups
  data.layoutSnapshot.shapes = shapes
  data.layoutSnapshot.patterns = patterns
  return data
}

/**
 * A desk drawer 220 mm wide and 180 mm deep inside, which a baseplate of 5 by 4 cells fills.
 * Five bins stand on its three front rows, and the back row is free.
 */
const DESK_DRAWER: Space = { width: 220, depth: 180 }

function deskDrawer(): Bin[] {
  const bin = { heightUnits: 3, pockets: [] }
  return [
    {
      ...bin,
      name: 'Pens',
      column: 0,
      row: 0,
      widthUnits: 4,
      depthUnits: 1,
      // Two slots, each the length of the bin.
      pockets: [
        { type: 'rect', name: 'Pens', width: 156, height: 13, x: 0, y: -8.5 },
        { type: 'rect', name: 'Pencils', width: 156, height: 13, x: 0, y: 8.5 }
      ]
    },
    {
      ...bin,
      name: 'Glue stick',
      column: 4,
      row: 0,
      widthUnits: 1,
      depthUnits: 1,
      pockets: [{ type: 'circle', name: 'Glue stick', diameter: 30, x: 0, y: 0 }]
    },
    {
      ...bin,
      name: 'Tape',
      column: 0,
      row: 1,
      widthUnits: 2,
      depthUnits: 2,
      pockets: [{ type: 'circle', name: 'Tape', diameter: 64, x: 0, y: 0 }]
    },
    {
      ...bin,
      name: 'Clips and pins',
      column: 2,
      row: 1,
      widthUnits: 1,
      depthUnits: 2,
      pockets: [
        { type: 'rect', name: 'Pins', width: 30, height: 32, x: 0, y: -19 },
        { type: 'rect', name: 'Clips', width: 30, height: 32, x: 0, y: 19 }
      ]
    },
    // A pad of notes is 76 mm square: it takes the whole inside of a bin with no pockets.
    {
      ...bin,
      name: 'Sticky notes',
      column: 3,
      row: 1,
      widthUnits: 2,
      depthUnits: 2,
      hollow: true
    }
  ]
}

/**
 * A bin for each size of battery, side by side. Each has as many pockets as fit, which the
 * library adds as one pocket and a pattern of it.
 */
function batteryTray(): Bin[] {
  const bin = { row: 0, depthUnits: 2, heightUnits: 3, pockets: [] }
  return [
    { ...bin, name: 'AA', column: 0, widthUnits: 2, fill: 'aa' },
    { ...bin, name: 'AAA', column: 2, widthUnits: 1, fill: 'aaa' }
  ]
}

/** A row of round pockets, spaced evenly and centered on the bin. */
function socketRow(label: string, diameters: number[], pitch: number, y: number): Pocket[] {
  const start = (-(diameters.length - 1) * pitch) / 2
  return diameters.map((diameter, i) => ({
    type: 'circle',
    name: `${label} ${diameter} mm`,
    diameter,
    x: start + i * pitch,
    y
  }))
}

function socketTray(): Bin[] {
  return [
    {
      name: 'Sockets',
      column: 0,
      row: 0,
      widthUnits: 4,
      depthUnits: 2,
      heightUnits: 3,
      pockets: [
        ...socketRow('Small', [12, 12, 12, 12, 12, 12, 12, 12], 18, -19),
        ...socketRow('Large', [17, 18, 19, 20, 22, 24], 26, 17)
      ]
    }
  ]
}

function dividedTray(): Bin[] {
  const columns = [-39, 0, 39]
  const rows = [-18.5, 18.5]
  const pockets: Pocket[] = rows.flatMap((y, row) =>
    columns.map((x, column) => ({
      type: 'rect' as const,
      name: `Compartment ${row * columns.length + column + 1}`,
      width: 36,
      height: 34,
      x,
      y
    }))
  )
  return [
    {
      name: 'Small parts',
      column: 0,
      row: 0,
      widthUnits: 3,
      depthUnits: 2,
      heightUnits: 3,
      pockets
    }
  ]
}

function toolTray(): Bin[] {
  return [
    {
      name: 'Tools',
      column: 0,
      row: 0,
      widthUnits: 3,
      depthUnits: 2,
      heightUnits: 3,
      pockets: [
        {
          type: 'polygon',
          name: 'Knife',
          x: 0,
          y: -20,
          points: [
            { x: -50, y: -10 },
            { x: 15, y: -13 },
            { x: 50, y: -5 },
            { x: 50, y: 9 },
            { x: -50, y: 13 }
          ]
        },
        { type: 'circle', name: 'Tape', diameter: 30, x: -38, y: 20 },
        { type: 'rect', name: 'Bits', width: 60, height: 24, x: 22, y: 20 }
      ]
    },
    {
      name: 'Spares',
      // One grid unit clear of the first bin.
      column: 4,
      row: 0,
      widthUnits: 1,
      depthUnits: 2,
      heightUnits: 3,
      pockets: [
        { type: 'rect', name: 'Blades', width: 30, height: 30, x: 0, y: -19 },
        { type: 'rect', name: 'Screws', width: 30, height: 30, x: 0, y: 19 }
      ]
    }
  ]
}

function example(
  id: string,
  name: string,
  description: string,
  bins: () => Bin[],
  space?: Space
): ExampleProject {
  return { id, name, description, build: () => project(id, name, description, bins(), space) }
}

export const EXAMPLE_PROJECTS: ExampleProject[] = [
  example(
    'desk-drawer',
    'Desk drawer',
    'A space, its baseplate and five bins',
    deskDrawer,
    DESK_DRAWER
  ),
  example(
    'battery-tray',
    'Battery tray',
    'AA and AAA pockets from the library, as patterns',
    batteryTray
  ),
  example('socket-tray', 'Socket tray', 'Round pockets in two rows', socketTray),
  example('divided-tray', 'Divided tray', 'Six compartments for small parts', dividedTray),
  example('tool-tray', 'Tool tray', 'Two bins with mixed shapes', toolTray)
]
