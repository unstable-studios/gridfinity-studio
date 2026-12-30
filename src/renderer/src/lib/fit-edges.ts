/**
 * How large each pocket's top edge can be cut. An edge larger than its pocket is deep, or
 * than the material beside the pocket, is cut smaller or left off, and one that reaches the
 * stacking lip or the bin's wall stops there. Each of those is reported, so none is silent.
 */
import type { Outline, Point } from './edge-band'
import { kindsOfPockets } from './stamped-pockets'
import type { PocketEdge } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'

/** The flat top left between two edges, or between an edge and another pocket, in mm. */
export const MIN_LAND = 0.4

/** The wall left under an edge, in mm, so it never cuts into the pocket's floor. */
export const MIN_WALL_BELOW = 0.1

/** The sizes the app gives an edge, and the one it starts with, in mm. A file can hold others. */
export const EDGE_SIZE = { min: 0.2, max: 10, initial: 1 }

/** An edge smaller than this is left off, in mm. */
export const MIN_EDGE_SIZE = 0.1

/**
 * The most pairs of pockets that lie on each other in a bin whose pockets keep their edges.
 * Every pair is gone through to fit the edges: 300 copies on one spot have nearly this many
 * and take a few seconds, but thousands have millions.
 */
export const EDGE_PAIR_LIMIT = 50_000

/** The steps taken to find how near pockets are to each other, in every round of one `fitEdges`. */
export interface FitWork {
  /** Pairs whose edges could meet. */
  pairs: number
  /** Pockets compared, near each other or only in one line. */
  compared: number
  /**
   * Walls gone through to measure what is between two pockets, and pairs gone through to share
   * that out.
   */
  walls: number
}

/**
 * The most work before the edges are given up on: a second or two. A dense grid of 50,000
 * pockets, the most a layout can hold, takes a fifth of it.
 *
 * `walls` holds only for a bin with an edge larger than the app's fields go to, which reaches
 * across the whole bin. A bin made in the app is fitted however many walls its pockets have.
 */
export const FIT_LIMITS: Readonly<FitWork> = {
  pairs: 2_000_000,
  compared: 100_000_000,
  walls: 20_000_000
}

/** How many pockets have to lie on each other for those with the same edge to be cut as one. */
export const MIN_PILED_EDGES = 8

/**
 * The most outlines gone through to fit the edges of a pile pocket by pocket. The copies in a
 * grid need few, because most have the same pockets around them. Copies nearly on one spot
 * all differ, and each has all the others around it: they are fitted together.
 */
const ONE_BY_ONE_LIMIT = 2000

/** Thrown past `FIT_LIMITS`, with what to say about it. */
class TooMuchWork extends Error {
  readonly issue: 'crowded' | 'oversized'

  constructor(issue: 'crowded' | 'oversized') {
    super(issue)
    this.issue = issue
  }
}

/**
 * - `crowded`: too many pockets in the bin lie on each other (`EDGE_PAIR_LIMIT`) or are near
 *   each other (`FIT_LIMITS`).
 * - `oversized`: an edge larger than the app's fields go to takes too long to fit, for all the
 *   walls it reaches (`FIT_LIMITS.walls`). No edge in the bin is cut.
 * - `shallow`: the pocket is not deep enough.
 * - `pocket`: another pocket is too close.
 * - `thin`: material beside the pocket, or between it and pockets it touches, is too thin.
 * - `opening`: it touches or is inside a pocket too shallow for the edge.
 * - `hole`: it would leave too little above a magnet or screw hole beside the pocket.
 * - `tight`: its outline has turns the edge can't follow.
 * - `lip`, `wall`: the edge is cut at its size, but ends at the stacking lip or the wall.
 */
export type EdgeIssue =
  | 'crowded'
  | 'oversized'
  | 'shallow'
  | 'opening'
  | 'pocket'
  | 'hole'
  | 'thin'
  | 'tight'
  | 'lip'
  | 'wall'

/** A pocket whose edge is not cut as it is set. */
export interface EdgeLimit {
  /** Its place in the bin's `pockets`. */
  pocket: number
  issue: EdgeIssue
  wanted: PocketEdge
  /** The size it is cut at, in mm. 0 when it is left off. */
  size: number
}

