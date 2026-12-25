/**
 * Finds the outlines that are holes in others or cut into their edge, and those that are drawn
 * more than once. Drawing and CAD programs often write a hole as an outline of its own, inside
 * the one it is in, rather than as part of the same path, and a shape's fill and its line as two
 * shapes.
 */
import { filledArea, type FillRule, type PathPoint } from '../../../shared/svg-path'
import { boxAround, BoxTree, type Box } from './box-tree'
import { JOIN_GAP } from './join-lines'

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
  box: Box
}

/** An outline and what is taken out of it. */
export interface NestedOutline<T> {
  outline: T
  /** The ones inside it. */
  holes: T[]
  /** White ones drawn over its edge. */
  notches: T[]
  /**
   * Whether all of them have to be cut out of it. When not, they are only holes, and can be drawn
   * with it in one path filled by the even-odd rule. That would fill in what two of them share,
   * or what one goes around twice.
   */
  needsCutting: boolean
}

/** Outlines whose areas are this close can be one drawn twice, in mm². */
const SAME_AREA = 0.01
/** Closer than this to a line is on it, in mm. */
const ON_LINE = 0.001
/** How far beside a side to look, in mm. An overlap narrower is an end run past its start. */
const BESIDE = JOIN_GAP

/** One closed line of an outline, set up so that a place on it is found without going around it. */
class Ring {
  readonly box: Box
  readonly length: number
  private readonly corners: readonly PathPoint[]
  private readonly tree: BoxTree

  constructor(corners: readonly PathPoint[]) {
    this.corners = corners
    this.box = boxAround(corners)
    const sides = this.sides()
    this.length = sides.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0)
    this.tree = new BoxTree(sides.map(boxAround))
  }

  side(index: number): [PathPoint, PathPoint] {
    return [this.corners[index], this.corners[(index + 1) % this.corners.length]]
  }

  sides(): Array<[PathPoint, PathPoint]> {
    return this.corners.map((_, i) => this.side(i))
  }

  /** The middle of every side. */
  middles(): PathPoint[] {
    return this.sides().map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }))
  }

  /** How many times it goes around a point, by what it crosses to the right of it. */
  windingAt({ x, y }: PathPoint): number {
    let winding = 0
    this.tree.visit((box, first, end) => {
      if (box.maxX <= x || box.minY > y || box.maxY < y) return false
      const [from] = this.side(first)
      const [, to] = this.side(end - 1)
      const alone = end - first === 1
      if (alone && from.y <= y !== to.y <= y) {
        const crossing = from.x + ((y - from.y) * (to.x - from.x)) / (to.y - from.y)
        if (crossing > x) winding += from.y < to.y ? 1 : -1
        return false
      }
      if (alone || box.minX <= x) return true
      // All of it is to the right: however it goes up and down, only where it ends counts.
      if (from.y <= y !== to.y <= y) winding += from.y < to.y ? 1 : -1
      return false
    })
    return winding
  }

  /** Whether a side from `p` to `q` passes through one of these. Touching is not crossing. */
  isCrossedBy([p, q]: [PathPoint, PathPoint]): boolean {
    const line = boxAround([p, q])
    let crossed = false
    this.tree.visit((box, first, end) => {
      if (crossed || !overlap(box, line)) return false
      if (end - first > 1) return true
      const [r, s] = this.side(first)
      crossed = sideOf(p, q, r) * sideOf(p, q, s) < 0 && sideOf(r, s, p) * sideOf(r, s, q) < 0
      return false
    })
    return crossed
  }

  /** Whether a point is on one of its sides, or no farther than `reach` from it. */
  isNear(point: PathPoint, reach: number): boolean {
    const around = grown({ minX: point.x, minY: point.y, maxX: point.x, maxY: point.y }, reach)
    let near = false
    this.tree.visit((box, first, end) => {
      if (near || !overlap(box, around)) return false
      if (end - first > 1) return true
      near = distanceToSide(point, this.side(first)) <= reach
      return false
    })
    return near
  }

  /** Whether it goes where `other` does, wherever each starts and whichever way each goes. */
  follows(other: Ring): boolean {
    if (!within(this.box, grown(other.box, JOIN_GAP))) return false
    if (!within(other.box, grown(this.box, JOIN_GAP))) return false
    const near = (a: Ring, b: Ring): boolean =>
      a.corners.every((point) => b.isNear(point, JOIN_GAP)) &&
      a.middles().every((point) => b.isNear(point, JOIN_GAP))
    return near(this, other) && near(other, this)
  }
}

