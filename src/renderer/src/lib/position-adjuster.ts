/**
 * Moving one shape or several by typing or scrubbing X or Y in the properties.
 *
 * Each step moves the shapes for live feedback. When the adjustment is finished the whole move
 * is replayed as one change, so it is a single undo step and each shape changes bin at most
 * once, at the end. A shape's position is relative to its bin, so changing bin part-way
 * through would change what the numbers mean.
 */
import type { LayoutEngine, LayoutGroup, LayoutShape } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import {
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

type PositionEngine = Pick<
  LayoutEngine,
  'getShape' | 'getGroup' | 'getShapeBounds' | 'updateShape' | 'translateShapes' | 'batch'
>

/** A shape's bin, its reference point's offset, and so where it is shown. */
function shownOf(
  engine: PositionEngine,
  shape: LayoutShape,
  view: PositionView
): { bin: LayoutGroup | undefined; offset: Point; shown: Point } {
  const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
  const offset = referenceOffset(shape, bin, engine.getShapeBounds(shape.id), view.point)
  return { bin, offset, shown: toShownPosition(shape, bin, view.frame, offset) }
}

/** The position `shape` is shown at in `view`. */
export function shownPosition(
  engine: PositionEngine,
  shape: LayoutShape,
  view: PositionView
): Point {
  return shownOf(engine, shape, view).shown
}

export interface PositionAdjuster {
  /**
   * A live step of `axis` on the shapes `ids`. A typed value puts each of them there; a step
   * moves each by as much as it moves the first.
   */
  adjust(ids: readonly string[], axis: Axis, value: number, how?: NumericChange): void
  /** `axis`'s adjustment has ended: record it as one change, if it is still the one open. */
  commit(axis: Axis): void
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export function positionAdjuster(
  engine: PositionEngine,
  view: () => PositionView
): PositionAdjuster {
  let open: {
    ids: readonly string[]
    axis: Axis
    starts: Map<string, { x: number; y: number; shown: Point }>
  } | null = null

  const finish = (): void => {
    const start = open
    open = null
    if (!start) return
    const moves: Array<{ id: string; dx: number; dy: number }> = []
    for (const [id, from] of start.starts) {
      const current = engine.getShape(id)
      if (!current) continue
      const dx = current.x - from.x
      const dy = current.y - from.y
      if (dx !== 0 || dy !== 0) moves.push({ id, dx, dy })
    }
    if (moves.length === 0) return
    engine.batch(() => {
      for (const { id } of moves) {
        const from = start.starts.get(id)!
        engine.updateShape(id, { x: from.x, y: from.y }, { transient: true })
      }
      engine.translateShapes(moves)
    })
  }

  return {
    adjust(ids, axis, value, how = 'stepped') {
      const sameIds =
        open !== null && open.ids.length === ids.length && open.ids.every((id, i) => id === ids[i])
      if (open && (!sameIds || open.axis !== axis)) finish()
      const now = view()
      if (!open) {
        const starts = new Map<string, { x: number; y: number; shown: Point }>()
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (shape)
            starts.set(id, { x: shape.x, y: shape.y, shown: shownPosition(engine, shape, now) })
        }
        open = { ids, axis, starts }
      }
      const first = open.starts.get(ids[0])?.shown[axis] ?? 0
      for (const [id, start] of open.starts) {
        const shape = engine.getShape(id)
        if (!shape) continue
        const { bin, offset } = shownOf(engine, shape, now)
        const limits = shownPositionLimits(shape, bin, now.frame, offset)
        const reach = typedReach(start.shown[axis])
        const target = clamp(
          editedValue(how, value, start.shown[axis], first),
          limits?.min[axis] ?? -reach,
          limits?.max[axis] ?? reach
        )
        const stored = toStoredPosition({ [axis]: target }, shape, bin, now.frame, offset)
        engine.updateShape(id, stored, { transient: true })
      }
    },
    // A late end for X, as from the wheel's quiet timer after Y has started, leaves Y open.
    commit(axis) {
      if (open?.axis === axis) finish()
    }
  }
}
