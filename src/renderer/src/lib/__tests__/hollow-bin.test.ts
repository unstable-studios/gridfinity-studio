// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGBinParams, CSGMesh, DividerSpec } from '../bin-csg-builder'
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
  translate(by: Corner): Solid
  subtract(other: Solid): Solid
  decompose(): Solid[]
  boundingBox(): { min: Corner; max: Corner }
  volume(): number
}

interface Solids {
  Mesh: new (options: {
    numProp: number
    vertProperties: Float32Array
    triVerts: Uint32Array
  }) => unknown
  Manifold: {
    new (mesh: unknown): Solid
    cube(size: Corner, center: boolean): Solid
    cylinder(height: number, low: number, high: number, segments: number): Solid
    hull(parts: Solid[]): Solid
  }
}

/** The bin as a solid again, to cut and compare with Manifold. */
function solidOf(mesh: CSGMesh): Solid {
  const M = manifold as Solids
  // The mesh repeats a corner for each crease; the solid has one vertex per corner.
  const count = Math.max(...mesh.solidVertices) + 1
  const vertProperties = new Float32Array(count * 3)
  mesh.solidVertices.forEach((solid, at) => {
    vertProperties.set(mesh.positions.subarray(at * 3, at * 3 + 3), solid * 3)
  })
  const triVerts = mesh.indices.map((at) => mesh.solidVertices[at])
  return new M.Manifold(new M.Mesh({ numProp: 3, vertProperties, triVerts }))
}

