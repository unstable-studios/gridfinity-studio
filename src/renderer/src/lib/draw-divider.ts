/**
 * Drawing a divider: which hollow bin it goes in, where its ends snap, and adding it.
 */
import type { LayoutEngine } from '@/layout-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { findContainingBinGroup } from '@/layout-engine/containment'
import { isHollowBin } from '@/layout-engine/bin-contents'
import { nextShapeName } from './shape-labels'
import {
  DEFAULT_DIVIDER_THICKNESS,
  MIN_DIVIDER_LENGTH,
  dividerFromEnds,
  keepInside,
  snapEnd
} from '../../../shared/dividers'
import type { Point } from '../../../shared/dividers'

export type Bin = LayoutGroup & { metadata: BinMetadata }

/** A divider's color on the canvas: the bin's walls, not a pocket. */
export const DIVIDER_FILL = 'rgba(161, 161, 170, 0.85)'
export const DIVIDER_STROKE = '#71717a'

/** The fine grid an end snaps to with Ctrl or Cmd held, in mm, as shapes are drawn. */
const FINE_SNAP = 1

/** Keys that change the divider being dragged: 45° steps, and the fine grid. */
export interface Keys {
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

/** The bin's center on the canvas: a divider is stored from it. */
export function binCenter(bin: LayoutGroup): Point {
  return { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
}

/** The hollow bin a divider started at `world` goes in, if any. */
export function dividerBin(engine: LayoutEngine, world: Point): Bin | null {
  const under = findContainingBinGroup(engine.getAllGroups(), world.x, world.y)
  if (under && isBinGroup(under) && isHollowBin(under)) return under
  const selected = engine.getSelectedIds()
  const group = selected.length === 1 ? engine.getGroup(selected[0]) : undefined
  return group && isBinGroup(group) && isHollowBin(group) ? group : null
}

/**
 * Where an end at `world` goes in `bin`, from the bin's center: on the fine grid with Ctrl or
 * Cmd, snapped to the walls or another divider, and inside the walls. With Shift and a
 * `start`, at a multiple of 45° from it.
 */
export function placeEnd(
  engine: LayoutEngine,
  bin: Bin,
  world: Point,
  keys: Keys,
  start?: Point
): Point {
  const center = binCenter(bin)
  const targets = engine.dividerTargets(bin.id)
  if (!targets) return { x: world.x - center.x, y: world.y - center.y }
  const fine = keys.ctrlKey || keys.metaKey
  const onGrid = (value: number): number =>
    fine ? Math.round(value / FINE_SNAP) * FINE_SNAP : value
  let p = { x: onGrid(world.x) - center.x, y: onGrid(world.y) - center.y }
  if (keys.shiftKey && start) {
    const step = Math.PI / 4
    const turn = Math.round(Math.atan2(p.y - start.y, p.x - start.x) / step) * step
    const length = Math.hypot(p.x - start.x, p.y - start.y)
    const along = { x: Math.cos(turn), y: Math.sin(turn) }
    // Stopped at the walls along the same line, so it keeps its angle.
    const { halfWidth, halfDepth } = targets.inside
    const room = (from: number, step: number, half: number): number =>
      Math.abs(step) < 1e-9 ? Infinity : ((step > 0 ? half : -half) - from) / step
    const most = Math.min(
      length,
      Math.max(0, room(start.x, along.x, halfWidth)),
      Math.max(0, room(start.y, along.y, halfDepth))
    )
    p = { x: start.x + along.x * most, y: start.y + along.y * most }
  } else {
    p = snapEnd(p, targets, engine.dividerReach()) ?? p
  }
  return keepInside(p, targets.inside)
}

/** Add a divider from `a` to `b` in `bin`, as one change, and select it. Null when too short. */
export function addDivider(engine: LayoutEngine, bin: Bin, a: Point, b: Point): string | null {
  const line = dividerFromEnds(a, b)
  if (line.length < MIN_DIVIDER_LENGTH) return null
  const center = binCenter(bin)
  const id = crypto.randomUUID()
  // Added in no bin at its place on the canvas, then put in the bin, which measures it from
  // the bin's center. One change, so one undo step.
  engine.batch(() => {
    engine.addShape({
      id,
      type: 'divider',
      x: center.x + line.x,
      y: center.y + line.y,
      rotation: line.rotation,
      length: line.length,
      thickness: DEFAULT_DIVIDER_THICKNESS,
      fill: DIVIDER_FILL,
      stroke: DIVIDER_STROKE,
      strokeWidth: 1,
      groupId: null,
      metadata: { name: nextShapeName(engine.getAllShapes(), 'divider') }
    })
    engine.addToGroup(id, bin.id)
  })
  engine.select([id])
  return id
}
