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
const MIN_WALL_BELOW = 0.1

/** An edge smaller than this is left off, in mm. */
export const MIN_EDGE_SIZE = 0.1

/**
 * - `shallow`: the pocket is not deep enough.
 * - `pocket`: another pocket is too close.
 * - `thin`: material beside the pocket, or between it and pockets it touches, is too thin.
 * - `opening`: it touches or is inside a pocket too shallow for the edge.
 * - `tight`: its outline has turns the edge can't follow.
 * - `lip`, `wall`: the edge is cut at its size, but ends at the stacking lip or the wall.
 */
export type EdgeIssue = 'shallow' | 'opening' | 'pocket' | 'thin' | 'tight' | 'lip' | 'wall'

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
  /** Whether the pocket's edge has to end at the lip or the wall. */
  stopOf(pocket: PocketSpec): 'lip' | 'wall' | null
}

/**
 * The bin's pockets with their edges as they can be cut, and what had to change.
 */
export function fitEdges(
  { pockets }: CSGBinParams,
  cuts: PocketCuts
): { pockets: PocketSpec[]; limits: EdgeLimit[] } {
  if (!pockets.some((pocket) => pocket.edge)) return { pockets, limits: [] }

  // Pattern copies are all one kind, and whatever holds for the shape is worked out once.
  const { kinds, kindOf } = kindsOfPockets(pockets)
  const shapes = kinds.map(({ pocket }) => {
    const outlines = cuts.outlinesOf(pocket)
    if (!outlines) return null
    const style = pocket.edge?.style ?? 'chamfer'
    const own: Room = { size: pocket.edge?.size ?? 0, issue: null }
    lower(own, pocket.depth - MIN_WALL_BELOW, 'shallow')
    lower(
      own,
      roomFor(own.size, (size) => !cuts.losesTop(outlines, [], size)),
      'thin'
    )
    lower(
      own,
      roomFor(own.size, (size) => cuts.canFollow(outlines, { style, size })),
      'tight'
    )
    const walls = wallsOf(outlines)
    return { walls, outlines, box: boxOf(walls), own, style, depth: pocket.depth }
  })
  const shapeAt = (index: number): (typeof shapes)[number] => shapes[kindOf[index] ?? -1] ?? null
  const fits = pockets.map((_, index): Room => ({ size: 0, issue: null, ...shapeAt(index)?.own }))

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
  const boxAt = (index: number, reach: number): (Box & { reach: number }) | null => {
    const shape = shapeAt(index)
    return shape && { ...shape.box, reach }
  }
  for (const [a, b] of closePockets(pockets, (i) => boxAt(i, shapeAt(i)?.own.size ?? 0))) {
    const [shapeA, shapeB] = [shapeAt(a)!, shapeAt(b)!]
    const [wantA, wantB] = [shapeA.own.size, shapeB.own.size]
    const by = offset(a, b)
    const key = [kindOf[a], placeKey(b, by)].join()
    const found = between.get(key) ?? betweenPockets(shapeA, shapeB, by, wantA + wantB + MIN_LAND)
    between.set(key, found)
    if (found.together) {
      joined.add(a).add(b)
      leader[leaderOf(a)] = leaderOf(b)
      // An edge deeper than the pocket it opens into would cut that one's floor.
      if (!found.bInA) lower(fits[a], shapeB.depth - MIN_WALL_BELOW, 'opening')
      if (!found.aInB) lower(fits[b], shapeA.depth - MIN_WALL_BELOW, 'opening')
      continue
    }
    // Half each, or more for one when the other needs less.
    const room = found.gap - MIN_LAND
    if (room >= wantA + wantB) continue
    lower(fits[a], Math.max(room / 2, room - wantB), 'pocket')
    lower(fits[b], Math.max(room / 2, room - wantA), 'pocket')
  }

  // Pockets that touch make one opening, and leave material between them that no two do alone.
  const beside = new Map<number, number[]>()
  const wide = (i: number): (Box & { reach: number }) | null =>
    joined.has(i) ? boxAt(i, 2 * (fits[i].size + MIN_LAND)) : null
  for (const [a, b] of closePockets(pockets, wide)) {
    if (leaderOf(a) !== leaderOf(b)) continue
    beside.set(a, [...(beside.get(a) ?? []), b])
    beside.set(b, [...(beside.get(b) ?? []), a])
  }
  const roomAmong = new Map<string, number>()
  for (const [index, others] of beside) {
    const fit = fits[index]
    if (fit.size <= 0) continue
    const placed = others.map((other) => ({ other, by: offset(index, other) }))
    const places = placed.map(({ other, by }) => placeKey(other, by)).sort()
    const key = [kindOf[index], fit.size, ...places].join()
    let room = roomAmong.get(key)
    if (room === undefined) {
      const near = placed.flatMap(({ other, by: [x, y] }) =>
        shapeAt(other)!.outlines.map((outline) =>
          outline.map(([px, py]): Point => [px + x, py + y])
        )
      )
      const { outlines } = shapeAt(index)!
      room = roomFor(fit.size, (size) => !cuts.losesTop(outlines, near, size))
      roomAmong.set(key, room)
    }
    lower(fit, room, 'thin')
  }

  // Around a jagged notch an edge can fit at one size and not at a smaller one, so a size that
  // something else has lowered is tried again.
  const followed = new Map<string, number>()
  const roomToFollow = (index: number, size: number): number => {
    const { outlines, style } = shapeAt(index)!
    const key = [kindOf[index], size].join()
    const room =
      followed.get(key) ?? roomFor(size, (each) => cuts.canFollow(outlines, { style, size: each }))
    followed.set(key, room)
    return room
  }

  const limits: EdgeLimit[] = []
  const fitted = pockets.map((pocket, index): PocketSpec => {
    const wanted = pocket.edge
    if (!wanted) return pocket
    const sharp = { ...pocket }
    delete sharp.edge
    if (!shapeAt(index)) return sharp
    const fit = fits[index]
    // Down to the hundredth a notice shows it to, so what it says is what is cut. Outlines are
    // in 32 bits, so room that is just a hundredth can come out a hair less.
    if (fit.issue) fit.size = Math.floor(fit.size * 100 + 0.01) / 100
    if (fit.issue) lower(fit, roomToFollow(index, fit.size), 'tight')
    const { issue } = fit
    const size = fit.size < MIN_EDGE_SIZE ? 0 : fit.size
    if (issue) limits.push({ pocket: index, issue, wanted, size })
    if (size === 0) return sharp
    const cut = { ...pocket, edge: { ...wanted, size } }
    const stop = cuts.stopOf(cut)
    if (stop) limits.push({ pocket: index, issue: stop, wanted, size })
    return cut
  })
  return { pockets: fitted, limits }
}

