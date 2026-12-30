/**
 * Baseplates (spec 014): the grids bins stand on, as they are saved in a project file, and the
 * rules about them that hold on the canvas and in a file alike.
 */

import { BASEPLATE_FEATURES } from './baseplate-features'
import { FILE_LIMITS, numberText } from './file-limits'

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

/**
 * The drawer's id in the selection. There is one drawer and the file gives it no id, so this one
 * is fixed, and never written to a project file: the validator refuses a file that uses it.
 */
export const DRAWER_ID = '__drawer__'

/** Choices about baseplates that hold for the whole project. Not part of undo. */
export interface BaseplateSettings {
  /** Moving or copying a baseplate takes the bins on it along. */
  moveContents: boolean
}

export const DEFAULT_BASEPLATE_SETTINGS: BaseplateSettings = { moveContents: true }

export const NO_PADDING: BaseplatePadding = { left: 0, right: 0, front: 0, back: 0 }

/**
 * The most a baseplate can be, well past what anyone could build: 100 cells are 4.2 m at 42 mm.
 * A file with one past them is refused, so nothing in the app may make one. Lowering a limit
 * would refuse files people have saved.
 */
export const BASEPLATE_LIMITS = {
  /** Cells along each side. */
  cells: 100,
  /** How far `x` and `y` can be from 0, in mm. Also the most a drawer can be. */
  position: 100_000,
  /** Padding on each side, and a drawer's clearance, in mm. */
  padding: 1_000
} as const

/**
 * The smallest base unit a baseplate is built for, in mm. The socket's profile takes 5.7 mm of
 * a cell, so below this nothing is left of the opening.
 */
export const BASEPLATE_LEAST_UNIT = 6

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

/** `value`, or the end of `min` to `max` it is past. */
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/**
 * How far to move `plates` to be as near to `dx`, `dy` as whole cells and the limits on
 * position allow. They keep their arrangement.
 */
export function shiftWithinLimits(
  plates: readonly Pick<LayoutBaseplateData, 'x' | 'y'>[],
  dx: number,
  dy: number,
  unit: number
): { dx: number; dy: number } {
  const limit = BASEPLATE_LIMITS.position
  const along = (from: number[], by: number): number => {
    const cells = clamp(
      Math.round(by / unit),
      Math.ceil((-limit - Math.min(...from)) / unit),
      Math.floor((limit - Math.max(...from)) / unit)
    )
    const fits = (count: number): boolean =>
      from.every((at) => Math.abs(at + count * unit) <= limit)
    // Rounding can put the last cell just past the limit, and the one before it is not.
    return ([cells, cells - Math.sign(cells)].find(fits) ?? 0) * unit
  }
  return {
    dx: along(
      plates.map((plate) => plate.x),
      dx
    ),
    dy: along(
      plates.map((plate) => plate.y),
      dy
    )
  }
}

/**
 * One direction of a resize: the cells there are after it, within the limits, and the corner's
 * place. `corner` is `edge + units × unit` while the edge across from it stays put.
 */
function resizedAlong(
  units: number,
  to: number,
  corner: number,
  edge: number | null,
  unit: number
): { units: number; corner: number } {
  const limit = BASEPLATE_LIMITS.position
  const wanted = clamp(to, 1, BASEPLATE_LIMITS.cells)
  if (edge === null) return { units: wanted, corner }
  // The size it has is within the limits, though rounding can put a corner at one just past it.
  const least = Math.min(units, Math.ceil((-limit - edge) / unit))
  const most = Math.max(units, Math.floor((limit - edge) / unit))
  const next = clamp(wanted, least, most)
  const moved = edge + next * unit
  return next === units || Math.abs(moved) > limit
    ? { units, corner }
    : { units: next, corner: moved }
}

/**
 * `plate` at another size and place, as near as the limits allow. A cut stays where it is on the
 * canvas, and goes when it is no longer inside the plate.
 */