/** What only the solid's maker can tell of the pockets it cuts. */
export interface PocketCuts {
  /**
   * What a pocket is cut to, clearance included, from the pocket's position: outlines with the
   * pocket on the left along each. Null when it cuts nothing.
   */
  outlinesOf(pocket: PocketSpec): Outline[] | null
  /**
   * Whether an edge of this size around `own` takes the whole top off some of the material
   * beside it, with `others` open too.
   */
  losesTop(own: Outline[], others: Outline[], size: number): boolean
  /** Whether this edge can be carried all the way around `own`. */
  canFollow(own: Outline[], edge: PocketEdge): boolean
  /** Tells whether an edge of a size stays clear of the holes beside a pocket. Null when any does. */
  clearsHoles(pocket: PocketSpec): ((size: number) => boolean) | null
  /** Whether the edge of the pocket at this place in the bin has to end at the lip or the wall. */
  stopOf(pocket: PocketSpec, index: number): 'lip' | 'wall' | null
  /** What pockets are cut to together, in the bin. Null when they cut nothing. */
  outlinesOfAll(pockets: PocketSpec[]): Outline[] | null
  /** The pockets of a pile whose edges have to end at the lip or the wall. */
  stopsOf(pile: EdgedPile): Map<number, 'lip' | 'wall'>
}

/**
 * Pockets that lie on each other and have the same depth and edge. The edge around what they
 * make together is all that is left of the edges around each, so they are cut as one pocket.
 */
export interface EdgedPile {
  /** Their places in the bin's `pockets`. */
  pockets: number[]
  /** What they are cut to together, in the bin, with the pile on the left along each. */
  outlines: Outline[]
  edge: PocketEdge
}

interface FittedEdges {
  pockets: PocketSpec[]
  limits: EdgeLimit[]
  /** The pockets with an edge to cut together. The others are cut one by one. */
  piles: EdgedPile[]
}

/**
 * The bin's pockets with their edges as they can be cut, and what had to change. All of them are
 * sharp when working that out would take too long. `work` counts the steps.
 */
export function fitEdges(
  { pockets }: CSGBinParams,
  cuts: PocketCuts,
  work: FitWork = { pairs: 0, compared: 0, walls: 0 }
): FittedEdges {
  if (!pockets.some((pocket) => pocket.edge)) return { pockets, limits: [], piles: [] }
  try {
    return fitEach(pockets, cuts, work)
  } catch (error) {
    if (!(error instanceof TooMuchWork)) throw error
    const { issue } = error
    const limits = pockets.flatMap(({ edge }, pocket): EdgeLimit[] =>
      edge ? [{ pocket, issue, wanted: edge, size: 0 }] : []
    )
    return { pockets: pockets.map(withoutEdge), limits, piles: [] }
  }
}

function withoutEdge(pocket: PocketSpec): PocketSpec {
  const sharp = { ...pocket }
  delete sharp.edge
  return sharp
}

