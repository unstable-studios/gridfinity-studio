/**
 * Joins lines drawn one by one into closed outlines. CAD programs write a sketch this way,
 * with an element for each line and arc and nothing saying which follow each other but where
 * they end.
 */
import { reversePath, type PathCommand, type PathPoint } from '../../../shared/svg-path'
import { NearPoints } from './box-tree'

/** Loose ends this close are the same point, in mm. */
export const JOIN_GAP = 0.05
/** Ends this close are the same point to begin with, however many meet there, in mm. */
const SAME_POINT = 0.001
/** Lines that leave a point are told apart this far along, in mm. */
const LOOK_AHEAD = 0.25
/** How many steps a curve is walked in, to tell which way it leaves and which way it turns. */
const CURVE_STEPS = 16
/** Of the lines between the same two points, how many others are checked against. */
const MAX_COMPARED = 100
/** Each round of joining ends brings pairs together. Ends that take more are left apart. */
const MAX_ROUNDS = 20

export interface JoinedLines {
  /** Each a closed outline. */
  loops: PathCommand[][]
  /** How many lines are left, those that meet counted as one. */
  open: number
  /** How far apart the two closest loose ends are, in mm. Null when there are none to tell. */
  closestEnds: number | null
}

/** A line between two points where lines can meet. */
interface Edge {
  path: readonly PathCommand[]
  from: number
  to: number
}

/** An edge walked one way. */
interface Step {
  edge: Edge
  reversed: boolean
}

const startOf = ({ edge, reversed }: Step): number => (reversed ? edge.to : edge.from)
const endOf = ({ edge, reversed }: Step): number => (reversed ? edge.from : edge.to)

const distance = (a: PathPoint, b: PathPoint): number => Math.hypot(a.x - b.x, a.y - b.y)

function endPoint(path: readonly PathCommand[]): PathPoint {
  const last = path[path.length - 1]
  return last.type === 'Z' ? { x: NaN, y: NaN } : { x: last.x, y: last.y }
}

/** Points by place, to find the ones near another without going through them all. */
class PointGrid {
  private readonly cells = new Map<string, number[]>()
  private readonly points: readonly PathPoint[]
  private readonly reach: number

  constructor(points: readonly PathPoint[], reach: number) {
    this.points = points
    this.reach = reach
  }

  add(index: number): void {
    const key = this.key(this.points[index], 0, 0)
    const cell = this.cells.get(key)
    if (cell) cell.push(index)
    else this.cells.set(key, [index])
  }

  /** The nearest point within reach of `point`, other than `except`. */
  nearest(point: PathPoint, except = -1): number | null {
    let best: number | null = null
    let bestDistance = this.reach
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const index of this.cells.get(this.key(point, dx, dy)) ?? []) {
          const away = distance(point, this.points[index])
          if (index === except || away > bestDistance) continue
          if (away === bestDistance && best !== null) continue
          best = index
          bestDistance = away
        }
      }
    }
    return best
  }

  private key({ x, y }: PathPoint, dx: number, dy: number): string {
    return `${Math.floor(x / this.reach) + dx} ${Math.floor(y / this.reach) + dy}`
  }
}

/**
 * Join `lines`, each one open path in mm, where their ends meet.
 *
 * Where more than two lines meet, every area they enclose is an outline of its own, so
 * together they cover all of it. A line that is on no loop is left over.
 */
export function joinLines(lines: ReadonlyArray<readonly PathCommand[]>): JoinedLines {
  const points: PathPoint[] = []
  const edges = withoutRepeats(connect(lines, points))
  const loose = closeGaps(edges, points)

  const { loops: onLoops, rest } = splitBridges(edges, points.length)
  const loops: Step[][] = []
  for (const group of groupsOf(onLoops, points.length)) {
    const steps = stepsByStart(group)
    const simple = [...steps.values()].every((leaving) => leaving.length === 2)
    loops.push(...(simple ? [walkLoop(group, steps)] : enclosedAreas(group, steps)))
  }

  const used = new Set(loops.flat().map(({ edge }) => edge))
  const left = [...rest, ...onLoops.filter((edge) => !used.has(edge))]
  return {
    loops: loops.map(loopPath),
    open: groupsOf(left, points.length).length,
    closestEnds: closestPair(points, loose)
  }
}