export function resizedBaseplate(
  plate: LayoutBaseplateData,
  to: Pick<LayoutBaseplateData, 'x' | 'y' | 'widthUnits' | 'depthUnits'>,
  unit: number
): LayoutBaseplateData {
  const { cuts, ...rest } = plate
  // The corner moves when the left or front edge is what moves: then the other one stays.
  const right = plate.x + plate.widthUnits * unit
  const back = plate.y - plate.depthUnits * unit
  const across = resizedAlong(
    plate.widthUnits,
    to.widthUnits,
    -plate.x,
    to.x === plate.x ? null : -right,
    unit
  )
  const deep = resizedAlong(
    plate.depthUnits,
    to.depthUnits,
    plate.y,
    to.y === plate.y ? null : back,
    unit
  )
  const next = {
    ...rest,
    // Not -0, which is not the same as 0 once saved and opened again.
    x: 0 - across.corner,
    y: deep.corner,
    widthUnits: across.units,
    depthUnits: deep.units
  }
  if (!cuts) return next
  const moved = (at: number[], cells: number, count: number): number[] =>
    at.map((cut) => cut + cells).filter((cut) => cut > 0 && cut < count)
  const x = moved(cuts.x, Math.round((plate.x - next.x) / unit), next.widthUnits)
  const y = moved(cuts.y, Math.round((next.y - plate.y) / unit), next.depthUnits)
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

/** ", not 1e-9" to end a message about a number, nothing for what isn't one. */
const found = (value: unknown): string =>
  typeof value === 'number' ? `, not ${numberText(value)}` : ''

/** Check one baseplate's own fields, except its id. */
export function validateBaseplate(
  field: string,
  plate: Record<string, unknown>,
  add: AddError
): void {
  if (plate.name !== undefined && typeof plate.name !== 'string') {
    add(`${field}.name`, 'name must be text', plate.name)
  }
  const { cells, position, padding: most } = BASEPLATE_LIMITS
  for (const name of ['x', 'y']) {
    const at = plate[name]
    if (!isNumber(at) || Math.abs(at) > position) {
      const range = `from -${numberText(position)} to ${numberText(position)}`
      add(`${field}.${name}`, `${name} must be a number ${range}${found(at)}`, at)
    }
  }
  for (const name of ['widthUnits', 'depthUnits']) {
    const units = plate[name]
    if (!isWhole(units) || units < 1 || units > cells) {
      add(
        `${field}.${name}`,
        `${name} must be a whole number from 1 to ${cells}${found(units)}`,
        units
      )
    }
  }

  const padding = plate.padding
  if (!isRecord(padding)) add(`${field}.padding`, 'padding must be an object', padding)
  else {
    for (const side of Object.keys(NO_PADDING)) {
      const width = padding[side]
      if (!isNumber(width) || width < 0 || width > most) {
        const range = `from 0 to ${numberText(most)}`
        add(`${field}.padding.${side}`, `${side} must be a number ${range}${found(width)}`, width)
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
  const module = BASEPLATE_FEATURES.find((known) => known.type === type)
  if (!module) {
    // Not ignored: the plate would come out without what the file says it has.
    const known = BASEPLATE_FEATURES.map((one) => one.type).join(', ')
    add(`${field}.type`, `type must be one of: ${known}`, type)
    return
  }
  if (types.has(type)) add(`${field}.type`, `The baseplate has ${type} twice`, type)
  types.add(type)

  for (const setting of module.fields) {
    const name = setting.key
    const value = feature[name]
    if (setting.kind === 'choice') {
      const allowed = setting.options.map((option) => option.value)
      if (!allowed.includes(value as string)) {
        add(`${field}.${name}`, `${name} must be one of: ${allowed.join(', ')}`, value)
      }
      continue
    }
    const { most } = FILE_LIMITS.hole
    if (!isNumber(value) || value <= 0 || value > most) {
      const range = `greater than 0, at most ${numberText(most)}`
      add(`${field}.${name}`, `${name} must be a number ${range}${found(value)}`, value)
    }
  }
}

/** Check the drawer. */
export function validateDrawer(field: string, drawer: unknown, add: AddError): void {
  if (!isRecord(drawer)) return add(field, 'drawer must be an object', drawer)
  const { position, padding } = BASEPLATE_LIMITS
  for (const name of ['x', 'y']) {
    const at = drawer[name]
    if (!isNumber(at) || Math.abs(at) > position) {
      const range = `from -${numberText(position)} to ${numberText(position)}`
      add(`${field}.${name}`, `${name} must be a number ${range}${found(at)}`, at)
    }
  }
  for (const name of ['width', 'depth']) {
    const length = drawer[name]
    if (!isNumber(length) || length <= 0 || length > position) {
      const range = `greater than 0, at most ${numberText(position)}`
      add(`${field}.${name}`, `${name} must be a number ${range}${found(length)}`, length)
    }
  }
  const { clearance } = drawer
  if (!isNumber(clearance) || clearance < 0 || clearance > padding) {
    const range = `from 0 to ${numberText(padding)}`
    add(`${field}.clearance`, `clearance must be a number ${range}${found(clearance)}`, clearance)
  }
}