/** The volume of the solid above height z, cut there with Manifold. */
function volumeAbove(mesh: CSGMesh, z: number): number {
  return solidOf(mesh).trimByPlane([0, 0, 1], z).volume()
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

describe('a hollow bin with dividers', () => {
  const thickness = 1.2
  /** The top of a divider of `length`: a rectangle with a half circle on each end. */
  const topArea = (length: number): number => length * thickness + Math.PI * (thickness / 2) ** 2
  /** Along x through the middle, from -half to half. */
  const across = (half: number): CSGBinParams['dividers'] => [
    { ax: -half, ay: 0, bx: half, by: 0, thickness }
  ]

  it('adds a wall from the floor to the top of the walls, with or without a lip', () => {
    for (const hasLip of [true, false]) {
      const params = binParams({ hollow: true, hasLip })
      const top = params.heightUnits * params.unitHeight
      const empty = buildBinCSG(params, manifold)
      const divided = buildBinCSG({ ...params, dividers: across(10) }, manifold)
      const added = volume(divided) - volume(empty)
      expect(added / (topArea(20) * (top - FLOOR_Z)), `lip: ${hasLip}`).toBeCloseTo(1, 2)
      const topAdded = upwardAreaAt(divided, top) - upwardAreaAt(empty, top)
      expect(topAdded / topArea(20), `lip: ${hasLip}`).toBeCloseTo(1, 2)
      expect(openEdges(divided)).toBe(0)
    }
  })

  it('is cut off at the walls, so nothing shows outside the bin', () => {
    const params = binParams({ hollow: true })
    const reach = (mesh: CSGMesh): number =>
      Math.max(
        ...Array.from({ length: mesh.positions.length / 3 }, (_, i) => mesh.positions[i * 3])
      )
    const empty = buildBinCSG(params, manifold)
    const divided = buildBinCSG({ ...params, dividers: across(200) }, manifold)
    expect(reach(divided)).toBeCloseTo(reach(empty), 4)
    // From wall to wall: as long as the inside of the bin.
    const width = params.widthUnits * params.baseUnit - 2 * params.tolerance - 2 * WALL_THICKNESS
    const top = params.heightUnits * params.unitHeight
    const added = volume(divided) - volume(empty)
    expect(added / (width * thickness * (top - FLOOR_Z))).toBeCloseTo(1, 1)
    expect(openEdges(divided)).toBe(0)
  })

  /** The least y of the solid above the floor, near x = 0 and away from the walls. */
  const frontNearMiddle = (mesh: CSGMesh): number => {
    let front = 0
    for (let i = 0; i < mesh.positions.length / 3; i++) {
      const [x, y, z] = [0, 1, 2].map((axis) => mesh.positions[i * 3 + axis])
      if (Math.abs(x) < 10 && y > -15 && z > FLOOR_Z + 0.01) front = Math.min(front, y)
    }
    return front
  }

  it('stops a divider ending on a thinner one at its far face', () => {
    const params = binParams({ hollow: true })
    const thin = 0.95
    for (const thick of [2, 10]) {
      const dividers = [
        { ax: -30, ay: 0, bx: 30, by: 0, thickness: thin },
        // From the back, ending on the thin one's line.
        { ax: 0, ay: 15, bx: 0, by: 0, thickness: thick }
      ]
      const mesh = buildBinCSG({ ...params, dividers }, manifold)
      expect(frontNearMiddle(mesh), `${thick} mm`).toBeGreaterThan(-thin / 2 - 1e-4)
      expect(openEdges(mesh)).toBe(0)
    }
  })

  it('leaves round the end of a divider that meets another one’s end', () => {
    const params = binParams({ hollow: true })
    const dividers = [
      { ax: -10, ay: 0, bx: 0, by: 0, thickness: 0.95 },
      { ax: 0, ay: 10, bx: 0, by: 0, thickness: 2 }
    ]
    const mesh = buildBinCSG({ ...params, dividers }, manifold)
    expect(frontNearMiddle(mesh)).toBeLessThan(-0.99)
  })

  it('reaches the wall with an end left just short of it by a smaller tolerance', () => {
    // Snapped to the walls at a tolerance of 1 mm, then baked at 0.5 mm: 0.5 mm short.
    const params = binParams({ hollow: true })
    const inner = 42 - params.tolerance - WALL_THICKNESS
    const bake = (dividers: CSGBinParams['dividers']): CSGMesh =>
      buildBinCSG({ ...params, dividers }, manifold)
    const short = bake(across(inner - 0.5))
    expect(volume(short)).toBeCloseTo(volume(bake(across(inner))), 2)
    expect(openEdges(short)).toBe(0)
  })

  it('leaves an end alone that is further from the wall, or only runs beside it', () => {
    // No lip: its support reaches in from the walls and would take part of the dividers.
    const params = binParams({ hollow: true, hasLip: false })
    const inner = 42 - params.tolerance - WALL_THICKNESS
    const innerY = 21 - params.tolerance - WALL_THICKNESS
    const height = params.heightUnits * params.unitHeight - FLOOR_Z
    const empty = volume(buildBinCSG(params, manifold))
    const beside = [{ ax: -10, ay: innerY - 0.8, bx: 10, by: innerY - 0.8, thickness }]
    for (const dividers of [across(inner - 1.5)!, beside]) {
      const added = volume(buildBinCSG({ ...params, dividers }, manifold)) - empty
      const [{ ax, bx }] = dividers
      expect(added / (topArea(bx - ax) * height)).toBeCloseTo(1, 2)
    }
  })

  // A 2×2 bin with no lip unless a case says so, and the inside of its right and back walls.
  const square = binParams({ hollow: true, hasLip: false, depthUnits: 2, tolerance: 0.3 })
  const inner = 42 - square.tolerance - WALL_THICKNESS
  const top = square.heightUnits * square.unitHeight
  /** A 20 mm divider ending `short` of the right wall's inside, at `degrees` to that wall. */
  const toRightWall = (short: number, degrees: number, wide = thickness, by = 0): DividerSpec => {
    const [across, along] = [Math.sin, Math.cos].map((f) => 20 * f((degrees * Math.PI) / 180))
    const bx = inner - short
    return { ax: bx - across, ay: by - along, bx, by, thickness: wide }
  }
  /** What a divider adds to the bin past its own line, which is as thick as drawn. */
  const addedPastLine = (divider: DividerSpec): Solid => {
    const { Manifold } = manifold as Solids
    const radius = divider.thickness / 2 + 0.005
    const end = (x: number, y: number): Solid =>
      Manifold.cylinder(40, radius, radius, 64).translate([x, y, 0])
    const line = Manifold.hull([end(divider.ax, divider.ay), end(divider.bx, divider.by)])
    return solidOf(buildBinCSG({ ...square, dividers: [divider] }, manifold))
      .subtract(solidOf(buildBinCSG(square, manifold)))
      .subtract(line)
  }

  // From the smallest angle the properties can set. The ends stop short by a tolerance lowered
  // by 0.5, 0.75 and 0.95 mm since they were snapped.
  it.each([0.1, 1, 5.7, 5.8, 10, 15, 20, 45, 89.9, 90])(
    'joins an end a lower tolerance left short, over its whole thickness, at %s°',
    (degrees) => {
      for (const [short, wide] of [
        [0.5, 0.8],
        [0.75, 1.2],
        [0.95, 1.2],
        [0.95, 10]
      ]) {
        const at = `${short} mm short, ${wide} mm thick`
        const mesh = buildBinCSG(
          { ...square, dividers: [toRightWall(short, degrees, wide)] },
          manifold
        )
        // A slice just inside the wall, above the floor and away from the corners.
        const touching = solidOf(mesh)
          .trimByPlane([1, 0, 0], inner - 0.02)
          .trimByPlane([-1, 0, 0], -(inner - 0.01))
          .trimByPlane([0, 0, 1], FLOOR_Z)
          .trimByPlane([0, 1, 0], -30)
          .trimByPlane([0, -1, 0], -30)
        const width = touching.volume() / (0.01 * (top - FLOOR_Z))
        expect(width / wide, at).toBeGreaterThan(0.99)
        expect(openEdges(mesh), at).toBe(0)
      }
    }
  )

  it.each([0.1, 5.8, 45, 90])(
    'adds only a foot straight to the wall, as thick and as high as the divider, at %s°',
    (degrees) => {
      const { min, max } = addedPastLine(toRightWall(0.95, degrees)).boundingBox()
      expect(min[0]).toBeGreaterThanOrEqual(inner - 0.95 - thickness / 2)
      expect(max[0]).toBeCloseTo(inner, 3)
      expect(min[1]).toBeGreaterThan(-thickness / 2 - 0.001)
      expect(max[1]).toBeLessThan(thickness / 2 + 0.001)
      expect(min[2]).toBeCloseTo(FLOOR_Z, 3)
      expect(max[2]).toBeCloseTo(top, 3)
    }
  )

  it.each<[string, DividerSpec]>([
    ['stops 1.01 mm short at 5.8°', toRightWall(1.01, 5.8)],
    ['stops 1.01 mm short at 90°', toRightWall(1.01, 90)],
    ['stops in the middle of the bin', { ax: -10, ay: 0, bx: 10, by: 0, thickness }],
    ['runs along the wall', toRightWall(0.95, 0)],
    ['runs along the wall at an angle that shows as 0', toRightWall(0.95, 0.04)]
  ])('adds no foot to a divider that %s', (_which, divider) => {
    expect(addedPastLine(divider).volume()).toBeLessThan(0.01)
  })

  const slanted = toRightWall(0.6, 10)
  it.each<[string, DividerSpec[]]>([
    ['in a corner', [toRightWall(0.95, 45, thickness, inner - 0.95)]],
    ['in a corner, nearly along one wall', [toRightWall(0.95, 1, 0.8, inner - 0.3)]],
    ['thick, in a corner', [toRightWall(1, 80, 10, inner - 1)]],
    ['beside another, 0.1 mm apart', [toRightWall(0.75, 90), toRightWall(0.75, 90, 1.2, 1.3)]],
    ['at the end of another', [slanted, { ...slanted, ay: -slanted.ay }]],
    [
      'on a thinner one that nearly touches the wall',
      [
        { ax: inner - 0.8, ay: -20, bx: inner - 0.8, by: 20, thickness: 0.8 },
        { ax: 0, ay: 0, bx: inner - 0.8, by: 0, thickness: 3 }
      ]
    ],
    ['with another just past it', [slanted, { ax: 0, ay: 1.35, bx: 35, by: 1.35, thickness }]]
  ])('leaves one solid and no slivers with an end %s', (_where, dividers) => {
    const { Manifold } = manifold as Solids
    for (const hasLip of [false, true]) {
      const mesh = buildBinCSG({ ...square, hasLip, dividers }, manifold)
      const solid = solidOf(mesh)
      expect(openEdges(mesh), `lip: ${hasLip}`).toBe(0)
      expect(solid.decompose(), `lip: ${hasLip}`).toHaveLength(1)
      // The room left in a slice at mid-height, and in one where the lip's support reaches in.
      for (const z of [10, top - 0.5]) {
        const slice = Manifold.cube([100, 100, 0.4], true).translate([0, 0, z])
        for (const room of slice.subtract(solid).decompose()) {
          expect(room.volume() / 0.4, `lip: ${hasLip}, at ${z} mm`).toBeGreaterThan(1)
        }
      }
    }
  })

  it('adds nothing to a solid bin', () => {
    const params = binParams()
    const plain = buildBinCSG(params, manifold)
    const given = buildBinCSG({ ...params, dividers: across(10) }, manifold)
    expect(volume(given)).toBeCloseTo(volume(plain), 6)
  })
})
