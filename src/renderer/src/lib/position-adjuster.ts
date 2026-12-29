/**
 * Moving shapes and groups of them (spec 016) by typing or scrubbing X or Y in the properties.
 *
 * Each step moves the shapes for live feedback. When the adjustment is finished the whole move
 * is replayed as one change, so it is a single undo step and each shape changes bin at most
 * once, at the end. A shape's position is relative to its bin, so changing bin part-way
 * through would change what the numbers mean.
 */
import type { LayoutEngine, LayoutGroup, LayoutShape } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import { boundsOf } from '@/layout-engine/arrange'
import { boxCenter, isCenterIn, isOverGroup } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import { blockBoxes } from '@/layout-engine/item-blocks'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import {
  boxPosition,
  referenceOffset,
  shownPositionLimits,
  toShownPosition,
  toStoredPosition
} from '@/layout-engine/position-frame'
import type { Point, PositionFrame, ReferencePoint } from '@/layout-engine/position-frame'
import { typedReach } from '../../../shared/file-limits'
import { shapeCopies } from './pattern-bounds'
import { editedValue } from './selection-fields'

type Axis = 'x' | 'y'

/** Where X and Y are measured from, and which point of each shape they are. */
export interface PositionView {
  frame: PositionFrame
  point: ReferencePoint
}

interface Limits {
  min: Point
  max: Point
}

/** Where a shape or a group is, what its position is measured from, and its shapes. */
interface Placed {
  position: Pick<LayoutShape, 'groupId' | 'x' | 'y'>
  bin: LayoutGroup | undefined
  /** How far the reference point is from the position. */
  offset: Point
  shown: Point
  /** The range it can be put in, or null for any. */
  limits: Limits | null
  shapes: Array<{ id: string; x: number; y: number }>
}

/** A difference in millimeters that is only a rounding error. */
const ROUNDING = 1e-6

/** How far the last copy of a pattern stays over the bin, in millimeters. */
const REACH = 1e-3

/**
 * The range a group can be put in relative to its bin, which always holds where it is. One of the
 * pockets whose center is in the bin, or of the copies that reach it, stays. The group's middle
 * stays in the bin too, on an axis where it is in it. Where it is outside, only the pockets limit
 * it: held to the bin, a small step would be a large one, and held to where it is, a step towards
 * the bin could not be taken back.
 */
function groupLimits(
  engine: LayoutEngine,
  shapeIds: readonly string[],
  bin: LayoutGroup,
  bounds: ShapeAABB,
  shown: Point,
  limits: Limits
): Limits {
  const [left, right, top, bottom] = [bin.x, bin.x + bin.width, bin.y - bin.height, bin.y]
  const min = { x: Math.min(limits.min.x, shown.x), y: Math.min(limits.min.y, shown.y) }
  const max = { x: Math.max(limits.max.x, shown.x), y: Math.max(limits.max.y, shown.y) }
  // With all of it in the bin, some of it is while its middle is.
  const isInside =
    bounds.minX >= left && bounds.maxX <= right && bounds.minY >= top && bounds.maxY <= bottom
  if (isInside) return { min, max }
  const cut = shapeIds.filter((id) => engine.getShape(id)?.groupId === bin.id)
  // As the engine keeps them in the bin (`isInBin`): a pocket by its center, and a pattern by any
  // copy that reaches it.
  const held = shapeCopies(engine, cut).flatMap(({ isPattern, boxes }) =>
    isPattern
      ? boxes
          .filter((box) => isOverGroup(box, bin))
          .map(({ minX, maxX, minY, maxY }) => ({
            minX: minX + REACH,
            maxX: maxX - REACH,
            minY: minY + REACH,
            maxY: maxY - REACH
          }))
      : boxes
          .filter((box) => isCenterIn(bin, box))
          .map(boxCenter)
          .map(({ x, y }) => ({ minX: x, maxX: x, minY: y, maxY: y }))
  )
  if (held.length === 0) return { min, max }
  const from = boundsOf(held)
  // Shown, Y is up.
  const cutMin = { x: shown.x + left - from.maxX, y: shown.y + from.minY - bottom }
  const cutMax = { x: shown.x + right - from.minX, y: shown.y + from.maxY - top }
  // Its middle can be on the edge and a rounding error outside.
  const isOut = (axis: Axis): boolean =>
    shown[axis] < limits.min[axis] - ROUNDING || shown[axis] > limits.max[axis] + ROUNDING
  const low = (axis: Axis): number =>
    Math.min(shown[axis], isOut(axis) ? cutMin[axis] : Math.max(min[axis], cutMin[axis]))
  const high = (axis: Axis): number =>
    Math.max(shown[axis], isOut(axis) ? cutMax[axis] : Math.min(max[axis], cutMax[axis]))
  return { min: { x: low('x'), y: low('y') }, max: { x: high('x'), y: high('y') } }
}