function fitEach(pockets: PocketSpec[], cuts: PocketCuts, work: FitWork): FittedEdges {
  // Pattern copies are all one kind, and whatever holds for the shape is worked out once.
  const { kinds, kindOf } = kindsOfPockets(pockets)
  const shapes = kinds.map(({ pocket }) => {
    const outlines = cuts.outlinesOf(pocket)
    if (!outlines) return null
    const style = pocket.edge?.style ?? 'chamfer'
    const own: Room = { size: pocket.edge?.size ?? 0, issue: null }
    lower(own, pocket.depth - MIN_WALL_BELOW, 'shallow')
    settle(own, cuts, { outlines, style })
    const walls = wallsOf(outlines)
    const box = boxOf(walls)
    return { walls, byLeft: byLeft(walls), outlines, box, own, style, depth: pocket.depth }
  })
  const oversized = shapes.some((shape) => shape && shape.own.size > EDGE_SIZE.max)
  const wallLimit = oversized ? FIT_LIMITS.walls : Infinity
  const count: Count = (steps) => {
    work.walls += steps
    if (work.walls > wallLimit) throw new TooMuchWork('oversized')
  }
  const shapeAt = (index: number): (typeof shapes)[number] => shapes[kindOf[index] ?? -1] ?? null
  /** The most each pocket can use, whatever its neighbors leave it. */
  const most = pockets.map((_, index): Room => ({ size: 0, issue: null, ...shapeAt(index)?.own }))

  const apart = apartIn(pockets, kindOf, shapes)
  const crowded = crowdedPockets(pockets, (index) => shapeAt(index)?.box ?? null, apart, work)
  for (const index of crowded) lower(most[index], 0, 'crowded')

  // Not the same for all of a kind: only some copies are beside a hole.
  for (const [index, room] of most.entries()) {
    const clears = room.size > 0 ? cuts.clearsHoles(pockets[index]) : null
    if (clears) lower(room, roomFor(room.size, clears), 'hole')
  }

  // A pattern puts the same two shapes the same way apart thousands of times.
  const offset = (from: number, to: number): Point => [
    pockets[to].posX - pockets[from].posX,
    pockets[to].posY - pockets[from].posY
  ]
  const placeKey = (to: number, by: Point): string =>
    [kindOf[to], ...by.map((d) => Math.round(d * 1e4))].join()
  const between = new Map<string, Between>()
  /** For each pocket that touches others, one that all of them lead to. */
  const leader = pockets.map((_, index) => index)
  const leaderOf = (index: number): number => {
    while (leader[index] !== index) index = leader[index] = leader[leader[index]]
    return index
  }
  const joined = new Set<number>()
  const boxAt = (index: number, reach: number): (Box & { reach: number }) | null =>
    withReach(shapeAt(index)?.box ?? null, reach)
  const pairs: Array<Between & { a: number; b: number }> = []
  for (const [a, b] of closePockets(pockets, (i) => boxAt(i, most[i].size), apart, work)) {
    // Both are cut sharp, and nothing with an edge touches them.
    if (crowded.has(a) && crowded.has(b)) continue
    const [shapeA, shapeB] = [shapeAt(a)!, shapeAt(b)!]
    const by = offset(a, b)
    const key = [kindOf[a], placeKey(b, by)].join()
    const reach = shapeA.own.size + shapeB.own.size + MIN_LAND
    const found = between.get(key) ?? betweenPockets(shapeA, shapeB, by, reach, count)
    between.set(key, found)
    pairs.push({ a, b, ...found })
    if (!found.together) continue
    joined.add(a).add(b)
    leader[leaderOf(a)] = leaderOf(b)
  }

  /** What the pockets around each one leave it of the most it can use. */
  const shareRoom = (): Room[] => {
    const wanted = most.map((room) => ({ ...room }))
    for (const { a, b, together, aInB, bInA } of pairs) {
      if (!together) continue
      // An edge deeper than the pocket it opens into would cut that one's floor.
      if (!bInA) lower(wanted[a], shapeAt(b)!.depth - MIN_WALL_BELOW, 'opening')
      if (!aInB) lower(wanted[b], shapeAt(a)!.depth - MIN_WALL_BELOW, 'opening')
    }
    // Half each, or more for one when the other uses less. What a pocket uses can depend on the
    // one on its other side, so it is worked out again until it holds: each round settles at
    // least those with the least room.
    let fits = wanted
    let changed: boolean
    do {
      count(pairs.length)
      const next = wanted.map((room) => ({ ...room }))
      for (const { a, b, gap, together } of pairs) {
        if (together) continue
        const room = gap - MIN_LAND
        for (const [one, other] of [
          [a, b],
          [b, a]
        ]) {
          const left = Math.max(room / 2, room - fits[other].size)
          if (left < wanted[one].size - ROUNDING) lower(next[one], left, 'pocket')
        }
      }
      changed = next.some(({ size }, i) => Math.abs(size - fits[i].size) > ROUNDING)
      fits = next
    } while (changed)
    // Down to the hundredth a notice shows it to, so what it says is what is cut.
    for (const fit of fits) if (fit.issue) fit.size = toHundredth(fit.size)
    return fits
  }

  /** The pockets each one makes one opening with, near enough to leave thin material together. */
  const openWith = (fits: Room[]): Map<number, number[]> => {
    const beside = new Map<number, number[]>()
    const wide = (i: number): (Box & { reach: number }) | null =>
      joined.has(i) ? boxAt(i, 2 * (fits[i].size + MIN_LAND)) : null
    for (const [a, b] of closePockets(pockets, wide, apart, work)) {
      if (leaderOf(a) !== leaderOf(b)) continue
      for (const [one, other] of [
        [a, b],
        [b, a]
      ]) {
        const known = beside.get(one)
        if (known) known.push(other)
        else beside.set(one, [other])
      }
    }
    return beside
  }

  /** The pockets that lie on each other, by the one all of them lead to. */
  const touching = new Map<number, number[]>()
  for (const index of [...joined].sort((a, b) => a - b)) {
    const known = touching.get(leaderOf(index))
    if (known) known.push(index)
    else touching.set(leaderOf(index), [index])
  }

  /** The pockets to cut as one with their edges at these sizes. */
  const pilesAt = (fits: Room[]): number[][] => {
    const piles = new Map<string, number[]>()
    for (const [first, members] of touching) {
      if (members.length < MIN_PILED_EDGES) continue
      for (const index of members) {
        const { edge, depth, zTop } = pockets[index]
        if (!edge || fits[index].size < MIN_EDGE_SIZE) continue
        const key = [first, edge.style, fits[index].size, depth, zTop].join()
        const known = piles.get(key)
        if (known) known.push(index)
        else piles.set(key, [index])
      }
    }
    return [...piles.values()].filter((pile) => pile.length > 1)
  }
  const outlinesKnown = new Map<string, Outline[]>()
  const outlinesOfAll = (members: number[]): Outline[] => {
    const key = members.join()
    const known = outlinesKnown.get(key)
    if (known) return known
    const outlines = cuts.outlinesOfAll(members.map((index) => pockets[index])) ?? []
    outlinesKnown.set(key, outlines)
    return outlines
  }
  /** The room a pile's edge has around all of it, up to what each pocket in it has. */
  const settledPile = (pile: number[], { size }: Room): Room => {
    const own = new Set(pile)
    const others = touching.get(leaderOf(pile[0]))!.filter((index) => !own.has(index))
    const room: Room = { size, issue: null }
    settle(room, cuts, {
      outlines: outlinesOfAll(pile),
      style: pockets[pile[0]].edge!.style,
      near: others.length > 0 ? outlinesOfAll(others) : []
    })
    return room
  }

  // An edge can fit at one size and not at a smaller one: around a jagged notch, or beside
  // material it takes for the point of a corner only while it is large. So a size the neighbors
  // have lowered is checked as if it had been set. One that is then lower still leaves them
  // more room, so they share it again.
  const settled = new Map<string, Room>()
  /** The same for every pocket of a kind with the same pockets the same way from it. */
  const settledKey = (index: number, fit: Room, others: number[]): string => {
    const places = others.map((other) => placeKey(other, offset(index, other))).sort()
    return [kindOf[index], fit.size, ...places].join()
  }
  /** Whether a pile's pockets can be settled one by one in little time. */
  const isQuick = (pile: number[], fits: Room[], beside: Map<number, number[]>): boolean => {
    const keys = new Set<string>()
    let outlines = 0
    for (const index of pile) {
      const others = beside.get(index) ?? []
      const key = settledKey(index, fits[index], others)
      if (keys.has(key)) continue
      keys.add(key)
      outlines += others.length + 1
      if (outlines > ONE_BY_ONE_LIMIT) return false
    }
    return true
  }
  const settledAt = (index: number, fit: Room, others: number[]): Room => {
    const key = settledKey(index, fit, others)
    const known = settled.get(key)
    if (known) return known
    const near = others.flatMap((other) => {
      const [x, y] = offset(index, other)
      return shapeAt(other)!.outlines.map((outline) =>
        outline.map(([px, py]): Point => [px + x, py + y])
      )
    })
    const { outlines, style } = shapeAt(index)!
    const room: Room = { size: fit.size, issue: null }
    settle(room, cuts, { outlines, style, near })
    settled.set(key, room)
    return room
  }
  let fits: Room[]
  let piled: number[][]
  let again: boolean
  do {
    again = false
    fits = shareRoom()
    piled = pilesAt(fits)
    const beside = openWith(fits)
    const settleAt = (index: number, room: Room): void => {
      if (room.size === fits[index].size) return
      most[index] = room
      again = true
    }
    const together = new Set<number>()
    for (const pile of piled) {
      if (isQuick(pile, fits, beside)) continue
      const room = settledPile(pile, fits[pile[0]])
      for (const index of pile) {
        together.add(index)
        settleAt(index, room)
      }
    }
    fits.forEach((fit, index) => {
      const others = beside.get(index) ?? []
      if (together.has(index) || fit.size <= 0 || (!fit.issue && others.length === 0)) return
      settleAt(index, settledAt(index, fit, others))
    })
    if (again) continue
    // Each of these can be carried around its own pocket. That says nothing of the whole pile.
    for (const pile of piled) {
      if (together.has(pile[0])) continue
      const [{ size }, { style }] = [fits[pile[0]], pockets[pile[0]].edge!]
      const follows = (at: number): boolean =>
        cuts.canFollow(outlinesOfAll(pile), { style, size: at })
      const room: Room = { size, issue: null }
      lower(room, roomFor(size, follows), 'tight')
      for (const index of pile) settleAt(index, room)
    }
  } while (again)

  const piles = piled.map((pile): EdgedPile => {
    const edge = { ...pockets[pile[0]].edge!, size: fits[pile[0]].size }
    return { pockets: pile, outlines: outlinesOfAll(pile), edge }
  })
  const inPile = new Set(piled.flat())
  const stops = new Map(piles.flatMap((pile) => [...cuts.stopsOf(pile)]))

  const limits: EdgeLimit[] = []
  const fitted = pockets.map((pocket, index): PocketSpec => {
    const wanted = pocket.edge
    if (!wanted) return pocket
    const sharp = withoutEdge(pocket)
    if (!shapeAt(index)) return sharp
    const { size: room, issue } = fits[index]
    const size = room < MIN_EDGE_SIZE ? 0 : room
    if (issue) limits.push({ pocket: index, issue, wanted, size })
    if (size === 0) return sharp
    const cut = { ...pocket, edge: { ...wanted, size } }
    const stop = inPile.has(index) ? stops.get(index) : cuts.stopOf(cut, index)
    if (stop) limits.push({ pocket: index, issue: stop, wanted, size })
    return cut
  })
  return { pockets: fitted, limits, piles }
}

