/**
 * The drawer the baseplates go in (spec 014): lining them up in it, filling it with one, and
 * padding them out to its sides. The canvas grid follows a baseplate that is lined up, so bins
 * keep snapping to the cells they stand in.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import { offGrid, onGrid } from '@/layout-engine/input-math'
import type { GridConfig, LayoutBaseplate } from '@/layout-engine/types'
import { BASEPLATE_LIMITS, NO_PADDING } from '../../../shared/baseplates'
import type { BaseplatePadding, BaseplateRect, DrawerData } from '../../../shared/baseplates'
import { numberText } from '../../../shared/file-limits'
import { addBaseplate, boxAround } from './baseplates'
import { baseplatesPhrase } from './describe-change'
import type { NewBin } from './new-bin'
import { flushPendingCommits } from './pending-commits'
import { withStepName } from './step-name'

/** Where baseplates go in the drawer along each axis, and so where the space left over is. */
export interface DrawerAlign {
  across: 'left' | 'center' | 'right'
  deep: 'front' | 'middle' | 'back'
}

/** Where baseplates go in the space until a person chooses another place. */
export const STARTING_ALIGN: DrawerAlign = { across: 'center', deep: 'middle' }

/** How much of the space left over goes before what is placed: on its left, or behind it. */
const SHARE_BEFORE = { left: 0, center: 0.5, right: 1, back: 0, middle: 0.5, front: 1 } as const

/** Lengths nearer than this are the same, in mm. */
const NEAR = 1e-6

/** Millimeters without the noise that sums of fractions leave in the last digits. */
const tidy = (mm: number): number => Math.round(mm * 1e6) / 1e6 + 0

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/** The size a drawer starts with, in mm. As auto-arrange has it. */
const NEW_DRAWER = { width: 400, depth: 300, clearance: 0.5 }

/**
 * A drawer to start with, with its lower-left corner at the baseplates there are, or else at the
 * canvas origin. It is `size` inside, or the size a drawer starts with when none is given, and
 * has the clearance one starts with either way.
 */
export function newDrawer(
  plates: readonly LayoutBaseplate[],
  unit: number,
  size: { width: number; depth: number } = NEW_DRAWER
): DrawerData {
  const { width, depth } = size
  const { clearance } = NEW_DRAWER
  if (plates.length === 0) return { x: 0, y: 0, width, depth, clearance }
  const { minX, maxY } = boxAround(plates, unit)
  const limit = BASEPLATE_LIMITS.position
  return {
    x: clamp(minX - clearance, -limit, limit),
    y: clamp(maxY + clearance, -limit, limit),
    width,
    depth,
    clearance
  }
}

/** The drawer less its clearance: what the baseplates may take up. */
function roomIn({ x, y, width, depth, clearance }: DrawerData): BaseplateRect {
  return {
    minX: x + clearance,
    maxX: x + width - clearance,
    minY: y - depth + clearance,
    maxY: y - clearance
  }
}

/** Where something `length` long starts between `from` and `to`. */
const startIn = (share: number, from: number, to: number, length: number): number =>
  from + (to - from - length) * share

/** `by`, as near as it can be with every one of `from` still within the limits on position. */
function withinLimits(from: number[], by: number): number {
  const limit = BASEPLATE_LIMITS.position
  return clamp(by, -limit - Math.min(...from), limit - Math.max(...from))
}

/** How far to move these baseplates so that a box around part of them lines up with the room. */
function shiftTo(
  plates: readonly LayoutBaseplate[],
  box: BaseplateRect,
  room: BaseplateRect,
  align: Partial<DrawerAlign>
): { dx: number; dy: number } {
  const { across, deep } = align
  const dx = across
    ? startIn(SHARE_BEFORE[across], room.minX, room.maxX, box.maxX - box.minX) - box.minX
    : 0
  const dy = deep
    ? startIn(SHARE_BEFORE[deep], room.minY, room.maxY, box.maxY - box.minY) - box.minY
    : 0
  const shift = {
    dx: withinLimits(
      plates.map((plate) => plate.x),
      dx
    ),
    dy: withinLimits(
      plates.map((plate) => plate.y),
      dy
    )
  }
  // In line already but for rounding is in line.
  return {
    dx: Math.abs(shift.dx) < NEAR ? 0 : shift.dx,
    dy: Math.abs(shift.dy) < NEAR ? 0 : shift.dy
  }
}

/**
 * How far to move baseplates, taken together with their padding, to line them up in the drawer
 * less its clearance. An axis that `align` leaves out stays as it is.
 */
export function alignShift(
  plates: readonly LayoutBaseplate[],
  drawer: DrawerData,
  align: Partial<DrawerAlign>,
  unit: number
): { dx: number; dy: number } {
  return shiftTo(plates, boxAround(plates, unit), roomIn(drawer), align)
}

/** The largest baseplate that fits in the drawer less its clearance, or why there is none. */
export function planFill(
  drawer: DrawerData,
  align: DrawerAlign,
  unit: number
): NewBin | { problem: string } {
  const room = roomIn(drawer)
  const cells = (length: number): number =>
    Math.min(BASEPLATE_LIMITS.cells, Math.floor((length + NEAR) / unit))
  const widthUnits = cells(room.maxX - room.minX)
  const depthUnits = cells(room.maxY - room.minY)
  if (widthUnits < 1 || depthUnits < 1) {
    return {
      problem: `No ${numberText(unit)} mm cell fits in the space. Make the space larger or its clearance smaller.`
    }
  }
  const { position } = BASEPLATE_LIMITS
  const depth = depthUnits * unit
  const x = startIn(SHARE_BEFORE[align.across], room.minX, room.maxX, widthUnits * unit)
  const back = startIn(SHARE_BEFORE[align.deep], room.minY, room.maxY, depth)
  return {
    x: clamp(tidy(x), -position, position),
    y: clamp(tidy(back + depth), -position, position),
    widthUnits,
    depthUnits
  }
}

