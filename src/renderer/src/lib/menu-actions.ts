/**
 * What the right-click menu's commands do to a bin or to pockets, worked out on plain data.
 * `EditContextMenu` offers them and applies the result to the layout engine.
 */
import type { ShapeMove } from '@/layout-engine/arrange'
import { binFrame, largestClearance } from '@/layout-engine/arrange-target'
import { isCenterIn, isOverGroup, movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { blockBoxes, shapeMoves } from '@/layout-engine/item-blocks'
import type { BlockBox, ItemBlock } from '@/layout-engine/item-blocks'
import { isInBin } from '@/layout-engine/item-groups'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { PASTE_OFFSET } from './clipboard'
import { shapeCopies } from './pattern-bounds'
import { BIN_LIMITS, type BinSizeKey } from '../../../shared/bin-limits'
import { COMMAND_NAMES } from '../../../shared/names'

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
    step(COMMAND_NAMES.addColumn, 'widthUnits', 1),
    step(COMMAND_NAMES.removeColumn, 'widthUnits', -1),
    step(COMMAND_NAMES.addRow, 'depthUnits', 1),
    step(COMMAND_NAMES.removeRow, 'depthUnits', -1),
    step(COMMAND_NAMES.taller, 'heightUnits', 1),
    step(COMMAND_NAMES.shorter, 'heightUnits', -1)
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
    { label: `${COMMAND_NAMES.fullDepth} (${mm(maxDepth)})`, depth: null },
    { label: `${COMMAND_NAMES.threeQuarterDepth} (${mm(part(0.75))})`, depth: part(0.75) },
    { label: `${COMMAND_NAMES.halfDepth} (${mm(part(0.5))})`, depth: part(0.5) },
    { label: `${COMMAND_NAMES.quarterDepth} (${mm(part(0.25))})`, depth: part(0.25) }
  ]
}

/** What to move, by the box around it. */
type Box = ShapeAABB & {
  id: string
  /** The box around a pocket without its copies. A group has none and counts with its copies. */
  source?: ShapeAABB
  /** The box around each pocket, copies included. Absent counts as one pocket. */
  copies?: ShapeAABB[]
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
 * The copies of a patterned pocket that is in no group count for where the middle of `boxes` is,
 * not for whether they go together: that goes by the pocket itself, and its copies may reach
 * outside the bin. They then go only as near to the middle as keeps the pockets in `room`, the
 * inside of the bin's walls (`binFrame`), or in the middle of it when they are too large for that.
 *
 * With copies on both sides of a pocket, or of several that go together, that can take it to a
 * wall and the copies near it out of the bin. So where they are longer than the room, the pockets
 * themselves go to the middle instead if that keeps more in the bin: more wholly inside its walls,
 * or as many and more that cut it. A pocket that runs through a wall counts for less than one that
 * doesn't.
 */
export function movesIntoBin(boxes: Box[], bin: LayoutGroup, room: ShapeAABB): ShapeMove[] {
  if (boxes.length === 0) return []
  // A bin's x and y are its lower-left corner, and y grows downward.
  const middle = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
  const toMiddle = (box: ShapeAABB): Offset => ({
    dx: middle.x - (box.minX + box.maxX) / 2,
    dy: middle.y - (box.minY + box.maxY) / 2
  })
  const sourcesOf = (some: Box[]): ShapeAABB => around(some.map((box) => box.source ?? box))
  const place = (some: Box[]): Offset => {
    const [whole, sources] = [around(some), sourcesOf(some)]
    const [all, own] = [toMiddle(whole), toMiddle(sources)]
    const dx = moveWithin(all.dx, [sources.minX, sources.maxX], [room.minX, room.maxX])
    const dy = moveWithin(all.dy, [sources.minY, sources.maxY], [room.minY, room.maxY])
    // Where they all fit, nothing keeps more of them. The two are the same for a group.
    const isLong = whole.maxX - whole.minX > room.maxX - room.minX
    const isTall = whole.maxY - whole.minY > room.maxY - room.minY
    const dxs = isLong && Math.abs(own.dx - dx) > NEAR ? [dx, own.dx] : [dx]
    const dys = isTall && Math.abs(own.dy - dy) > NEAR ? [dy, own.dy] : [dy]
    const moves = dxs.flatMap((dx) => dys.map((dy) => ({ dx, dy })))
    if (moves.length === 1) return moves[0]
    const pockets = some.flatMap((box) => box.copies ?? [box.source ?? box])
    const kept = moves.map((move) => pocketsKept(pockets, move, room, bin))
    // The first of equals, so the middle of them all goes before that of the pockets themselves.
    const best = kept.reduce(
      (best, { inside, cut }, i) =>
        inside > kept[best].inside || (inside === kept[best].inside && cut > kept[best].cut)
          ? i
          : best,
      0
    )
    return moves[best]
  }
  const { minX, maxX, minY, maxY } = sourcesOf(boxes)
  const together = maxX - minX <= bin.width && maxY - minY <= bin.height ? place(boxes) : null
  return boxes.map((box) => ({ id: box.id, ...(together ?? place([box])) }))
}

/** A pocket moved right up to a wall is inside it, however the sum is rounded. In mm. */
const NEAR = 1e-6

interface Offset {
  dx: number
  dy: number
}

/** How many of `pockets`, moved, are wholly inside the walls of `bin`, and how many cut it. */
function pocketsKept(
  pockets: ShapeAABB[],
  { dx, dy }: Offset,
  room: ShapeAABB,
  bin: LayoutGroup
): { inside: number; cut: number } {
  let inside = 0
  let cut = 0
  for (const pocket of pockets) {
    const box = movedBox(pocket, dx, dy)
    if (isOverGroup(box, bin)) cut++
    const isInside =
      box.minX >= room.minX - NEAR &&
      box.maxX <= room.maxX + NEAR &&
      box.minY >= room.minY - NEAR &&
      box.maxY <= room.maxY + NEAR
    if (isInside) inside++
  }
  return { inside, cut }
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

/** The boxes to move blocks by, copies included, with a pocket's own box when it is in no group. */
function boxesToMove(engine: LayoutEngine, blocks: readonly ItemBlock[]): Array<BlockBox & Box> {
  const all = new Map(shapeCopies(engine, shapesOf(blocks)).map(({ id, boxes }) => [id, boxes]))
  return blockBoxes(engine, blocks).map((box) => {
    const copies = box.shapeIds.flatMap((id) => all.get(id) ?? [])
    return box.isGroup
      ? { ...box, copies }
      : { ...box, copies, source: engine.getShapeBounds(box.shapeIds[0]) }
  })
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