/** How large an edge can be, and what keeps it from being larger. */
interface Room {
  size: number
  issue: EdgeIssue | null
}

function lower(room: Room, size: number, issue: EdgeIssue): void {
  if (size < room.size) Object.assign(room, { size: Math.max(0, size), issue })
}

/** Sizes this close are the same, in mm. */
const ROUNDING = 1e-9

/** Outlines are in 32 bits, so room that is just a hundredth can come out a hair less. */
function toHundredth(size: number): number {
  return Math.floor(size * 100 + 0.01) / 100
}

/**
 * Lower a pocket's room until its edge leaves a flat top on the material beside it, also what
 * it encloses together with `near`, and can be carried around at that size.
 */
function settle(
  room: Room,
  cuts: PocketCuts,
  {
    outlines,
    style,
    near = []
  }: { outlines: Outline[]; style: PocketEdge['style']; near?: Outline[] }
): void {
  let last: number
  do {
    last = room.size
    const checks: Array<[EdgeIssue, (size: number) => boolean]> = [
      ['thin', (size) => !cuts.losesTop(outlines, [], size)],
      ['thin', (size) => near.length === 0 || !cuts.losesTop(outlines, near, size)],
      ['tight', (size) => cuts.canFollow(outlines, { style, size })]
    ]
    for (const [issue, fits] of checks) lower(room, roomFor(room.size, fits), issue)
  } while (room.size < last)
}

