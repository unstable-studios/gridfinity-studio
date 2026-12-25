import type { LayoutEngine } from './interface'
import type { ShapeAABB } from './containment'
import { ALIGN_MODES } from './arrange'
import type { AlignMode } from './arrange'
import { blockBoxes, selectionBlocks, wholeBlocks } from './item-blocks'
import type { BlockBox } from './item-blocks'
import { isBinGroup, isDivider } from './types'
import type { LayoutGroup } from './types'
import { DEFAULT_CLEARANCE } from '../lib/bin-params'
import { patternedShapes, shapeCopies } from '../lib/pattern-bounds'
import type { ShapeCopies } from '../lib/pattern-bounds'
import { safeInset } from '../lib/wall-clearance'

export interface ArrangeTarget {
  /**
   * What is arranged: shapes selected together, one shape selected in a bin, or the pockets
   * of the one bin selected. A whole group (spec 016) is arranged as one shape would be.
   */
  kind: 'shapes' | 'shapeInBin' | 'binPockets'
  /** The box around each shape or group, all copies included of what is patterned. */
  boxes: BlockBox[]
  /** Whether any of the shapes is patterned, so its box holds copies too. */
  patterned: boolean
  /**
   * With a group among `boxes`: the bin, and what is cut in it, each with the block it moves with.
   * The group's box can hold members outside the bin, so it doesn't say what stays in it.
   */
  cut?: { bin: LayoutGroup; items: Array<ShapeCopies & { blockId: string }> }
  /**
   * What the shapes align to. Absent means the box that encloses them. In a bin, it is the
   * part of the bin pockets can take while leaving the wall, and the stacking lip if the bin
   * has one, whole.
   */
  frame?: ShapeAABB
  modes: AlignMode[]
  /**
   * Whether distributing is offered: three or more shapes selected together, or two or more
   * pockets in a selected bin.
   */
  canDistribute: boolean
}

/** The largest clearance among `shapeIds`: the pocket cut largest sets the room they all need. */
export function largestClearance(engine: LayoutEngine, shapeIds: readonly string[]): number {
  return Math.max(
    0,
    ...shapeIds.map((id) => {
      const meta = engine.getShape(id)?.metadata as { pocket?: { clearance?: number } } | undefined
      return meta?.pocket?.clearance ?? DEFAULT_CLEARANCE
    })
  )
}

/**
 * The inside of `bin` that pockets with this clearance can take: its grid footprint, less the
 * tolerance that makes the bin smaller than its grid squares and the inset that keeps the wall
 * and the lip whole. For several pockets, the largest clearance holds for all of them.
 */
export function binFrame(bin: LayoutGroup, clearance: number, tolerance: number): ShapeAABB {
  const hasLip = isBinGroup(bin) && bin.metadata.hasLip
  const inset = Math.max(0, tolerance) + safeInset(hasLip, clearance)
  return {
    minX: bin.x + inset,
    minY: bin.y - bin.height + inset,
    maxX: bin.x + bin.width - inset,
    maxY: bin.y - inset
  }
}

/** What `ArrangeTarget.cut` is for these blocks in `bin`. */
function cutIn(
  engine: LayoutEngine,
  bin: LayoutGroup,
  boxes: readonly BlockBox[]
): ArrangeTarget['cut'] {
  if (!boxes.some(({ isGroup }) => isGroup)) return undefined
  const items = boxes.flatMap((block) => {
    const inIt = block.shapeIds.filter((id) => engine.getShape(id)?.groupId === bin.id)
    return shapeCopies(engine, inIt).map((copies) => ({ ...copies, blockId: block.id }))
  })
  return { bin, items }
}

/**
 * What the current selection can be aligned to. Two or more shapes align to each other. One
 * shape in a bin can be centered in that bin; its edges are not offered, since a pocket flush
 * with the bin's edge cuts through the wall. A bin selected on its own arranges its pockets:
 * they can be centered in it together, or spaced evenly across it, clear of its wall.
 * `tolerance` is the project's: how much smaller than its grid squares a bin is made.
 */
export function arrangeTarget(
  engine: LayoutEngine,
  selectedIds: string[],
  tolerance: number
): ArrangeTarget | null {
  if (selectedIds.length === 1) {
    const bin = engine.getGroup(selectedIds[0])
    if (bin) return binPocketsTarget(engine, bin, tolerance)
  }

  const blocks = selectionBlocks(engine, selectedIds)
  // A pattern on its own isn't arranged, only its source.
  if (blocks.some(({ id, shapeIds, isGroup }) => !isGroup && shapeIds[0] !== id)) return null
  const boxes = blockBoxes(engine, blocks)
  if (boxes.length < blocks.length) return null
  const shapeIds = boxes.flatMap((box) => box.shapeIds)

  const patterned = patternedShapes(engine, shapeIds).length > 0
  if (boxes.length >= 2) {
    return {
      kind: 'shapes',
      boxes,
      patterned,
      modes: [...ALIGN_MODES],
      canDistribute: boxes.length >= 3
    }
  }
  if (boxes.length === 1) {
    const groupId = shapeIds.flatMap((id) => engine.getShape(id)?.groupId ?? [])[0]
    const bin = groupId ? engine.getGroup(groupId) : undefined
    if (!bin) return null
    return {
      kind: 'shapeInBin',
      boxes,
      patterned,
      cut: cutIn(engine, bin, boxes),
      frame: binFrame(bin, largestClearance(engine, shapeIds), tolerance),
      modes: ['centerX', 'centerY'],
      canDistribute: false
    }
  }
  return null
}

function binPocketsTarget(
  engine: LayoutEngine,
  bin: LayoutGroup,
  tolerance: number
): ArrangeTarget | null {
  if (!isBinGroup(bin)) return null
  // A hollow bin's dividers are walls, not pockets: they are not packed or spaced.
  const pockets = bin.childIds.filter((id) => {
    const shape = engine.getShape(id)
    return shape && !isDivider(shape)
  })
  // A group comes with its members outside the bin.
  const boxes = blockBoxes(engine, wholeBlocks(engine, pockets))
  if (boxes.length === 0) return null
  const shapeIds = boxes.flatMap((box) => box.shapeIds)
  return {
    kind: 'binPockets',
    boxes,
    patterned: patternedShapes(engine, shapeIds).length > 0,
    cut: cutIn(engine, bin, boxes),
    frame: binFrame(bin, largestClearance(engine, shapeIds), tolerance),
    modes: ['centerX', 'centerY'],
    canDistribute: boxes.length >= 2
  }
}
