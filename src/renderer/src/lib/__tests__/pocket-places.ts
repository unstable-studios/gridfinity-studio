import type { CSGMesh, PocketSpec } from '../bin-csg-builder'

type Point = [number, number, number]

/**
 * The points of a baked bin in a pocket's box, from the pocket's position: the pocket's own
 * outline at its top and its floor, and those of its edge. The bin has no others there.
 */
type PointsIn = (pocket: PocketSpec) => Point[]

/** Slack around a pocket's box, in mm. Less than the gap to any other point of the bin. */
const SLACK = 0.01

function pointsByPocket(mesh: CSGMesh): PointsIn {
  const { positions, solidVertices } = mesh
  // One entry for each of the solid's points, by the 4 mm square it is in.
  const seen = new Uint8Array(positions.length / 3)
  const squares = new Map<number, number[]>()
  const square = (value: number): number => Math.floor(value / 4)
  const keyOf = (sx: number, sy: number): number => sx * 100_003 + sy
  for (let i = 0; i < solidVertices.length; i++) {
    if (seen[solidVertices[i]]) continue
    seen[solidVertices[i]] = 1
    const key = keyOf(square(positions[i * 3]), square(positions[i * 3 + 1]))
    const points = squares.get(key)
    if (points) points.push(i)
    else squares.set(key, [i])
  }

  return (pocket) => {
    const { vertices, posX, posY, zTop, depth, edge } = pocket
    const reach = Math.max(0, pocket.clearance) + (edge?.size ?? 0) + SLACK
    const [min, max] = [
      [Infinity, Infinity],
      [-Infinity, -Infinity]
    ]
    vertices.forEach((value, i) => {
      min[i % 2] = Math.min(min[i % 2], value - reach)
      max[i % 2] = Math.max(max[i % 2], value + reach)
    })
    const found: Point[] = []
    for (let sx = square(posX + min[0]); sx <= square(posX + max[0]); sx++) {
      for (let sy = square(posY + min[1]); sy <= square(posY + max[1]); sy++) {
        for (const i of squares.get(keyOf(sx, sy)) ?? []) {
          const x = positions[i * 3] - posX
          const y = positions[i * 3 + 1] - posY
          const z = positions[i * 3 + 2]
          if (x < min[0] || x > max[0] || y < min[1] || y > max[1]) continue
          if (z > zTop - depth - SLACK) found.push([x, y, z])
        }
      }
    }
    return found
  }
}

/**
 * How far, in mm, any point of these pockets is from where it should be: from the same point
 * of the pocket cut on its own in `alone`. `pockets` are copies of one pocket, the one in
 * `alone` first. Infinity when a copy has more points or fewer.
 */
export function farthestOutOfPlace(
  mesh: CSGMesh,
  alone: CSGMesh,
  pockets: readonly PocketSpec[]
): number {
  const expected = pointsByPocket(alone)(pockets[0])
  if (expected.length === 0) return Infinity
  const pointsIn = pointsByPocket(mesh)
  const farthest = (from: Point[], to: Point[]): number =>
    from.reduce((most, [x, y, z]) => {
      let least = Infinity
      for (const p of to)
        least = Math.min(least, (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2)
      return Math.max(most, least)
    }, 0)
  let most = 0
  for (const pocket of pockets) {
    const points = pointsIn(pocket)
    if (points.length !== expected.length) return Infinity
    most = Math.max(most, farthest(expected, points), farthest(points, expected))
  }
  return Math.sqrt(most)
}