/** The largest size up to `wanted` that fits, to a hundredth. 0 when none does. */
export function roomFor(wanted: number, fits: (size: number) => boolean): number {
  if (wanted <= 0 || fits(wanted)) return wanted
  // Whole hundredths: past the largest exact one, a step could leave the search where it was.
  let [most, tooLarge] = [0, Math.min(Math.ceil(wanted * 100), Number.MAX_SAFE_INTEGER)]
  while (tooLarge - most > 1) {
    // Not `>> 1`, which takes only 32 bits.
    const middle = most + Math.floor((tooLarge - most) / 2)
    if (fits(middle / 100)) most = middle
    else tooLarge = middle
  }
  return most / 100
}

// ─── Walls ───────────────────────────────────────────────────────

/** A straight stretch of a pocket's outline. */
interface Wall {
  a: Point
  b: Point
}

interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function wallsOf(outlines: Outline[]): Wall[] {
  return outlines.flatMap((points) =>
    points.map((a, i): Wall => ({ a, b: points[(i + 1) % points.length] }))
  )
}

function boxOf(walls: Wall[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const {
    a: [x, y]
  } of walls) {
    box.minX = Math.min(box.minX, x)
    box.minY = Math.min(box.minY, y)
    box.maxX = Math.max(box.maxX, x)
    box.maxY = Math.max(box.maxY, y)
  }
  return box
}

