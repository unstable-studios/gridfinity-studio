/**
 * How large each pocket's top edge can be cut. An edge larger than its pocket is deep, or
 * than the material beside the pocket, is cut smaller or left off, and one that reaches the
 * stacking lip or the bin's wall stops there. Each of those is reported, so none is silent.
 */
import type { Outline, Point } from './edge-band'
import { insetOfOutline } from './bin-inset'
import { kindsOfPockets } from './stamped-pockets'
import { LIP_INSET, WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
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
 * - `thin`: material between two walls of the pocket itself is too thin.
 * - `lip`, `wall`: the edge is cut at its size, but ends at the stacking lip or the wall.
 */
export type EdgeIssue = 'shallow' | 'pocket' | 'thin' | 'lip' | 'wall'

/** A pocket whose edge is not cut as it is set. */
export interface EdgeLimit {
  /** Its place in the bin's `pockets`. */
  pocket: number
  issue: EdgeIssue
  wanted: PocketEdge
  /** The size it is cut at, in mm. 0 when it is left off. */
  size: number
}

/** What a pocket is cut to, clearance included, from the pocket's position. */
export interface CutShape {
  /** The outlines, with the pocket on the left along each. */
  outlines: Outline[]
  /** Whether its outlines are still as many, none closed up or run together, `by` mm larger. */
  keepsItsParts(by: number): boolean
}

/** Whether the edge has to end at the lip or the wall, `inset` mm in from the bin's outside. */
export function edgeStop(
  params: CSGBinParams,
  pocket: PocketSpec
): { issue: 'lip' | 'wall'; inset: number } | null {
  if (!pocket.edge) return null
  const left = insetOfOutline(params, pocket) - Math.max(0, pocket.clearance)
  const [issue, inset] = params.hasLip
    ? (['lip', LIP_INSET] as const)
    : (['wall', WALL_THICKNESS] as const)
  // A pocket open at the side of a bin with no lip has an edge that runs out there too.
  if (issue === 'wall' && left <= 0) return null
  return left < inset + pocket.edge.size ? { issue, inset } : null
}

/**
 * The bin's pockets with their edges as they can be cut, and what had to change. `shapeOf`
 * gives a pocket's cut shape, or null when it cuts nothing.
 */
export function fitEdges(
  params: CSGBinParams,
  shapeOf: (pocket: PocketSpec) => CutShape | null
): { pockets: PocketSpec[]; limits: EdgeLimit[] } {
  const { pockets } = params
  if (!pockets.some((pocket) => pocket.edge)) return { pockets, limits: [] }

  // Pattern copies are all one kind, and whatever holds for the shape is worked out once.
  const { kinds, kindOf } = kindsOfPockets(pockets)
  const shapes = kinds.map(({ pocket }) => {
    const cut = shapeOf(pocket)
    if (!cut) return null
    const walls = wallsOf(cut.outlines)
    const edge = pocket.edge
    const own = { room: edge?.size ?? 0, issue: null as EdgeIssue | null }
    const allow = (room: number, issue: EdgeIssue): void => {
      if (room < own.room) Object.assign(own, { room, issue })
    }
    if (edge) {
      allow(pocket.depth - MIN_WALL_BELOW, 'shallow')
      allow(roomWithin(walls, edge.size), 'thin')
      allow(roomForParts(cut, own.room), 'thin')
    }
    return { walls, outlines: cut.outlines, box: boxOf(walls), own }
  })

  const fits = pockets.map((_, index) => {
    const own = shapes[kindOf[index] ?? -1]?.own
    return own ? { ...own } : { room: 0, issue: null }
  })
  const between = new Map<string, number>()
  for (const [a, b] of closePockets(pockets, (index) => {
    const shape = shapes[kindOf[index] ?? -1]
    return shape && { ...shape.box, reach: shape.own.room }
  })) {
    const [kindA, kindB] = [kindOf[a]!, kindOf[b]!]
    const [shapeA, shapeB] = [shapes[kindA]!, shapes[kindB]!]
    const [wantA, wantB] = [shapeA.own.room, shapeB.own.room]
    if (wantA <= 0 && wantB <= 0) continue
    const by: Point = [pockets[b].posX - pockets[a].posX, pockets[b].posY - pockets[a].posY]
    // A pattern puts the same two shapes the same way apart thousands of times.
    const key = [kindA, kindB, ...by.map((d) => Math.round(d * 1e4))].join()
    let room = between.get(key)
    if (room === undefined) {
      room = roomBetween(shapeA, shapeB, by, wantA + wantB + MIN_LAND) - MIN_LAND
      between.set(key, room)
    }
    if (room >= wantA + wantB) continue
    // Half each, or more for one when the other needs less.
    const share = (want: number, other: number): number =>
      Math.max(0, Math.min(want, Math.max(room / 2, room - other)))
    for (const [index, size] of [
      [a, share(wantA, wantB)],
      [b, share(wantB, wantA)]
    ]) {
      if (size < fits[index].room) fits[index] = { room: size, issue: 'pocket' }
    }
  }

  const limits: EdgeLimit[] = []
  const fitted = pockets.map((pocket, index): PocketSpec => {
    const wanted = pocket.edge
    if (!wanted) return pocket
    const sharp = { ...pocket }
    delete sharp.edge
    if (!shapes[kindOf[index] ?? -1]) return sharp
    const { room, issue } = fits[index]
    // Down to the hundredth a notice shows it to, so what it says is what is cut. Outlines are
    // in 32 bits, so room that is just a hundredth can come out a hair less.
    const down = issue ? Math.floor(room * 100 + 0.01) / 100 : room
    const size = down < MIN_EDGE_SIZE ? 0 : down
    if (issue) limits.push({ pocket: index, issue, wanted, size })
    if (size === 0) return sharp
    const cut = { ...pocket, edge: { ...wanted, size } }
    const stop = edgeStop(params, cut)
    if (stop) limits.push({ pocket: index, issue: stop.issue, wanted, size })
    return cut
  })
  return { pockets: fitted, limits }
}

// ─── Walls ───────────────────────────────────────────────────────

/** A straight stretch of a pocket's outline. */
interface Wall {
  a: Point
  b: Point
  /** The direction out of the pocket, into the material. */
  out: Point
  /** Which outline it is in, how far along that it starts, and how long the outline is. */
  outline: number
  at: number
  around: number
}

interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function wallsOf(outlines: Outline[]): Wall[] {
  return outlines.flatMap((points, outline) => {
    const walls: Wall[] = []
    let at = 0
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const out: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length]
      walls.push({ a, b, out, outline, at, around: 0 })
      at += length
    })
    return walls.map((wall) => ({ ...wall, around: at }))
  })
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

