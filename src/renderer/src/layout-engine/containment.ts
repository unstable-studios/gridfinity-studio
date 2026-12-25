/**
 * Engine-agnostic bin containment utilities.
 *
 * Determines which bin (LayoutGroup with BinMetadata) contains a given
 * world-space point using the lower-left corner coordinate convention.
 */

import { outerRect } from '../../../shared/baseplates'
import { boundsOf } from './arrange'
import type { LayoutGroup, BinMetadata, LayoutSnapshot } from './types'
import { isBinGroup } from './types'

/**
 * A point on a bin's edge is inside it. A point computed to be on the edge,
 * such as the center of a shape placed there, can come out a rounding error
 * away, so allow that much. In millimeters.
 */
const EDGE_TOLERANCE = 1e-6

/**
 * Whether a world-space point is inside a group's AABB, or a box stored the same way, its
 * edges included. Uses the lower-left corner convention, as `findContainingBinGroup` does.
 */
export function groupContainsPoint(
  group: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>,
  worldX: number,
  worldY: number
): boolean {
  return (
    worldX >= group.x - EDGE_TOLERANCE &&
    worldX <= group.x + group.width + EDGE_TOLERANCE &&
    worldY <= group.y + EDGE_TOLERANCE &&
    worldY >= group.y - group.height - EDGE_TOLERANCE
  )
}

/**
 * The box that holds a world-space point: of several, the one whose center is nearest, and of
 * those as near the first. Distances a rounding error apart are as near, or which box that is
 * would depend on where on the canvas they all are.
 */
function nearestHolding<Box extends Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>>(
  boxes: readonly Box[],
  worldX: number,
  worldY: number
): Box | null {
  let best: Box | null = null
  let bestDist = Infinity
  for (const box of boxes) {
    if (!groupContainsPoint(box, worldX, worldY)) continue
    const dx = worldX - (box.x + box.width / 2)
    const dy = worldY - (box.y - box.height / 2)
    const dist = Math.hypot(dx, dy)
    if (dist < bestDist - EDGE_TOLERANCE) {
      bestDist = dist
      best = box
    }
  }
  return best
}

/**
 * Find the bin group whose AABB contains the given world-space point.
 *
 * Uses the lower-left corner convention:
 * - group.x = left edge (smallest x)
 * - group.y = bottom edge (largest y in screen coords)
 * - Bin extends rightward by width (+x) and upward by height (-y)
 *
 * If the point is inside multiple bins (shouldn't happen with collision
 * detection, but defensive), returns the bin whose center is closest
 * to the point.
 */
export function findContainingBinGroup(
  groups: LayoutGroup[],
  worldX: number,
  worldY: number
): (LayoutGroup & { metadata: BinMetadata }) | null {
  return nearestHolding(groups.filter(isBinGroup), worldX, worldY)
}

/**
 * The bins on these baseplates (spec 014): those whose center is inside one, its padding
 * included. Where baseplates overlap, a bin is on the one whose center is nearest, so it is
 * never on two.
 */
export function binsOnBaseplates(
  layout: Pick<LayoutSnapshot, 'groups' | 'baseplates' | 'gridConfig'>,
  baseplateIds: readonly string[]
): string[] {
  const plates = layout.baseplates.map((plate) => {
    const { minX, maxX, minY, maxY } = outerRect(plate, layout.gridConfig.size)
    return { id: plate.id, x: minX, y: maxY, width: maxX - minX, height: maxY - minY }
  })
  return layout.groups.filter(isBinGroup).flatMap((bin) => {
    const on = nearestHolding(plates, bin.x + bin.width / 2, bin.y - bin.height / 2)
    return on && baseplateIds.includes(on.id) ? [bin.id] : []
  })
}