/** Told of the steps taken, and throws when they are too many. */
type Count = (steps: number) => void

/** A pocket's walls from left to right, and how far across the widest goes. */
interface ByLeft {
  sorted: Wall[]
  lefts: number[]
  widest: number
}

const leftOf = ({ a, b }: Wall): number => Math.min(a[0], b[0])

function byLeft(walls: readonly Wall[]): ByLeft {
  const sorted = [...walls].sort((p, q) => leftOf(p) - leftOf(q))
  const widest = walls.reduce((most, { a, b }) => Math.max(most, Math.abs(a[0] - b[0])), 0)
  return { sorted, lefts: sorted.map(leftOf), widest }
}

/** Pairs of walls no more than `reach` apart across and down, `b` moved by `by`. */
function* closeWalls(
  a: readonly Wall[],
  { sorted, lefts, widest }: ByLeft,
  by: Point,
  reach: number,
  count: Count
): Generator<[Wall, Wall]> {
  for (const wall of a) {
    const [minX, maxX] = [leftOf(wall) - reach, Math.max(wall.a[0], wall.b[0]) + reach]
    const minY = Math.min(wall.a[1], wall.b[1]) - reach
    const maxY = Math.max(wall.a[1], wall.b[1]) + reach
    // The first that could reach this far right, by halving.
    let first = 0
    for (let end = lefts.length; first < end;) {
      const middle = (first + end) >> 1
      if (lefts[middle] + by[0] < minX - widest) first = middle + 1
      else end = middle
    }
    for (let i = first; i < sorted.length && lefts[i] + by[0] <= maxX; i++) {
      count(1)
      const { a: from, b: to } = sorted[i]
      if (Math.max(from[0], to[0]) + by[0] < minX) continue
      if (Math.max(from[1], to[1]) + by[1] < minY) continue
      if (Math.min(from[1], to[1]) + by[1] > maxY) continue
      yield [wall, sorted[i]]
    }
  }
}

/** The distance between two walls, `b` moved by `by`. 0 when they cross. */
function wallDistance(a: Wall, b: Wall, by: Point): number {
  const from: Point = [b.a[0] + by[0], b.a[1] + by[1]]
  const to: Point = [b.b[0] + by[0], b.b[1] + by[1]]
  const side = (p: Point, q: Point, r: Point): number =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const crosses =
    side(a.a, a.b, from) * side(a.a, a.b, to) < 0 && side(from, to, a.a) * side(from, to, a.b) < 0
  if (crosses) return 0
  return Math.min(
    pointDistance(a.a, from, to),
    pointDistance(a.b, from, to),
    pointDistance(from, a.a, a.b),
    pointDistance(to, a.a, a.b)
  )
}

function pointDistance(p: Point, a: Point, b: Point): number {
  const [x, y] = [b[0] - a[0], b[1] - a[1]]
  const along = ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y)
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y)
}

// ─── Room ────────────────────────────────────────────────────────

interface Placed {
  walls: Wall[]
  byLeft: ByLeft
  outlines: Outline[]
}

interface Between {
  /** The least material between the two. Infinity when it is more than was asked for. */
  gap: number
  /** Whether they touch, overlap or are one inside the other: they make one opening. */
  together: boolean
  /** Whether one is wholly inside the other. */
  aInB: boolean
  bInA: boolean
}

