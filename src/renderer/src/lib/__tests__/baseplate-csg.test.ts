// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { BASEPLATE_FEATURES } from '../../../../shared/baseplate-features'
import { NO_PADDING } from '../../../../shared/baseplates'
import type { BaseplateFeature } from '../../../../shared/baseplates'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { CSGBaseplateParams } from '../../../../shared/types/worker'
import { buildBaseplateCSG } from '../baseplate-csg-builder'
import { baseplateWarnings } from '../baseplate-params'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGMesh } from '../bin-csg-builder'

/**
 * Baseplates as they are built, measured on their meshes. The numbers expected here are those
 * of the Gridfinity Design Reference on https://gridfinity.xyz/specification/, written out
 * again, so a slip in `gridfinity-dimensions.ts` shows.
 */

type Vec3 = [number, number, number]

/** What this file uses of a Manifold solid. */
interface Solid {
  translate(by: Vec3): Solid
  intersect(other: Solid): Solid
  add(other: Solid): Solid
  volume(): number
  genus(): number
  decompose(): Solid[]
  minGap(other: Solid, within: number): number
  status(): string
}

interface Manifold3D {
  Manifold: { new (mesh: unknown): Solid; hull(points: Vec3[]): Solid }
  Mesh: new (mesh: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }) => unknown // prettier-ignore
}

let manifold: Manifold3D

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module as unknown as Manifold3D
})

const MAGNETS: BaseplateFeature = { type: 'magnetHoles', diameter: 6.5, depth: 2.4 }
const DRAWER: BaseplateFeature = { type: 'drawerScrewHoles', diameter: 3.4, headDiameter: 8, cells: 'alternate' } // prettier-ignore
const BIN_SCREWS: BaseplateFeature = { type: 'binScrewHoles', diameter: 3.4 }

function plate(overrides: Partial<CSGBaseplateParams> = {}): CSGBaseplateParams {
  return {
    name: 'Baseplate 1',
    widthUnits: 2,
    depthUnits: 2,
    baseUnit: 42,
    padding: NO_PADDING,
    features: [],
    ...overrides
  }
}

const build = (params: CSGBaseplateParams): CSGMesh => buildBaseplateCSG(params, manifold)

/**
 * The solid a slicer reads from an exported mesh: corners joined by the vertex of the solid
 * they came from. Manifold refuses one that isn't closed.
 */
function solidOf({ positions, indices, solidVertices }: CSGMesh): Solid {
  const vertices = new Float32Array((Math.max(-1, ...uniques(solidVertices)) + 1) * 3)
  solidVertices.forEach((vertex, i) =>
    vertices.set(positions.subarray(i * 3, i * 3 + 3), vertex * 3)
  )
  const triVerts = indices.map((corner) => solidVertices[corner])
  const mesh = new manifold.Mesh({ numProp: 3, vertProperties: vertices, triVerts })
  const solid = new manifold.Manifold(mesh)
  expect(solid.status()).toBe('NoError')
  return solid
}

const uniques = (values: Uint32Array): number[] => [values.reduce((a, b) => Math.max(a, b), 0)]

/** Edges that are not used exactly once in each direction. A closed solid has none. */
function openEdges({ indices, solidVertices }: CSGMesh): number {
  const uses = new Map<string, number>()
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => solidVertices[indices[t + i]])
    for (const edge of [`${a}>${b}`, `${b}>${c}`, `${c}>${a}`]) {
      uses.set(edge, (uses.get(edge) ?? 0) + 1)
    }
  }
  return [...uses].filter(([edge, count]) => {
    const [from, to] = edge.split('>')
    return count !== 1 || uses.get(`${to}>${from}`) !== 1
  }).length
}

/** Where a line parallel to an axis goes in and out of the mesh, in order. */
function crossings({ positions, indices }: CSGMesh, axis: 0 | 1 | 2, through: Vec3): number[] {
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
  const at: number[] = []
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) =>
      positions.subarray(indices[t + i] * 3, indices[t + i] * 3 + 3)
    )
    const area = (b[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (b[v] - a[v])
    if (area === 0) continue
    const wb = ((through[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (through[v] - a[v])) / area
    const wc = ((b[u] - a[u]) * (through[v] - a[v]) - (through[u] - a[u]) * (b[v] - a[v])) / area
    if (wb < 0 || wc < 0 || wb + wc > 1) continue
    at.push(a[axis] + wb * (b[axis] - a[axis]) + wc * (c[axis] - a[axis]))
  }
  return at.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1] > 1e-4)
}

