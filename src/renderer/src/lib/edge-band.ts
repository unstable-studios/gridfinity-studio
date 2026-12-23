/**
 * The chamfer or fillet around the top of a pocket, as the solid to cut away beside its walls.
 *
 *         reach ┌───┐            ┌───┐
 *               │  ╱             │ .´     the band: from the pocket's wall out to the
 *     pocket    │ ╱     pocket   │/       edge's face, all the way around
 *               │╱               │
 *               │ wall           │ wall
 *
 * At every height the band reaches the same distance from the pocket on all sides, so the
 * edge runs round the pocket's outside corners and meets in a line in its inside ones.
 */
import type { PocketEdge } from '../../../shared/types/project'

export type Point = [x: number, y: number]
export type Outline = Point[]

/** Triangles that share corners by index, ready for Manifold's `Mesh`. */
export interface BandMesh {
  vertProperties: Float32Array
  triVerts: Uint32Array
}

/**
 * Farthest a flat face of an edge may sit from the round it stands for, in mm. Coarser than
 * a pocket's own curves: every point around the pocket is repeated at each step of a fillet.
 */
const EDGE_TOLERANCE = 0.02

/** The largest turn, in radians, one flat face stands for on a round of this radius. */
function roundStep(radius: number): number {
  const step = 2 * Math.acos(Math.max(0, 1 - EDGE_TOLERANCE / radius))
  // Four faces to a quarter turn at least, which Preview still shades as one round.
  return Math.min(Math.PI / 8, step)
}

/** A step of an edge's face: how far out from the wall it is, at how far below the top. */
interface ProfileStep {
  out: number
  below: number
}

/** The edge's face from the wall, where it starts, to the top. */
export function edgeProfile({ style, size }: PocketEdge): ProfileStep[] {
  if (style === 'chamfer') {
    return [
      { out: 0, below: size },
      { out: size, below: 0 }
    ]
  }
  // A quarter circle that leaves the wall and meets the top without a crease.
  const steps = Math.ceil(Math.PI / 2 / roundStep(size) - 1e-9)
  return Array.from({ length: steps + 1 }, (_, i) => {
    if (i === 0) return { out: 0, below: size }
    if (i === steps) return { out: size, below: 0 }
    const angle = (i / steps) * (Math.PI / 2)
    return { out: size * (1 - Math.cos(angle)), below: size * (1 - Math.sin(angle)) }
  })
}

/** A place on the outline, and which way the band runs out from it, per mm of its reach. */
interface Station {
  /** Which point of the outline it is at. */
  point: number
  dx: number
  dy: number
}

interface Corner {
  /** The outward directions of the walls before and after the corner. */
  before: Point
  after: Point
  /** How far the outline turns: positive around an outside corner of the pocket. */
  turn: number
  /** Where the two walls meet when both are moved out by 1 mm. */
  meet: Point
}

/**
 * The outline's corners. The pocket is on the left all the way along, for an outline around
 * the pocket and one around material left standing in it alike, so outward is to the right.
 */
function cornersOf(outline: Outline): Corner[] {
  const outward = outline.map(([x, y], i): Point => {
    const [nextX, nextY] = outline[(i + 1) % outline.length]
    const length = Math.hypot(nextX - x, nextY - y)
    return [(nextY - y) / length, -(nextX - x) / length]
  })
  return outward.map((after, i) => {
    const before = outward[(i + outward.length - 1) % outward.length]
    const dot = before[0] * after[0] + before[1] * after[1]
    const cross = before[0] * after[1] - before[1] * after[0]
    return {
      before,
      after,
      turn: Math.atan2(cross, dot),
      meet: [(before[0] + after[0]) / (1 + dot), (before[1] + after[1]) / (1 + dot)]
    }
  })
}

/** The directions out from an outside corner: one when it is slight, else a fan of them. */
function fanAt({ before, after, turn, meet }: Corner, step: number): Point[] {
  if (turn <= step) return [meet]
  const faces = Math.ceil(turn / step - 1e-9)
  return Array.from({ length: faces + 1 }, (_, i): Point => {
    if (i === 0) return before
    if (i === faces) return after
    return turned(before, (i / faces) * turn)
  })
}

/** A direction turned by an angle, in radians. */
function turned([x, y]: Point, angle: number): Point {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return [x * cos - y * sin, x * sin + y * cos]
}

/** Two walls shorter than this at the top have run into each other, in mm. */
const SHORTEST_WALL = 1e-4

/**
 * The band around one outline as a single ring, or null when walls run out of room before the
 * edge's full reach, as in a tight inside curve: `bandPieces` makes it then. `loop` is the
 * band's outline at its full reach. The caller has to check that it does not cross itself,
 * which no wall can tell on its own.
 */
