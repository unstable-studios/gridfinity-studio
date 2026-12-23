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

/**
 * The most the back of a band leans into the pocket at its upper end, in mm. Straight up along
 * the wall it would share a face with the pocket, and where another cut crosses that face the
 * union can leave it standing, as a sheet with no thickness. Leaning in by less than the edge
 * leans out, it cuts nothing the edge does not, even through a pocket thinner than this.
 */
const BACK = 0.05

/**
 * The most a face of the edge may turn back over another, seen from above, in mm². Joining
 * walls that run out together turns some back by far less, which leaves no trace in a cut.
 */
const MAX_FOLD = 1e-4

/** Walls that run out this close together on the way out do so at once, in mm. */
const TOGETHER = 1e-3

/** A face of the band: a wall's, or one of those around an outside corner. */
interface Face {
  /** Its direction out from the pocket. */
  out: Point
  /** How far it moves that way per mm of the edge's reach. */
  speed: number
}

/** Where two faces of the band meet, moving out with them. */
interface Front {
  at: Point
  /** Which way it moves, per mm of the edge's reach. */
  by: Point
  /** The lines it carries on: one, and more where faces between them have run out. */
  lines: number[]
  /** The face from here to the next one around. */
  face: Face
}

/** The velocity of the corner between two faces, or null when they never meet in one. */
function cornerOf(a: Face, b: Face): Point | null {
  const cross = a.out[0] * b.out[1] - a.out[1] * b.out[0]
  if (Math.abs(cross) < 1e-9) {
    const alike = a.out[0] * b.out[0] + a.out[1] * b.out[1] > 0
    return alike && Math.abs(a.speed - b.speed) < 1e-6 ? [a.out[0] * a.speed, a.out[1] * a.speed] : null // prettier-ignore
  }
  return [
    (a.speed * b.out[1] - b.speed * a.out[1]) / cross,
    (b.speed * a.out[0] - a.speed * b.out[0]) / cross
  ]
}

/**
 * The band around one outline as a single ring: the edge's cross-section carried all the way
 * around. A wall between two inside corners gets shorter on the way out, as on a tight inside
 * curve. When one runs out the walls beside it meet from there on:
 *
 *     ╲ ╱       ╲ ╱
 *     │ │        │      a corner of three walls seen from above: the one in the
 *    ╱   ╲      ╱ ╲     middle runs out, and the other two go on to meet
 *
 * Null when no ring can go that far. `isSimple` tells whether an outline nowhere crosses itself,
 * which no wall can tell on its own.
 */