/** Give each line the points it runs between, adding them to `points`. */
function connect(lines: ReadonlyArray<readonly PathCommand[]>, points: PathPoint[]): Edge[] {
  const grid = new PointGrid(points, SAME_POINT)
  const pointAt = (at: PathPoint): number => {
    const known = grid.nearest(at)
    if (known !== null) return known
    points.push(at)
    grid.add(points.length - 1)
    return points.length - 1
  }
  return lines.map((path) => ({
    path,
    from: pointAt(endPoint(path.slice(0, 1))),
    to: pointAt(endPoint(path))
  }))
}

/** Drawn twice, a line counts once: a copy on top of it would look like a second way round. */
function withoutRepeats(edges: readonly Edge[]): Edge[] {
  const byEnds = new Map<string, Edge[]>()
  return edges.filter((edge) => {
    const key = `${Math.min(edge.from, edge.to)} ${Math.max(edge.from, edge.to)}`
    const others = byEnds.get(key) ?? []
    byEnds.set(key, others)
    const reversed = others.length > 0 ? reversePath(edge.path) : []
    if (others.some(({ path }) => samePath(path, edge.path) || samePath(path, reversed))) {
      return false
    }
    if (others.length < MAX_COMPARED) others.push(edge)
    return true
  })
}

function samePath(a: readonly PathCommand[], b: readonly PathCommand[]): boolean {
  if (a.length !== b.length) return false
  const near = (p: number, q: number): boolean => Math.abs(p - q) <= SAME_POINT * 2
  return a.every((p, i) => {
    const q = b[i]
    if (p.type === 'Z' || q.type === 'Z') return p.type === q.type
    if (!near(p.x, q.x) || !near(p.y, q.y)) return false
    if (p.type !== 'C' || q.type !== 'C') return p.type === q.type
    return near(p.x1, q.x1) && near(p.y1, q.y1) && near(p.x2, q.x2) && near(p.y2, q.y2)
  })
}

/**
 * Make one point of loose ends within `JOIN_GAP` of each other, the nearest first, and then
 * bring any end still loose to a point near it where others meet. Only loose ends move: the
 * points along a curve drawn in tiny lines are closer than the gap, and stay apart. Returns the
 * ends still loose.
 */
function closeGaps(edges: readonly Edge[], points: readonly PathPoint[]): number[] {
  const at = new Map<number, Edge[]>()
  for (const edge of edges) {
    for (const point of new Set([edge.from, edge.to])) {
      const meeting = at.get(point)
      if (meeting) meeting.push(edge)
      else at.set(point, [edge])
    }
  }
  const loose = [...at.keys()].filter((point) => {
    const [edge, ...others] = at.get(point)!
    return others.length === 0 && edge.from !== edge.to
  })

  /** Which point each end that moves goes to, and how far any end that went to a point came. */
  const movedTo = new Map<number, number>()
  const spread = new Map<number, number>()
  let apart = loose
  const near = new NearPoints(points, loose)
  const nearestTo = (end: number): ReturnType<NearPoints['nearest']> =>
    near.nearest(end, JOIN_GAP, (other) => movedTo.has(other) || isShort(at, end, other))
  const nearest = new Map(loose.map((end) => [end, nearestTo(end)]))
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const before = apart.length
    for (const end of apart) {
      const other = nearest.get(end)
      if (!other || end > other.index || nearest.get(other.index)?.index !== end) continue
      const reach = other.distance + (spread.get(other.index) ?? 0)
      if (reach + (spread.get(end) ?? 0) > JOIN_GAP) continue
      spread.set(end, Math.max(spread.get(end) ?? 0, reach))
      movedTo.set(other.index, end)
    }
    apart = apart.filter((end) => !movedTo.has(end))
    if (apart.length === before) break
    for (const end of apart) {
      const other = nearest.get(end)
      if (other && movedTo.has(other.index)) nearest.set(end, nearestTo(end))
    }
  }

  const alone = apart.filter((end) => !spread.has(end))
  const meeting = new NearPoints(
    points,
    [...at.keys()].filter((point) => at.get(point)!.length > 1)
  )
  const left = alone.filter((end) => {
    const own = reachedFrom(end, at, points)
    const corner = meeting.nearest(end, JOIN_GAP, (other) => own.has(other))
    if (corner) movedTo.set(end, corner.index)
    return !corner
  })

  const placeOf = (point: number): number => {
    let place = point
    for (let next = movedTo.get(place); next !== undefined; next = movedTo.get(place)) place = next
    return place
  }
  for (const edge of edges) {
    edge.from = placeOf(edge.from)
    edge.to = placeOf(edge.to)
  }
  return left
}

