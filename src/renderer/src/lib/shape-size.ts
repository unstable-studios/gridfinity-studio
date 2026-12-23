/**
 * The size fields the sidebar shows for a shape, and the changes they make.
 *
 * Sizes are the shape's own, before it is rotated: a rectangle's width and height, an
 * ellipse's two diameters, the box around a polygon or path. A shape keeps its center when it is resized, so the position
 * shown for it stays where it was.
 */
import type { LayoutShape, PolygonShape, RectShape, SvgPathShape } from '@/layout-engine/types'
import { pathCorners } from './path-corners'

/** The smallest size a field takes, in mm. A shape always has some area. */
export const MIN_SHAPE_SIZE = 0.1

/** What can be typed in for a shape's size. */
export type ShapeSize =
  | { kind: 'rect'; width: number; height: number; cornerRadius: number }
  | { kind: 'circle'; diameter: number }
  | { kind: 'ellipse'; width: number; height: number }
  | { kind: 'outline'; width: number; height: number }

/** A size change typed into one of the fields. */
export type SizeEdit =
  { width: number } | { height: number } | { diameter: number } | { cornerRadius: number }

/** Two radii this close count as a circle, so rounding does not split one into an ellipse. */
const SAME_RADIUS = 1e-6

type OutlineShape = PolygonShape | SvgPathShape

const isOutline = (shape: LayoutShape): shape is OutlineShape =>
  shape.type === 'polygon' || shape.type === 'svgPath'

/** How a path is scaled on the canvas. A polygon's points have any scale in them already. */
function scaleOf(shape: OutlineShape): { x: number; y: number } {
  return shape.type === 'svgPath' ? { x: shape.scaleX ?? 1, y: shape.scaleY ?? 1 } : { x: 1, y: 1 }
}

/**
 * The box around a polygon or path, before it is turned, and its center from the shape's x and
 * y. Null for one that is only a point or a straight line, which has no side to stretch.
 */
function outlineBox(
  shape: OutlineShape
): { width: number; height: number; center: { x: number; y: number } } | null {
  const corners = shape.type === 'polygon' ? shape.points : pathCorners(shape.pathData)
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of corners) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const scale = scaleOf(shape)
  const width = (maxX - minX) * Math.abs(scale.x)
  const height = (maxY - minY) * Math.abs(scale.y)
  if (!(width > 0 && height > 0)) return null
  const center = { x: ((minX + maxX) / 2) * scale.x, y: ((minY + maxY) / 2) * scale.y }
  return { width, height, center }
}

/**
 * The fields for a shape, or null when it has none: a mesh, or an outline with no area.
 *
 * A circle shape with equal radii is a circle, with one diameter field, unless `asEllipse`:
 * an ellipse being edited keeps its two fields when they come to the same size, so the field
 * being typed in or scrubbed does not go away under the pointer.
 */
export function shapeSize(shape: LayoutShape, asEllipse = false): ShapeSize | null {
  if (shape.type === 'rect') {
    return {
      kind: 'rect',
      width: shape.width,
      height: shape.height,
      cornerRadius: shape.cornerRadius ?? 0
    }
  }
  if (shape.type === 'circle') {
    if (!asEllipse && Math.abs(shape.radiusX - shape.radiusY) < SAME_RADIUS) {
      return { kind: 'circle', diameter: shape.radiusX * 2 }
    }
    return { kind: 'ellipse', width: shape.radiusX * 2, height: shape.radiusY * 2 }
  }
  const box = isOutline(shape) ? outlineBox(shape) : null
  return box && { kind: 'outline', width: box.width, height: box.height }
}