export function bandRing(
  outline: Outline,
  edge: PocketEdge,
  zTop: number,
  zEnd: number
): { mesh: BandMesh; loop: Outline } | null {
  const step = roundStep(edge.size)
  const corners = cornersOf(outline)
  const stations: Station[] = corners.flatMap((corner, point) =>
    fanAt(corner, step).map(([dx, dy]) => ({ point, dx, dy }))
  )
  const loop = stations.map(({ point, dx, dy }): Point => {
    const [x, y] = outline[point]
    return [x + dx * edge.size, y + dy * edge.size]
  })
  if (!loop.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return null
  const backs = backsOf(stations)
  for (let i = 0; i < stations.length; i++) {
    const next = (i + 1) % stations.length
    const { point } = stations[i]
    if (stations[next].point === point) continue
    const [ax, ay] = corners[point].after
    // Along the wall, with the pocket on the left.
    const length = (loop[next][0] - loop[i][0]) * -ay + (loop[next][1] - loop[i][1]) * ax
    if (length < SHORTEST_WALL) return null
    // And over the pocket, where the band leans in.
    const end = stations[next].point
    const [x, y] = [0, 1].map((axis) => {
      const lean = backs.get(end)![axis] - backs.get(point)![axis]
      return outline[end][axis] - outline[point][axis] - lean * BACK
    })
    if (x * -ay + y * ax < SHORTEST_WALL) return null
  }
  return { mesh: sweep(outline, stations, edge, zTop, zEnd, true), loop }
}

/**
 * The band around one outline as a piece for each wall and each outside corner, whatever the
 * outline's shape: their union is the whole band. A corner's piece runs on over the walls
 * beside it, so that no two pieces only share a face (see `BACK`).
 */
export function bandPieces(
  outline: Outline,
  edge: PocketEdge,
  zTop: number,
  zEnd: number
): BandMesh[] {
  const step = roundStep(edge.size)
  const corners = cornersOf(outline)
  return corners.flatMap((corner, point) => {
    const [dx, dy] = corner.after
    const wall = [point, (point + 1) % corners.length].map((at) => ({ point: at, dx, dy }))
    const pieces = [sweep(outline, wall, edge, zTop, zEnd, false)]
    // The next wall overlaps this one around an inside corner. Around any other, or none, not.
    if (corner.turn > -step / 2) {
      const fan = [
        turned(corner.before, -step),
        ...(corner.turn > step ? fanAt(corner, step) : [corner.before, corner.after]),
        turned(corner.after, step)
      ]
      const stations = fan.map(([x, y]) => ({ point, dx: x, dy: y }))
      pieces.push(sweep(outline, stations, edge, zTop, zEnd, false))
    }
    return pieces
  })
}

/**
 * How far the back of a band leans into the pocket at its upper end, in mm. Straight up along
 * the wall it would share a face with the pocket, and where another cut crosses that face the
 * union can leave it standing, as a sheet with no thickness. Leaning in by less than the edge
 * leans out, it cuts nothing the edge does not, even through a pocket thinner than this.
 */
const BACK = 0.05

/**
 * The edge's cross-section carried from station to station: closed into a ring, or with an end
 * at each side. Above the top it goes straight up to `zEnd`, clear of the bin.
 */
function sweep(
  outline: Outline,
  stations: readonly Station[],
  edge: PocketEdge,
  zTop: number,
  zEnd: number,
  closed: boolean
): BandMesh {
  // Around the cross-section: up the edge's face, on up to `zEnd`, and back over the pocket.
  // The last side, down to where the edge starts on the wall, closes it.
  const section = [
    ...edgeProfile(edge).map(({ out, below }) => ({ out, z: zTop - below })),
    { out: edge.size, z: zEnd },
    { out: -BACK, z: zEnd }
  ]
  const positions: number[] = []
  const triangles: number[] = []
  const shared = new Map<number, number>()
  const backs = backsOf(stations)
  const vertexAt = ({ point, dx, dy }: Station, row: number): number => {
    const { out, z } = section[row]
    // Stations at one corner share its points on the wall and over the pocket.
    const key = point * section.length + row
    const made = out <= 0 ? shared.get(key) : undefined
    if (made !== undefined) return made
    const vertex = positions.length / 3
    const [x, y] = outline[point]
    const [ox, oy] = out < 0 ? backs.get(point)! : [dx, dy]
    positions.push(x + ox * out, y + oy * out, z)
    if (out <= 0) shared.set(key, vertex)
    return vertex
  }
  const rows = stations.map((station) => section.map((_, row) => vertexAt(station, row)))
  const add = (a: number, b: number, c: number): void => {
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c)
  }
  for (let i = 0; i + (closed ? 0 : 1) < stations.length; i++) {
    const from = rows[i]
    const to = rows[(i + 1) % rows.length]
    for (let row = 0; row < section.length; row++) {
      const above = (row + 1) % section.length
      add(from[row], to[row], to[above])
      add(from[row], to[above], from[above])
    }
  }
  if (!closed) {
    // The corner over the pocket sees the whole cross-section, so each end is a fan from it.
    const first = rows[0]
    const last = rows[rows.length - 1]
    const hub = section.length - 1
    for (let row = 0; row + 1 < hub; row++) {
      add(first[hub], first[row], first[row + 1])
      add(last[hub], last[row + 1], last[row])
    }
  }
  return { vertProperties: new Float32Array(positions), triVerts: new Uint32Array(triangles) }
}

/** For each point of the outline the stations are at, the middle of their directions out. */
function backsOf(stations: readonly Station[]): Map<number, Point> {
  const ends = new Map<number, [Station, Station]>()
  for (const station of stations) {
    ends.set(station.point, [ends.get(station.point)?.[0] ?? station, station])
  }
  return new Map(
    [...ends].map(([point, [first, last]]) => {
      const [x, y] = [first.dx + last.dx, first.dy + last.dy]
      const length = Math.hypot(x, y)
      return [point, [x / length, y / length]]
    })
  )
}