/** World-space AABB in screen-y-down coords (minY = top, maxY = bottom). */
export interface ShapeAABB {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** A box moved by an offset. */
export function movedBox(box: ShapeAABB, dx: number, dy: number): ShapeAABB {
  return { minX: box.minX + dx, minY: box.minY + dy, maxX: box.maxX + dx, maxY: box.maxY + dy }
}

/** Whether a box is over a group, more than touching its edge: a pocket there cuts the bin. */
export function isOverGroup(
  box: ShapeAABB,
  group: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>
): boolean {
  return (
    box.minX < group.x + group.width - EDGE_TOLERANCE &&
    box.maxX > group.x + EDGE_TOLERANCE &&
    box.minY < group.y - EDGE_TOLERANCE &&
    box.maxY > group.y - group.height + EDGE_TOLERANCE
  )
}

/** The center of the box around a shape: what decides the bin a shape is in. */
export function boxCenter(box: ShapeAABB): { x: number; y: number } {
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
}

/** Whether the center of a box is in a group. */
export function isCenterIn(
  group: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>,
  box: ShapeAABB
): boolean {
  const { x, y } = boxCenter(box)
  return groupContainsPoint(group, x, y)
}

/**
 * Find the best bin for a newly drawn shape, given its AABB.
 *
 * Centroid-only matching (findContainingBinGroup) misses cases where the
 * user clearly draws "on top of" a bin but the centroid lands a hair past
 * an edge — e.g. a rect that mostly covers the bin but extends slightly
 * outside, or a circle whose first click started just outside the bin.
 *
 * Resolution:
 * 1. Compute overlap area between the shape AABB and each bin AABB.
 * 2. Drop bins with zero overlap.
 * 3. Prefer the bin whose AABB contains the shape centroid (matches the
 *    legacy strict-containment behavior for clear cases).
 * 4. Otherwise return the bin with the largest overlap area.
 */
export function findBestBinForShape(
  groups: LayoutGroup[],
  shape: ShapeAABB
): (LayoutGroup & { metadata: BinMetadata }) | null {
  const { x: cx, y: cy } = boxCenter(shape)

  let bestByOverlap: { bin: LayoutGroup & { metadata: BinMetadata }; area: number } | null = null
  let bestByCentroid: (LayoutGroup & { metadata: BinMetadata }) | null = null
  let bestCentroidDist = Infinity

  for (const group of groups) {
    if (!isBinGroup(group)) continue

    const binMinX = group.x
    const binMaxX = group.x + group.width
    const binMinY = group.y - group.height
    const binMaxY = group.y

    const ox = Math.max(0, Math.min(shape.maxX, binMaxX) - Math.max(shape.minX, binMinX))
    const oy = Math.max(0, Math.min(shape.maxY, binMaxY) - Math.max(shape.minY, binMinY))
    const area = ox * oy
    if (area <= 0) continue

    if (!bestByOverlap || area > bestByOverlap.area) {
      bestByOverlap = { bin: group, area }
    }

    if (cx >= binMinX && cx <= binMaxX && cy >= binMinY && cy <= binMaxY) {
      const bcx = (binMinX + binMaxX) / 2
      const bcy = (binMinY + binMaxY) / 2
      const dx = cx - bcx
      const dy = cy - bcy
      const dist = dx * dx + dy * dy
      if (dist < bestCentroidDist) {
        bestCentroidDist = dist
        bestByCentroid = group
      }
    }
  }

  return bestByCentroid ?? bestByOverlap?.bin ?? null
}

/** The bin under the middle of a pattern's copies, if one of them is over it and so cuts it. */
export function binUnderMiddle(groups: LayoutGroup[], copies: ShapeAABB[]): LayoutGroup | null {
  const middle = boxCenter(boundsOf(copies))
  const bin = findContainingBinGroup(groups, middle.x, middle.y)
  return bin && copies.some((copy) => isOverGroup(copy, bin)) ? bin : null
}

/**
 * The bin a pattern goes in, if any, from the boxes around its copies, the source's first: the
 * one under the middle of them all, or the one the source's center is in when no copy is over
 * that. Either way a copy cuts it.
 */
export function binForCopies(groups: LayoutGroup[], copies: ShapeAABB[]): LayoutGroup | null {
  const source = boxCenter(copies[0])
  return binUnderMiddle(groups, copies) ?? findContainingBinGroup(groups, source.x, source.y)
}

/**
 * The bins a pattern's copies are over, the best first for one that has to leave its own: the
 * bin the middle of the copies is in, then the ones the most copies are over. Of bins with as
 * many, the leftmost comes first, and of those the one furthest up.
 */
export function binsUnderCopies(groups: LayoutGroup[], copies: ShapeAABB[]): LayoutGroup[] {
  const middle = binUnderMiddle(groups, copies)
  return groups
    .filter(isBinGroup)
    .map((bin) => ({ bin, over: copies.filter((copy) => isOverGroup(copy, bin)).length }))
    .filter(({ over }) => over > 0)
    .sort(
      (a, b) =>
        Number(b.bin.id === middle?.id) - Number(a.bin.id === middle?.id) ||
        b.over - a.over ||
        a.bin.x - b.bin.x ||
        a.bin.y - b.bin.y
    )
    .map(({ bin }) => bin)
}
