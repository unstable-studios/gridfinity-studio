/**
 * Arranging a bin's pockets (#600): into rows with equal gaps, inside the margin that keeps
 * the bin's wall and stacking lip whole (#620, `arrangeTarget`'s frame). With rotation
 * allowed, a pocket may turn a quarter turn to fit. A patterned pocket is arranged, and
 * turned, as a whole with its copies. Pockets that don't fit are left where they are. One
 * undo step.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import type { ShapeAABB } from '@/layout-engine/containment'
import { arrangeTarget, largestClearance } from '@/layout-engine/arrange-target'
import { quarterTurnAxes, quarterTurnRotation } from '@/layout-engine/quarter-turn'
import type { LayoutShape } from '@/layout-engine/types'
import { storedName } from './item-name'
import { patternsOfShape, wholeShapeBounds } from './pattern-bounds'
import { withStepName } from './step-name'
import { packRows } from './pack'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'

export interface PocketPlacement {
  id: string
  /** Where the box around the pocket goes: its left and its bottom, in mm, y down. */
  minX: number
  maxY: number
  turned: boolean
}

export interface PocketPlan {
  placements: PocketPlacement[]
  /** Pockets with no room, left where they are. */
  left: string[]
}

/**
 * The least gap between two pockets, and between a pocket and the margin: each is cut larger
 * than drawn by its clearance, and a wall as thick as the bin's own stays between them.
 */
export function pocketGap(clearance: number): number {
  return 2 * Math.max(0, clearance) + WALL_THICKNESS
}

/**
 * Where each pocket goes, given the boxes around them on the canvas and the frame they go
 * in, both y down. Rows are filled from the bottom of the frame up.
 */
export function planPocketRows(
  boxes: ReadonlyArray<{ id: string } & ShapeAABB>,
  frame: ShapeAABB,
  gap: number,
  allowRotation: boolean
): PocketPlan {
  const width = frame.maxX - frame.minX
  const height = frame.maxY - frame.minY
  if (width <= 0 || height <= 0) return { placements: [], left: boxes.map((b) => b.id) }
  const result = packRows(
    boxes.map((b) => ({ id: b.id, width: b.maxX - b.minX, height: b.maxY - b.minY })),
    { width, height, gap, allowRotation }
  )
  return {
    placements: result.placed.map(({ id, x, y, turned }) => ({
      id,
      minX: frame.minX + x,
      maxY: frame.maxY - y,
      turned
    })),
    left: result.unplaced
  }
}

/**
 * A pocket turned a quarter turn: a rectangle or an ellipse swaps its sides, as pockets do
 * when their bin turns (`quarterTurnShape`), and any other shape takes 90° more.
 */
function turnedPatch(shape: LayoutShape): Partial<LayoutShape> {
  if (shape.type === 'rect') return { width: shape.height, height: shape.width }
  if (shape.type === 'circle') return { radiusX: shape.radiusY, radiusY: shape.radiusX }
  return { rotation: quarterTurnRotation(shape.rotation) }
}

/**
 * Arrange the pockets of the bin `binId` into rows, as one change named for it ("Arrange 3 pockets").
 * Returns the stored names of the pockets with no room, which are left where they were
 * (undefined for one with no name), and whether allowing rotation would leave out fewer; or
 * null when the bin has no pockets. `tolerance` is the project's.
 */
export function arrangeBinPockets(
  engine: LayoutEngine,
  binId: string,
  allowRotation: boolean,
  tolerance: number
): { left: Array<string | undefined>; rotationWouldHelp: boolean } | null {
  const target = arrangeTarget(engine, [binId], tolerance)
  if (target?.kind !== 'binPockets' || !target.frame) return null
  const ids = target.boxes.map((box) => box.id)
  const gap = pocketGap(largestClearance(engine, ids))
  const plan = planPocketRows(target.boxes, target.frame, gap, allowRotation)
  const rotationWouldHelp =
    !allowRotation &&
    plan.left.length > 0 &&
    planPocketRows(target.boxes, target.frame, gap, true).left.length < plan.left.length
  const count = plan.placements.length
  withStepName(`Arrange ${count === 1 ? '1 pocket' : `${count} pockets`}`, () =>
    engine.batch(() => {
      for (const { id, turned } of plan.placements) {
        const shape = engine.getShape(id)
        if (!turned || !shape) continue
        engine.updateShape(id, turnedPatch(shape))
        for (const pattern of patternsOfShape(engine, id)) {
          engine.updatePattern(pattern.id, { axes: quarterTurnAxes(pattern.axes) })
        }
      }
      // Measured after turning: a shape that turns about its corner moves its box too.
      const placed = wholeShapeBounds(
        engine,
        plan.placements.map(({ id }) => id)
      )
      const moves = plan.placements.flatMap(({ id, minX, maxY }) => {
        const bounds = placed.get(id)
        return bounds ? [{ id, dx: minX - bounds.minX, dy: maxY - bounds.maxY }] : []
      })
      if (moves.length > 0) engine.translateShapes(moves)
    })
  )
  return {
    left: plan.left.map((id) => storedName(engine.getShape(id)?.metadata)),
    rotationWouldHelp
  }
}