export interface PadPlan {
  dx: number
  dy: number
  /** The padding of each baseplate, in the order they were given. */
  padding: BaseplatePadding[]
}

/**
 * How to make baseplates fill the drawer less its clearance: their cells, taken together, go
 * where `align` puts them, and the ones along the outside get the space left on that side as
 * padding. A side between two of them gets none. Or why it can't be done. `plates` has at least
 * one: there is no box around none.
 */
export function planPad(
  plates: readonly LayoutBaseplate[],
  drawer: DrawerData,
  align: DrawerAlign,
  unit: number
): PadPlan | { problem: string } {
  const cellsOf = (plate: LayoutBaseplate): BaseplateRect =>
    boxAround([{ ...plate, padding: NO_PADDING }], unit)
  const cells = boxAround(
    plates.map((plate) => ({ ...plate, padding: NO_PADDING })),
    unit
  )
  const room = roomIn(drawer)
  const { dx, dy } = shiftTo(plates, cells, room, align)
  // What is left on each side once they are there.
  const left: BaseplatePadding = {
    left: tidy(cells.minX + dx - room.minX),
    right: tidy(room.maxX - cells.maxX - dx),
    back: tidy(cells.minY + dy - room.minY),
    front: tidy(room.maxY - cells.maxY - dy)
  }
  const sides = Object.values(left)
  if (sides.some((side) => side < 0)) {
    return {
      problem:
        plates.length === 1
          ? 'The baseplate doesn’t fit in the space. Remove cells or make the space larger.'
          : 'The baseplates don’t fit in the space. Remove cells or make the space larger.'
    }
  }
  if (sides.some((side) => side > BASEPLATE_LIMITS.padding)) {
    const most = numberText(BASEPLATE_LIMITS.padding)
    return { problem: `Padding can be ${most} mm at most. Add cells first.` }
  }
  const outside = (edge: number, of: number): boolean => Math.abs(edge - of) < NEAR
  return {
    dx,
    dy,
    padding: plates.map((plate) => {
      const own = cellsOf(plate)
      return {
        left: outside(own.minX, cells.minX) ? left.left : 0,
        right: outside(own.maxX, cells.maxX) ? left.right : 0,
        front: outside(own.maxY, cells.maxY) ? left.front : 0,
        back: outside(own.minY, cells.minY) ? left.back : 0
      }
    })
  }
}

/**
 * Where a corner of the canvas grid goes to be in line with a baseplate: the one nearest the
 * canvas origin. Null when the grid is in line with it already.
 */
export function gridOriginFor(
  plate: { x: number; y: number },
  grid: Pick<GridConfig, 'size' | 'origin'>
): { x: number; y: number } | null {
  const { dx, dy } = offGrid(plate, grid)
  if (dx === 0 && dy === 0) return null
  const near = (at: number): number => at - onGrid(at, grid.size, 0)
  return { x: near(plate.x), y: near(plate.y) }
}

/** Put the canvas grid in line with a baseplate, when it isn't. */
function followWithGrid(engine: LayoutEngine, id: string): void {
  const plate = engine.getBaseplate(id)
  const origin = plate && gridOriginFor(plate, engine.getGridConfig())
  if (origin) engine.setGridOrigin(origin)
}

const platesOf = (engine: LayoutEngine, ids: readonly string[]): LayoutBaseplate[] =>
  ids.flatMap((id) => engine.getBaseplate(id) ?? [])

/** Line these baseplates up in the drawer, with the bins that go along. One undo step. */
export function alignInDrawer(
  engine: LayoutEngine,
  ids: readonly string[],
  align: Partial<DrawerAlign>
): void {
  const drawer = engine.getDrawer()
  const plates = platesOf(engine, ids)
  if (!drawer || plates.length === 0) return
  const { dx, dy } = alignShift(plates, drawer, align, engine.getGridConfig().size)
  engine.batch(() => {
    if (engine.moveBaseplates(ids, dx, dy)) followWithGrid(engine, plates[0].id)
  })
}

/**
 * Add the largest baseplate that fits in the drawer, and select it. One undo step. Returns its
 * id, or null when none fits or there is no drawer.
 */
export function fillDrawer(engine: LayoutEngine, align: DrawerAlign): string | null {
  const drawer = engine.getDrawer()
  const plan = drawer && planFill(drawer, align, engine.getGridConfig().size)
  if (!plan || 'problem' in plan) return null
  // Here, not only in `addBaseplate`: in the batch it would be part of this step.
  flushPendingCommits()
  let id: string | null = null
  engine.batch(() => {
    id = addBaseplate(engine, plan)
    followWithGrid(engine, id)
  })
  return id
}

/** Pad these baseplates out to the drawer, with the bins that go along. One undo step. */
export function padToDrawer(
  engine: LayoutEngine,
  ids: readonly string[],
  align: DrawerAlign
): void {
  const drawer = engine.getDrawer()
  const plates = platesOf(engine, ids)
  if (!drawer || plates.length === 0) return
  const plan = planPad(plates, drawer, align, engine.getGridConfig().size)
  if ('problem' in plan) return
  withStepName(`Pad ${baseplatesPhrase(plates)}`, () =>
    engine.batch(() => {
      if (!engine.moveBaseplates(ids, plan.dx, plan.dy)) return
      plates.forEach(({ id }, i) => engine.updateBaseplate(id, { padding: plan.padding[i] }))
      followWithGrid(engine, plates[0].id)
    })
  )
}
