import type { LayoutEngine } from './interface'
import type { ShapeAABB } from './containment'
import { ALIGN_MODES } from './arrange'
import type { AlignMode, ArrangeBox } from './arrange'
import { isBinGroup } from './types'
import type { LayoutGroup } from './types'

export interface ArrangeTarget {
  /**
   * What is arranged: shapes selected together, one shape selected in a bin, or the pockets
   * of the one bin selected.
   */
  kind: 'shapes' | 'shapeInBin' | 'binPockets'
  boxes: ArrangeBox[]
  /** What the shapes align to. Absent means the box that encloses them. */
  frame?: ShapeAABB
  modes: AlignMode[]
  /**
   * Whether distributing is offered: three or more shapes selected together, or two or more
   * pockets in a selected bin.
   */
  canDistribute: boolean
}

function binFrame(bin: LayoutGroup): ShapeAABB {
  return { minX: bin.x, minY: bin.y - bin.height, maxX: bin.x + bin.width, maxY: bin.y }
}

/**
 * What the current selection can be aligned to. Two or more shapes align to each other. One
 * shape in a bin can be centered in that bin; its edges are not offered, since a pocket flush
 * with the bin's edge cuts through the wall. A bin selected on its own arranges its pockets:
 * they can be centered in it together, or spaced evenly across it.
 */
export function arrangeTarget(engine: LayoutEngine, selectedIds: string[]): ArrangeTarget | null {
  if (selectedIds.length === 1) {
    const bin = engine.getGroup(selectedIds[0])
    if (bin) return binPocketsTarget(engine, bin)
  }

  const boxes: ArrangeBox[] = []
  for (const id of selectedIds) {
    const bounds = engine.getShapeBounds(id)
    if (!bounds) return null
    boxes.push({ id, ...bounds })
  }

  if (boxes.length >= 2) {
    return {
      kind: 'shapes',
      boxes,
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
      frame: binFrame(bin),
      modes: ['centerX', 'centerY'],
      canDistribute: false
    }
  }
  return null
}

function binPocketsTarget(engine: LayoutEngine, bin: LayoutGroup): ArrangeTarget | null {
  if (!isBinGroup(bin)) return null
  const boxes: ArrangeBox[] = bin.childIds.flatMap((id) => {
    const bounds = engine.getShapeBounds(id)
    return bounds ? [{ id, ...bounds }] : []
  })
  if (boxes.length === 0) return null
  return {
    kind: 'binPockets',
    boxes,
    frame: binFrame(bin),
    modes: ['centerX', 'centerY'],
    canDistribute: boxes.length >= 2
  }
}
