// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGBinParams, CSGMesh } from '../bin-csg-builder'
import {
  BASE_PROFILE_HEIGHT,
  FLOOR_THICKNESS,
  LIP_INSET,
  OUTER_CORNER_RADIUS,
  WALL_THICKNESS
} from '../../../../shared/gridfinity-dimensions'

/** Builds real hollow bins with Manifold and measures what is left of them. */

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

function binParams(overrides: Partial<CSGBinParams> = {}): CSGBinParams {
  return {
    widthUnits: 2,
    depthUnits: 1,
    heightUnits: 3,
    baseUnit: 42,
    unitHeight: 7,
    tolerance: 0.5,
    hasLip: true,
    magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 },
    pockets: [],
    ...overrides
  }
}

const FLOOR_Z = BASE_PROFILE_HEIGHT + FLOOR_THICKNESS

/** Area of a rectangle with rounded corners. */
function roundedArea(width: number, depth: number, radius: number): number {
  return width * depth - (4 - Math.PI) * radius * radius
}

/** The bin's outline, and the inside of the standard wall, in mm². */
function outlines(params: CSGBinParams): { outer: number; inner: number } {
  const width = params.widthUnits * params.baseUnit - 2 * params.tolerance
  const depth = params.depthUnits * params.baseUnit - 2 * params.tolerance
  return {
    outer: roundedArea(width, depth, OUTER_CORNER_RADIUS),
    inner: roundedArea(
      width - 2 * WALL_THICKNESS,
      depth - 2 * WALL_THICKNESS,
      OUTER_CORNER_RADIUS - WALL_THICKNESS
    )
  }
}

type Corner = [number, number, number]

function triangles(mesh: CSGMesh): Array<[Corner, Corner, Corner]> {
  const at = (v: number): Corner => [
    mesh.positions[v * 3],
    mesh.positions[v * 3 + 1],
    mesh.positions[v * 3 + 2]
  ]
  const out: Array<[Corner, Corner, Corner]> = []
  for (let t = 0; t < mesh.indices.length; t += 3) {
    out.push([at(mesh.indices[t]), at(mesh.indices[t + 1]), at(mesh.indices[t + 2])])
  }
  return out
}

function cross(a: Corner, b: Corner, c: Corner): Corner {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}

/** The solid's volume, from its closed surface. */
function volume(mesh: CSGMesh): number {
  let sum = 0
  for (const [a, b, c] of triangles(mesh)) {
    sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2])) / 6
    sum += (a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  return sum
}

/** How much of the surface faces straight up at height z, in mm². */
function upwardAreaAt(mesh: CSGMesh, z: number): number {
  let area = 0
  for (const [a, b, c] of triangles(mesh)) {
    if (![a, b, c].every((corner) => Math.abs(corner[2] - z) < 1e-4)) continue
    const normal = cross(a, b, c)
    if (normal[2] > 0) area += normal[2] / 2
  }
  return area
}

interface Solid {
  trimByPlane(normal: Corner, offset: number): Solid
  volume(): number
}

/** The volume of the solid above height z, cut there with Manifold. */
function volumeAbove(mesh: CSGMesh, z: number): number {
  const M = manifold as {
    Mesh: new (options: {
      numProp: number
      vertProperties: Float32Array
      triVerts: Uint32Array
    }) => unknown
    Manifold: new (mesh: unknown) => Solid
  }
  // The mesh repeats a corner for each crease; the solid has one vertex per corner.
  const count = Math.max(...mesh.solidVertices) + 1
  const vertProperties = new Float32Array(count * 3)
  mesh.solidVertices.forEach((solid, at) => {
    vertProperties.set(mesh.positions.subarray(at * 3, at * 3 + 3), solid * 3)
  })
  const triVerts = mesh.indices.map((at) => mesh.solidVertices[at])
  const solid = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties, triVerts }))
  return solid.trimByPlane([0, 0, 1], z).volume()
}

/** Edges of the solid not used exactly once in each direction. A closed solid has none. */
function openEdges(mesh: CSGMesh): number {
  const uses = new Map<string, number>()
  const v = mesh.solidVertices
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [v[mesh.indices[t]], v[mesh.indices[t + 1]], v[mesh.indices[t + 2]]]
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a]
    ]) {
      uses.set(`${from}>${to}`, (uses.get(`${from}>${to}`) ?? 0) + 1)
    }
  }
  let open = 0
  for (const [edge, count] of uses) {
    const [from, to] = edge.split('>')
    if (count !== 1 || uses.get(`${to}>${from}`) !== 1) open++
  }
  return open
}

