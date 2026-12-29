/**
 * What the right-click menu's commands do to a bin or to pockets, worked out on plain data.
 * `EditContextMenu` offers them and applies the result to the layout engine.
 */
import type { ShapeMove } from '@/layout-engine/arrange'
import { binFrame, largestClearance } from '@/layout-engine/arrange-target'
import { isCenterIn, movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { blockBoxes, shapeMoves } from '@/layout-engine/item-blocks'
import type { BlockBox, ItemBlock } from '@/layout-engine/item-blocks'
import { isInBin } from '@/layout-engine/item-groups'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { PASTE_OFFSET } from './clipboard'
import { shapeCopies } from './pattern-bounds'
import { BIN_LIMITS, type BinSizeKey } from '../../../shared/bin-limits'

export interface SizeStep {
  label: string
  /** What to change about the bin. */
  patch: Partial<BinMetadata>
  /** False when the bin is already as small, or as large, as it gets that way. */
  enabled: boolean
}

/**
 * One grid unit more or less each way, and one height unit up or down. The ways along the
 * grid are named as columns and rows: "deeper" would read as how deep a pocket is cut.
 */
export function sizeSteps(bin: BinMetadata): SizeStep[] {
  const step = (label: string, key: BinSizeKey, by: 1 | -1) => ({
    label,
    patch: { [key]: bin[key] + by },
    enabled: by > 0 ? bin[key] + by <= BIN_LIMITS[key] : bin[key] + by >= 1
  })
  return [
    step('Add a column', 'widthUnits', 1),
    step('Remove a column', 'widthUnits', -1),
    step('Add a row', 'depthUnits', 1),
    step('Remove a row', 'depthUnits', -1),
    step('Taller', 'heightUnits', 1),
    step('Shorter', 'heightUnits', -1)
  ]
}

export interface DepthChoice {
  label: string
  /** In mm. Null cuts the pocket as deep as the bin allows, whatever its height becomes. */
  depth: number | null
}

/** Depths to pick from for a pocket in a bin that allows `maxDepth` mm. */
export function depthChoices(maxDepth: number): DepthChoice[] {
  const part = (share: number): number => Math.max(0.1, Math.round(maxDepth * share * 10) / 10)
  const mm = (depth: number): string => `${depth.toFixed(1)} mm`
  return [
    { label: `Full depth (${mm(maxDepth)})`, depth: null },
    { label: `Three quarters (${mm(part(0.75))})`, depth: part(0.75) },
    { label: `Half (${mm(part(0.5))})`, depth: part(0.5) },
    { label: `One quarter (${mm(part(0.25))})`, depth: part(0.25) }
  ]
}

/** What to move, by the box around it. */
type Box = ShapeAABB & {
  id: string
  /** The box around a patterned pocket's source. The box itself is then around every copy. */
  source?: ShapeAABB
}

/** The box around all of `boxes`. */
function around(boxes: ShapeAABB[]): ShapeAABB {
  return {
    minX: Math.min(...boxes.map((box) => box.minX)),
    minY: Math.min(...boxes.map((box) => box.minY)),
    maxX: Math.max(...boxes.map((box) => box.maxX)),
    maxY: Math.max(...boxes.map((box) => box.maxY))
  }
}

/**
 * Moves that put `boxes` in the middle of `bin`, arranged as they are. If together they are
 * wider or taller than the bin, each goes to the middle on its own instead: a shape belongs
 * to the bin its own middle is in, and arranged as they were some would land outside.
 *
 * Copies of a patterned pocket have to fit in `room`, the inside of the bin's walls (`binFrame`).
 * When those of one pattern don't, they may reach outside: the pockets that are repeated then
 * decide whether everything goes together, and it goes only as near to the middle as keeps those
 * in `room`.
 */
export function movesIntoBin(boxes: Box[], bin: LayoutGroup, room: ShapeAABB): ShapeMove[] {
  if (boxes.length === 0) return []
  // A bin's x and y are its lower-left corner, and y grows downward.
  const middle = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
  const isWithin = ({ minX, maxX, minY, maxY }: ShapeAABB, width: number, height: number): boolean =>
    maxX - minX <= width && maxY - minY <= height
  const fits = (some: Box[]): boolean =>
    some.some(({ source }) => source)
      ? isWithin(around(some), room.maxX - room.minX, room.maxY - room.minY)
      : isWithin(around(some), bin.width, bin.height)
  const place = (some: Box[]): { dx: number; dy: number } => {
    const whole = around(some)
    const source = around(some.map((box) => box.source ?? box))
    const dx = middle.x - (whole.minX + whole.maxX) / 2
    const dy = middle.y - (whole.minY + whole.maxY) / 2
    if (fits(some)) return { dx, dy }
    return {
      dx: moveWithin(dx, [source.minX, source.maxX], [room.minX, room.maxX]),
      dy: moveWithin(dy, [source.minY, source.maxY], [room.minY, room.maxY])
    }
  }
  // Pockets that all fit on their own don't go together with copies outside.
  const reachesOut = boxes.some((box) => box.source && !fits([box]))
  const sources = around(boxes.map((box) => box.source ?? box))
  const goTogether = fits(boxes) || (reachesOut && isWithin(sources, bin.width, bin.height))
  const together = goTogether ? place(boxes) : null
  return boxes.map((box) => ({ id: box.id, ...(together ?? place([box])) }))
}

/** The move nearest to `by` that puts `span` inside `room`, or in its middle when it is longer. */
function moveWithin(
  by: number,
  [from, to]: readonly [number, number],
  [low, high]: readonly [number, number]
): number {
  if (to - from > high - low) return (low + high - from - to) / 2
  return Math.min(high - to, Math.max(low - from, by))
}

/**
 * Moves that take `boxes` out of every bin: straight to the right, to just past the last
 * bin, so they land on no bin whatever the layout.
 */
export function movesOutOfBins(boxes: Box[], bins: LayoutGroup[]): ShapeMove[] {
  if (boxes.length === 0 || bins.length === 0) return []
  const rightEdge = Math.max(...bins.map((bin) => bin.x + bin.width))
  const dx = rightEdge + PASTE_OFFSET - around(boxes).minX
  return boxes.map(({ id }) => ({ id, dx, dy: 0 }))
}

/** The boxes to move blocks by, copies included, and where the source of one pocket's copies is. */
function boxesToMove(engine: LayoutEngine, blocks: readonly ItemBlock[]): Array<BlockBox & Box> {
  return blockBoxes(engine, blocks).map((box) =>
    box.isGroup ? box : { ...box, source: engine.getShapeBounds(box.shapeIds[0]) }
  )
}

/** `movesIntoBin` for blocks, with room for the largest clearance among them. */
function blockMovesIntoBin(
  engine: LayoutEngine,
  boxes: ReturnType<typeof boxesToMove>,
  bin: LayoutGroup,
  tolerance: number
): ShapeMove[] {
  const clearance = largestClearance(engine, shapesOf(boxes))
  return movesIntoBin(boxes, bin, binFrame(bin, clearance, tolerance))
}

export const LANDS_OUTSIDE_TEXT = 'The group’s pockets would all land outside it.'

/**
 * Those of `bins` that `moveIntoBin` would take a group to with none of its pockets in the bin, by
 * id. A group that is longer than the bin goes there by its middle, and its pockets can lie around
 * the bin: then nothing of it would be cut. `tolerance` is as for `moveIntoBin`.
 */
export function binsMissed(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  bins: readonly LayoutGroup[],
  tolerance: number
): Set<string> {
  const groups = blocks
    .filter(({ isGroup }) => isGroup)
    .map(({ id, shapeIds }) => ({ id, members: shapeCopies(engine, shapeIds) }))
  if (groups.length === 0) return new Set()
  const boxes = boxesToMove(engine, blocks)
  const isMissed = (bin: LayoutGroup): boolean => {
    const moves = new Map(
      blockMovesIntoBin(engine, boxes, bin, tolerance).map((move) => [move.id, move])
    )
    return groups.some(({ id, members }) => {
      const move = moves.get(id)
      if (!move) return false
      return !members.some(({ isPattern, boxes: copies }) =>
        isInBin(
          { isPattern, boxes: () => copies.map((box) => movedBox(box, move.dx, move.dy)) },
          bin
        )
      )
    })
  }
  return new Set(bins.filter(isMissed).map(({ id }) => id))
}

/** Every shape of the blocks. A group's settle in one bin when the change ends. */
const shapesOf = (blocks: readonly ItemBlock[]): string[] =>
  blocks.flatMap(({ shapeIds }) => shapeIds)

/**
 * Move pockets and groups into `bin` (`movesIntoBin`), as one change. A patterned pocket goes
 * too, though the middle of its copies may still be in the bin it was in, which a plain move
 * keeps it in. So does a group with a member that is still in its old bin. `tolerance` is the
 * project's: how much smaller than its grid squares a bin is made.
 */
export function moveIntoBin(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  bin: LayoutGroup,
  tolerance: number
): void {
  engine.batch(() => {
    const moves = blockMovesIntoBin(engine, boxesToMove(engine, blocks), bin, tolerance)
    engine.translateShapes(shapeMoves(blocks, moves), { into: bin.id })
    for (const id of shapesOf(blocks)) {
      const bounds = engine.getShapeBounds(id)
      if (!bounds || engine.getShape(id)?.groupId === bin.id) continue
      // Not there when the move was refused.
      if (isCenterIn(bin, bounds)) engine.addToGroup(id, bin.id)
    }
  })
}

/** Take pockets and groups out of every bin (`movesOutOfBins`), as one change. */
export function takeOutOfBins(
  engine: LayoutEngine,
  blocks: readonly ItemBlock[],
  bins: LayoutGroup[]
): void {
  engine.batch(() => {
    engine.translateShapes(shapeMoves(blocks, movesOutOfBins(boxesToMove(engine, blocks), bins)))
    // One that was that far to the right already hasn't moved, so nothing took it out.
    for (const id of shapesOf(blocks)) if (engine.getShape(id)?.groupId) engine.removeFromGroup(id)
  })
}