/** Where blocks are: a group by the box around all of it, copies included. */
function placedIn(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  view: PositionView
): Placed[] {
  const boxes = new Map(
    blockBoxes(
      engine,
      blocks.filter(({ isGroup }) => isGroup)
    ).map((box) => [box.id, box])
  )
  return blocks.flatMap((block) => {
    const shapes = block.shapeIds.flatMap((id) => engine.getShape(id) ?? [])
    if (shapes.length === 0) return []
    // The members of a group are in one bin at most, and some may be in none.
    const groupId = shapes.find((shape) => shape.groupId !== null)?.groupId
    const bin = groupId ? engine.getGroup(groupId) : undefined
    const bounds = block.isGroup ? boxes.get(block.id) : engine.getShapeBounds(shapes[0].id)
    if (block.isGroup && !bounds) return []
    const position = block.isGroup ? boxPosition(bounds!, bin) : { ...shapes[0] }
    const offset = referenceOffset(position, bin, bounds, view.point)
    const shown = toShownPosition(position, bin, view.frame, offset)
    const range = shownPositionLimits(position, bin, view.frame, offset)
    const limits =
      range && block.isGroup
        ? groupLimits(engine, block.shapeIds, bin!, bounds!, shown, range)
        : range
    const starts = shapes.map(({ id, x, y }) => ({ id, x, y }))
    return [{ position, bin, offset, shown, limits, shapes: starts }]
  })
}

/** The positions shapes and groups are shown at in `view`, and the range each can be typed in. */
export function shownPositions(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  view: PositionView
): Array<{ shown: Point; limits: Limits | null }> {
  return placedIn(engine, blocks, view).map(({ shown, limits }) => ({ shown, limits }))
}

export interface PositionAdjuster {
  /**
   * A live step of `axis` on shapes and groups. A typed value puts each of them there; a step
   * moves each by as much as it moves the first. A group moves as one.
   */
  adjust(blocks: readonly ItemBlock[], axis: Axis, value: number, how?: NumericChange): void
  /** `axis`'s adjustment has ended: record it as one change, if it is still the one open. */
  commit(axis: Axis): void
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export function positionAdjuster(engine: LayoutEngine, view: () => PositionView): PositionAdjuster {
  let open: { ids: string[]; axis: Axis; view: PositionView; starts: Placed[] } | null = null

  const finish = (): void => {
    const start = open
    open = null
    if (!start) return
    const moves: Array<{ id: string; x: number; y: number; dx: number; dy: number }> = []
    for (const { id, x, y } of start.starts.flatMap(({ shapes }) => shapes)) {
      const current = engine.getShape(id)
      if (!current) continue
      const dx = current.x - x
      const dy = current.y - y
      if (dx !== 0 || dy !== 0) moves.push({ id, x, y, dx, dy })
    }
    if (moves.length === 0) return
    engine.batch(() => {
      for (const { id, x, y } of moves) engine.updateShape(id, { x, y }, { transient: true })
      engine.translateShapes(moves.map(({ id, dx, dy }) => ({ id, dx, dy })))
    })
  }

  return {
    adjust(blocks, axis, value, how = 'stepped') {
      const ids = blocks.map(({ id }) => id)
      const isSame =
        open !== null && open.ids.length === ids.length && open.ids.every((id, i) => id === ids[i])
      if (open && (!isSame || open.axis !== axis)) finish()
      if (!open) {
        const now = view()
        open = { ids, axis, view: now, starts: placedIn(engine, blocks, now) }
      }
      const { frame } = open.view
      const first = open.starts[0]?.shown[axis] ?? 0
      for (const { position, bin, offset, shown, limits, shapes } of open.starts) {
        const reach = typedReach(shown[axis])
        const target = clamp(
          editedValue(how, value, shown[axis], first),
          limits?.min[axis] ?? -reach,
          limits?.max[axis] ?? reach
        )
        const stored = toStoredPosition({ [axis]: target }, position, bin, frame, offset)
        // Shown in one frame and set in another, the same place can be a rounding error off.
        const moved = stored[axis]! - position[axis]
        const by = Math.abs(moved) < ROUNDING ? 0 : moved
        for (const shape of shapes) {
          engine.updateShape(shape.id, { [axis]: shape[axis] + by }, { transient: true })
        }
      }
    },
    // A late end for X, as from the wheel's quiet timer after Y has started, leaves Y open.
    commit(axis) {
      if (open?.axis === axis) finish()
    }
  }
}
