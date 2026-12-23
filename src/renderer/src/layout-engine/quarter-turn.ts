/**
 * A quarter turn clockwise on screen, as plain math with nothing from Konva: for turning a
 * bin with its pockets (`placeGroups`), and for anything else that turns items about a
 * center, such as item groups (spec 016).
 *
 * Points are in the shown frame (`position-frame.ts`): X right, Y up, about the center of
 * the turn. Clockwise on screen takes a point right of the center to below it, (x, y) to
 * (y, −x). Rotations grow by 90, the sign the rest of the app uses for clockwise.
 */
import type { Point } from './position-frame'
import type { PatternAxis } from '../../../shared/types/project'

/** `point` turned a quarter turn clockwise about the origin, in the shown frame. */
export function quarterTurnPoint(point: Point): Point {
  return { x: point.y, y: -point.x }
}

/**
 * The same turn for a point stored with Y down: the shown frame with Y turned over, so
 * (x, y) goes to (−y, x).
 */
export function quarterTurnStoredPoint(point: Point): Point {
  const turned = quarterTurnPoint({ x: point.x, y: -point.y })
  return { x: turned.x, y: -turned.y }
}

/** A rotation in degrees, a quarter turn clockwise further, in [0, 360). */
export function quarterTurnRotation(rotation: number): number {
  return (((rotation + 90) % 360) + 360) % 360
}

/**
 * A pattern's axes, turned with the item it repeats: each direction turns, in the shown
 * frame, and its count and spacing stay. A gap is measured along the turned item, so it
 * stays too.
 */
export function quarterTurnAxes(axes: readonly PatternAxis[]): PatternAxis[] {
  return axes.map((axis) => {
    const { x, y } = quarterTurnPoint(axis.direction)
    // `+ 0` keeps a zero +0.
    return { ...axis, direction: { x: x + 0, y: y + 0 } }
  })
}

/** A box's size once turned a quarter turn: width and height swap. */
export function quarterTurnSize<T extends { width: number; height: number }>(size: T): T {
  return { ...size, width: size.height, height: size.width }
}

/**
 * How a shape is turned with what holds it, stored with Y down about the holder's center.
 * A box (a rectangle or an ellipse, whose sides follow its axes) swaps its sides and keeps
 * its rotation, so a square-cornered slot stays one with no angle. Any other shape keeps
 * its outline and takes 90° more.
 */
export function quarterTurnShape(
  shape: { x: number; y: number; rotation: number },
  isBox: boolean
): {
  x: number
  y: number
  rotation: number
  swapSides: boolean
} {
  const { x, y } = quarterTurnStoredPoint(shape)
  return isBox
    ? { x, y, rotation: shape.rotation, swapSides: true }
    : { x, y, rotation: quarterTurnRotation(shape.rotation), swapSides: false }
}
