/**
 * Finds the outlines that are holes in others or cut into their edge, and those that are drawn
 * more than once. Drawing and CAD programs often write a hole as an outline of its own, inside
 * the one it is in, rather than as part of the same path, and a shape's fill and its line as two
 * shapes.
 */
import { filledArea, type FillRule, type PathPoint } from '../../../shared/svg-path'
import { boxAround, BoxTree, type Box } from './box-tree'
import { CURVE_TOLERANCE } from './curve-segments'
import type { CutOut } from './cut-out'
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
  /** How white its fill is, up to 255, when its paint is white. */
  whiteness: number
  /** Whether nothing of its fill shows. */
  isClear: boolean
  /** Whether a line in a color is drawn along its edge, which shows beyond it. */
  lined: boolean
  /** The see-through elements it is in, itself too when it is one. */
  veils: readonly number[]
  /** The elements it is in that can leave out some of it, such as those with a clip or mask. */
  clips: readonly number[]
  /** What it encloses, in mm². */
  area: number
  box: Box
}

/** An outline and what is taken out of it. */
export interface NestedOutline<T> {
  outline: T
  /** The ones inside it. A white one can be a hole in several, drawn over each other. */
  holes: T[]
  /** White ones drawn over its edge. */
  notches: T[]
  /**
   * Whether all of them have to be cut out of it. When not, they are only holes, and can be drawn
   * with it in one path filled by the even-odd rule. That would fill in what two of them share,
   * what one shares with a hole in the outline's own path, or what one goes around twice.
   */
  needsCutting: boolean
}

/** As white as a fill can be. */
const PURE_WHITE = 255
/** Outlines whose areas are this close can be one drawn twice, in mm². */
const SAME_AREA = 0.01
/** How far two lines along the same curve can be apart, each cut into segments, in mm. */
const CURVES_APART = 2 * CURVE_TOLERANCE
/** Closer than this to a line is on it, in mm. */
const ON_LINE = 0.001
/** How far beside a side to look, in mm. An overlap narrower is an end run past its start. */
const BESIDE = JOIN_GAP

/** How much of an outline another one covers. */
type Cover = 'none' | 'part' | 'all'

type Side = [PathPoint, PathPoint]

const middleOf = ([a, b]: Side): PathPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** The places to either side of the middle of a side. */
function besideMiddle([a, b]: Side): [PathPoint, PathPoint] {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const by = BESIDE / (Math.hypot(dx, dy) || 1)
  const { x, y } = middleOf([a, b])
  return [
    { x: x - dy * by, y: y + dx * by },
    { x: x + dy * by, y: y - dx * by }
  ]
}

/** One closed line of an outline, set up so that a place on it is found without going around it. */
class Ring {
  readonly box: Box
  readonly length: number
  /** What it goes around, in mm², unless it crosses itself. */
  readonly area: number
  private readonly corners: readonly PathPoint[]
  private readonly tree: BoxTree

