/**
 * A bin with edges around its pockets, built another way than `buildBinCSG` builds it, and
 * how far apart two solids are.
 *
 * The app sweeps an edge's cross-section around each pocket. Here each straight side of a
 * pocket is a hull of two round cutters, one at each of its ends, as if a countersink were run
 * along it, stacked in slices for a fillet.
 */
import { circleSegments } from '../curve-segments'
import { pocketOutlines } from '../bin-csg-builder'
import type { CSGMesh, PocketSpec } from '../bin-csg-builder'

interface Outline2D {
  offset(by: number, join: string, miter: number, segments: number): Outline2D
  toPolygons(): Array<Array<[number, number]>>
  subtract(other: Outline2D): Outline2D
  isEmpty(): boolean
  area(): number
}

export interface Solid {
  add(other: Solid): Solid
  subtract(other: Solid): Solid
  intersect(other: Solid): Solid
  translate(by: number[]): Solid
  slice(height: number): Outline2D
  volume(): number
  isEmpty(): boolean
  status(): string
}

export interface Module3D {
  Manifold: {
    new (mesh: unknown): Solid
    union(solids: Solid[]): Solid
    hull(solids: Solid[]): Solid
    cylinder(height: number, low: number, high: number, segments: number): Solid
    extrude(outline: Outline2D, height: number): Solid
  }
  Mesh: new (mesh: {
    numProp: number
    vertProperties: Float32Array
    triVerts: Uint32Array
  }) => unknown
  CrossSection: Record<
    'nonZero' | 'evenOdd',
    (outlines: Array<Array<[number, number]>>) => Outline2D
  >
}

/** A baked bin as a solid again. Throws when its triangles don't close. */
export function solidFrom(mesh: CSGMesh, M: Module3D): Solid {
  const corners = mesh.solidVertices.reduce((most, v) => Math.max(most, v + 1), 0)
  const vertProperties = new Float32Array(corners * 3)
  mesh.solidVertices.forEach((v, i) => {
    vertProperties.set(mesh.positions.subarray(i * 3, i * 3 + 3), v * 3)
  })
  const triVerts = mesh.indices.map((i) => mesh.solidVertices[i])
  return new M.Manifold(new M.Mesh({ numProp: 3, vertProperties, triVerts }))
}

/** What a baked mesh gets wrong on its own: edges not used once each way, and flat triangles. */
export function flaws({ positions: p, indices, solidVertices }: CSGMesh): {
  openEdges: number
  flat: number
} {
  let flat = 0
  const uses = new Map<string, number>()
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    const u = [0, 1, 2].map((axis) => p[b + axis] - p[a + axis])
    const v = [0, 1, 2].map((axis) => p[c + axis] - p[a + axis])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const w = [0, 1, 2].map((axis) => p[c + axis] - p[b + axis])
    const longest = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(...w))
    // Lower than a millionth of a mm over its longest side.
    if (Math.hypot(...n) < 1e-6 * longest) flat++
    for (let e = 0; e < 3; e++) {
      const edge = `${solidVertices[indices[t + e]]}>${solidVertices[indices[t + ((e + 1) % 3)]]}`
      uses.set(edge, (uses.get(edge) ?? 0) + 1)
    }
  }
  let openEdges = 0
  for (const [edge, count] of uses) {
    if (count !== 1 || uses.get(edge.split('>').reverse().join('>')) !== 1) openEdges++
  }
  return { openEdges, flat }
}

/**
 * How many triangles lie against another that faces the other way, as on a sheet with no
 * thickness: closed and with no volume, so nothing else here sees one.
 */