/** Off the middles and the diagonals, so a line meets no edge of a mesh. */
const OFF = 0.137

const expectAt = (found: number[], expected: number[]): void => {
  expect(found, `${found} is ${expected}`).toHaveLength(expected.length)
  found.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 3))
}

describe('a plain baseplate', () => {
  it('has the socket of the specification: 0.7 at 45°, 1.8 straight, 2.15 at 45°, 4.65 high', () => {
    const mesh = build(plate({ widthUnits: 1, depthUnits: 1 }))
    /** How far the opening is from the outside, at height z. */
    const inset = (z: number): number => {
      const [outside, inside] = crossings(mesh, 0, [0, OFF, z])
      expect(outside).toBeCloseTo(-21, 4)
      return inside - outside
    }
    expect(inset(0.001)).toBeCloseTo(2.849, 3)
    expect(inset(0.35)).toBeCloseTo(2.5, 3)
    expect(inset(0.75)).toBeCloseTo(2.15, 3)
    expect(inset(2.45)).toBeCloseTo(2.15, 3)
    expect(inset(3.5)).toBeCloseTo(1.15, 3)
    expect(inset(4.6)).toBeCloseTo(0.05, 3)
    const heights = mesh.positions.filter((_, i) => i % 3 === 2)
    expect([Math.min(...heights), Math.max(...heights)]).toEqual([0, Math.fround(4.65)])
    // An outer corner of radius 4: the diagonal ends that much closer to the middle.
    const corner = mesh.positions.reduce(
      (most, x, i, all) => (i % 3 === 0 ? Math.max(most, x + all[i + 1]) : most),
      0
    )
    expect(corner).toBeCloseTo(42 - 8 + 4 * Math.SQRT2, 2)
  })

  it('is open all the way through, and its walls stand on the ground', () => {
    const mesh = build(plate())
    expect(crossings(mesh, 2, [21 + OFF, 21 + 2 * OFF, 0])).toEqual([])
    // The wall between two cells comes to a point at the top.
    expectAt(crossings(mesh, 0, [0, 21 + OFF, 4.15]), [-42, -41.5, -0.5, 0.5, 41.5, 42])
  })
})

describe.each<[number, number, number]>([
  [1, 1, 42],
  [3, 2, 42],
  [1, 7, 42],
  [3, 5, 25.4],
  [2, 3, 41.7],
  [3, 3, 6],
  [9, 8, 42]
])('a baseplate of %i × %i cells of %f mm', (widthUnits, depthUnits, baseUnit) => {
  const cells = widthUnits * depthUnits
  const padding = { left: 2.5, right: 0, front: 0.3, back: 15.5 }
  it.each<[string, BaseplateFeature[], number | null]>([
    ['plain', [], cells],
    ['with magnet holes', [MAGNETS], 0],
    ['with every feature', [MAGNETS, DRAWER, BIN_SCREWS], cells * 4 + Math.ceil(cells / 2)]
  ])(
    'is one closed solid %s',
    (_what, features, holesThrough) => {
      for (const sides of [NO_PADDING, padding]) {
        const mesh = build(plate({ widthUnits, depthUnits, baseUnit, features, padding: sides }))
        expect(openEdges(mesh)).toBe(0)
        expect(mesh.positions.every(Number.isFinite)).toBe(true)
        const solid = solidOf(mesh)
        expect(solid.volume()).toBeGreaterThan(0)
        // On a unit this small the holes take up whole cells, which the plate has a warning for.
        if (baseUnit < 10) continue
        expect(solid.decompose()).toHaveLength(1)
        expect(solid.genus()).toBe(holesThrough)
      }
    },
    30_000
  )
})

describe('padding', () => {
  it('is solid outside the cells, and the mesh is centered with it', () => {
    const mesh = build(plate({ padding: { left: 10, right: 2, front: 0, back: 4 } }))
    // 96 mm wide, with the cells 4 mm right of the middle.
    expectAt(crossings(mesh, 0, [0, 20, 1]), [-48, -35.85, 1.85, 6.15, 43.85, 48])
    expectAt(crossings(mesh, 1, [20, 0, 1]).slice(0, 1), [-44])
    expectAt(crossings(mesh, 1, [20, 0, 1]).slice(-1), [44])
    expectAt(crossings(mesh, 2, [-44, OFF, 0]), [0, 4.65])
  })
})

