/**
 * The size fields the sidebar shows for a shape, and the changes they make.
 *
 * Sizes are the shape's own, before it is rotated: a rectangle's width and height, an
 * ellipse's two diameters. A shape keeps its center when it is resized, so the position
 * shown for it stays where it was.
 */
import type { LayoutShape, RectShape } from '@/layout-engine/types'

/** The smallest size a field takes, in mm. A shape always has some area. */
export const MIN_SHAPE_SIZE = 0.1

/** What can be typed in for a shape's size. */
export type ShapeSize =
  | { kind: 'rect'; width: number; height: number; cornerRadius: number }
  | { kind: 'circle'; diameter: number }
  | { kind: 'ellipse'; width: number; height: number }

/** A size change typed into one of the fields. */
export type SizeEdit =
  { width: number } | { height: number } | { diameter: number } | { cornerRadius: number }

/** Two radii this close count as a circle, so rounding does not split one into an ellipse. */
const SAME_RADIUS = 1e-6

/**
 * The fields for a shape, or null when it has none. Polygons and paths are left out: their
 * size is a scale of their points, which a width and height field cannot set cleanly.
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
  return null
}

/** The fields that hold a shape's size, as they are now: what a finished resize records. */
export function sizeFields(shape: LayoutShape): Partial<LayoutShape> {
  if (shape.type === 'rect') {
    const { width, height, cornerRadius } = shape
    return cornerRadius === undefined ? { width, height } : { width, height, cornerRadius }
  }
  if (shape.type === 'circle') return { radiusX: shape.radiusX, radiusY: shape.radiusY }
  return {}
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
  return null
}