export function sheets({ positions: p, indices }: CSGMesh): number {
  type Triangle = { normal: number[]; points: number[][] }
  const planes = new Map<string, Triangle[]>()
  for (let t = 0; t < indices.length; t += 3) {
    const points = [0, 1, 2].map((e) => [...p.subarray(indices[t + e] * 3, indices[t + e] * 3 + 3)])
    const [a, b, c] = points
    const u = b.map((value, axis) => value - a[axis])
    const v = c.map((value, axis) => value - a[axis])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const size = Math.hypot(...n)
    // Too small to say which way it faces.
    if (size < 1e-3) continue
    const normal = n.map((value) => value / size)
    const away = normal[0] * a[0] + normal[1] * a[1] + normal[2] * a[2]
    const first = normal.find((value) => Math.abs(value) > 0.02)!
    const key = [...normal, away].map((value) => Math.round(value * Math.sign(first) * 100)).join()
    planes.set(key, [...(planes.get(key) ?? []), { normal, points }])
  }
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  let count = 0
  for (const triangles of planes.values()) {
    for (const { normal, points } of triangles) {
      const middle = [0, 1, 2].map((axis) => (points[0][axis] + points[1][axis] + points[2][axis]) / 3) // prettier-ignore
      const against = triangles.some((other) => {
        if (dot(normal, other.normal) > -0.9999) return false
        const [from] = other.points
        if (Math.abs(dot(other.normal, middle.map((value, axis) => value - from[axis]))) > 1e-4) return false // prettier-ignore
        return other.points.every((a, i) => {
          const b = other.points[(i + 1) % 3]
          const [u, v] = [b, middle].map((point) => point.map((value, axis) => value - a[axis]))
          const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] // prettier-ignore
          return dot(n, other.normal) > 0
        })
      })
      if (against) count++
    }
  }
  return count
}

/**
 * What a pocket and its edge cut away, from its outline as drawn. `within` is the space the
 * edge stays inside, when something stops it.
 */
export function referenceCut(
  pocket: PocketSpec,
  M: Module3D,
  above: number,
  within?: Solid
): Solid {
  const { clearance, depth, zTop, edge } = pocket
  const fill = pocket.fillRule === 'evenodd' ? 'evenOdd' : 'nonZero'
  const drawn = M.CrossSection[fill](pocketOutlines(pocket)!)
  const cut = clearance > 0 ? drawn.offset(clearance, 'Round', 2, circleSegments(clearance)) : drawn
  const pocketCut = M.Manifold.extrude(cut, depth + above).translate([0, 0, zTop - depth])
  const parts: Solid[] = []
  if (edge) {
    const slices = edge.style === 'chamfer' ? 1 : 10
    const outAt = (below: number): number =>
      edge.style === 'chamfer'
        ? edge.size - below
        : edge.size - Math.sqrt(edge.size ** 2 - (edge.size - below) ** 2)
    // Evenly around the quarter circle, so its slices are as true at the top as at the wall.
    const belowAt = (i: number): number =>
      edge.style === 'chamfer'
        ? edge.size * (1 - i)
        : edge.size * (1 - Math.sin((i / slices) * (Math.PI / 2)))
    for (let i = 0; i < slices; i++) {
      const [low, high] = [belowAt(i), belowAt(i + 1)]
      const cone = M.Manifold.cylinder(
        low - high,
        clearance + outAt(low) + 1e-9,
        clearance + outAt(high),
        96
      ).translate([0, 0, zTop - low])
      const top = high === 0 && above > 0
      const rise = top
        ? M.Manifold.cylinder(above, clearance + edge.size, clearance + edge.size, 96).translate([
            0,
            0,
            zTop
          ])
        : null
      for (const outline of drawn.toPolygons()) {
        outline.forEach(([x, y], at) => {
          const [nextX, nextY] = outline[(at + 1) % outline.length]
          for (const cutter of rise ? [cone, rise] : [cone]) {
            parts.push(
              M.Manifold.hull([cutter.translate([x, y, 0]), cutter.translate([nextX, nextY, 0])])
            )
          }
        })
      }
    }
  }
  if (parts.length === 0) return pocketCut
  const edges = M.Manifold.union(parts)
  return pocketCut.add(within ? edges.intersect(within) : edges)
}

/**
 * How thick, in mm, the parts are that one solid has and the other does not, at the heights
 * given: the most either way. Volume alone would miss a thin fin.
 */
export function thickestDifference(a: Solid, b: Solid, heights: readonly number[]): number {
  let thickest = 0
  const only = [a.subtract(b), b.subtract(a)]
  for (const difference of only) {
    if (difference.isEmpty()) continue
    for (const height of heights) {
      const slice = difference.slice(height)
      let [thinner, thicker] = [0, 0.01]
      // A speck, which can come out inside out and then never shrinks away.
      if (slice.area() < 1e-4) continue
      while (thicker < 50 && !slice.offset(-thicker / 2, 'Round', 2, 16).isEmpty()) {
        ;[thinner, thicker] = [thicker, thicker * 1.5]
      }
      thickest = Math.max(thickest, thicker === 0.01 ? 0.01 : thinner)
    }
  }
  return thickest
}