describe('the holes', () => {
  const cell = plate({ widthUnits: 1, depthUnits: 1 })

  it('for magnets are 8 mm in from the edges, open below, with 1 mm over them', () => {
    const mesh = build({ ...cell, features: [MAGNETS] })
    for (const [x, y] of [
      [13, 13],
      [-13, 13],
      [-13, -13],
      [13, -13]
    ]) {
      // prettier-ignore
      expectAt(crossings(mesh, 2, [x + OFF, y + 2 * OFF, 0]), [2.4, 3.4])
    }
    expectAt(crossings(mesh, 2, [OFF, 2 * OFF, 0]), [0, 3.4])
    const across = crossings(mesh, 0, [0, 13 + 1e-3, 1.2])
    expect(across.slice(1, 3).map((x) => x + 13)).toEqual([expect.closeTo(-3.25, 2), expect.closeTo(3.25, 2)]) // prettier-ignore
  })

  it('for a drawer are countersunk from above, in every cell or every other one', () => {
    const wide = plate({ widthUnits: 3, depthUnits: 2, features: [DRAWER] })
    const mesh = build(wide)
    const middle = (column: number, row: number): number[] =>
      crossings(mesh, 2, [(column - 1) * 42 + OFF, (row - 0.5) * 42 + OFF, 0])
    expect([0, 1, 2].map((column) => [0, 1].map((row) => middle(column, row).length))).toEqual([
      [0, 2],
      [2, 0],
      [0, 2]
    ])
    // 90°, from 8 mm across at the top to 3.4: 2.3 mm deep, over 1 mm of straight hole.
    const all = build({ ...cell, features: [{ ...DRAWER, cells: 'all' } as BaseplateFeature] })
    const from = (r: number): number[] => crossings(all, 2, [r, 1e-3, 0])
    expectAt(from(1.6), [])
    expectAt(from(3), [0, 2.3])
    expectAt(from(5), [0, 3.3])
  })

  it('for a bin’s screws go through the floor over the magnets', () => {
    const mesh = build({ ...cell, features: [MAGNETS, BIN_SCREWS] })
    expect(crossings(mesh, 2, [13 + OFF, 13 + 2 * OFF, 0])).toEqual([])
    expectAt(crossings(mesh, 2, [13 + 2.5, 13 + OFF, 0]), [2.4, 3.4])
    const alone = build({ ...cell, features: [BIN_SCREWS] })
    expectAt(crossings(alone, 2, [OFF, 2 * OFF, 0]), [0, 1])
  })

  it('that don’t fit in a cell are named, and the plate is still a solid', () => {
    const defaults = BASEPLATE_FEATURES.map((module) => module.defaults(DEFAULT_GRIDFINITY_CONFIG))
    for (const baseUnit of [42, 25.4]) {
      expect(baseplateWarnings(plate({ baseUnit, features: defaults }))).toEqual([])
    }
    const large = plate({ features: [{ ...MAGNETS, diameter: 11 } as BaseplateFeature] })
    expect(baseplateWarnings(large)).toEqual([
      'Baseplate 1: Magnet holes don’t fit in a cell. Make them smaller.'
    ])
    expect(baseplateWarnings(plate({ baseUnit: 18, features: [MAGNETS] }))).toHaveLength(1)
    // Tangent, or nearly: a wall no printer can make.
    const magnets = (diameter: number): string[] =>
      baseplateWarnings(plate({ baseUnit: 26, features: [{ ...MAGNETS, diameter } as BaseplateFeature] })) // prettier-ignore
    expect([magnets(4.2), magnets(9.7).length]).toEqual([[], 1])
    // A countersink this wide passes over shallow magnets, and runs into deep ones.
    const wide = (depth: number): string[] => {
      const features = [
        { ...MAGNETS, depth },
        { ...DRAWER, headDiameter: 34.5 }
      ] as BaseplateFeature[]
      return baseplateWarnings(plate({ features }))
    }
    expect(wide(2.4)).toEqual([])
    expect(wide(20)).toEqual([
      'Baseplate 1: Magnet holes and drawer screw holes are too close together. Make them smaller.'
    ])
    for (const features of [
      large.features,
      [{ ...DRAWER, diameter: 30, headDiameter: 60 }],
      [{ ...DRAWER, diameter: 8, headDiameter: 4 }]
    ]) {
      const mesh = build(plate({ features: features as BaseplateFeature[] }))
      expect(openEdges(mesh)).toBe(0)
      expect(solidOf(mesh).volume()).toBeGreaterThan(0)
    }
  })
})

