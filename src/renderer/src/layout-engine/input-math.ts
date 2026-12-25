/**
 * Shared pure functions for layout engine input math.
 *
 * All functions are engine-agnostic — they operate on coordinates and
 * dimensions using the lower-left corner convention.
 */

import { BASEPLATE_LIMITS, shiftWithinLimits } from '../../../shared/baseplates'
import type { GridConfig, LayoutBaseplate } from './types'

// ─── Snap-to-Grid ────────────────────────────────────────────────────────────

/**
 * Snap a lower-left corner position to the nearest grid intersection.
 *
 * Used for bin group positioning. Shapes do NOT snap.
 */
export function snapLowerLeft(
  x: number,
  y: number,
  { size, origin }: Pick<GridConfig, 'size' | 'origin'>
): { x: number; y: number } {
  return { x: onGrid(x, size, origin.x), y: onGrid(y, size, origin.y) }
}

/** The grid line nearest `value` along one axis. `origin` is where one of the lines is. */
export function onGrid(value: number, size: number, origin: number): number {
  return origin + Math.round((value - origin) / size) * size
}

/** Nearer a grid line than this, in mm, is on it but for rounding. */
const ON_LINE = 1e-6

/** How far it is from a corner to the nearest one of the grid: 0 along an axis it is in line on. */
export function offGrid(
  corner: { x: number; y: number },
  { size, origin }: Pick<GridConfig, 'size' | 'origin'>
): { dx: number; dy: number } {
  const along = (at: number, line: number): number => {
    const by = onGrid(at, size, line) - at
    return Math.abs(by) < ON_LINE ? 0 : by
  }
  return { dx: along(corner.x, origin.x), dy: along(corner.y, origin.y) }
}

/**
 * How far to move baseplates to be as near to `dx`, `dy` as the limits allow with the first of them
 * on the grid. Cells can be so large that it has no place there within the limits: they then
 * move by whole cells.
 */
export function shiftOntoGrid(
  plates: readonly Pick<LayoutBaseplate, 'x' | 'y'>[],
  dx: number,
  dy: number,
  grid: Pick<GridConfig, 'size' | 'origin'>
): { dx: number; dy: number } {
  const off = offGrid(plates[0], grid)
  const inLine = plates.map((plate) => ({ x: plate.x + off.dx, y: plate.y + off.dy }))
  const by = shiftWithinLimits(inLine, dx - off.dx, dy - off.dy, grid.size)
  const whole = shiftWithinLimits(plates, dx, dy, grid.size)
  const fits = (at: number): boolean => Math.abs(at) <= BASEPLATE_LIMITS.position
  return {
    dx: plates.every((plate) => fits(plate.x + (off.dx + by.dx))) ? off.dx + by.dx : whole.dx,
    dy: plates.every((plate) => fits(plate.y + (off.dy + by.dy))) ? off.dy + by.dy : whole.dy
  }
}

// ─── Resize Quantization ─────────────────────────────────────────────────────

/**
 * Round dimensions to the nearest grid-aligned values.
 * Minimum 1 grid unit per dimension.
 */
export function quantizeResize(
  width: number,
  height: number,
  gridSize: number
): { width: number; height: number } {
  return {
    width: Math.max(gridSize, Math.round(width / gridSize) * gridSize),
    height: Math.max(gridSize, Math.round(height / gridSize) * gridSize)
  }
}

// ─── Edge-Anchor Computation ─────────────────────────────────────────────────

export interface Bounds {
  /** Lower-left x */
  x: number
  /** Lower-left y (largest y in screen coords) */
  y: number
  width: number
  height: number
}

export interface AnchoredResizeResult {
  /** New lower-left x */
  x: number
  /** New lower-left y */
  y: number
  /** Grid-snapped width */
  width: number
  /** Grid-snapped height */
  height: number
}

/**
 * Given original bounds, scale factors, and the current visual centroid,
 * compute the new position and dimensions with edge anchoring and grid
 * quantization.
 *
 * Edge anchoring: detect which edges are stationary by comparing
 * the visual bounds (scaled from the current centroid) against the
 * original bounds. The edge closest to its original position is the
 * anchor; the opposite edge moves to accommodate the new size.
 *
 * The centroid must come from the engine's current object position
 * (Konva: group.x()/y()) — during a resize the
 * engine shifts the centroid toward the dragged edge, making the
 * anchored edge's visual position stay close to its original.
 *
 * Coordinate convention: lower-left corner (x, y) where y is the
 * largest y in screen coords. Bin extends rightward (+x) by width
 * and upward (-y) by height.
 *
 * `largest` is as far as the new size goes; the anchored edges stay put there too.
 */
export function computeEdgeAnchor(
  original: Bounds,
  scaleX: number,
  scaleY: number,
  centroidX: number,
  centroidY: number,
  gridSize: number,
  largest: { width: number; height: number } = { width: Infinity, height: Infinity }
): AnchoredResizeResult {
  const quantized = quantizeResize(original.width * scaleX, original.height * scaleY, gridSize)
  const newW = Math.min(quantized.width, largest.width)
  const newH = Math.min(quantized.height, largest.height)

  // Original edges (lower-left convention)
  const origLeft = original.x
  const origRight = original.x + original.width
  const origBottom = original.y // largest y (lower-left)
  const origTop = original.y - original.height // smallest y (upper-left)

  // Scaled visual edges (from the engine's current centroid)
  const visualLeft = centroidX - (original.width * scaleX) / 2
  const visualRight = centroidX + (original.width * scaleX) / 2
  const visualTop = centroidY - (original.height * scaleY) / 2
  const visualBottom = centroidY + (original.height * scaleY) / 2

  // Detect anchored edges: the edge closest to its original position stays fixed
  const anchoredLeft = Math.abs(visualLeft - origLeft) < Math.abs(visualRight - origRight)
  const anchoredBottom = Math.abs(visualBottom - origBottom) < Math.abs(visualTop - origTop)

  // Compute new lower-left based on which edges are anchored
  const finalX = anchoredLeft ? origLeft : origRight - newW
  const finalY = anchoredBottom ? origBottom : origTop + newH

  return { x: finalX, y: finalY, width: newW, height: newH }
}