describe('a hollow bin', () => {
  it('keeps a floor of the standard thickness, covering everything inside the wall', () => {
    for (const hasLip of [true, false]) {
      const params = binParams({ hollow: true, hasLip })
      const mesh = buildBinCSG(params, manifold)
      const { inner } = outlines(params)
      // Arcs are cut into straight pieces, so the floor is a little smaller than the curve.
      expect(upwardAreaAt(mesh, FLOOR_Z) / inner, `lip: ${hasLip}`).toBeCloseTo(1, 2)
    }
  })

  it('without a lip, is open at the top inside a wall of the standard thickness', () => {
    const params = binParams({ hollow: true, hasLip: false })
    const mesh = buildBinCSG(params, manifold)
    const { outer, inner } = outlines(params)
    const top = params.heightUnits * params.unitHeight
    expect(upwardAreaAt(mesh, top) / (outer - inner)).toBeCloseTo(1, 2)
    // A solid bin's top is the whole outline.
    const solid = buildBinCSG(binParams({ hasLip: false }), manifold)
    expect(upwardAreaAt(solid, top) / outer).toBeCloseTo(1, 2)
  })

  it('is emptied from the floor up to the stacking lip, and the lip is left on', () => {
    const params = binParams({ hollow: true })
    const hollow = buildBinCSG(params, manifold)
    const solid = buildBinCSG(binParams(), manifold)
    const { inner } = outlines(params)
    const top = params.heightUnits * params.unitHeight
    const removed = volume(solid) - volume(hollow)
    // Everything inside the wall up to where the support under the lip starts, and less than
    // everything inside the wall up to the lip.
    const support = LIP_INSET - WALL_THICKNESS
    expect(removed).toBeGreaterThan(inner * (top - support - FLOOR_Z) * 0.99)
    expect(removed).toBeLessThan(inner * (top - FLOOR_Z))
    // Over the walls only the lip is left, the same as the solid bin's: the cut reaches into
    // the lip's groove, but no further than the lip's inner face.
    expect(volumeAbove(solid, top)).toBeGreaterThan(0)
    expect(volumeAbove(hollow, top) / volumeAbove(solid, top)).toBeCloseTo(1, 3)
  })

  it('keeps the standard floor over screw holes that reach past the base', () => {
    const screwHoles = { enabled: true, diameter: 3, depth: 6 }
    const params = binParams({ hollow: true, screwHoles })
    const mesh = buildBinCSG(params, manifold)
    // The floor is whole, with nothing open in it, 1 mm over the 6 mm holes.
    expect(upwardAreaAt(mesh, 6 + FLOOR_THICKNESS) / outlines(params).inner).toBeCloseTo(1, 2)
    expect(openEdges(mesh)).toBe(0)
  })

  it('is one closed solid, with or without a lip and in the lowest bin', () => {
    for (const overrides of [{}, { hasLip: false }, { heightUnits: 1 }, { widthUnits: 3 }]) {
      const mesh = buildBinCSG(binParams({ hollow: true, ...overrides }), manifold)
      expect(openEdges(mesh), JSON.stringify(overrides)).toBe(0)
      expect(volume(mesh)).toBeGreaterThan(0)
    }
  })

  it('is solid when hollow is off or left out', () => {
    // The 2×1, 3-unit bin with a lip and magnet holes, as built before hollow bins existed.
    const SOLID_VOLUME = 69616.6
    for (const overrides of [{}, { hollow: false }]) {
      const mesh = buildBinCSG(binParams(overrides), manifold)
      expect(volume(mesh), JSON.stringify(overrides)).toBeCloseTo(SOLID_VOLUME, 0)
    }
  })

  it('stays solid when its floor over 6 mm screw holes leaves no room inside', () => {
    // One unit is 7 mm tall: the floor over the holes reaches the top.
    const screwHoles = { enabled: true, diameter: 3, depth: 6 }
    const solid = volume(buildBinCSG(binParams({ heightUnits: 1, screwHoles }), manifold))
    const hollow = buildBinCSG(binParams({ heightUnits: 1, screwHoles, hollow: true }), manifold)
    expect(volume(hollow)).toBeCloseTo(solid, 3)
  })
})