  constructor(corners: readonly PathPoint[]) {
    this.corners = corners
    this.box = boxAround(corners)
    const sides = this.sides()
    this.length = sides.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0)
    this.area = Math.abs(sides.reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0)) / 2
    this.tree = new BoxTree(sides.map(boxAround))
  }

  side(index: number): Side {
    return [this.corners[index], this.corners[(index + 1) % this.corners.length]]
  }

  sides(): Side[] {
    return this.corners.map((_, i) => this.side(i))
  }

  /** The middle of every side. */
  middles(): PathPoint[] {
    return this.sides().map(middleOf)
  }

  /** Every corner, and the middle of every side. */
  spots(): PathPoint[] {
    return [...this.corners, ...this.middles()]
  }

  /** Whether it goes around all of `other`. */
  goesAround(other: Ring): boolean {
    if (this.area <= other.area || !within(other.box, this.box)) return false
    const middles = other.middles()
    const inside = middles.filter((point) => this.windingAt(point) !== 0).length
    return inside * 2 > middles.length && !other.sides().some((side) => this.isCrossedBy(side))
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
  isCrossedBy([p, q]: Side): boolean {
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

  /** Whether any of its sides near `place` is as asked. */
  hasSide(place: Box, isAsked: (side: Side) => boolean): boolean {
    let found = false
    this.tree.visit((box, first, end) => {
      if (found || !overlap(box, place)) return false
      if (end - first > 1) return true
      found = isAsked(this.side(first))
      return false
    })
    return found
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
  /** Those that are the edge of a hole in it. */
  readonly holeRings: readonly Ring[]
  /** The rest: around it, and around what is in a hole. */
  private readonly outerRings: readonly Ring[]
  /** What it encloses with its holes, in mm². */
  readonly extent: number
  paint: Paint
  whiteness: number
  isClear: boolean
  veils: readonly number[]
  clips: readonly number[]
  /** When it was last filled, counting from the first outline drawn. */
  turn: number
  /**
   * Whether it is white along the edge or the hole of another one. It can still cut what is under
   * both, but is no shape of its own.
   */
  isRepeat = false
  private overlaps: boolean | undefined
  private readonly covers = new Map<Placed<T>, Cover>()

  constructor(outline: T, turn: number) {
    this.outline = outline
    this.turn = turn
    this.rings = outline.corners.map((corners) => new Ring(corners))
    this.holeRings = this.rings.filter(
      (ring) => this.rings.filter((other) => other.goesAround(ring)).length % 2 !== 0
    )
    this.outerRings = this.rings.filter((ring) => !this.holeRings.includes(ring))
    const outer = this.outerRings.reduce((sum, { area }) => sum + area, 0)
    this.extent = this.holeRings.length > 0 ? Math.max(outline.area, outer) : outline.area
    this.paint = outline.paint
    this.whiteness = outline.whiteness
    this.isClear = outline.isClear
    this.veils = outline.veils
    this.clips = outline.clips
  }

  /** Take on the paint of the same outline drawn later. */
  repaint(later: Placed<T>): void {
    this.paint = paintedOver(this.paint, later.paint)
    this.whiteness = later.whiteness
    this.isClear = later.isClear
    this.veils = later.veils
    this.clips = later.clips
    this.turn = later.turn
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
    return this.rings.flatMap((ring) => ring.sides().flatMap(besideMiddle))
  }

  isFilledAt(point: PathPoint): boolean {
    const winding = this.windingAt(point)
    return this.outline.fillRule === 'evenodd' ? winding % 2 !== 0 : winding !== 0
  }

  middles(): PathPoint[] {
    return this.rings.flatMap((ring) => ring.middles())
  }

  private crosses(rings: readonly Ring[]): boolean {
    return this.rings.some((ring) =>
      ring.sides().some((side) => rings.some((other) => other.isCrossedBy(side)))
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
    return this.crosses(other.rings) || reachesInto(this, other) || reachesInto(other, this)
  }

  /** Whether any line of one crosses a line of the other, or only comes to it. */
  private meets(other: Placed<T>): boolean {
    const comesTo = (a: Ring, b: Ring): boolean =>
      a.hasSide(grown(b.box, ON_LINE), ([corner]) => b.isNear(corner, ON_LINE))
    // Every side of one is looked for in the other: the one with the fewest.
    const isShorter = this.outline.corners.flat().length <= other.outline.corners.flat().length
    return (
      (isShorter ? this.crosses(other.rings) : other.crosses(this.rings)) ||
      this.rings.some((ring) =>
        other.rings.some((theirs) => comesTo(ring, theirs) || comesTo(theirs, ring))
      )
    )
  }

  /** Whether its edge runs through what the other fills, clear of the other's own lines. */
  private runsInto(other: Placed<T>): boolean {
    const isThrough = (side: Side): boolean => {
      const middle = middleOf(side)
      const [left, right] = besideMiddle(side)
      return (
        other.isFilledAt(middle) &&
        this.isFilledAt(left) !== this.isFilledAt(right) &&
        !other.rings.some((ring) => ring.isNear(middle, JOIN_GAP))
      )
    }
    return this.rings.some((ring) => ring.hasSide(other.outline.box, isThrough))
  }

  /**
   * How much of it `other` covers. Where their lines meet, a place on them can be taken for either
   * side, so what is left is cut out and measured.
   */
  coveredBy(other: Placed<T>, cutOut: CutOut): Cover {
    const known = this.covers.get(other)
    if (known) return known
    const cover = this.measureCover(other, cutOut)
    this.covers.set(other, cover)
    return cover
  }

  private measureCover(other: Placed<T>, cutOut: CutOut): Cover {
    if (!overlap(this.outline.box, other.outline.box)) return 'none'
    // To one side of that edge it is covered, and to the other it is not.
    if (other.runsInto(this)) return 'part'
    if (this.meets(other)) {
      const left = cutOut(this.outline, [other.outline]).filter(
        (corners) => filledArea([corners], 'nonzero') > SAME_AREA
      )
      if (left.length === 0) return 'all'
      const length = (one: Placed<T>): number =>
        one.rings.reduce((sum, ring) => sum + ring.length, 0)
      const slivers = CURVES_APART * Math.min(length(this), length(other)) + SAME_AREA
      return this.outline.area - filledArea(left, 'nonzero') > slivers ? 'part' : 'none'
    }
    // Each line is all to one side of every line of the other: one place on it tells which.
    const isIn = (ring: Ring, one: Placed<T>): boolean => one.isFilledAt(ring.side(0)[0])
    if (other.rings.some((ring) => isIn(ring, this))) return 'part'
    const covered = this.rings.filter((ring) => isIn(ring, other)).length
    return covered === 0 ? 'none' : covered === this.rings.length ? 'all' : 'part'
  }

  /** Whether `other` covers all of it. Most that are not have a place that is clearly outside. */
  isCoveredBy(other: Placed<T>, cutOut: CutOut): boolean {
    if (!within(this.outline.box, grown(other.outline.box, CURVES_APART))) return false
    const isOutside = (spot: PathPoint): boolean =>
      !other.isFilledAt(spot) && !other.rings.some((ring) => ring.isNear(spot, JOIN_GAP))
    if (this.rings.some((ring) => ring.spots().some(isOutside))) return false
    return this.coveredBy(other, cutOut) === 'all'
  }

  isInside(outer: Placed<T>): boolean {
    if (!this.canBeIn(outer)) return false
    // Where the two touch, a point can fall to either side: most of them decide.
    const middles = this.middles()
    const inside = middles.filter((point) => outer.isFilledAt(point)).length
    return inside * 2 > middles.length && !this.crosses(outer.rings)
  }

  /** Whether it would be inside but for running over the edge of a hole in the other. */
  isInsideButForHoles(outer: Placed<T>): boolean {
    return (
      outer.holeRings.length > 0 &&
      this.canBeIn(outer) &&
      this.crosses(outer.holeRings) &&
      !this.crosses(outer.outerRings) &&
      this.sharesHoleOf(outer)
    )
  }

  /** Whether it covers part of a hole in the other's own path and of what is around that hole. */
  sharesHoleOf(outer: Placed<T>): boolean {
    const { holeRings } = outer
    const isNear = (point: PathPoint, rings: readonly Ring[]): boolean =>
      rings.some((ring) => ring.isNear(point, JOIN_GAP))
    return (
      holeRings.some((ring) =>
        ring.spots().some((point) => this.isFilledAt(point) && !isNear(point, this.rings))
      ) ||
      (this.crosses(holeRings) &&
        this.rings.some((ring) =>
          ring.spots().some((point) => outer.isFilledAt(point) && !isNear(point, holeRings))
        ))
    )
  }

  canBeIn(outer: Placed<T>): boolean {
    return outer.extent - this.extent > SAME_AREA && within(this.outline.box, outer.outline.box)
  }
}

/**
 * Put each outline that is a hole with the one around it, and each white one with those whose
 * edge it is drawn over. An outline inside a hole is not a hole but one of its own again. One
 * drawn more than once counts once: a hole drawn twice would be filled in again. The rest keep
 * their order.
 *
 * `holes` is how many are a hole in others, and `notches` how many white ones are cut into an edge
 * and are no hole as well. `unseen` is how many were left out as nothing shows of them: white ones
 * inside a white hole, colored ones that a white one covers, and white ones that a color does.
 */
export function nestOutlines<T extends PaintedOutline>(
  outlines: readonly T[],
  cutOut: CutOut
): { nested: NestedOutline<T>[]; holes: number; notches: number; unseen: number } {
  const drawn = outlines.map((outline, turn) => new Placed(outline, turn))
  // White under a color shows as little as color under white.
  const isCovered = (one: Placed<T>, over: Placed<T>): boolean =>
    isWhite(one.paint) !== isWhite(over.paint) && blocks(over, one) && one.isCoveredBy(over, cutOut)
  const seen = drawn.filter(
    (one) =>
      one.paint === 'none' || one.outline.lined || !drawn.some((over) => isCovered(one, over))
  )
  const placed = withoutRepeats(seen, cutOut)
  const bySize = [...placed].sort((a, b) => b.extent - a.extent)
  const holesIn = new Map<Placed<T>, Placed<T>[]>()
  const notchesIn = findNotches(placed, cutOut)
  const notching = new Set([...notchesIn.values()].flat())
  const inner = new Set(notching)
  const needCutting = new Set(notchesIn.keys())
  let holes = 0
  let notches = notching.size
  let unseen = drawn.length - seen.length

  const addHole = (one: Placed<T>, around: Placed<T>): void => {
    const others = holesIn.get(around) ?? []
    if (
      !needCutting.has(around) &&
      (one.overlapsItself ||
        around.overlapsItself ||
        one.sharesHoleOf(around) ||
        others.some((hole) => hole.overlapsWith(one)))
    ) {
      needCutting.add(around)
    }
    holesIn.set(around, [...others, one])
  }

  /** Whether a hole takes it out of another one already. Twice would fill it in again. */
  const isCutAlready = (one: Placed<T>, around: Placed<T>): boolean =>
    (holesIn.get(around) ?? []).some((hole) => isWhite(hole.paint) && one.isCoveredBy(hole, cutOut))

  /** Whether a white one is on a color that is drawn over a larger white one, or shows through it. */
  const isOnColorOver = (one: Placed<T>, white: Placed<T>): boolean =>
    placed.some(
      (color) =>
        color.paint === 'color' &&
        !hides(white, color) &&
        isOver(one, color) &&
        isIn(one, color, cutOut)
    )

  /** Whether one is in another. A white one is not where it cuts a color that the other leaves. */
  const isHeld = (one: Placed<T>, other: Placed<T>): boolean => {
    const isLeft = inner.has(other)
    const areWhite = isWhite(one.paint) && isWhite(other.paint)
    if (isLeft && areWhite) return one.isCoveredBy(other, cutOut) && !isOnColorOver(one, other)
    // White that a clip leaves some of can miss the hole it runs over, or the color around it.
    if (isWhite(one.paint) && other.paint === 'color' && !hides(one, other))
      return isInside(one, other, cutOut)
    const canCrossHoles =
      !isLeft && (one.paint === 'none' || (isOver(one, other) && !showsThrough(one, other)))
    const isIt = isInside(one, other, cutOut) || (canCrossHoles && one.isInsideButForHoles(other))
    return isIt && !(areWhite && isOnColorOver(one, other))
  }

  /** The smallest outline around one, of those larger, which come before it. */
  const findAround = (one: Placed<T>, larger: readonly Placed<T>[]): Placed<T> | undefined => {
    let clipped: Placed<T> | undefined
    for (let k = larger.length - 1; k >= 0; k--) {
      const other = larger[k]
      if (other.isRepeat && !inner.has(other)) continue
      if (one.isRepeat && other.paint === 'none') continue
      if (!isHeld(one, other)) continue
      // What a clip leaves of a white one can miss this color, and be on a larger one for certain.
      const isCertain = !isWhite(one.paint) || other.paint !== 'color' || hides(one, other)
      if (isCertain) return other.paint === 'color' ? other : (clipped ?? other)
      clipped ??= other
    }
    return clipped
  }

  for (const [i, one] of bySize.entries()) {
    const around = findAround(one, bySize.slice(0, i))
    if (!around) continue
    if (inner.has(around)) {
      if (one.paint === 'white' && isWhite(around.paint) && !notching.has(one)) {
        inner.add(one)
        if (!one.isRepeat) unseen++
      }
      continue
    }
    if (!isHole(one.paint, around.paint)) continue
    inner.add(one)
    if (isWhite(one.paint) && isCutAlready(one, around)) {
      if (!one.isRepeat && !notching.has(one)) unseen++
    } else {
      holes++
      if (notching.has(one)) notches--
      addHole(one, around)
    }
    if (!isWhite(one.paint) || !isOver(one, around)) continue
    // The paper shows through every color under it, not only the nearest.
    for (const under of placed) {
      if (under === around || under.paint !== 'color' || !hides(one, under)) continue
      if (!isIn(one, under, cutOut)) continue
      if (!isCutAlready(one, under)) addHole(one, under)
    }
  }
  const outlinesOf = (list: Placed<T>[] = []): T[] => list.map(({ outline }) => outline)
  const nested = placed
    .filter((one) => !inner.has(one) && !one.isRepeat)
    .map((one) => ({
      outline: one.outline,
      holes: outlinesOf(holesIn.get(one)),
      notches: outlinesOf(notchesIn.get(one)),
      needsCutting: needCutting.has(one)
    }))
  return { nested, holes, notches, unseen }
}

/** Whether one is drawn later than another. */
const isOver = <T extends PaintedOutline>(one: Placed<T>, other: Placed<T>): boolean =>
  one.turn > other.turn

/**
 * Whether one shows through another drawn over it. An opacity is of a whole group, so not when
 * both are in it. White through white is white.
 */
const showsThrough = <T extends PaintedOutline>(over: Placed<T>, under: Placed<T>): boolean =>
  over.veils.some((veil) => !under.veils.includes(veil)) &&
  !(isWhite(over.paint) && under.whiteness > 0)

/**
 * Whether nothing shows of one where another is filled. Every shape left out as hidden, and every
 * cut in one a white shape is not all inside, goes by this.
 */
const blocks = <T extends PaintedOutline>(over: Placed<T>, under: Placed<T>): boolean =>
  over.paint !== 'none' &&
  isOver(over, under) &&
  !showsThrough(over, under) &&
  over.clips.every((clip) => under.clips.includes(clip))

/** Whether the paper shows in place of one where another is filled. */
const hides = <T extends PaintedOutline>(over: Placed<T>, under: Placed<T>): boolean =>
  isWhite(over.paint) && blocks(over, under)

/**
 * Whether one is inside another. White is only in a color it is drawn on. It is cut out of that,
 * so it has to be certain: all of it is on the color, or on that and a hole in its own path.
 */
const isInside = <T extends PaintedOutline>(
  one: Placed<T>,
  outer: Placed<T>,
  cutOut: CutOut
): boolean =>
  isWhite(one.paint) && outer.paint === 'color'
    ? isOver(one, outer) &&
      !showsThrough(one, outer) &&
      one.canBeIn(outer) &&
      (one.isCoveredBy(outer, cutOut) || (one.isInside(outer) && one.sharesHoleOf(outer)))
    : one.isInside(outer)

/** Whether one is inside another, or would be but for a hole in that one's own path. */
const isIn = <T extends PaintedOutline>(
  one: Placed<T>,
  outer: Placed<T>,
  cutOut: CutOut
): boolean => isInside(one, outer, cutOut) || one.isInsideButForHoles(outer)

/**
 * Take white that color shows through for a color. Not when it is also over a color in the same
 * see-through group, as it is a hole there. With only bare paper under it, white is white. The
 * outlines are in the order drawn, the lowest first.
 */
export function colorSeeThrough<T extends PaintedOutline>(outlines: T[]): T[] {
  const isVeiled = ({ paint, veils }: T): boolean => isWhite(paint) && veils.length > 0
  if (!outlines.some(isVeiled)) return outlines
  const drawn = outlines.map((outline, turn) => new Placed(outline, turn))
  for (const [i, one] of drawn.entries()) {
    if (!isVeiled(one.outline)) continue
    const under = drawn
      .slice(0, i)
      .filter((other) => other.paint === 'color' && !other.whiteness && one.overlapsWith(other))
    if (under.length > 0 && under.every((other) => showsThrough(one, other))) one.paint = 'color'
  }
  return drawn.map(({ outline, paint }) => ({ ...outline, paint }))
}

/**
 * Take a shape that is not quite white for a colored one when a whiter one is drawn right on it:
 * that is a light part with holes. Not when it is on a color itself, as it is a hole there. The
 * outlines are in the order drawn, the lowest first.
 */
export function colorOffWhite<T extends PaintedOutline>(outlines: T[], cutOut: CutOut): T[] {
  const isOffWhite = ({ paint, whiteness }: T): boolean => isWhite(paint) && whiteness < PURE_WHITE
  if (!outlines.some(isOffWhite)) return outlines
  const drawn = outlines.map((outline, turn) => new Placed(outline, turn))
  const isOnColor = (one: Placed<T>, under: readonly Placed<T>[]): boolean =>
    under.some((other) => other.paint === 'color' && isIn(one, other, cutOut))
  for (const [i, one] of drawn.entries()) {
    if (!isOffWhite(one.outline) || isOnColor(one, drawn.slice(0, i))) continue
    const isPart = drawn.some(
      (over, k) =>
        k > i &&
        isWhite(over.paint) &&
        over.outline.whiteness > one.outline.whiteness &&
        over.isInside(one) &&
        !isOnColor(over, drawn.slice(i + 1, k))
    )
    if (isPart) one.paint = 'color'
  }
  return drawn.map(({ outline, paint }) => ({ ...outline, paint }))
}

/**
 * The white outlines drawn over part of a colored one and past its edge, by the one they are over:
 * the paper shows there.
 */
function findNotches<T extends PaintedOutline>(
  placed: readonly Placed<T>[],
  cutOut: CutOut
): Map<Placed<T>, Placed<T>[]> {
  const found = new Map<Placed<T>, Placed<T>[]>()
  for (const over of placed) {
    if (!isWhite(over.paint)) continue
    for (const under of placed) {
      if (under.paint !== 'color' || !hides(over, under) || isIn(over, under, cutOut)) continue
      if (under.coveredBy(over, cutOut) !== 'part') continue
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
function withoutRepeats<T extends PaintedOutline>(
  all: readonly Placed<T>[],
  cutOut: CutOut
): Placed<T>[] {
  // Those with the most rings first: one with a hole takes in what is drawn along it.
  const byRings = all
    .map((one, order) => ({ one, order }))
    .sort((a, b) => b.one.rings.length - a.one.rings.length || a.order - b.order)
  const kept: Placed<T>[] = []
  for (const { one } of byRings) {
    const repeats = (other: Placed<T>): boolean =>
      one.rings.every((ring) => other.rings.some((theirs) => ring.follows(theirs)))
    const same = kept.filter(
      (other) => other.rings.length === one.rings.length && sameArea(one, other) && repeats(other)
    )
    if (same.length > 0) {
      const isApart = !isMerged(one, same, all, cutOut)
      const isColored = [...same, one].some(({ paint }) => paint === 'color')
      if (isApart) {
        one.isRepeat = isWhite(one.paint) && isColored
        kept.push(one)
      }
      // One of them is the shape: the color, or the last. The others can only be holes.
      if (isApart || isColored) {
        for (const other of same) other.isRepeat = isWhite(other.paint)
      }
      continue
    }
    const isAlong = kept.some((other) => other.rings.length > one.rings.length && repeats(other))
    if (isAlong && one.paint === 'none') continue
    one.isRepeat = isAlong && isWhite(one.paint)
    kept.push(one)
  }
  const keeps = new Set(kept)
  return all.filter((one) => keeps.has(one))
}

/**
 * Put an outline together with those drawn before it that are the same. Not when both show and
 * one of them is white: a tint on a hole leaves it a hole, and what a clip leaves of a white
 * shape does not hide all of the color under it.
 */
function isMerged<T extends PaintedOutline>(
  one: Placed<T>,
  same: readonly Placed<T>[],
  all: readonly Placed<T>[],
  cutOut: CutOut
): boolean {
  const latest = [...same].reverse()
  const under = latest.find(({ paint }) => paint === 'color') ?? latest[0]
  if (one.paint === 'none') {
    under.paint = paintedOver(under.paint, one.paint)
    return true
  }
  const between = all.filter((other) => isOver(other, under) && isOver(one, other))
  const isHidden = (): boolean =>
    between.some(
      (other) => other.paint === 'color' && blocks(other, under) && under.isCoveredBy(other, cutOut)
    )
  // One that shows takes the place of one that doesn't: what was drawn on that is under it.
  const isFirstToShow =
    one.paint === 'color' && under.paint === 'color' && under.isClear && !one.isClear
  if (under.paint === 'none' || isFirstToShow || blocks(one, under) || isHidden()) {
    under.repaint(one)
    return true
  }
  if (isWhite(one.paint) !== isWhite(under.paint)) return false
  // White that a color shows through is only a faint color, which leaves the second one whole.
  if (one.paint === 'color' && under.whiteness > 0 && showsThrough(under, one)) return false
  if (one.paint === 'color') return isOneColor(one, under, all, cutOut)
  return !between.some((other) => other.paint === 'color' && one.overlapsWith(other))
}

/**
 * Whether a color and the same outline in a color over it, which the first shows through or past,
 * are one shape with the same holes. Not when white cuts only the second, as in a see-through
 * group, nor when white between them cuts the edge of the first or, with later white, all of it.
 */
function isOneColor<T extends PaintedOutline>(
  one: Placed<T>,
  under: Placed<T>,
  all: readonly Placed<T>[],
  cutOut: CutOut
): boolean {
  if (all.some((other) => hides(other, one) && !hides(other, under) && other.overlapsWith(one))) {
    return false
  }
  const cuts = all.filter((other) => hides(other, under))
  const between = cuts.filter((other) => isOver(one, other))
  if (between.length === 0) return true
  const isPastEdge = between.some(
    (other) => !isIn(other, under, cutOut) && under.coveredBy(other, cutOut) === 'part'
  )
  if (isPastEdge) return false
  if (cuts.length === between.length) return true
  const cutting = cuts.map(({ outline }) => outline)
  return cutOut(under.outline, cutting).some(
    (corners) => filledArea([corners], 'nonzero') > SAME_AREA
  )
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