export function bandAround(
  outline: Outline,
  edge: PocketEdge,
  zTop: number,
  zEnd: number,
  isSimple: (outline: Outline) => boolean
): BandMesh | null {
  const step = roundStep(edge.size)
  const corners = cornersOf(outline)
  const positions: number[] = []
  const vertex = ([x, y]: Point, z: number): number => positions.push(x, y, z) / 3 - 1

  // Each line runs up the edge's face from a point of the outline, a fan of them from an
  // outside corner. `ups` is what it goes through: how far out, and the vertex there.
  const ups: Array<Array<[out: number, vertex: number]>> = []
  const pointOf: number[] = []
  let fronts: Front[] = corners.flatMap((corner, point) => {
    const foot = vertex(outline[point], zTop - edge.size)
    const fan = fanAt(corner, step)
    return fan.map((by, i): Front => {
      ups.push([[0, foot]])
      pointOf.push(point)
      const wall = { out: corner.after, speed: 1 }
      const [x, y] = [by[0] + (fan[i + 1]?.[0] ?? 0), by[1] + (fan[i + 1]?.[1] ?? 0)]
      const twice = Math.hypot(x, y)
      const face = i + 1 < fan.length ? { out: [x / twice, y / twice] as Point, speed: twice / 2 } : wall // prettier-ignore
      return { at: outline[point], by, lines: [ups.length - 1], face }
    })
  })

  /** For each front, how much farther out the face after it runs out. */
  const roomOf = (front: Front, i: number): number => {
    const next = fronts[(i + 1) % fronts.length]
    const [ox, oy] = front.face.out
    // Along the face, with the pocket on the left.
    const along = ([ax, ay]: Point, [bx, by]: Point): number => (bx - ax) * -oy + (by - ay) * ox
    const shorter = -along(front.by, next.by)
    return shorter > 1e-9 ? along(front.at, next.at) / shorter : Infinity
  }

  let reached = 0
  for (const { out, below } of edgeProfile(edge).slice(1)) {
    const [fromOut, fromBelow] = [reached, belowAt(edge, reached)]
    while (reached < out) {
      const rooms = fronts.map(roomOf)
      const least = rooms.reduce((a, b) => Math.min(a, b), Infinity)
      // Not just short of the next step of the face either.
      const ends = reached + least < out - TOGETHER
      const move = ends ? Math.max(0, least) : out - reached
      reached = ends ? reached + move : out
      for (const front of fronts) {
        front.at = [front.at[0] + front.by[0] * move, front.at[1] + front.by[1] * move]
      }
      const over = rooms.map((room) => room <= move + TOGETHER)
      const joined = over.includes(true) ? joinFronts(fronts, over) : fronts
      if (!joined) return null
      const z = zTop - (fromBelow + ((below - fromBelow) * (reached - fromOut)) / (out - fromOut))
      const before = new Set(fronts)
      for (const front of joined) {
        if (ends && before.has(front)) continue
        const made = vertex(front.at, z)
        for (const line of front.lines) ups[line].push([reached, made])
      }
      fronts = joined
    }
  }

  const loop = fronts.map(({ at }) => at)
  if (!loop.flat().every(Number.isFinite) || !isSimple(loop)) return null
  const lean = backOf(outline, corners, isSimple)
  if (lean === null) return null

  // Above the top the band goes straight up, clear of the bin, and back over the pocket.
  const over = new Map<number, number>()
  for (const { at, lines } of fronts) {
    const made = vertex(at, zEnd)
    for (const line of lines) over.set(line, made)
  }
  const backs = lean.map((at) => vertex(at, zEnd))

  const triangles: number[] = []
  const add = (a: number, b: number, c: number): void => {
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c)
  }
  // Around an outline that crosses itself nowhere, faces that all go outward can't meet.
  let folded = false
  const addFace = (a: number, b: number, c: number): void => {
    const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((at) => positions.slice(3 * at, 3 * at + 2))
    if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 2 * MAX_FOLD) folded = true
    add(a, b, c)
  }
  ups.forEach((from, line) => {
    const nextLine = (line + 1) % ups.length
    const to = ups[nextLine]
    let [i, j] = [0, 0]
    while (i + 1 < from.length || j + 1 < to.length) {
      if (j + 1 < to.length && (i + 1 === from.length || to[j + 1][0] <= from[i + 1][0])) {
        addFace(from[i][1], to[j][1], to[j + 1][1])
        j++
      } else {
        addFace(from[i][1], to[j][1], from[i + 1][1])
        i++
      }
    }
    const [a, b] = [line, nextLine].map((at) => [
      ups[at][ups[at].length - 1][1],
      over.get(at)!,
      backs[pointOf[at]],
      ups[at][0][1]
    ])
    for (let row = 0; row < 3; row++) {
      add(a[row], b[row], b[row + 1])
      add(a[row], b[row + 1], a[row + 1])
    }
  })
  if (folded) return null
  return { vertProperties: new Float32Array(positions), triVerts: new Uint32Array(triangles) }
}

/** How far below the top the edge's face is, at a step of it. */
const belowAt = (edge: PocketEdge, out: number): number =>
  edgeProfile(edge).find((step) => step.out === out)?.below ?? edge.size

/**
 * The fronts once the faces marked in `over` have run out: the fronts at both ends of each
 * become one. Null when what is left can't go on as a ring.
 */
function joinFronts(fronts: Front[], over: boolean[]): Front[] | null {
  const start = over.findIndex((_, i) => !over[(i + over.length - 1) % over.length])
  if (start === -1) return null
  const joined: Front[] = []
  let run: Front[] = []
  for (let n = 0; n < fronts.length; n++) {
    const i = (start + n) % fronts.length
    run.push(fronts[i])
    if (over[i]) continue
    if (run.length === 1) {
      joined.push(fronts[i])
    } else {
      const before = fronts[(i - run.length + 2 * fronts.length) % fronts.length].face
      const by = cornerOf(before, fronts[i].face)
      if (!by) return null
      const [x, y] = [0, 1].map((axis) => run.reduce((sum, { at }) => sum + at[axis], 0) / run.length) // prettier-ignore
      joined.push({ at: [x, y], by, lines: run.flatMap(({ lines }) => lines), face: fronts[i].face }) // prettier-ignore
    }
    run = []
  }
  return joined.length >= 3 ? joined : null
}

/** The back of the band at its upper end, over the pocket, or null when there is no room. */
function backOf(
  outline: Outline,
  corners: Corner[],
  isSimple: (outline: Outline) => boolean
): Outline | null {
  for (let lean = BACK; lean >= BACK / 64; lean /= 2) {
    const back = outline.map(([x, y], i): Point => {
      const { before, after } = corners[i]
      const [ox, oy] = [before[0] + after[0], before[1] + after[1]]
      const length = Math.hypot(ox, oy)
      return [x - (ox / length) * lean, y - (oy / length) * lean]
    })
    const fits = back.every(([x, y], i) => {
      const [nextX, nextY] = back[(i + 1) % back.length]
      const [ox, oy] = corners[i].after
      return (nextX - x) * -oy + (nextY - y) * ox > 1e-4
    })
    // Two walls of a slit narrower than the lean would pass each other.
    if (fits && isSimple(back)) return back
  }
  return null
}
