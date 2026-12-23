/**
 * Baseplates (spec 014): the grids bins stand on, as they are saved in a project file, and the
 * rules about them that hold on the canvas and in a file alike.
 */

/** Solid frame outside the cells on each side, in mm. */
export interface BaseplatePadding {
  left: number
  right: number
  front: number
  back: number
}

/** Holes for magnets at the four corners of each cell, in mm. */
export interface MagnetHolesFeature {
  type: 'magnetHoles'
  diameter: number
  depth: number
}

/** Countersunk holes that screw the plate to a drawer, in the middle of cells, in mm. */
export interface DrawerScrewHolesFeature {
  type: 'drawerScrewHoles'
  diameter: number
  headDiameter: number
  /** Every cell, or every other one. */
  cells: 'all' | 'alternate'
}

/** Holes under the screws of the bins that stand on the plate, in mm. */
export interface BinScrewHolesFeature {
  type: 'binScrewHoles'
  diameter: number
}

export type BaseplateFeature = MagnetHolesFeature | DrawerScrewHolesFeature | BinScrewHolesFeature

/** Where a plate is split, as counts of cells from its left and front edges, in order. */
export interface BaseplateCuts {
  x: number[]
  y: number[]
}

export interface LayoutBaseplateData {
  id: string
  name?: string
  /** Lower-left corner of the cells, as a group's. The padding is outside it. */
  x: number
  y: number
  widthUnits: number
  depthUnits: number
  padding: BaseplatePadding
  /** At most one of each type. */
  features: BaseplateFeature[]
  /** Absent when the plate is in one piece. */
  cuts?: BaseplateCuts
}

/** The drawer or tray the baseplates go in, in mm. `x`, `y` is its lower-left corner. */
export interface DrawerData {
  x: number
  y: number
  width: number
  depth: number
  /** Left free on every side. */
  clearance: number
}

/** Choices about baseplates that hold for the whole project. Not part of undo. */
export interface BaseplateSettings {
  /** Moving or copying a baseplate takes the bins on it along. */
  moveContents: boolean
}

export const DEFAULT_BASEPLATE_SETTINGS: BaseplateSettings = { moveContents: true }

export const NO_PADDING: BaseplatePadding = { left: 0, right: 0, front: 0, back: 0 }

// ─── On the canvas ──────────────────────────────────────────────────

/** Y grows downward, so `minY` is the back edge. */
export interface BaseplateRect {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** The whole plate, its padding included. `unit` is the size of a cell. */
export function outerRect(plate: LayoutBaseplateData, unit: number): BaseplateRect {
  const { left, right, front, back } = plate.padding
  return {
    minX: plate.x - left,
    maxX: plate.x + plate.widthUnits * unit + right,
    minY: plate.y - plate.depthUnits * unit - back,
    maxY: plate.y + front
  }
}

/** The ids of plates that cover part of another. Edges that touch do not count. */
export function overlappingBaseplates(
  plates: readonly LayoutBaseplateData[],
  unit: number
): Set<string> {
  const near = 1e-6
  const found = new Set<string>()
  const rects = plates.map((plate) => outerRect(plate, unit))
  rects.forEach((a, i) => {
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j]
      const apart =
        a.maxX <= b.minX + near ||
        b.maxX <= a.minX + near ||
        a.maxY <= b.minY + near ||
        b.maxY <= a.minY + near
      if (apart) continue
      found.add(plates[i].id)
      found.add(plates[j].id)
    }
  })
  return found
}

/**
 * `plate` at another size and place. A cut stays where it is on the canvas, and goes when it is
 * no longer inside the plate.
 */
export function resizedBaseplate(
  plate: LayoutBaseplateData,
  to: Pick<LayoutBaseplateData, 'x' | 'y' | 'widthUnits' | 'depthUnits'>,
  unit: number
): LayoutBaseplateData {
  const { cuts, ...rest } = plate
  const next = { ...rest, ...to }
  if (!cuts) return next
  const moved = (at: number[], cells: number, units: number): number[] =>
    at.map((cut) => cut + cells).filter((cut) => cut > 0 && cut < units)
  const x = moved(cuts.x, Math.round((plate.x - to.x) / unit), to.widthUnits)
  const y = moved(cuts.y, Math.round((to.y - plate.y) / unit), to.depthUnits)
  return x.length + y.length > 0 ? { ...next, cuts: { x, y } } : next
}

// ─── Checking a file ────────────────────────────────────────────────

type AddError = (field: string, message: string, value?: unknown) => void

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isWhole = (value: unknown): value is number => Number.isInteger(value)