/** Whether two ends are of one line too short to close: joined, nothing of it would be left. */
function isShort(at: ReadonlyMap<number, readonly Edge[]>, end: number, other: number): boolean {
  const [edge] = at.get(end)!
  const isIts = (edge.from === end ? edge.to : edge.from) === other
  return isIts && lengthOf(cornersOf(edge.path)) <= JOIN_GAP * 2
}

/** The points a loose end leads to within a few times the gap, along the lines it is part of. */
function reachedFrom(
  end: number,
  at: ReadonlyMap<number, readonly Edge[]>,
  points: readonly PathPoint[]
): Set<number> {
  const reached = new Set([end])
  const going = [{ point: end, length: 0 }]
  for (let here = going.pop(); here && reached.size < MAX_COMPARED; here = going.pop()) {
    for (const { from, to } of at.get(here.point)!) {
      const next = from === here.point ? to : from
      const length = here.length + distance(points[here.point], points[next])
      if (reached.has(next) || length > JOIN_GAP * 4) continue
      reached.add(next)
      going.push({ point: next, length })
    }
  }
  return reached
}

/** Each edge both ways, by the point it leaves. */
function stepsByStart(edges: readonly Edge[]): Map<number, Step[]> {
  const steps = new Map<number, Step[]>()
  for (const edge of edges) {
    for (const reversed of [false, true]) {
      const step = { edge, reversed }
      const leaving = steps.get(startOf(step))
      if (leaving) leaving.push(step)
      else steps.set(startOf(step), [step])
    }
  }
  return steps
}

/**
 * Tell the edges on some loop from the rest: those that, taken away, would leave their ends
 * apart. Each point is numbered as it is reached, and an edge is on no loop when nothing past
 * it leads back to a point reached before it.
 */
function splitBridges(edges: readonly Edge[], pointCount: number): { loops: Edge[]; rest: Edge[] } {
  const steps = stepsByStart(edges)
  const reached = new Array<number>(pointCount).fill(-1)
  const earliest = new Array<number>(pointCount).fill(-1)
  const bridges = new Set<Edge>()
  let order = 0
  for (const start of steps.keys()) {
    if (reached[start] >= 0) continue
    reached[start] = earliest[start] = order++
    const trail: Array<{ at: number; next: number; by: Edge | null }> = [
      { at: start, next: 0, by: null }
    ]
    while (trail.length > 0) {
      const here = trail[trail.length - 1]
      const step = steps.get(here.at)?.[here.next++]
      if (!step) {
        trail.pop()
        const before = trail[trail.length - 1]
        if (!before || !here.by) continue
        earliest[before.at] = Math.min(earliest[before.at], earliest[here.at])
        if (earliest[here.at] > reached[before.at]) bridges.add(here.by)
      } else if (step.edge !== here.by) {
        const to = endOf(step)
        if (reached[to] >= 0) earliest[here.at] = Math.min(earliest[here.at], reached[to])
        else {
          reached[to] = earliest[to] = order++
          trail.push({ at: to, next: 0, by: step.edge })
        }
      }
    }
  }
  return {
    loops: edges.filter((edge) => !bridges.has(edge)),
    rest: edges.filter((edge) => bridges.has(edge))
  }
}

/** Edges that meet, directly or through others, together. */
function groupsOf(edges: readonly Edge[], pointCount: number): Edge[][] {
  const parent = Array.from({ length: pointCount }, (_, i) => i)
  const root = (index: number): number => {
    let at = index
    while (parent[at] !== at) at = parent[at] = parent[parent[at]]
    return at
  }
  for (const { from, to } of edges) parent[root(from)] = root(to)
  const groups = new Map<number, Edge[]>()
  for (const edge of edges) {
    const key = root(edge.from)
    const group = groups.get(key)
    if (group) group.push(edge)
    else groups.set(key, [edge])
  }
  return [...groups.values()]
}

/** Edges that make one loop, in order. Two leave every point: the way on and the way back. */
function walkLoop(edges: readonly Edge[], steps: ReadonlyMap<number, Step[]>): Step[] {
  const loop: Step[] = [{ edge: edges[0], reversed: false }]
  while (loop.length < edges.length) {
    const last = loop[loop.length - 1]
    const next = steps.get(endOf(last))?.find(({ edge }) => edge !== last.edge)
    if (!next) break
    loop.push(next)
  }
  return loop
}

/**
 * The areas enclosed by edges that branch, each walked around once. At every point the walk
 * takes the first edge around from the one it came by, so it stays along one area. Around
 * the outside of them all it goes the other way about, which its area shows.
 */
