// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { BASEPLATE_FEATURES, baseplateCuts } from '../../../../shared/baseplate-features'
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
    ['with bin screw holes', [BIN_SCREWS], cells * 4],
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
        expect(solid.decompose()).toHaveLength(1)
        // On an inch grid the drawer's holes are left out next to magnets, on 6 mm all of them.
        if (baseUnit > 40) expect(solid.genus()).toBe(holesThrough)
        if (baseUnit < 10) expect(solid.genus()).toBe(cells)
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

  it('for magnets are 8 mm in from the edges, open to the bin, with 1 mm under them', () => {
    const mesh = build({ ...cell, features: [MAGNETS] })
    for (const [x, y] of [
      [13, 13],
      [-13, 13],
      [-13, -13],
      [13, -13]
    ]) {
      // prettier-ignore
      expectAt(crossings(mesh, 2, [x + OFF, y + 2 * OFF, 0]), [0, 1])
    }
    expectAt(crossings(mesh, 2, [OFF, 2 * OFF, 0]), [0, 3.4])
    const [, from, to] = crossings(mesh, 0, [0, 13 + 1e-3, 2.2])
    expect(from + 13).toBeCloseTo(-3.25, 2)
    expect(to + 13).toBeCloseTo(3.25, 2)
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

  /**
   * An M3 cap head screw pushed up into the hole at 13, 13 from below: its head, 5.5 mm wide and
   * 3 mm high (ISO 4762), starts at `z`.
   */
  const screwAt = (z: number): Solid => {
    const ring = (radius: number, height: number): Vec3[] =>
      Array.from({ length: 64 }, (_, i): Vec3 => {
        const angle = (i / 64) * 2 * Math.PI
        return [13 + radius * Math.cos(angle), 13 + radius * Math.sin(angle), height]
      })
    const head = manifold.Manifold.hull([...ring(2.75, z), ...ring(2.75, z + 3)])
    return head.add(manifold.Manifold.hull([...ring(1.5, z + 2.9), ...ring(1.5, z + 15)]))
  }

  it.each<[string, BaseplateFeature[], number]>([
    ['alone', [BIN_SCREWS], 4.8],
    ['under magnet holes', [MAGNETS, BIN_SCREWS], 7.2]
  ])(
    'for a bin’s screws %s take the whole head, so the plate lies flat',
    (_what, features, base) => {
      const mesh = build({ ...cell, features })
      const solid = solidOf(mesh)
      expect(crossings(mesh, 2, [13 + OFF, 13 + 2 * OFF, 0])).toEqual([])
      // Beside the screw, the steps of the ceiling, and 1 mm between the last and what is above.
      expectAt(crossings(mesh, 2, [13 + OFF, 13 + 2.5, 0]), [3.4, 4.8])
      expectAt(crossings(mesh, 2, [13 + 2.5, 13 + OFF, 0]), [3.6, 4.8])
      expectAt(crossings(mesh, 2, [13 + 1.5, 13 + 1.6, 0]), [3.8, 4.8])
      expectAt(crossings(mesh, 2, [OFF, 2 * OFF, 0]), [0, base])

      expect(screwAt(0).intersect(solid).volume(), 'flush with the bottom').toBe(0)
      expect(screwAt(0.35).intersect(solid).volume(), 'and a little deeper').toBe(0)
      expect(screwAt(0.5).intersect(solid).volume(), 'where the head stops').toBeGreaterThan(0.5)
    }
  )

  it.each<[number, number, number, number]>([
    [3.4, 5.5, 3, 3.4],
    [4.5, 7, 4, 4.6],
    [5.5, 8.5, 5, 5.6]
  ])(
    'of %f mm for a bin’s screws take a head of %f × %f mm, under a ceiling that prints in steps',
    (diameter, width, height, ceiling) => {
      const [hole, recess] = [diameter / 2, diameter * 0.9]
      for (const features of [[], [MAGNETS]]) {
        const mesh = build({
          ...cell,
          features: [...features, { type: 'binScrewHoles', diameter }]
        })
        /** How far a cut goes to either side of the hole at 13, 13, `aside` of its middle. */
        const reach = (axis: 0 | 1, aside: number, z: number): number[] => {
          const through: Vec3 = axis === 0 ? [0, 13 + aside, z] : [13 + aside, 0, z]
          return crossings(mesh, axis, through)
            .map((at) => at - 13)
            .filter((at) => Math.abs(at) < 7)
        }
        const expectReach = (found: number[], expected: number): void => {
          expect(found).toHaveLength(2)
          found.forEach((at) => expect(Math.abs(Math.abs(at) - expected)).toBeLessThan(0.02))
        }
        const chord = (radius: number, aside: number): number => Math.sqrt(radius ** 2 - aside ** 2)

        // The recess, with room for the head and a whole number of 0.2 mm layers.
        expect(crossings(mesh, 2, [13 + OFF, 13 + width / 2, 0])[0]).toBeCloseTo(ceiling, 3)
        expect(ceiling).toBeGreaterThan(height)
        expect(ceiling / 0.2).toBeCloseTo(Math.round(ceiling / 0.2), 6)
        for (const axis of [0, 1] as const) {
          expectReach(reach(axis, OFF, ceiling - 0.1), chord(recess, OFF))
        }
        // The first layer of its ceiling: a slot as wide as the hole, from wall to wall.
        expectReach(reach(0, OFF, ceiling + 0.1), chord(recess, OFF))
        expectReach(reach(0, hole * 0.9, ceiling + 0.1), chord(recess, hole * 0.9))
        expectReach(reach(1, OFF, ceiling + 0.1), hole)
        expectReach(reach(1, hole * 1.3, ceiling + 0.1), hole)
        // The second: a square.
        for (const axis of [0, 1] as const) {
          expectReach(reach(axis, OFF, ceiling + 0.3), hole)
          expectReach(reach(axis, hole * 0.9, ceiling + 0.3), hole)
          expect(reach(axis, hole * 1.1, ceiling + 0.3)).toEqual([])
          // Over that: the round hole.
          expectReach(reach(axis, hole * 0.7, ceiling + 0.5), chord(hole, hole * 0.7))
        }
        expect(baseplateCuts([{ type: 'binScrewHoles', diameter }], 42).base).toBeCloseTo(ceiling + 1.4, 6) // prettier-ignore
      }
    }
  )

  describe('that don’t fit', () => {
    const magnets = (sizes: object): BaseplateFeature => ({ ...MAGNETS, ...sizes }) as never
    const drawer = (sizes: object): BaseplateFeature => ({ ...DRAWER, ...sizes }) as never
    const binScrews = (sizes: object): BaseplateFeature => ({ ...BIN_SCREWS, ...sizes }) as never
    const defaults = BASEPLATE_FEATURES.map((module) => module.defaults(DEFAULT_GRIDFINITY_CONFIG))

    it.each<[string, number, BaseplateFeature[], string | null]>([
      ['none of the ones they start with', 42, defaults, null],
      ['into the walls', 42, [magnets({ diameter: 10.4 })], 'Magnet holes. Left out: too large for a cell.'], // prettier-ignore
      ['a recess into the walls', 42, [binScrews({ diameter: 5.8 })], 'Bin screw holes. Left out: too large for a cell.'], // prettier-ignore
      ['into each other', 26, [magnets({ diameter: 9.7 })], 'Magnet holes. Left out: too large for a cell.'], // prettier-ignore
      ['a countersink into magnets', 25.4, defaults, 'Mounting screw holes. Left out: too close to the magnet holes.'], // prettier-ignore
      ['a screw hole a magnet falls through', 42, [magnets({ diameter: 3 }), BIN_SCREWS], 'Bin screw holes. Left out: too close to the magnet holes.'] // prettier-ignore
    ])('are left out: %s', (_what, baseUnit, features, warning) => {
      const params = plate({ baseUnit, features })
      expect(baseplateWarnings(params)).toEqual(
        warning ? [`Baseplate 1: ${warning} Make them smaller.`] : []
      )
      const { leftOut } = baseplateCuts(features, baseUnit)
      const without = features.filter(({ type }) => !leftOut.some((one) => one.type === type))
      // Exactly the plate that never had them, down to its thickness.
      expect(build(params)).toEqual(build({ ...params, features: without }))
    })

    it('never cost much more than a plate with every hole, whatever a file has', () => {
      const all = (size: number): BaseplateFeature[] => [
        magnets({ diameter: size, depth: size }),
        drawer({ diameter: size, headDiameter: size, cells: 'all' }),
        binScrews({ diameter: size })
      ]
      const triangles = (features: BaseplateFeature[], baseUnit = 42): number =>
        build(plate({ baseUnit, features })).indices.length / 3
      const normal = triangles(defaults)
      for (const size of [10, 50, 1000]) {
        expect(triangles(all(size)), `${size} mm`).toBeLessThan(normal)
        expect(triangles(all(size), 3000), `${size} mm on 3 m`).toBeLessThan(normal)
      }
    })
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
