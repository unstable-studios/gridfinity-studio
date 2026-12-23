import Konva from 'konva'
import { CURVE_TOLERANCE } from '@/lib/curve-segments'
import { flattenPath, parsePath } from '../../../shared/svg-path'
import type { ShapeAABB } from './containment'

/**
 * A shape's outline in its own coordinates, before it is moved, turned or scaled: the
 * centers of its corners, each grown by an ellipse with radii `rx` and `ry`. A sharp
 * corner has radii of zero; an ellipse is one corner at its center.
 */
type Outline = { x: number; y: number; rx: number; ry: number }[]

/** A corner radius as Konva draws it (`Util._cornerRadii`): none if unset, at most `max`. */
function clampRadius(radius: number | undefined, max: number): number {
  return Math.min(Math.max(radius || 0, 0), max)
}

/** Every corner of the paths drawn so far, by their data: a box is asked for on each move. */
const cornersByPath = new Map<string, Outline | null>()

/** At most this many paths are kept. */
const MAX_PATHS_KEPT = 1000

/** Enough points for any path the app makes, whose curves are measured, not drawn, with them. */
const MAX_BOUNDS_POINTS = 100_000

/** A path's corners, its curves cut finely enough for its box. Null when it has none. */
function pathCorners(data: string): Outline | null {
  let corners = cornersByPath.get(data)
  if (corners === undefined) {
    const path = parsePath(data)
    const outlines = path && flattenPath(path, CURVE_TOLERANCE, MAX_BOUNDS_POINTS)
    const points = outlines?.flat().map(({ x, y }) => ({ x, y, rx: 0, ry: 0 })) ?? []
    corners = points.length > 0 ? points : null
    if (cornersByPath.size >= MAX_PATHS_KEPT) cornersByPath.clear()
    cornersByPath.set(data, corners)
  }
  return corners
}

function outlineOf(node: Konva.Shape): Outline | null {
  if (node instanceof Konva.Ellipse) {
    return [{ x: 0, y: 0, rx: node.radiusX(), ry: node.radiusY() }]
  }
  if (node instanceof Konva.Rect) {
    const w = node.width()
    const h = node.height()
    // Konva clamps each radius to half the shorter side. One number is every corner's;
    // a list is the top-left, top-right, bottom-right and bottom-left corners'.
    const max = Math.min(Math.abs(w), Math.abs(h)) / 2
    const cornerRadius = node.cornerRadius()
    // A list that is too short leaves the corners it doesn't reach sharp.
    const radii =
      typeof cornerRadius === 'number'
        ? [cornerRadius, cornerRadius, cornerRadius, cornerRadius]
        : cornerRadius
    const [tl, tr, br, bl] = [0, 1, 2, 3].map((i) => clampRadius(radii[i], max))
    const left = Math.min(0, w)
    const right = Math.max(0, w)
    const top = Math.min(0, h)
    const bottom = Math.max(0, h)
    return [
      { x: left + tl, y: top + tl, rx: tl, ry: tl },
      { x: right - tr, y: top + tr, rx: tr, ry: tr },
      { x: right - br, y: bottom - br, rx: br, ry: br },
      { x: left + bl, y: bottom - bl, rx: bl, ry: bl }
    ]
  }
  if (node instanceof Konva.Path) return pathCorners(node.data())
  if (node instanceof Konva.Line && node.tension() === 0) {
    const points = node.points()
    if (points.length < 2) return null
    const corners: Outline = []
    for (let i = 0; i + 1 < points.length; i += 2) {
      corners.push({ x: points[i], y: points[i + 1], rx: 0, ry: 0 })
    }
    return corners
  }
  return null
}

/**
 * The box around a shape's outline as it is drawn, turned and scaled, relative to `top`.
 * Konva's own client rect turns the corners of the shape's unturned box instead, which is
 * larger than a turned ellipse, polygon or rounded rectangle.
 */
export function konvaShapeBounds(node: Konva.Shape, top: Konva.Container): ShapeAABB {
  const outline = outlineOf(node)
  if (!outline) {
    const rect = node.getClientRect({ skipStroke: true, skipShadow: true, relativeTo: top })
    return { minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height }
  }
  // x' = a x + c y + e, y' = b x + d y + f
  const [a, b, c, d, e, f] = node.getAbsoluteTransform(top).getMatrix()
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const { x, y, rx, ry } of outline) {
    // How far an ellipse with radii rx and ry reaches along each axis once transformed.
    const reachX = Math.hypot(a * rx, c * ry)
    const reachY = Math.hypot(b * rx, d * ry)
    const px = a * x + c * y + e
    const py = b * x + d * y + f
    minX = Math.min(minX, px - reachX)
    maxX = Math.max(maxX, px + reachX)
    minY = Math.min(minY, py - reachY)
    maxY = Math.max(maxY, py + reachY)
  }
  return { minX, minY, maxX, maxY }
}
