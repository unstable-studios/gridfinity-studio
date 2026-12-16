/**
 * Dividers: straight walls inside a hollow bin, from its floor to the top of its walls.
 *
 * A divider is stored as its line: its center (`x`, `y`, from the center of its bin, with y
 * increasing downward as on the canvas), its `length` from end to end, and its `rotation`,
 * in degrees clockwise as drawn. Each end is rounded, half the divider's `thickness` past the
 * end of the line. An end snapped to a wall is on the inside of the wall, so its round end is
 * buried in it. An end snapped to another divider is on that divider's center line, or on its
 * end; a thicker divider's round end is cut off at the far face of a thinner one it ends on.
 */
import { WALL_THICKNESS } from './gridfinity-dimensions'

export interface Point {
  x: number
  y: number
}

/** The part of a divider that says where its line is. */
export interface DividerLine {
  x: number
  y: number
  rotation: number
  length: number
}

/** Thickness of a new divider, in mm: the bin's own walls. */
export const DEFAULT_DIVIDER_THICKNESS = WALL_THICKNESS

/** The thinnest divider a printer can make, in mm: two lines of a 0.4 mm nozzle. */
export const MIN_DIVIDER_THICKNESS = 0.8

/** The thickest divider, in mm. */
export const MAX_DIVIDER_THICKNESS = 10

/** The shortest divider, in mm. A drag shorter than this draws none. */
export const MIN_DIVIDER_LENGTH = 2

/** The two ends of a divider's line. */
export function dividerEnds(line: DividerLine): [Point, Point] {
  const turn = (line.rotation * Math.PI) / 180
  const dx = (Math.cos(turn) * line.length) / 2
  const dy = (Math.sin(turn) * line.length) / 2
  return [
    { x: line.x - dx, y: line.y - dy },
    { x: line.x + dx, y: line.y + dy }
  ]
}

/** The divider whose line runs from `a` to `b`. */
export function dividerFromEnds(a: Point, b: Point): DividerLine {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    rotation: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    length: Math.hypot(b.x - a.x, b.y - a.y)
  }
}

/**
 * The angle a divider is shown at, in degrees counterclockwise from the X axis with Y
 * increasing upward, as positions are shown: from 0 up to 180, since a line turned half a
 * turn is the same line.
 */
export function shownAngle(rotation: number): number {
  const angle = (((-rotation % 180) + 180) % 180) + 0
  // Rounding can leave 180 for a line at 0.
  return angle >= 180 - 1e-9 ? 0 : angle
}

/** The rotation that shows as `angle` (`shownAngle`). */
export function rotationOf(angle: number): number {
  return -angle
}

/** The inside of a bin's walls: half its width and half its depth, from its center. */
export interface Inside {
  halfWidth: number
  halfDepth: number
}

/** What a divider's end snaps to. */
export interface SnapTargets {
  inside: Inside
  /** The lines of the other dividers in the bin. */
  others: Array<[Point, Point]>
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** The point of the segment from `a` to `b` nearest `p`. */
function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return a
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq))
  return { x: a.x + t * dx, y: a.y + t * dy }
}

/** `value` moved onto `-limit` or `limit` when it is within `reach` of one. */
function snapToWall(value: number, limit: number, reach: number): number {
  if (Math.abs(value - limit) <= reach) return limit
  if (Math.abs(value + limit) <= reach) return -limit
  return value
}

/**
 * Where an end at `p` snaps, or null when nothing is within `reach`. Another divider's end
 * comes first, then a point on another divider's line, then the inner walls: an end near a
 * corner snaps to both walls.
 */
export function snapEnd(p: Point, targets: SnapTargets, reach: number): Point | null {
  let best: Point | null = null
  let bestDistance = Infinity
  for (const [a, b] of targets.others) {
    for (const end of [a, b]) {
      const d = distance(p, end)
      if (d <= reach && d < bestDistance) {
        best = end
        bestDistance = d
      }
    }
  }
  if (best) return { ...best }
  for (const [a, b] of targets.others) {
    const on = nearestOnSegment(p, a, b)
    const d = distance(p, on)
    if (d <= reach && d < bestDistance) {
      best = on
      bestDistance = d
    }
  }
  if (best) return best
  const { halfWidth, halfDepth } = targets.inside
  const wall = { x: snapToWall(p.x, halfWidth, reach), y: snapToWall(p.y, halfDepth, reach) }
  return wall.x !== p.x || wall.y !== p.y ? wall : null
}

/** `p` kept inside the bin's walls. */
export function keepInside(p: Point, inside: Inside): Point {
  return {
    x: Math.min(inside.halfWidth, Math.max(-inside.halfWidth, p.x)),
    y: Math.min(inside.halfDepth, Math.max(-inside.halfDepth, p.y))
  }
}

/**
 * How far to move a divider whose ends are `ends` so that one of them snaps: the end that
 * moves least to snap. Then as far again as keeps both ends inside the walls, if the divider
 * fits between them.
 */
export function snapMove(ends: [Point, Point], targets: SnapTargets, reach: number): Point {
  let offset = { x: 0, y: 0 }
  let least = Infinity
  for (const end of ends) {
    const snapped = snapEnd(end, targets, reach)
    if (!snapped) continue
    const d = distance(end, snapped)
    if (d < least) {
      least = d
      offset = { x: snapped.x - end.x, y: snapped.y - end.y }
    }
  }
  const { halfWidth, halfDepth } = targets.inside
  const xs = ends.map((end) => end.x + offset.x)
  const ys = ends.map((end) => end.y + offset.y)
  const back = (low: number, high: number, limit: number): number => {
    if (high - low > 2 * limit) return 0
    if (low < -limit) return -limit - low
    if (high > limit) return limit - high
    return 0
  }
  return {
    x: offset.x + back(Math.min(...xs), Math.max(...xs), halfWidth),
    y: offset.y + back(Math.min(...ys), Math.max(...ys), halfDepth)
  }
}

/**
 * The part of the line from `a` to `b` inside `inside`, or null when none of it is. A divider
 * that reaches past its bin is cut back to the bin's edge.
 */
export function clipToInside(a: Point, b: Point, inside: Inside): [Point, Point] | null {
  // Liang–Barsky: the line is a + t (b - a), kept for t in [low, high].
  const dx = b.x - a.x
  const dy = b.y - a.y
  let low = 0
  let high = 1
  const sides: Array<[number, number]> = [
    [-dx, a.x + inside.halfWidth],
    [dx, inside.halfWidth - a.x],
    [-dy, a.y + inside.halfDepth],
    [dy, inside.halfDepth - a.y]
  ]
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) low = Math.max(low, t)
    else high = Math.min(high, t)
    if (low > high) return null
  }
  return [
    { x: a.x + low * dx, y: a.y + low * dy },
    { x: a.x + high * dx, y: a.y + high * dy }
  ]
}