/** What is between two pockets no more than `reach` apart, `b` moved by `by`. */
function betweenPockets(a: Placed, b: Placed, by: Point, reach: number, count: Count): Between {
  let gap = Infinity
  // Each is gone through once whatever is near: to find the walls that are, and what is inside.
  count(a.walls.length + b.walls.length)
  for (const [wallA, wallB] of closeWalls(a.walls, b.byLeft, by, reach, count)) {
    const apart = wallDistance(wallA, wallB, by)
    if (apart <= reach) gap = Math.min(gap, apart)
  }
  const touch = gap < 1e-6
  const [ax, ay] = a.outlines[0][0]
  const [bx, by0] = b.outlines[0][0]
  const aInB = !touch && encloses(b.outlines, [ax - by[0], ay - by[1]])
  const bInA = !touch && encloses(a.outlines, [bx + by[0], by0 + by[1]])
  return { gap, together: touch || aInB || bInA, aInB, bInA }
}

/** Whether a point is inside a pocket's outlines, which don't cross. */
function encloses(outlines: Outline[], [x, y]: Point): boolean {
  let inside = false
  for (const outline of outlines) {
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length]
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
    })
  }
  return inside
}

/**
 * The pockets that lie on another, when a bin has more than `EDGE_PAIR_LIMIT` pairs of them.
 * None when it has fewer.
 */
function crowdedPockets(
  pockets: readonly PocketSpec[],
  boxAt: (index: number) => Box | null,
  apart: Apart,
  work: FitWork
): Set<number> {
  const found = new Set<number>()
  let pairs = 0
  // Only the pockets themselves, without the land between them.
  const reach = -MIN_LAND / 2
  for (const [a, b] of closePockets(pockets, (i) => withReach(boxAt(i), reach), apart, work)) {
    pairs++
    found.add(a).add(b)
  }
  return pairs > EDGE_PAIR_LIMIT ? found : new Set()
}

/** At least how far two pockets are from each other, in mm. Below 0 when it can't tell. */
type Apart = (a: number, b: number) => number

/**
 * Tells pockets apart whose boxes overlap: how far they are from each other square to the longest
 * wall of either. Slanted slots side by side are, which their boxes don't show.
 */
function apartIn(
  pockets: readonly PocketSpec[],
  kindOf: readonly (number | null)[],
  shapes: ReadonlyArray<{ walls: Wall[] } | null>
): Apart {
  const across = shapes.map((shape) => shape && acrossLongest(shape.walls))
  /** By the kind the direction is of, then the kind that is measured. */
  const extents: Extent[][] = shapes.map(() => [])
  const alongOf = (a: number, b: number): number => {
    const [kindA, kindB] = [kindOf[a]!, kindOf[b]!]
    const way = across[kindA]!
    const known = extents[kindA]
    const own = (known[kindA] ??= extentAlong(shapes[kindA]!.walls, way))
    const other = (known[kindB] ??= extentAlong(shapes[kindB]!.walls, way))
    const by =
      (pockets[b].posX - pockets[a].posX) * way[0] + (pockets[b].posY - pockets[a].posY) * way[1]
    return Math.max(other.min + by - own.max, own.min - other.max - by)
  }
  return (a, b) => Math.max(alongOf(a, b), alongOf(b, a))
}

interface Extent {
  min: number
  max: number
}

/** The direction square to the longest of a pocket's walls, 1 long. */
function acrossLongest(walls: readonly Wall[]): Point {
  let [length, across]: [number, Point] = [0, [1, 0]]
  for (const { a, b } of walls) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const long = Math.hypot(dx, dy)
    if (long > length) [length, across] = [long, [-dy / long, dx / long]]
  }
  return across
}

/** How far a pocket's walls go each way along `way`. */
function extentAlong(walls: readonly Wall[], [x, y]: Point): Extent {
  let [min, max] = [Infinity, -Infinity]
  for (const { a } of walls) {
    const at = a[0] * x + a[1] * y
    min = Math.min(min, at)
    max = Math.max(max, at)
  }
  return { min, max }
}

const withReach = (box: Box | null, reach: number): (Box & { reach: number }) | null =>
  box && { ...box, reach }

/**
 * Pairs of pockets whose edges could meet: less than both edges and a land apart.
 * `FIT_LIMITS` bounds how many are found.
 */
