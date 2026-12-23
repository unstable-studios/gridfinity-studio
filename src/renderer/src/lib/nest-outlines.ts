/**
 * Finds the outlines that are holes in others. Drawing and CAD programs often write a hole as
 * an outline of its own, inside the one it is in, rather than as part of the same path.
 */
import { filledArea, type FillRule, type PathPoint } from '../../../shared/svg-path'

/**
 * How an outline is painted, as far as it says what is a hole:
 * - `none`: only its line is drawn.
 * - `white`: as bare paper, with no line around it.
 * - `white-with-line`: as bare paper, its line drawn.
 * - `color`: filled with anything else.
 */
export type Paint = 'none' | 'white' | 'white-with-line' | 'color'

export interface PaintedOutline {
  /** Its corners in mm, its curves cut into segments: more than one list when it has holes. */
  corners: readonly PathPoint[][]
  fillRule: FillRule
  paint: Paint
  /** What it encloses, in mm². */
  area: number
  box: { minX: number; minY: number; maxX: number; maxY: number }
}

/** An outline and the ones that are holes in it. */
export interface NestedOutline<T> {
  outline: T
  holes: T[]
}

/** Outlines whose areas are this close can be one drawn twice, in mm². */
const SAME_AREA = 0.01

/**
 * Put each outline that is a hole with the one around it. An outline inside a hole is not a
 * hole but one of its own again. The rest keep their order.
 */
export function nestOutlines<T extends PaintedOutline>(outlines: readonly T[]): NestedOutline<T>[] {
  const bySize = [...outlines].sort((a, b) => b.area - a.area)
  const holesIn = new Map<T, T[]>()
  const holes = new Set<T>()
  for (const [i, inner] of bySize.entries()) {
    // The smallest outline around it is the last before it that holds it.
    let around: T | undefined
    for (let k = i - 1; k >= 0 && !around; k--) {
      if (isInside(inner, bySize[k])) around = bySize[k]
    }
    if (!around || holes.has(around) || !isHole(inner.paint, around.paint)) continue
    if (overlapsItself(around)) continue
    holes.add(inner)
    holesIn.set(around, [...(holesIn.get(around) ?? []), inner])
  }
  return outlines
    .filter((outline) => !holes.has(outline))
    .map((outline) => ({ outline, holes: holesIn.get(outline) ?? [] }))
}

/**
 * White on a color is the paper showing through. In a drawing of bare lines, a line inside
 * another is the edge of a hole. A line drawn on a color is only a detail of it, and a white
 * shape with no line around it can be the page.
 */
function isHole(inner: Paint, outer: Paint): boolean {
  if (inner === 'color') return false
  if (outer === 'color') return inner !== 'none'
  return outer !== 'white'
}

/** Holes are cut by the even-odd rule, which would also cut where an outline overlaps itself. */
function overlapsItself({ corners, fillRule, area }: PaintedOutline): boolean {
  return fillRule === 'nonzero' && Math.abs(filledArea(corners, 'evenodd') - area) > SAME_AREA
}

function isInside(inner: PaintedOutline, outer: PaintedOutline): boolean {
  if (outer.area - inner.area <= SAME_AREA) return false
  const [a, b] = [inner.box, outer.box]
  if (a.minX < b.minX || a.minY < b.minY || a.maxX > b.maxX || a.maxY > b.maxY) return false
  // Where the two touch, a point can fall to either side: most of them decide.
  let inside = 0
  let count = 0
  for (const corners of inner.corners) {
    for (const [p, q] of sides(corners)) {
      count++
      if (isFilled((p.x + q.x) / 2, (p.y + q.y) / 2, outer)) inside++
    }
  }
  return inside * 2 > count && !cross(inner, outer)
}

function sides(corners: readonly PathPoint[]): Array<[PathPoint, PathPoint]> {
  return corners.map((point, i) => [point, corners[(i + 1) % corners.length]])
}

function isFilled(x: number, y: number, { corners, fillRule }: PaintedOutline): boolean {
  let winding = 0
  for (const outline of corners) {
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i]
      const b = outline[(i + 1) % outline.length]
      if (a.y <= y === b.y <= y) continue
      if (a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y) > x) winding += a.y < b.y ? 1 : -1
    }
  }
  return fillRule === 'evenodd' ? winding % 2 !== 0 : winding !== 0
}

/** Whether a side of one passes through a side of the other. Touching is not crossing. */
function cross(a: PaintedOutline, b: PaintedOutline): boolean {
  const others = b.corners.flatMap(sides)
  return a.corners.flatMap(sides).some(([p, q]) => {
    const [minX, maxX] = [Math.min(p.x, q.x), Math.max(p.x, q.x)]
    const [minY, maxY] = [Math.min(p.y, q.y), Math.max(p.y, q.y)]
    return others.some(([r, s]) => {
      if ((r.x < minX && s.x < minX) || (r.x > maxX && s.x > maxX)) return false
      if ((r.y < minY && s.y < minY) || (r.y > maxY && s.y > maxY)) return false
      return sideOf(p, q, r) * sideOf(p, q, s) < 0 && sideOf(r, s, p) * sideOf(r, s, q) < 0
    })
  })
}

/** -1 or 1 by the side of the line from `a` to `b` that `p` is on, 0 within a thousandth of a mm. */
function sideOf(a: PathPoint, b: PathPoint, p: PathPoint): number {
  const away = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  return Math.abs(away) <= 0.001 * Math.hypot(b.x - a.x, b.y - a.y) ? 0 : Math.sign(away)
}
