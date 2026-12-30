// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGBinParams, CSGMesh, PocketSpec } from '../bin-csg-builder'
import { floorFix, floorIssue } from '../pocket-floor'
import { farthestOutOfPlace } from './pocket-places'
import { MIN_STAMPED_COPIES, planStamps, stampCells, stampFrom } from '../stamped-pockets'

/** Many copies of a pocket must cut the same solid as cutting each one on its own. */

let manifold: { Manifold: { difference: (...args: unknown[]) => unknown } }

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module as unknown as typeof manifold
})

const TOP = 21

function binParams(overrides: Partial<CSGBinParams> = {}): CSGBinParams {
  return {
    widthUnits: 2,
    depthUnits: 2,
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

const circle = (radius: number, points = 64): number[] =>
  Array.from({ length: points }, (_, i) => (i / points) * Math.PI * 2).flatMap((angle) => [
    radius * Math.cos(angle),
    radius * Math.sin(angle)
  ])

function pocketAt(posX: number, posY: number, more: Partial<PocketSpec> = {}): PocketSpec {
  return {
    vertices: new Float32Array(circle(2)),
    depth: 8,
    clearance: 0.25,
    zTop: TOP,
    ...more,
    posX,
    posY
  }
}

/** `columns` × `columns` copies, `spacing` mm apart, around the middle of the bin. */
function grid(columns: number, spacing: number, more: Partial<PocketSpec> = {}): PocketSpec[] {
  const at = (i: number): number => (i - (columns - 1) / 2) * spacing
  return Array.from({ length: columns * columns }, (_, i) =>
    pocketAt(at(i % columns), at(Math.floor(i / columns)), more)
  )
}

function measure({ positions: p, indices, solidVertices }: CSGMesh): {
  volume: number
  box: number[]
  flat: number
  openEdges: number
} {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  p.forEach((value, i) => {
    box[i % 3] = Math.min(box[i % 3], value)
    box[(i % 3) + 3] = Math.max(box[(i % 3) + 3], value)
  })
  let volume = 0
  let flat = 0
  const uses = new Map<string, number>()
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    const u = [0, 1, 2].map((axis) => p[b + axis] - p[a + axis])
    const v = [0, 1, 2].map((axis) => p[c + axis] - p[a + axis])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    volume += (p[a] * n[0] + p[a + 1] * n[1] + p[a + 2] * n[2]) / 6
    if (Math.hypot(...n) / 2 < 1e-7) flat++
    for (let e = 0; e < 3; e++) {
      const edge = `${solidVertices[indices[t + e]]}>${solidVertices[indices[t + ((e + 1) % 3)]]}`
      uses.set(edge, (uses.get(edge) ?? 0) + 1)
    }
  }
  let openEdges = 0
  for (const [edge, count] of uses) {
    if (count !== 1 || uses.get(edge.split('>').reverse().join('>')) !== 1) openEdges++
  }
  return { volume, box, flat, openEdges }
}

/** The volume a bin loses to one pocket cut on its own. */
function cutByOne(params: CSGBinParams, pocket: PocketSpec): number {
  const whole = measure(buildBinCSG({ ...params, pockets: [] }, manifold))
  const cut = measure(buildBinCSG({ ...params, pockets: [pocket] }, manifold))
  return whole.volume - cut.volume
}

/** Check every point of every pocket cut with a stamp against that pocket cut on its own. */
function expectInPlace(params: CSGBinParams, mesh: CSGMesh): void {
  const plans = planStamps(params)
  expect(plans.length).toBeGreaterThan(0)
  for (const { copies } of plans) {
    const pockets = copies.map((index) => params.pockets[index])
    const alone = buildBinCSG({ ...params, pockets: [pockets[0]] }, manifold)
    expect(farthestOutOfPlace(mesh, alone, pockets)).toBeLessThan(1e-3)
  }
}

const stampedCopies = (params: CSGBinParams): number[] =>
  planStamps(params)
    .flatMap((plan) => plan.copies)
    .sort((a, b) => a - b)

describe('cutting many copies of a pocket', () => {
  const lShape = [-2, -2, 2, -2, 2, -1, -1, -1, -1, 2, -2, 2]
  it.each<[string, Partial<PocketSpec>, Partial<CSGBinParams>]>([
    ['circles', {}, {}],
    ['circles with no lip and no clearance', { clearance: 0 }, { hasLip: false }],
    ['rectangles', { vertices: new Float32Array([-2, -1, 2, -1, 2, 1, -2, 1]) }, {}],
    ['an L shape', { vertices: new Float32Array(lShape) }, {}],
    ['a slanted strip', { vertices: new Float32Array([-2, -2, -1.8, -2, 2, 2, 1.8, 2]) }, {}],
    ['a clockwise outline', { vertices: new Float32Array([-2, -2, -2, 2, 2, 2, 2, -2]) }, {}],
    [
      'an outline that crosses itself',
      { vertices: new Float32Array([-2, -2, 2, 2, 2, -2, -2, 2]) },
      {}
    ],
    [
      'rings, whose middles are left standing',
      {
        vertices: new Float32Array([...circle(2), ...circle(1)]),
        starts: [64],
        fillRule: 'evenodd'
      },
      {}
    ],
    ['pockets as deep as they go', { depth: 15.1 }, {}]
  ])('makes the solid that cutting each one makes: %s', (_name, more, bin) => {
    const pockets = grid(6, 6, more)
    const params = binParams({ ...bin, pockets })
    expect(stampedCopies(params)).toHaveLength(36)

    const baked = buildBinCSG(params, manifold)
    const whole = measure(buildBinCSG({ ...params, pockets: [] }, manifold))
    const { volume, box, flat, openEdges } = measure(baked)
    expect(whole.volume - volume).toBeCloseTo(36 * cutByOne(params, pockets[0]), 1)
    expect(box).toEqual(whole.box)
    expectInPlace(params, baked)
    expect({ flat, openEdges }).toEqual({ flat: 0, openEdges: 0 })
    expect(baked.skippedPockets).toEqual([])
  })

  it('cuts two kinds of pocket and a single one in the same bin', () => {
    const left = grid(6, 6).map((pocket) => ({ ...pocket, posX: pocket.posX - 20 }))
    const square = new Float32Array([-1.5, -1.5, 1.5, -1.5, 1.5, 1.5, -1.5, 1.5])
    const right = grid(6, 5, { vertices: square, depth: 4 }).map((pocket) => ({
      ...pocket,
      posX: pocket.posX + 20
    }))
    const single = pocketAt(20, 30, { depth: 5 })
    const params = binParams({ pockets: [...left, single, ...right] })
    expect(planStamps(params).map((plan) => plan.copies.length)).toEqual([36, 36])

    const whole = measure(buildBinCSG({ ...params, pockets: [] }, manifold))
    const baked = buildBinCSG(params, manifold)
    const { volume, flat, openEdges } = measure(baked)
    expectInPlace(params, baked)
    const expected =
      36 * cutByOne(params, left[0]) + 36 * cutByOne(params, right[0]) + cutByOne(params, single)
    expect(whole.volume - volume).toBeCloseTo(expected, 1)
    expect({ flat, openEdges }).toEqual({ flat: 0, openEdges: 0 })
  })

  it('takes a pocket and its copies in a pattern for one kind, whatever they are called', () => {
    const pockets = grid(6, 6).map((pocket, i) =>
      i === 0
        ? { ...pocket, id: 's', name: 'Slot' }
        : { ...pocket, id: `s@${i}`, name: 'Slot copy', copyOf: 's' }
    )
    expect(planStamps(binParams({ pockets })).map((plan) => plan.copies.length)).toEqual([36])
  })

  // `floorIssue` says so: the bin is raised to 7 mm, and the pocket is cut from the height set.
  it.each<[number, Partial<PocketSpec>, boolean]>([
    [6.5, {}, true],
    [6.5, { edge: { style: 'chamfer', size: 0.5 } }, false],
    // The cut ends on the bin's top.
    [6, { edge: { style: 'chamfer', size: 0.5 } }, false],
    [5.5, { edge: { style: 'chamfer', size: 0.5 } }, true],
    [7, {}, false]
  ])('%s mm high with no lip, %o: closed on top is %s', (unitHeight, more, closed) => {
    const pocket = pocketAt(0, 0, { depth: 3, zTop: unitHeight, ...more })
    const none = { enabled: false, diameter: 0, depth: 0 }
    const params = binParams({ heightUnits: 1, unitHeight, hasLip: false, magnetHoles: none })
    const { positions } = buildBinCSG({ ...params, pockets: [pocket] }, manifold)
    // The pocket's rim is on the bin's top, at 7 mm, only when it opens there.
    let rim = false
    for (let i = 0; i < positions.length; i += 3) {
      const near = Math.hypot(positions[i], positions[i + 1]) < 5
      if (near && positions[i + 2] > 7 - 1e-3) rim = true
    }
    expect(rim).toBe(!closed)
    const bin = { heightUnits: 1, unitHeight, hasLip: false }
    const issue = floorIssue(bin, 9, undefined, 'edge' in more)
    expect(issue).toBe(closed ? 'closed-top' : 'no-floor')
  })

  it.each([
    [6, 0.1, false],
    [6.2, 0.3, true],
    [6.5, 0.5, true]
  ])(
    '%s mm high with no lip, an edge at the depth %s mm: opens is %s',
    (unitHeight, depth, opens) => {
      const none = { enabled: false, diameter: 0, depth: 0 }
      const bin = { heightUnits: 1, unitHeight, hasLip: false, magnetHoles: none }
      const pocket = pocketAt(0, 0, {
        depth,
        zTop: unitHeight,
        edge: { style: 'chamfer', size: 1 }
      })
      const { positions } = buildBinCSG(binParams({ ...bin, pockets: [pocket] }), manifold)
      const inside = new Set<number>()
      for (let i = 0; i < positions.length; i += 3) {
        if (Math.hypot(positions[i], positions[i + 1]) < 5) inside.add(+positions[i + 2].toFixed(2))
      }
      expect(inside.has(7)).toBe(opens)
      expect(inside.has(+(unitHeight - depth).toFixed(2))).toBe(true)
      expect(floorFix(bin, undefined, true)).toBe(
        opens ? `Max depth ${depth.toFixed(1)} mm.` : 'Make the bin taller.'
      )
    }
  )

  it('leaves out a pocket that cuts nothing, and says which', () => {
    const pockets = grid(6, 6)
    pockets.splice(3, 0, pocketAt(0, 0, { vertices: new Float32Array([-1, 0, 0, 0, 1, 0]) }))
    expect(buildBinCSG(binParams({ pockets }), manifold).skippedPockets).toEqual([3])
  })

  it('needs no second cut when the rims of some cells have extra points', () => {
    // Laid out like this, the bin's own triangles cross the rim of a cell between its corners.
    const pockets = grid(12, 5.31, { clearance: 0 }).map((pocket) => ({
      ...pocket,
      posX: pocket.posX + 0.37,
      posY: pocket.posY + 0.21
    }))
    const params = binParams({ pockets })
    let cuts = 0
    const counting = {
      ...manifold,
      Manifold: new Proxy(manifold.Manifold, {
        get: (target, name) =>
          name === 'difference'
            ? (...args: unknown[]) => {
                cuts++
                return target.difference(...args)
              }
            : Reflect.get(target, name)
      })
    }
    const baked = buildBinCSG(params, counting)
    const { flat, openEdges } = measure(baked)
    expectInPlace(params, baked)
    // The stamp's block, the lip, the holes and the pockets.
    expect({ cuts, flat, openEdges }).toEqual({ cuts: 4, flat: 0, openEdges: 0 })
  })

  it('cuts every pocket on its own when a cell does not come out as a box', () => {
    const params = binParams({ pockets: grid(6, 6) })
    const stamped = buildBinCSG(params, manifold)
    // Stands in for a cut that leaves the cells out: their corners are then not in the mesh.
    let calls = 0
    const { Manifold } = manifold
    const without = {
      ...manifold,
      Manifold: new Proxy(Manifold, {
        get: (target, name) =>
          name === 'difference'
            ? (...args: unknown[]) => {
                calls++
                // 1 is the stamp's block, 2 the lip, 3 the holes and 4 the cells.
                return calls === 4
                  ? (args[0] as { translate: (by: number[]) => unknown }).translate([0, 0, 0])
                  : target.difference(...args)
              }
            : Reflect.get(target, name)
      })
    }
    const separate = buildBinCSG(params, without)
    expect(calls).toBeGreaterThan(4)
    expect(measure(separate).volume).toBeCloseTo(measure(stamped).volume, 1)
    expectInPlace(params, separate)
  })
})

describe('planStamps', () => {
  it('leaves a few copies to be cut one by one', () => {
    const pockets = grid(6, 6).slice(0, MIN_STAMPED_COPIES - 1)
    expect(planStamps(binParams({ pockets }))).toEqual([])
  })

  it('tells apart kinds that differ only in what they enclose', () => {
    // The same box and number of points: a square, and one with a corner pushed in.
    const square = new Float32Array([-2, -2, 2, -2, 2, 2, 0, 2, -2, 2])
    const notched = new Float32Array([-2, -2, 2, -2, 2, 2, 0, 0, -2, 2])
    const pockets = grid(9, 6).map((pocket, i) => ({
      ...pocket,
      vertices: i % 2 === 0 ? square : notched
    }))
    expect(planStamps(binParams({ pockets })).map((plan) => plan.copies.length)).toEqual([41, 40])

    const rings = { vertices: new Float32Array([...circle(2), ...circle(1)]), starts: [64] }
    const filled = grid(9, 6, rings).map((pocket, i) => ({
      ...pocket,
      ...(i % 2 === 0 && { fillRule: 'evenodd' as const })
    }))
    expect(planStamps(binParams({ pockets: filled })).map((plan) => plan.copies.length)).toEqual([
      41, 40
    ])
  })

  it('leaves out copies that touch another pocket', () => {
    // 4.5 mm wide with their clearance, 4 mm apart.
    expect(planStamps(binParams({ pockets: grid(10, 4) }))).toEqual([])
    const apart = grid(6, 6)
    const params = binParams({ pockets: [...apart, pocketAt(apart[0].posX - 3, apart[0].posY)] })
    expect(stampedCopies(params)).toEqual(apart.map((_, i) => i).slice(1))
  })

  it('leaves out copies that reach the lip or the wall', () => {
    // 14 columns 6 mm apart: the outer ones are centered 39 mm out in a bin 41.5 mm out.
    const params = binParams({ pockets: grid(14, 6) })
    expect(stampedCopies(params)).toHaveLength(12 * 12)
    const baked = buildBinCSG(params, manifold)
    const { flat, openEdges } = measure(baked)
    expectInPlace(params, baked)
    expect({ flat, openEdges }).toEqual({ flat: 0, openEdges: 0 })
  })

  it('leaves out copies that open into the feet or a screw hole', () => {
    expect(planStamps(binParams({ pockets: grid(6, 6, { depth: 17 }) }))).toEqual([])
    const screwHoles = { enabled: true, diameter: 3, depth: 6 }
    const params = binParams({ screwHoles, pockets: grid(12, 5.5, { depth: 15.1 }) })
    const copies = stampedCopies(params)
    expect(copies.length).toBeGreaterThan(100)
    // Holes are 8 mm in from each side of a 42 mm square: at 8, 34, -8 and -34 mm.
    const near = params.pockets.flatMap(({ posX, posY }, i) =>
      [posX, posY].every((at) => [-34, -8, 8, 34].some((hole) => Math.abs(at - hole) < 3.5))
        ? [i]
        : []
    )
    expect(near.length).toBeGreaterThan(0)
    expect(copies.filter((i) => near.includes(i))).toEqual([])
  })

  it('leaves out copies that open into a hole of a cell only partly under the bin', () => {
    const screwHoles = { enabled: true, diameter: 3, depth: 6 }
    const pockets = grid(10, 5.5, { depth: 15.1 })
    const params = binParams({ depthUnits: 1.5, screwHoles, pockets })
    // The cell at the back is the partial one. It has holes 18.5 mm behind the bin's middle.
    const near = pockets.flatMap(({ posX, posY }, i) =>
      Math.abs(Math.abs(posX) - 8) < 1 && Math.abs(posY - 18.5) < 1 ? [i] : []
    )
    expect(near).toHaveLength(2)
    const copies = stampedCopies(params)
    expect(copies.length).toBeGreaterThan(50)
    expect(copies.filter((i) => near.includes(i))).toEqual([])
  })

  it('leaves out a hollow bin and pockets that are not numbers', () => {
    expect(planStamps(binParams({ hollow: true, pockets: grid(6, 6) }))).toEqual([])
    expect(planStamps(binParams({ pockets: grid(6, 6, { depth: NaN }) }))).toEqual([])
    const pockets = [...grid(6, 6), pocketAt(NaN, 0)]
    expect(stampedCopies(binParams({ pockets }))).toHaveLength(36)
  })

  it('leaves every pocket to be cut one by one when a clearance is not a number', () => {
    // It is still cut, with no clearance, and here it lies across two of the copies.
    const pockets = [...grid(6, 6), pocketAt(0, 3, { clearance: NaN })]
    expect(planStamps(binParams({ pockets }))).toEqual([])
  })
})

describe('a stamp', () => {
  const none = { positions: new Float32Array(0), indices: new Uint32Array(0) }

  it('is not made from something other than a block', () => {
    expect(stampFrom(none, { minX: 0, minY: 0, maxX: 1, maxY: 1 }, TOP)).toBeNull()
  })

  it('does not go in a mesh without its cells', () => {
    const params = binParams({ pockets: grid(6, 6) })
    const [plan] = planStamps(params)
    expect(stampCells(none, params.pockets, [{ plan, stamp: none }])).toBeNull()
  })
})