function enclosedAreas(edges: readonly Edge[], steps: ReadonlyMap<number, Step[]>): Step[][] {
  const corners = new Map(edges.map((edge) => [edge, cornersOf(edge.path)]))
  /** The steps leaving each point, in order around it. */
  const around = new Map<number, Step[]>()
  /** Where in that order each edge is, by the way it is walked when it leaves. */
  const places = { forward: new Map<Edge, number>(), back: new Map<Edge, number>() }
  for (const [point, leaving] of steps) {
    const reach = Math.min(
      LOOK_AHEAD,
      ...leaving.map(({ edge }) => lengthOf(corners.get(edge)!) / 2)
    )
    const angle = ({ edge, reversed }: Step): number => {
      const line = corners.get(edge)!
      const [first, ...others] = reversed ? [...line].reverse() : line
      const at = pointAlong([first, ...others], reach)
      return Math.atan2(at.y - first.y, at.x - first.x)
    }
    const angles = new Map(leaving.map((step) => [step, angle(step)]))
    const ordered = [...leaving].sort((a, b) => angles.get(a)! - angles.get(b)!)
    around.set(point, ordered)
    for (const [place, { edge, reversed }] of ordered.entries()) {
      places[reversed ? 'back' : 'forward'].set(edge, place)
    }
  }
  const after = (step: Step): Step => {
    const leaving = around.get(endOf(step))!
    // The way it came by, seen from this end.
    const cameBy = places[step.reversed ? 'forward' : 'back'].get(step.edge)!
    return leaving[(cameBy + leaving.length - 1) % leaving.length]
  }

  const areas: Step[][] = []
  const walked = new Set<Step>()
  for (const first of [...around.values()].flat()) {
    if (walked.has(first)) continue
    const walk: Step[] = []
    for (let step = first; !walked.has(step); step = after(step)) {
      walked.add(step)
      walk.push(step)
    }
    const outline = walk.flatMap(({ edge, reversed }) => {
      const line = corners.get(edge)!
      return reversed ? [...line].reverse() : line
    })
    if (signedArea(outline) > 0) areas.push(walk)
  }
  return areas
}

/** About where a line goes: enough to compare directions, not to cut with. */
function cornersOf(path: readonly PathCommand[]): PathPoint[] {
  const out: PathPoint[] = []
  for (const command of path) {
    if (command.type === 'Z') continue
    if (command.type === 'C') {
      const from = out[out.length - 1]
      const { x1, y1, x2, y2, x, y } = command
      for (let i = 1; i < CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS
        const s = 1 - t
        const [k0, k1, k2, k3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
        out.push({
          x: k0 * from.x + k1 * x1 + k2 * x2 + k3 * x,
          y: k0 * from.y + k1 * y1 + k2 * y2 + k3 * y
        })
      }
    }
    out.push({ x: command.x, y: command.y })
  }
  return out
}

function lengthOf(line: readonly PathPoint[]): number {
  return line.reduce((sum, point, i) => (i === 0 ? 0 : sum + distance(point, line[i - 1])), 0)
}

/** The point this far along a line from its start. */
function pointAlong(line: readonly PathPoint[], length: number): PathPoint {
  let left = length
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const side = distance(a, b)
    if (side >= left && side > 0) {
      const t = left / side
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
    }
    left -= side
  }
  return line[line.length - 1]
}

/** Twice the area inside, above zero when the outline turns from x toward y. */
function signedArea(outline: readonly PathPoint[]): number {
  return outline.reduce((sum, a, i) => {
    const b = outline[(i + 1) % outline.length]
    return sum + a.x * b.y - b.x * a.y
  }, 0)
}

/** One closed path from the steps around a loop. A gap between two is closed with a line. */
function loopPath(loop: readonly Step[]): PathCommand[] {
  const out: PathCommand[] = []
  for (const { edge, reversed } of loop) {
    const path = reversed ? reversePath(edge.path) : edge.path
    const start = endPoint(path.slice(0, 1))
    if (out.length === 0) out.push({ type: 'M', ...start })
    else if (distance(endPoint(out), start) > SAME_POINT) out.push({ type: 'L', ...start })
    out.push(...path.slice(1))
  }
  out.push({ type: 'Z' })
  return out
}

/** How far apart the two closest of these points are, in mm. */
function closestPair(points: readonly PathPoint[], ends: readonly number[]): number | null {
  const near = new NearPoints(points, ends)
  let closest = Infinity
  for (const end of ends) closest = near.nearest(end, closest)?.distance ?? closest
  return closest === Infinity ? null : closest
}