/** An outline with its rings, and what is worked out once from them. */
class Placed<T extends PaintedOutline> {
  readonly outline: T
  readonly rings: readonly Ring[]
  paint: Paint
  private overlaps: boolean | undefined

  constructor(outline: T) {
    this.outline = outline
    this.rings = outline.corners.map((corners) => new Ring(corners))
    this.paint = outline.paint
  }

  /**
   * Whether it goes around some of what it fills more than once. The even-odd rule would leave
   * that part out.
   */
  get overlapsItself(): boolean {
    const { corners, fillRule, area } = this.outline
    this.overlaps ??=
      fillRule === 'nonzero' &&
      // The area is only measured in places: a small part of many corners can be missed. Such a
      // part has sides with nothing crossing them, so it is found beside their middles.
      (Math.abs(filledArea(corners, 'evenodd') - area) > SAME_AREA ||
        this.besideMiddles().some((point) => {
          const winding = this.windingAt(point)
          return winding !== 0 && winding % 2 === 0
        }))
    return this.overlaps
  }

  private windingAt(point: PathPoint): number {
    return this.rings.reduce((sum, ring) => sum + ring.windingAt(point), 0)
  }

  /** The places to either side of the middle of every side. */
  private besideMiddles(): PathPoint[] {
    return this.rings.flatMap((ring) =>
      ring.sides().flatMap(([a, b]) => {
        const [dx, dy] = [b.x - a.x, b.y - a.y]
        const by = BESIDE / (Math.hypot(dx, dy) || 1)
        return [by, -by].map((k) => ({ x: (a.x + b.x) / 2 - dy * k, y: (a.y + b.y) / 2 + dx * k }))
      })
    )
  }

  isFilledAt(point: PathPoint): boolean {
    const winding = this.windingAt(point)
    return this.outline.fillRule === 'evenodd' ? winding % 2 !== 0 : winding !== 0
  }

  middles(): PathPoint[] {
    return this.rings.flatMap((ring) => ring.middles())
  }

  crosses(other: Placed<T>): boolean {
    return this.rings.some((ring) =>
      ring.sides().some((side) => other.rings.some((theirs) => theirs.isCrossedBy(side)))
    )
  }

  /** Whether what they fill has any of the same area. Touching is not overlapping. */
  overlapsWith(other: Placed<T>): boolean {
    if (!overlap(this.outline.box, other.outline.box)) return false
    const reachesInto = (a: Placed<T>, b: Placed<T>): boolean =>
      a
        .middles()
        .some(
          (point) => b.isFilledAt(point) && !b.rings.some((ring) => ring.isNear(point, ON_LINE))
        )
    return this.crosses(other) || reachesInto(this, other) || reachesInto(other, this)
  }

  isInside(outer: Placed<T>): boolean {
    if (outer.outline.area - this.outline.area <= SAME_AREA) return false
    if (!within(this.outline.box, outer.outline.box)) return false
    // Where the two touch, a point can fall to either side: most of them decide.
    const middles = this.middles()
    const inside = middles.filter((point) => outer.isFilledAt(point)).length
    return inside * 2 > middles.length && !this.crosses(outer)
  }
}

/**
 * Put each outline that is a hole with the one around it, and each white one with those whose
 * edge it is drawn over. An outline inside a hole is not a hole but one of its own again. One
 * drawn more than once counts once: a hole drawn twice would be filled in again. The rest keep
 * their order.
 *
 * `notches` is how many white ones are cut into an edge and are no hole as well. `unseen` is how
 * many were left out: white ones inside a white hole, where nothing shows of them.
 */