/** How large an edge can be, and what keeps it from being larger. */
interface Room {
  size: number
  issue: EdgeIssue | null
}

function lower(room: Room, size: number, issue: EdgeIssue): void {
  if (size < room.size) Object.assign(room, { size: Math.max(0, size), issue })
}

/** The largest size up to `wanted` that fits, to a hundredth. 0 when none does. */
function roomFor(wanted: number, fits: (size: number) => boolean): number {
  if (wanted <= 0 || fits(wanted)) return wanted
  let [most, tooLarge] = [0, Math.ceil(wanted * 100)]
  while (tooLarge - most > 1) {
    const middle = (most + tooLarge) >> 1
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

/** Pairs of walls no more than `reach` apart across and down, `b` moved by `by`. */
function* closeWalls(
  a: readonly Wall[],
  b: readonly Wall[],
  by: Point,
  reach: number
): Generator<[Wall, Wall]> {
  const left = (wall: Wall): number => Math.min(wall.a[0], wall.b[0])
  const sorted = [...b].sort((p, q) => left(p) - left(q))
  const lefts = sorted.map((wall) => left(wall) + by[0])
  const widest = b.reduce((most, wall) => Math.max(most, Math.abs(wall.a[0] - wall.b[0])), 0)
  for (const wall of a) {
    const [minX, maxX] = [left(wall) - reach, Math.max(wall.a[0], wall.b[0]) + reach]
    const minY = Math.min(wall.a[1], wall.b[1]) - reach
    const maxY = Math.max(wall.a[1], wall.b[1]) + reach
    // The first that could reach this far right, by halving.
    let first = 0
    for (let end = lefts.length; first < end;) {
      const middle = (first + end) >> 1
      if (lefts[middle] < minX - widest) first = middle + 1
      else end = middle
    }
    for (let i = first; i < sorted.length && lefts[i] <= maxX; i++) {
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
function betweenPockets(a: Placed, b: Placed, by: Point, reach: number): Between {
  let gap = Infinity
  for (const [wallA, wallB] of closeWalls(a.walls, b.walls, by, reach)) {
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

/** Pairs of pockets whose edges could meet: boxes less than both edges and a land apart. */
function* closePockets(
  pockets: readonly PocketSpec[],
  boxAt: (index: number) => (Box & { reach: number }) | null
): Generator<[number, number]> {
  const placed = pockets.flatMap(({ posX, posY }, index) => {
    const box = boxAt(index)
    if (!box) return []
    const grow = box.reach + MIN_LAND / 2
    return [
      {
        index,
        minX: posX + box.minX - grow,
        maxX: posX + box.maxX + grow,
        minY: posY + box.minY - grow,
        maxY: posY + box.maxY + grow
      }
    ]
  })
  placed.sort((a, b) => a.minX - b.minX)
  let open: typeof placed = []
  for (const next of placed) {
    open = open.filter((box) => box.maxX >= next.minX)
    for (const box of open) {
      if (box.maxY >= next.minY && next.maxY >= box.minY) yield [box.index, next.index]
    }
    open.push(next)
  }
}

// ─── Notices ─────────────────────────────────────────────────────

const ISSUE_TEXT: Record<Exclude<EdgeIssue, 'lip' | 'wall'>, [one: string, several: string]> = {
  shallow: ['is too shallow', 'are too shallow'],
  opening: ['opens into a pocket too shallow', 'open into pockets too shallow'],
  pocket: ['is too close to another pocket', 'are too close to other pockets'],
  tight: ['has curves too tight', 'have curves too tight'],
  thin: ['leaves a wall too thin', 'leave walls too thin']
}

/** One notice per kind of limit in a bin, naming the shape when there is only one. */
export function edgeWarnings(params: CSGBinParams, limits: readonly EdgeLimit[]): string[] {
  const where = params.name ? `${params.name}: ` : ''
  const mm = (size: number): string => `${Number(size.toFixed(2))} mm`
  const warnings: string[] = []
  const issues = [...(Object.keys(ISSUE_TEXT) as Array<keyof typeof ISSUE_TEXT>), 'lip', 'wall'] as const // prettier-ignore
  for (const issue of issues) {
    for (const leftOff of [false, true]) {
      const found = limits.filter(
        (limit) => limit.issue === issue && (limit.size === 0) === leftOff
      )
      if (found.length === 0) continue
      const [{ wanted, size, pocket }] = found
      const one = found.length === 1
      const subject = one ? (params.pockets[pocket].name ?? 'A shape') : `${found.length} shapes`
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
