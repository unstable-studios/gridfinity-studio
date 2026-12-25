/**
 * Engine-agnostic align and distribute math. Works on world-space bounding boxes
 * (screen-y-down: minY is the top edge) and returns how far each shape has to
 * move. Shapes that are already in place are left out.
 */

import type { ShapeAABB } from './containment'

export const ALIGN_MODES = ['left', 'centerX', 'right', 'top', 'centerY', 'bottom'] as const
export type AlignMode = (typeof ALIGN_MODES)[number]

export type DistributeAxis = 'horizontal' | 'vertical'

export interface ArrangeBox extends ShapeAABB {
  id: string
}

export interface ShapeMove {
  id: string
  dx: number
  dy: number
}

const EPSILON = 1e-6

/** The box that encloses all of `boxes`. */
export function boundsOf(boxes: readonly ShapeAABB[]): ShapeAABB {
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY))
  }
}

function toMoves(boxes: ArrangeBox[], delta: (box: ArrangeBox) => [number, number]): ShapeMove[] {
  const moves: ShapeMove[] = []
  for (const box of boxes) {
    const [dx, dy] = delta(box)
    if (Math.abs(dx) > EPSILON || Math.abs(dy) > EPSILON) moves.push({ id: box.id, dx, dy })
  }
  return moves
}

/**
 * Line `boxes` up against one edge or center line of `frame`, which defaults
 * to the box enclosing them all.
 */
export function alignMoves(
  boxes: ArrangeBox[],
  mode: AlignMode,
  frame: ShapeAABB = boundsOf(boxes)
): ShapeMove[] {
  if (boxes.length === 0) return []
  return toMoves(boxes, (box) => {
    switch (mode) {
      case 'left':
        return [frame.minX - box.minX, 0]
      case 'centerX':
        return [(frame.minX + frame.maxX) / 2 - (box.minX + box.maxX) / 2, 0]
      case 'right':
        return [frame.maxX - box.maxX, 0]
      case 'top':
        return [0, frame.minY - box.minY]
      case 'centerY':
        return [0, (frame.minY + frame.maxY) / 2 - (box.minY + box.maxY) / 2]
      case 'bottom':
        return [0, frame.maxY - box.maxY]
    }
  })
}

/**
 * Space `boxes` so the gaps between neighbors are equal along `axis`. The
 * first and last box, by center, stay where they are. Needs at least three.
 * When the boxes are too big to fit between the outer two, the equal gap is
 * negative and they overlap evenly.
 */
export function distributeMoves(boxes: ArrangeBox[], axis: DistributeAxis): ShapeMove[] {
  if (boxes.length < 3) return []
  const min = (b: ArrangeBox): number => (axis === 'horizontal' ? b.minX : b.minY)
  const max = (b: ArrangeBox): number => (axis === 'horizontal' ? b.maxX : b.maxY)
  const center = (b: ArrangeBox): number => (min(b) + max(b)) / 2

  const sorted = [...boxes].sort((a, b) => center(a) - center(b))
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const middle = sorted.slice(1, -1)
  const middleSize = middle.reduce((sum, b) => sum + (max(b) - min(b)), 0)
  const gap = (min(last) - max(first) - middleSize) / (sorted.length - 1)

  const target = new Map<string, number>()
  let cursor = max(first) + gap
  for (const box of middle) {
    target.set(box.id, cursor - min(box))
    cursor += max(box) - min(box) + gap
  }
  return toMoves(boxes, (box) => {
    const d = target.get(box.id) ?? 0
    return axis === 'horizontal' ? [d, 0] : [0, d]
  })
}

/**
 * Move `boxes` together, as one block, so the box around them lines up with
 * `frame` the way `mode` says. They keep their places relative to each other.
 */
export function alignBlockMoves(
  boxes: ArrangeBox[],
  mode: AlignMode,
  frame: ShapeAABB
): ShapeMove[] {
  if (boxes.length === 0) return []
  const [move] = alignMoves([{ id: '', ...boundsOf(boxes) }], mode, frame)
  if (!move) return []
  return boxes.map(({ id }) => ({ id, dx: move.dx, dy: move.dy }))
}

/** Whether `boxes`, side by side along `axis`, fit across `frame`. */
export function fitsAcross(boxes: ArrangeBox[], axis: DistributeAxis, frame: ShapeAABB): boolean {
  const size = (b: ShapeAABB): number => (axis === 'horizontal' ? b.maxX - b.minX : b.maxY - b.minY)
  return boxes.reduce((sum, b) => sum + size(b), 0) <= size(frame) + EPSILON
}

/**
 * Space `boxes` evenly across `frame` along `axis`: the gaps between
 * neighbors and the gaps to the frame's two edges are all equal. Their order
 * along the axis, by center, is kept. Returns nothing when they do not fit
 * side by side.
 */
export function distributeAcrossMoves(
  boxes: ArrangeBox[],
  axis: DistributeAxis,
  frame: ShapeAABB
): ShapeMove[] {
  if (boxes.length === 0 || !fitsAcross(boxes, axis, frame)) return []
  const min = (b: ShapeAABB): number => (axis === 'horizontal' ? b.minX : b.minY)
  const max = (b: ShapeAABB): number => (axis === 'horizontal' ? b.maxX : b.maxY)
  const sorted = [...boxes].sort((a, b) => min(a) + max(a) - (min(b) + max(b)))
  const total = sorted.reduce((sum, b) => sum + (max(b) - min(b)), 0)
  const gap = (max(frame) - min(frame) - total) / (sorted.length + 1)

  const target = new Map<string, number>()
  let cursor = min(frame) + gap
  for (const box of sorted) {
    target.set(box.id, cursor - min(box))
    cursor += max(box) - min(box) + gap
  }
  return toMoves(boxes, (box) => {
    const d = target.get(box.id) ?? 0
    return axis === 'horizontal' ? [d, 0] : [0, d]
  })
}