export function nestOutlines<T extends PaintedOutline>(
  outlines: readonly T[]
): { nested: NestedOutline<T>[]; notches: number; unseen: number } {
  const placed = withoutRepeats(outlines.map((outline) => new Placed(outline)))
  const bySize = [...placed].sort((a, b) => b.outline.area - a.outline.area)
  const holesIn = new Map<Placed<T>, Placed<T>[]>()
  const notchesIn = findNotches(placed)
  const notching = new Set([...notchesIn.values()].flat())
  const inner = new Set(notching)
  const needCutting = new Set(notchesIn.keys())
  let notches = notching.size
  let unseen = 0
  for (const [i, one] of bySize.entries()) {
    // The smallest outline around it is the last before it that holds it.
    let around: Placed<T> | undefined
    for (let k = i - 1; k >= 0 && !around; k--) {
      if (one.isInside(bySize[k])) around = bySize[k]
    }
    if (!around) continue
    if (inner.has(around)) {
      if (one.paint === 'white' && isWhite(around.paint) && !notching.has(one)) {
        inner.add(one)
        unseen++
      }
      continue
    }
    if (!isHole(one.paint, around.paint)) continue
    inner.add(one)
    if (notching.has(one)) notches--
    const holes = holesIn.get(around) ?? []
    holesIn.set(around, holes)
    if (
      !needCutting.has(around) &&
      (one.overlapsItself || around.overlapsItself || holes.some((hole) => hole.overlapsWith(one)))
    ) {
      needCutting.add(around)
    }
    holes.push(one)
  }
  const outlinesOf = (list: Placed<T>[] = []): T[] => list.map(({ outline }) => outline)
  const nested = placed
    .filter((one) => !inner.has(one))
    .map((one) => ({
      outline: one.outline,
      holes: outlinesOf(holesIn.get(one)),
      notches: outlinesOf(notchesIn.get(one)),
      needsCutting: needCutting.has(one)
    }))
  return { nested, notches, unseen }
}

/**
 * The white outlines drawn over part of a colored one and past its edge, by the one they are over:
 * the paper shows there. `placed` is in the order drawn, the lowest first.
 */
function findNotches<T extends PaintedOutline>(
  placed: readonly Placed<T>[]
): Map<Placed<T>, Placed<T>[]> {
  const found = new Map<Placed<T>, Placed<T>[]>()
  for (const [i, over] of placed.entries()) {
    if (!isWhite(over.paint)) continue
    for (const under of placed.slice(0, i)) {
      if (under.paint !== 'color' || over.isInside(under) || under.isInside(over)) continue
      if (!over.overlapsWith(under)) continue
      found.set(under, [...(found.get(under) ?? []), over])
    }
  }
  return found
}

const isWhite = (paint: Paint): boolean => paint === 'white' || paint === 'white-with-line'

/**
 * Leave out what is drawn again: the same outline, or a line or white shape along the edge or
 * the hole of one that has both.
 */
function withoutRepeats<T extends PaintedOutline>(all: readonly Placed<T>[]): Placed<T>[] {
  // Those with the most rings first: one with a hole takes in what is drawn along it.
  const byRings = all
    .map((one, order) => ({ one, order }))
    .sort((a, b) => b.one.rings.length - a.one.rings.length || a.order - b.order)
  const kept: Placed<T>[] = []
  for (const { one } of byRings) {
    const repeats = (other: Placed<T>): boolean =>
      one.rings.every((ring) => other.rings.some((theirs) => ring.follows(theirs)))
    const same = kept.find(
      (other) => other.rings.length === one.rings.length && sameArea(one, other) && repeats(other)
    )
    if (same) same.paint = paintedOver(same.paint, one.paint)
    else if (
      one.paint === 'color' ||
      !kept.some((other) => other.rings.length > one.rings.length && repeats(other))
    ) {
      kept.push(one)
    }
  }
  const keeps = new Set(kept)
  return all.filter((one) => keeps.has(one))
}

/** Whether they fill as much, give or take what their edges can be apart. */
function sameArea<T extends PaintedOutline>(a: Placed<T>, b: Placed<T>): boolean {
  const length = a.rings.reduce((sum, ring) => sum + ring.length, 0)
  return Math.abs(a.outline.area - b.outline.area) <= JOIN_GAP * length + SAME_AREA
}

/** What shows of an outline painted once and then again. */
function paintedOver(under: Paint, over: Paint): Paint {
  if (over === 'color' || (over === 'none' && under === 'color')) return 'color'
  if (over === 'none' && under === 'none') return 'none'
  return over === 'white' && (under === 'white' || under === 'color') ? 'white' : 'white-with-line'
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

const grown = (box: Box, by: number): Box => ({
  minX: box.minX - by,
  minY: box.minY - by,
  maxX: box.maxX + by,
  maxY: box.maxY + by
})

const within = (a: Box, b: Box): boolean =>
  a.minX >= b.minX && a.minY >= b.minY && a.maxX <= b.maxX && a.maxY <= b.maxY

const overlap = (a: Box, b: Box): boolean =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY

/** -1 or 1 by the side of the line from `a` to `b` that `p` is on, 0 when it is on the line. */
function sideOf(a: PathPoint, b: PathPoint, p: PathPoint): number {
  const away = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  return Math.abs(away) <= ON_LINE * Math.hypot(b.x - a.x, b.y - a.y) ? 0 : Math.sign(away)
}

function distanceToSide(p: PathPoint, [a, b]: [PathPoint, PathPoint]): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y)
}
