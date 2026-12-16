import Konva from 'konva'
import type { ShapeAABB } from './containment'

/**
 * A shape's outline in its own coordinates, before it is moved, turned or scaled: the
 * centers of its corners, each grown by an ellipse with radii `rx` and `ry`. A sharp
 * corner has radii of zero; an ellipse is one corner at its center.
 */
interface Outline {
  corners: { x: number; y: number }[]
  rx: number
  ry: number
}

function outlineOf(node: Konva.Shape): Outline | null {
  if (node instanceof Konva.Ellipse) {
    return { corners: [{ x: 0, y: 0 }], rx: node.radiusX(), ry: node.radiusY() }
  }
  if (node instanceof Konva.Rect) {
    const w = node.width()
    const h = node.height()
    // Konva clamps the radius to half the shorter side.
    const cornerRadius = node.cornerRadius()
    const r =
      typeof cornerRadius === 'number'
        ? Math.min(Math.max(cornerRadius, 0), Math.min(Math.abs(w), Math.abs(h)) / 2)
        : 0
    const x0 = Math.min(0, w) + r
    const x1 = Math.max(0, w) - r
    const y0 = Math.min(0, h) + r
    const y1 = Math.max(0, h) - r
    return {
      corners: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 }
      ],
      rx: r,
      ry: r
    }
  }
  if (node instanceof Konva.Line && node.tension() === 0) {
    const points = node.points()
    if (points.length < 2) return null
    const corners: { x: number; y: number }[] = []
    for (let i = 0; i + 1 < points.length; i += 2) corners.push({ x: points[i], y: points[i + 1] })
    return { corners, rx: 0, ry: 0 }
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
  // How far an ellipse with radii rx and ry reaches along each axis once transformed.
  const reachX = Math.hypot(a * outline.rx, c * outline.ry)
  const reachY = Math.hypot(b * outline.rx, d * outline.ry)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const { x, y } of outline.corners) {
    const px = a * x + c * y + e
    const py = b * x + d * y + f
    minX = Math.min(minX, px - reachX)
    maxX = Math.max(maxX, px + reachX)
    minY = Math.min(minY, py - reachY)
    maxY = Math.max(maxY, py + reachY)
  }
  return { minX, minY, maxX, maxY }
}
