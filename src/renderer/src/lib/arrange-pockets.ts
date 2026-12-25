/**
 * Arranging a bin's pockets (#600): into rows with equal gaps, inside the margin that keeps
 * the bin's wall and stacking lip whole (#620, `arrangeTarget`'s frame). With rotation
 * allowed, a pocket may turn a quarter turn to fit. A patterned pocket is arranged, and
 * turned, as a whole with its copies. Pockets that don't fit are taken out of the bin and
 * put loose beside it, clear of everything else (#678). A group (spec 016) is arranged as one,
 * with its members outside the bin, and isn't turned. One undo step.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import type { ShapeAABB } from '@/layout-engine/containment'
import { arrangeTarget, largestClearance } from '@/layout-engine/arrange-target'
import { quarterTurnAxes, quarterTurnRotation } from '@/layout-engine/quarter-turn'
import type { LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { blockBoxes, shapeMoves } from '@/layout-engine/item-blocks'
import type { BlockBox } from '@/layout-engine/item-blocks'
import { boundsOf } from '@/layout-engine/arrange'
import type { ShapeMove } from '@/layout-engine/arrange'
import { expandPattern, outermostPatterns, patternRoot } from '../../../shared/patterns'
import { engineExpandOptions, enginePatternLayout } from './pattern-edits'
import { storedName } from './item-name'
import { patternsOfShape, wholeShapeBounds } from './pattern-bounds'
import { withStepName } from './step-name'
import { packRows } from './pack'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'

export interface PocketPlacement {
  /** The pocket's, or the group's. */
  id: string
  /** Where the box around the pocket goes: its left and its bottom, in mm, y down. */
  minX: number
  maxY: number
  turned: boolean
}

