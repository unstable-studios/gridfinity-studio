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
import { editedValue } from './selection-fields'

type Axis = 'x' | 'y'

/** Where X and Y are measured from, and which point of each shape they are. */
export interface PositionView {
  frame: PositionFrame
  point: ReferencePoint
}

/** Where a shape or a group is, what its position is measured from, and its shapes. */
interface Placed {
  position: Pick<LayoutShape, 'groupId' | 'x' | 'y'>
  bin: LayoutGroup | undefined
  /** How far the reference point is from the position. */
  offset: Point
  shown: Point
  shapes: Array<{ id: string; x: number; y: number }>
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
    return [{ position, bin, offset, shown, shapes: shapes.map(({ id, x, y }) => ({ id, x, y })) }]
  })
}

/** The positions shapes and groups are shown at in `view`, and the range each can be typed in. */
export function shownPositions(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  view: PositionView
): Array<{ shown: Point; limits: { min: Point; max: Point } | null }> {
  return placedIn(engine, blocks, view).map(({ position, bin, offset, shown }) => ({
    shown,
    limits: shownPositionLimits(position, bin, view.frame, offset)
  }))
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
      for (const { position, bin, offset, shown, shapes } of open.starts) {
        const limits = shownPositionLimits(position, bin, frame, offset)
        const reach = typedReach(shown[axis])
        const target = clamp(
          editedValue(how, value, shown[axis], first),
          limits?.min[axis] ?? -reach,
          limits?.max[axis] ?? reach
        )
        const stored = toStoredPosition({ [axis]: target }, position, bin, frame, offset)
        const by = stored[axis]! - position[axis]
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
