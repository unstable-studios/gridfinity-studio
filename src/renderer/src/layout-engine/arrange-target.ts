import type { LayoutEngine } from './interface'
import type { ShapeAABB } from './containment'
import { ALIGN_MODES } from './arrange'
import type { AlignMode, ArrangeBox } from './arrange'
import { isBinGroup, isDivider } from './types'
import type { LayoutGroup } from './types'
import { DEFAULT_CLEARANCE } from '../lib/bin-params'
import { patternedShapes, wholeShapeBounds } from '../lib/pattern-bounds'
import { safeInset } from '../lib/wall-clearance'

export interface ArrangeTarget {
  /**
   * What is arranged: shapes selected together, one shape selected in a bin, or the pockets
   * of the one bin selected.
   */
  kind: 'shapes' | 'shapeInBin' | 'binPockets'
  /** The box around each shape, all its copies included when it is patterned. */
  boxes: ArrangeBox[]
  /** Whether any of the shapes is patterned, so its box holds copies too. */
  patterned: boolean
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

  const bounds = wholeShapeBounds(engine, selectedIds)
  if (selectedIds.some((id) => !bounds.has(id))) return null
  const boxes: ArrangeBox[] = selectedIds.map((id) => ({ id, ...bounds.get(id)! }))

  const patterned = patternedShapes(engine, selectedIds).length > 0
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
    const groupId = engine.getShape(boxes[0].id)?.groupId
    const bin = groupId ? engine.getGroup(groupId) : undefined
    if (!bin) return null
    return {
      kind: 'shapeInBin',
      boxes,
      patterned,
      frame: binFrame(bin, largestClearance(engine, [boxes[0].id]), tolerance),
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
  const boxes: ArrangeBox[] = [...wholeShapeBounds(engine, pockets)].map(([id, bounds]) => ({
    id,
    ...bounds
  }))
  if (boxes.length === 0) return null
  return {
    kind: 'binPockets',
    boxes,
    patterned: patternedShapes(engine, pockets).length > 0,
    frame: binFrame(
      bin,
      largestClearance(
        engine,
        boxes.map((b) => b.id)
      ),
      tolerance
    ),
    modes: ['centerX', 'centerY'],
    canDistribute: boxes.length >= 2
  }
}
