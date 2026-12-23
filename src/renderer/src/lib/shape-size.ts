/**
 * The size fields the sidebar shows for a shape, and the changes they make.
 *
 * Sizes are the shape's own, before it is rotated: a rectangle's width and height, an
 * ellipse's two diameters, the box around a polygon or path. A shape keeps its center when it
 * is resized, so the position shown for it stays where it was.
 */
import type { LayoutShape, PolygonShape, RectShape, SvgPathShape } from '@/layout-engine/types'
import { typedReach } from '../../../shared/file-limits'
import { pathBox } from '../../../shared/svg-path'
import { boxAround } from './box-tree'
import { readPath } from './read-path'

/** The smallest size a field takes, in mm. A shape always has some area. */
export const MIN_SHAPE_SIZE = 0.1

/**
 * The largest W or H of a polygon or path, in mm: as large as the largest drawer. A curve is cut
 * into more points the larger it is, up to a limit past which it can't be cut.
 */
export const MAX_OUTLINE_SIZE = 5000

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

/** A side this close to a path's own is its own: path data is rounded to 0.0001 mm. */
const SAME_SIZE = 0.001

/** One side of an outline, as it is drawn before it is stretched, and how it is stretched. */
interface Side {
  size: number
  /** Its middle, from the outline's origin. */
  middle: number
  scale: number
}

/**
 * The sides of the box around a polygon or path, before it is turned. Null for one that is only
 * a point or a straight line, which has no side to stretch. A polygon has no scale: its points
 * have it in them already.
 */
function outlineSides(shape: OutlineShape): { x: Side; y: Side } | null {
  const box = shape.type === 'polygon' ? boxAround(shape.points) : pathBox(readPath(shape.pathData))
  if (!box || !(box.maxX > box.minX && box.maxY > box.minY)) return null
  const { scaleX, scaleY } = shape.type === 'svgPath' ? shape : {}
  const side = (min: number, max: number, scale = 1): Side => ({
    size: max - min,
    middle: (min + max) / 2,
    scale
  })
  return {
    x: side(box.minX, box.maxX, scaleX),
    y: side(box.minY, box.maxY, scaleY)
  }
}

const sizeOf = ({ size, scale }: Side): number => size * Math.abs(scale)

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
  const sides = isOutline(shape) ? outlineSides(shape) : null
  return sides && { kind: 'outline', width: sizeOf(sides.x), height: sizeOf(sides.y) }
}

/** The fields that hold a shape's size, as they are now: what a finished resize records. */
export function sizeFields(shape: LayoutShape): Partial<LayoutShape> {
  if (shape.type === 'rect') {
    const { width, height, cornerRadius } = shape
    return cornerRadius === undefined ? { width, height } : { width, height, cornerRadius }
  }
  if (shape.type === 'circle') return { radiusX: shape.radiusX, radiusY: shape.radiusY }
  if (shape.type === 'polygon') return { points: shape.points }
  if (shape.type === 'svgPath') {
    // With its place, which a resize moves when the path is not drawn around its own center.
    const { x, y, scaleX = 1, scaleY = 1 } = shape
    return { x, y, scaleX, scaleY }
  }
  return {}
}

/**
 * Whether each step of an adjustment is worked out from the shape as it was when it began. A
 * polygon or path taken to almost nothing and back would otherwise end a little different.
 */
export const sizesFromStart = isOutline

/** The scale that makes a side `size` long, on the side it is on now if it is mirrored. */
function scaleTo(side: Side, size: number | undefined): number {
  if (size === undefined) return side.scale
  const length = Math.min(MAX_OUTLINE_SIZE, Math.max(MIN_SHAPE_SIZE, size))
  if (length === sizeOf(side)) return side.scale
  const scale = Math.abs(length - side.size) < SAME_SIZE ? 1 : length / side.size
  return side.scale < 0 ? -scale : scale
}

/** Without what is lost in the last digits, so a size and then the first again changes nothing. */
function tidy(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6
  return Math.abs(value - rounded) < 1e-9 ? rounded : value
}

/** A polygon or path stretched along its own axes, its center left where it is. */
function outlinePatch(
  shape: OutlineShape,
  edit: { width?: number; height?: number }
): Partial<LayoutShape> | null {
  const sides = outlineSides(shape)
  if (!sides) return null
  const scaleX = scaleTo(sides.x, edit.width)
  const scaleY = scaleTo(sides.y, edit.height)
  if (shape.type === 'polygon') {
    // Its x and y are its center, wherever its points are around that.
    return {
      points: shape.points.map(({ x, y }) => ({ x: tidy(x * scaleX), y: tidy(y * scaleY) }))
    }
  }
  // How far stretching moves its center from its x and y, turned as the shape is. One drawn
  // around its center is off it by no more than the rounding of its data.
  const moved = ({ middle, scale }: Side, to: number): number =>
    Math.abs(middle) < SAME_SIZE / 10 ? 0 : middle * (scale - to)
  const [dx, dy] = [moved(sides.x, scaleX), moved(sides.y, scaleY)]
  if (dx === 0 && dy === 0) return { x: shape.x, y: shape.y, scaleX, scaleY }
  const turn = (shape.rotation * Math.PI) / 180
  return {
    x: tidy(shape.x + dx * Math.cos(turn) - dy * Math.sin(turn)),
    y: tidy(shape.y + dx * Math.sin(turn) + dy * Math.cos(turn)),
    scaleX,
    scaleY
  }
}

/** The largest corner radius a rectangle of this size can have: half its smaller side. */
export function maxCornerRadius(shape: Pick<RectShape, 'width' | 'height'>): number {
  return Math.min(shape.width, shape.height) / 2
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/** The side of a rectangle or ellipse set to `size`, from the length it has `now`. */
const sideFor = (size: number, now: number): number => clamp(size, MIN_SHAPE_SIZE, typedReach(now))

/**
 * The change to make to `shape` for `edit`, with every value kept in range: sizes from
 * `MIN_SHAPE_SIZE` to as far as a field goes, a corner radius from 0 to half the smaller side. A rectangle made smaller than its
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
    const width = 'width' in edit ? sideFor(edit.width, shape.width) : shape.width
    const height = 'height' in edit ? sideFor(edit.height, shape.height) : shape.height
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
      const radius = sideFor(edit.diameter, shape.radiusX * 2) / 2
      return { radiusX: radius, radiusY: radius }
    }
    if ('width' in edit) {
      return { radiusX: sideFor(edit.width, shape.radiusX * 2) / 2 }
    }
    return { radiusY: sideFor(edit.height, shape.radiusY * 2) / 2 }
  }
  if (!isOutline(shape) || 'diameter' in edit || 'cornerRadius' in edit) return null
  return outlinePatch(shape, edit)
}