/** The fields that hold a shape's size, as they are now: what a finished resize records. */
export function sizeFields(shape: LayoutShape): Partial<LayoutShape> {
  if (shape.type === 'rect') {
    const { width, height, cornerRadius } = shape
    return cornerRadius === undefined ? { width, height } : { width, height, cornerRadius }
  }
  if (shape.type === 'circle') return { radiusX: shape.radiusX, radiusY: shape.radiusY }
  // With its place, which a resize moves when the shape is not drawn around its own center.
  const { x, y } = shape
  if (shape.type === 'polygon') return { x, y, points: shape.points }
  if (shape.type === 'svgPath') {
    return { x, y, scaleX: shape.scaleX ?? 1, scaleY: shape.scaleY ?? 1 }
  }
  return {}
}

/**
 * Whether each step of an adjustment is worked out from the shape as it was when it began. A
 * polygon or path taken to almost nothing and back would otherwise end a little different.
 */
export const sizesFromStart = isOutline

/** A polygon or path stretched along its own axes, its center left where it is. */
function outlinePatch(
  shape: OutlineShape,
  edit: { width: number } | { height: number }
): Partial<LayoutShape> | null {
  const box = outlineBox(shape)
  if (!box) return null
  const kx = 'width' in edit ? Math.max(MIN_SHAPE_SIZE, edit.width) / box.width : 1
  const ky = 'height' in edit ? Math.max(MIN_SHAPE_SIZE, edit.height) / box.height : 1
  // How far stretching moves its center from its x and y, turned as the shape is.
  const dx = box.center.x * (1 - kx)
  const dy = box.center.y * (1 - ky)
  const turn = (shape.rotation * Math.PI) / 180
  const place = {
    x: shape.x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y: shape.y + dx * Math.sin(turn) + dy * Math.cos(turn)
  }
  if (shape.type === 'polygon') {
    return { ...place, points: shape.points.map(({ x, y }) => ({ x: x * kx, y: y * ky })) }
  }
  const scale = scaleOf(shape)
  return { ...place, scaleX: scale.x * kx, scaleY: scale.y * ky }
}

/** The largest corner radius a rectangle of this size can have: half its smaller side. */
export function maxCornerRadius(shape: Pick<RectShape, 'width' | 'height'>): number {
  return Math.min(shape.width, shape.height) / 2
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/**
 * The change to make to `shape` for `edit`, with every value kept in range: sizes above
 * zero, a corner radius from 0 to half the smaller side. A rectangle made smaller than its
 * corners allow takes the largest radius that fits. Null when the shape has no such field.
 *
 * `startRadius` is a rectangle's corner radius when the adjustment began. A scrub that makes
 * the rectangle small and then large again takes the radius in and gives it back, instead
 * of keeping the smallest it passed through.
 */
export function sizePatch(
  shape: LayoutShape,
  edit: SizeEdit,
  startRadius?: number
): Partial<LayoutShape> | null {
  if (shape.type === 'rect') {
    if ('cornerRadius' in edit) {
      return { cornerRadius: clamp(edit.cornerRadius, 0, maxCornerRadius(shape)) }
    }
    if ('diameter' in edit) return null
    const width = 'width' in edit ? Math.max(MIN_SHAPE_SIZE, edit.width) : shape.width
    const height = 'height' in edit ? Math.max(MIN_SHAPE_SIZE, edit.height) : shape.height
    const patch: Partial<RectShape> = { width, height }
    const radius = startRadius ?? shape.cornerRadius
    if (radius !== undefined) {
      patch.cornerRadius = Math.min(radius, maxCornerRadius({ width, height }))
    }
    return patch
  }
  if (shape.type === 'circle') {
    if ('cornerRadius' in edit) return null
    if ('diameter' in edit) {
      const radius = Math.max(MIN_SHAPE_SIZE, edit.diameter) / 2
      return { radiusX: radius, radiusY: radius }
    }
    if ('width' in edit) {
      return { radiusX: Math.max(MIN_SHAPE_SIZE, edit.width) / 2 }
    }
    return { radiusY: Math.max(MIN_SHAPE_SIZE, edit.height) / 2 }
  }
  if (!isOutline(shape) || 'diameter' in edit || 'cornerRadius' in edit) return null
  return outlinePatch(shape, edit)
}