/** Walls whose directions out are at least this opposite face each other: within 20°. */
const FACING = -Math.cos(Math.PI / 9)

/** Whether two walls face each other with material between them, `b` moved by `by`. */
function facing(a: Wall, b: Wall, by: Point): boolean {
  if (a.out[0] * b.out[0] + a.out[1] * b.out[1] > FACING) return false
  const across = [
    (b.a[0] + b.b[0] - a.a[0] - a.b[0]) / 2 + by[0],
    (b.a[1] + b.b[1] - a.a[1] - a.b[1]) / 2 + by[1]
  ]
  const near = 1e-6
  return (
    across[0] * a.out[0] + across[1] * a.out[1] > near &&
    across[0] * b.out[0] + across[1] * b.out[1] < -near
  )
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

/**
 * The largest edge that leaves a flat top on material between two walls of one pocket, such as
 * a tongue between two slots. A corner, or a bump no longer than the edge is wide, may lose
 * its tip, as it does in any chamfer.
 */
function roomWithin(walls: Wall[], size: number): number {
  let room = Infinity
  const still: Point = [0, 0]
  for (const [a, b] of closeWalls(walls, walls, still, 2 * size + MIN_LAND)) {
    if (!facing(a, b, still)) continue
    const gap = wallDistance(a, b, still)
    if (a.outline === b.outline) {
      const apart = Math.abs(a.at - b.at)
      if (Math.min(apart, a.around - apart) < gap + 2 * size) continue
    }
    room = Math.min(room, (gap - MIN_LAND) / 2)
  }
  return room
}

/** The largest edge, up to `size`, that closes up no part of the pocket's outlines. */
function roomForParts({ keepsItsParts }: CutShape, size: number): number {
  if (size <= 0 || keepsItsParts(size + MIN_LAND / 2)) return Infinity
  let [fits, tooLarge] = [0, size]
  while (tooLarge - fits > 1e-4) {
    const middle = (fits + tooLarge) / 2
    if (keepsItsParts(middle + MIN_LAND / 2)) fits = middle
    else tooLarge = middle
  }
  return fits
}

interface Placed {
  walls: Wall[]
  outlines: Outline[]
}

/**
 * The material between two pockets, up to `reach`, `b` moved by `by`. Pockets that touch or
 * overlap make one opening, whose edge runs around both: what counts then is only material
 * with one on each side. Infinity when there is none that thin.
 */
function roomBetween(a: Placed, b: Placed, by: Point, reach: number): number {
  let least = Infinity
  let leastFacing = Infinity
  for (const [wallA, wallB] of closeWalls(a.walls, b.walls, by, reach)) {
    const gap = wallDistance(wallA, wallB, by)
    if (gap > reach) continue
    least = Math.min(least, gap)
    if (gap < leastFacing && facing(wallA, wallB, by)) leastFacing = gap
  }
  if (least === Infinity) return Infinity
  const [ax, ay] = a.outlines[0][0]
  const [bx, by0] = b.outlines[0][0]
  const together =
    least < 1e-6 ||
    encloses(b.outlines, [ax - by[0], ay - by[1]]) ||
    encloses(a.outlines, [bx + by[0], by0 + by[1]])
  return together ? leastFacing : least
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

const ISSUE_TEXT: Record<'shallow' | 'pocket' | 'thin', [one: string, several: string]> = {
  shallow: ['is too shallow', 'are too shallow'],
  pocket: ['is too close to another pocket', 'are too close to other pockets'],
  thin: ['has walls too close together', 'have walls too close together']
}

/** One notice per kind of limit in a bin, naming the shape when there is only one. */
export function edgeWarnings(params: CSGBinParams, limits: readonly EdgeLimit[]): string[] {
  const where = params.name ? `${params.name}: ` : ''
  const mm = (size: number): string => `${Number(size.toFixed(2))} mm`
  const warnings: string[] = []
  for (const issue of ['shallow', 'pocket', 'thin', 'lip', 'wall'] as const) {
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