it('a cell too small for a socket is refused', () => {
  expect(() => build(plate({ baseUnit: 5.7 }))).toThrow('no room')
})

// ─── Bins in the sockets ────────────────────────────────────────────

/** A rounded rectangle at height z, around the middle of a cell. */
function outline(half: number, radius: number, cx: number, cy: number, z: number): Vec3[] {
  return Array.from({ length: 64 }, (_, i): Vec3 => {
    const angle = ((i + 0.5) / 64) * 2 * Math.PI
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const flat = half - radius
    return [cx + Math.sign(cos) * flat + radius * cos, cy + Math.sign(sin) * flat + radius * sin, z]
  })
}

/**
 * The feet of a bin as the specification draws them, not as this app builds them: 0.5 mm less
 * than the cells, a 7.5 mm corner, and steps of 0.8 at 45°, 1.8 straight and 2.15 at 45°.
 */
function standardFeet(columns: number, rows: number, unit: number): Solid {
  const steps = [[2.95, 0], [2.15, 0.8], [2.15, 2.6], [0, 4.75]] // prettier-ignore
  const parts: Solid[] = []
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const [cx, cy] = [(column + 0.5 - columns / 2) * unit, (row + 0.5 - rows / 2) * unit]
      const ring = ([inset, z]: number[]): Vec3[] =>
        outline((unit - 0.5) / 2 - inset, 3.75 - inset, cx, cy, z)
      steps.slice(1).forEach((step, i) => {
        parts.push(manifold.Manifold.hull([...ring(steps[i]), ...ring(step)]))
      })
    }
  }
  return parts.reduce((all, part) => all.add(part))
}

function appBin(
  widthUnits: number,
  depthUnits: number,
  baseUnit: number,
  tolerance: number
): Solid {
  // prettier-ignore
  return solidOf(
    buildBinCSG(
      {
        widthUnits,
        depthUnits,
        heightUnits: 2,
        baseUnit,
        unitHeight: 7,
        tolerance,
        hasLip: true,
        magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
        screwHoles: { enabled: false, diameter: 3, depth: 6 },
        pockets: []
      },
      manifold
    )
  )
}

describe.each([42, 25.4, 50])('on cells of %f mm', (unit) => {
  const bins: Array<[string, number, () => Solid]> = [
    ['a bin of the specification', 0.25, () => standardFeet(2, 1, unit)],
    ['a bin of this app', 0.5, () => appBin(2, 1, unit, 0.5)],
    ['a bin of this app with a tight tolerance', 0.3, () => appBin(2, 1, unit, 0.3)]
  ]
  it.each(bins)('%s drops in, with its gap at every side', (_what, gap, bin) => {
    const size = { widthUnits: 4, depthUnits: 3, baseUnit: unit }
    // On the second and third cells of the front row.
    const placed = bin().translate([0, -unit, 0])

    const open = solidOf(build(plate(size)))
    expect(placed.intersect(open).volume()).toBe(0)
    // The specification's 0.25 mm offset, square to every face. The segments of a round corner
    // take up to 0.005 mm of it on each side.
    expect(placed.minGap(open, 2)).toBeGreaterThan(0.24)

    // With solid under the sockets it stands on that, and nothing is in its way going in.
    const floor = solidOf(build(plate({ ...size, features: [MAGNETS] })))
    for (const above of [0, 0.05, 0.4, 1, 2.2, 3.3, 5]) {
      const at = placed.translate([0, 0, Math.fround(3.4) + above])
      expect(at.intersect(floor).volume(), `${above} mm above`).toBeLessThan(1e-6)
    }
    expect(placed.translate([0, 0, 3.3]).intersect(floor).volume()).toBeGreaterThan(1)
    // Pushed sideways it can go as far as its gap, and no further.
    const pushed = (by: number): number =>
      placed.translate([by, 0, 3.4001]).intersect(floor).volume()
    expect(pushed(gap - 0.01)).toBeLessThan(1e-6)
    expect(pushed(gap + 0.02)).toBeGreaterThan(0)
  })
})