export interface PocketPlan {
  placements: PocketPlacement[]
  /** Pockets with no room, to be put beside the bin. */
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
  boxes: ReadonlyArray<{ id: string; isGroup?: boolean } & ShapeAABB>,
  frame: ShapeAABB,
  gap: number,
  allowRotation: boolean
): PocketPlan {
  const width = frame.maxX - frame.minX
  const height = frame.maxY - frame.minY
  if (width <= 0 || height <= 0) return { placements: [], left: boxes.map((b) => b.id) }
  const result = packRows(
    boxes.map((b) => ({
      id: b.id,
      width: b.maxX - b.minX,
      height: b.maxY - b.minY,
      isFixed: b.isGroup
    })),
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
 * Where the pockets with no room go, as moves: in a line to the right of the bin, level with
 * its top, each `gap` clear of the bin, of `obstacles` (other bins, their pockets and loose
 * shapes) and of the one before it. A box that would overlap something moves right past it. All
 * boxes y down.
 */
export function movesBeside(
  bin: ShapeAABB,
  boxes: ReadonlyArray<{ id: string } & ShapeAABB>,
  obstacles: readonly ShapeAABB[],
  gap: number
): Array<{ id: string; dx: number; dy: number }> {
  // The right edge of what is behind: the next box goes `gap` past it.
  let edge = bin.maxX
  return boxes.map((box) => {
    const width = box.maxX - box.minX
    const height = box.maxY - box.minY
    const level = obstacles.filter(
      (o) => o.minY < bin.minY + height + gap && bin.minY - gap < o.maxY
    )
    // Only what reaches past the edge can be in the way, and the edge then moves to its far
    // side. So the edge moves on every turn and each obstacle is passed once: it always ends.
    const inTheWay = (): ShapeAABB[] =>
      level.filter((o) => o.maxX > edge && o.minX < edge + gap + width + gap)
    for (let hit = inTheWay(); hit.length > 0; hit = inTheWay()) {
      edge = Math.max(...hit.map((o) => o.maxX))
    }
    const left = edge + gap
    edge = left + width
    return { id: box.id, dx: left - box.minX, dy: bin.minY - box.minY }
  })
}

function groupBox(group: LayoutGroup): ShapeAABB {
  return { minX: group.x, maxX: group.x + group.width, minY: group.y - group.height, maxY: group.y }
}

/**
 * What the pockets with no room must stay clear of beside the bin `bin`, and how much room
 * each takes: other bins and their pockets, which can hang over the edge, loose shapes and
 * every pattern copy are in the way. The pockets that stay in the bin, `arranged` with those of
 * `left`, go to their rows with `rows`, and their copies with them. A left-out pocket with a
 * pattern takes the box around all its copies, which move with it, and a group the box around
 * all of it.
 */
function besideBinLayout(
  engine: LayoutEngine,
  bin: LayoutGroup,
  arranged: readonly BlockBox[],
  left: readonly BlockBox[],
  rows: readonly ShapeMove[]
): { footprints: Array<{ id: string } & ShapeAABB>; obstacles: ShapeAABB[] } {
  // Members outside the bin come along, so they are in nothing's way where they are now.
  const moving = new Set(arranged.flatMap(({ shapeIds }) => shapeIds))
  const leaving = new Set(left.flatMap(({ shapeIds }) => shapeIds))
  const obstacles: ShapeAABB[] = [
    ...engine
      .getAllGroups()
      .filter((g) => g.id !== bin.id)
      .map(groupBox),
    ...engine.getAllShapes().flatMap((shape) => {
      const stays = shape.groupId !== bin.id && !moving.has(shape.id)
      return (stays && engine.getShapeBounds(shape.id)) || []
    })
  ]
  const copiesOf = new Map<string, ShapeAABB[]>()
  const layout = enginePatternLayout(engine)
  const options = engineExpandOptions(engine)
  for (const pattern of outermostPatterns(layout)) {
    const root = patternRoot(pattern, layout)
    if (!root) continue
    const rootGroup = root.kind === 'bin' ? engine.getGroup(root.id) : undefined
    const own = rootGroup ? groupBox(rootGroup) : engine.getShapeBounds(root.id)
    if (!own) continue
    const boxes = [own]
    // A copy of another bin has its pockets, hanging over the edge as they do there.
    if (rootGroup && rootGroup.id !== bin.id) {
      boxes.push(...wholeShapeBounds(engine, rootGroup.childIds).values())
    }
    const row = rows.find((move) => move.id === root.id) ?? { dx: 0, dy: 0 }
    const copies = expandPattern(pattern, layout, options).flatMap(({ dx, dy }) =>
      boxes.map((box) => ({
        minX: box.minX + row.dx + dx,
        maxX: box.maxX + row.dx + dx,
        minY: box.minY + row.dy + dy,
        maxY: box.maxY + row.dy + dy
      }))
    )
    if (leaving.has(root.id)) copiesOf.set(root.id, copies)
    else obstacles.push(...copies)
  }
  const footprints = left.flatMap(({ id, shapeIds }) => {
    const boxes = shapeIds.flatMap((shapeId) => {
      const bounds = engine.getShapeBounds(shapeId)
      return bounds ? [bounds, ...(copiesOf.get(shapeId) ?? [])] : []
    })
    return boxes.length > 0 ? [{ id, ...boundsOf(boxes) }] : []
  })
  return { footprints, obstacles }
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
 * Returns the stored names of the pockets and groups with no room, which are taken out of the bin and
 * put loose beside it (undefined for one with no name), and whether allowing rotation would
 * leave out fewer; or null when the bin has no pockets. `tolerance` is the project's.
 */
export function arrangeBinPockets(
  engine: LayoutEngine,
  binId: string,
  allowRotation: boolean,
  tolerance: number
): { left: Array<string | undefined>; rotationWouldHelp: boolean } | null {
  const target = arrangeTarget(engine, [binId], tolerance)
  if (target?.kind !== 'binPockets' || !target.frame) return null
  const blocks = target.boxes
  const shapeIds = blocks.flatMap((block) => block.shapeIds)
  const gap = pocketGap(largestClearance(engine, shapeIds))
  const plan = planPocketRows(target.boxes, target.frame, gap, allowRotation)
  const rotationWouldHelp =
    !allowRotation &&
    plan.left.length > 0 &&
    planPocketRows(target.boxes, target.frame, gap, true).left.length < plan.left.length
  // Pockets put beside the bin count too: they move as much as the others.
  const count = shapeIds.length
  const leftOut = blocks.filter(({ id }) => plan.left.includes(id))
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
      const placed = new Map(blockBoxes(engine, blocks).map((box) => [box.id, box]))
      const inRows = plan.placements.flatMap(({ id, minX, maxY }) => {
        const bounds = placed.get(id)
        return bounds ? [{ id, dx: minX - bounds.minX, dy: maxY - bounds.maxY }] : []
      })
      const moves = shapeMoves(blocks, inRows)
      // Pockets with no room go beside the bin, loose: moved out of it, they leave it.
      const bin = engine.getGroup(binId)
      if (bin && leftOut.length > 0) {
        const { footprints, obstacles } = besideBinLayout(engine, bin, blocks, leftOut, moves)
        const beside = movesBeside(groupBox(bin), footprints, obstacles, gap)
        moves.push(...shapeMoves(leftOut, beside))
      }
      if (moves.length > 0) engine.translateShapes(moves)
    })
  )
  return {
    left: leftOut.map(({ id, isGroup }) =>
      isGroup
        ? engine.getItemGroups().find((itemGroup) => itemGroup.id === id)?.name
        : storedName(engine.getShape(id)?.metadata)
    ),
    rotationWouldHelp
  }
}