/** What each type of feature must have beyond its `type`: lengths above 0, and choices. */
const FEATURE_FIELDS: Record<
  BaseplateFeature['type'],
  { lengths: string[]; choices?: Record<string, readonly string[]> }
> = {
  magnetHoles: { lengths: ['diameter', 'depth'] },
  drawerScrewHoles: {
    lengths: ['diameter', 'headDiameter'],
    choices: { cells: ['all', 'alternate'] }
  },
  binScrewHoles: { lengths: ['diameter'] }
}

/** Check one baseplate's own fields, except its id. */
export function validateBaseplate(
  field: string,
  plate: Record<string, unknown>,
  add: AddError
): void {
  if (plate.name !== undefined && typeof plate.name !== 'string') {
    add(`${field}.name`, 'name must be text', plate.name)
  }
  for (const name of ['x', 'y']) {
    if (!isNumber(plate[name])) add(`${field}.${name}`, `${name} must be a number`, plate[name])
  }
  for (const name of ['widthUnits', 'depthUnits']) {
    const units = plate[name]
    if (!isWhole(units) || units < 1) {
      add(`${field}.${name}`, `${name} must be a whole number of at least 1`, units)
    }
  }

  const padding = plate.padding
  if (!isRecord(padding)) add(`${field}.padding`, 'padding must be an object', padding)
  else {
    for (const side of Object.keys(NO_PADDING)) {
      const width = padding[side]
      if (!isNumber(width) || width < 0) {
        add(`${field}.padding.${side}`, `${side} must be a number of at least 0`, width)
      }
    }
  }

  if (!Array.isArray(plate.features)) {
    add(`${field}.features`, 'features must be a list', plate.features)
  } else {
    const types = new Set<unknown>()
    plate.features.forEach((feature: unknown, i) => {
      validateFeature(`${field}.features[${i}]`, feature, types, add)
    })
  }

  const cuts = plate.cuts
  if (cuts === undefined) return
  if (!isRecord(cuts)) return add(`${field}.cuts`, 'cuts must be an object', cuts)
  for (const [axis, units] of [
    ['x', plate.widthUnits],
    ['y', plate.depthUnits]
  ] as const) {
    const at = cuts[axis]
    const sound =
      Array.isArray(at) &&
      at.every(
        (cut, i) => isWhole(cut) && cut > (i === 0 ? 0 : at[i - 1]) && cut < (units as number)
      )
    if (!sound) {
      add(`${field}.cuts.${axis}`, `${axis} must list whole cells inside the baseplate, in order`)
    }
  }
}

/** Check one feature. `types` holds the types met before it on the plate. */
function validateFeature(
  field: string,
  feature: unknown,
  types: Set<unknown>,
  add: AddError
): void {
  if (!isRecord(feature)) return add(field, 'A feature must be an object', feature)
  const type = feature.type
  if (typeof type !== 'string' || !Object.hasOwn(FEATURE_FIELDS, type)) {
    // Not ignored: the plate would come out without what the file says it has.
    add(`${field}.type`, `type must be one of: ${Object.keys(FEATURE_FIELDS).join(', ')}`, type)
    return
  }
  if (types.has(type)) add(`${field}.type`, `The baseplate has ${type} twice`, type)
  types.add(type)

  const { lengths, choices = {} } = FEATURE_FIELDS[type as BaseplateFeature['type']]
  for (const name of lengths) {
    const length = feature[name]
    if (!isNumber(length) || length <= 0) {
      add(`${field}.${name}`, `${name} must be a number greater than 0`, length)
    }
  }
  for (const [name, allowed] of Object.entries(choices)) {
    if (!allowed.includes(feature[name] as string)) {
      add(`${field}.${name}`, `${name} must be one of: ${allowed.join(', ')}`, feature[name])
    }
  }
}

/** Check the drawer. */
export function validateDrawer(field: string, drawer: unknown, add: AddError): void {
  if (!isRecord(drawer)) return add(field, 'drawer must be an object', drawer)
  for (const name of ['x', 'y']) {
    if (!isNumber(drawer[name])) add(`${field}.${name}`, `${name} must be a number`, drawer[name])
  }
  for (const name of ['width', 'depth']) {
    const length = drawer[name]
    if (!isNumber(length) || length <= 0) {
      add(`${field}.${name}`, `${name} must be a number greater than 0`, length)
    }
  }
  if (!isNumber(drawer.clearance) || drawer.clearance < 0) {
    add(`${field}.clearance`, 'clearance must be a number of at least 0', drawer.clearance)
  }
}