function* closePockets(
  pockets: readonly PocketSpec[],
  boxAt: (index: number) => (Box & { reach: number }) | null,
  apart: Apart,
  work: FitWork
): Generator<[number, number]> {
  const placed = pockets.flatMap(({ posX, posY }, index) => {
    const box = boxAt(index)
    if (!box) return []
    const grow = box.reach + MIN_LAND / 2
    return [
      {
        index,
        grow,
        minX: posX + box.minX - grow,
        maxX: posX + box.maxX + grow,
        minY: posY + box.minY - grow,
        maxY: posY + box.maxY + grow
      }
    ]
  })
  placed.sort((a, b) => a.minX - b.minX)
  const open: typeof placed = []
  for (const next of placed) {
    // In place: this is most of the work when many pockets are in one line.
    let kept = 0
    for (const box of open) if (box.maxX >= next.minX) open[kept++] = box
    open.length = kept
    work.compared += open.length
    if (work.compared > FIT_LIMITS.compared) throw new TooMuchWork('crowded')
    for (const box of open) {
      if (box.maxY < next.minY || next.maxY < box.minY) continue
      if (apart(box.index, next.index) > box.grow + next.grow) continue
      if (++work.pairs > FIT_LIMITS.pairs) throw new TooMuchWork('crowded')
      yield [box.index, next.index]
    }
    open.push(next)
  }
}

// ─── Notices ─────────────────────────────────────────────────────

const ISSUE_TEXT: Record<
  Exclude<EdgeIssue, 'oversized' | 'lip' | 'wall'>,
  [one: string, several: string]
> = {
  crowded: ['has too many pockets on or near it', 'have too many pockets on or near them'],
  shallow: ['is too shallow', 'are too shallow'],
  opening: ['opens into a pocket too shallow', 'open into pockets too shallow'],
  pocket: ['is too close to another pocket', 'are too close to other pockets'],
  hole: ['is too close to a hole', 'are too close to holes'],
  tight: ['has curves too tight', 'have curves too tight'],
  thin: ['leaves a wall too thin', 'leave walls too thin']
}

/** One notice per kind of limit in a bin, naming the shape when there is only one. */
export function edgeWarnings(params: CSGBinParams, limits: readonly EdgeLimit[]): string[] {
  const where = params.name ? `${params.name}: ` : ''
  const mm = (size: number): string => `${Number(size.toFixed(2))} mm`
  const warnings: string[] = []
  const issues = ['oversized', ...(Object.keys(ISSUE_TEXT) as Array<keyof typeof ISSUE_TEXT>), 'lip', 'wall'] as const // prettier-ignore
  for (const issue of issues) {
    for (const leftOff of [false, true]) {
      const found = limits.filter(
        (limit) => limit.issue === issue && (limit.size === 0) === leftOff
      )
      if (found.length === 0) continue
      const [{ wanted, size, pocket }] = found
      const one = found.length === 1
      const subject = one ? (params.pockets[pocket].name ?? 'A shape') : `${found.length} shapes`
      if (issue === 'oversized') {
        // Every edge in the bin is left off, also those that aren't too large themselves.
        const most = mm(EDGE_SIZE.max)
        warnings.push(
          one
            ? `${where}${subject} has a top edge too large to fit. It is left sharp. Set it to ${most} or less.`
            : `${where}Some top edges are too large to fit, so all are left sharp. Set each to ${most} or less.`
        )
        continue
      }
      if (issue === 'lip' || issue === 'wall') {
        const at = issue === 'lip' ? 'the stacking lip' : 'the bin’s wall'
        warnings.push(
          `${where}${subject} ${one ? 'reaches' : 'reach'} ${at}. The ${one ? wanted.style : 'top edges'} ${one ? 'ends' : 'end'} there.`
        )
        continue
      }
      const cause = ISSUE_TEXT[issue][one ? 0 : 1]
      const edge = one ? `its ${mm(wanted.size)} ${wanted.style}` : 'their top edges'
      const least = Math.min(...found.map((limit) => limit.size))
      const same = found.every((limit) => limit.size === least)
      const result = leftOff
        ? `The top edge${one ? ' is' : 's are'} left sharp.`
        : `The top edge${one ? ' is' : 's are'} cut at ${same ? '' : 'as little as '}${mm(one ? size : least)}.`
      warnings.push(`${where}${subject} ${cause} for ${edge}. ${result}`)
    }
  }
  return warnings
}
