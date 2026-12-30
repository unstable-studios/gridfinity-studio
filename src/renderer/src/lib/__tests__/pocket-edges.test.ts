// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Module from 'manifold-3d'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGBinParams, CSGMeshResult, PocketSpec } from '../bin-csg-builder'
import { edgeWarnings } from '../fit-edges'
import { planStamps } from '../stamped-pockets'
import { farthestOutOfPlace } from './pocket-places'
import { flaws, referenceCut, sheets, solidFrom, thickestDifference } from './edge-reference'
import type { Module3D, Solid } from './edge-reference'
import type { PocketEdge } from '../../../../shared/types/project'

/** Chamfers and fillets around the tops of pockets, compared with a bin cut another way. */

let manifold: Module3D

// Cutting the bin the other way takes thousands of small cuts.
vi.setConfig({ testTimeout: 120_000 })

// One each: the solids made here to compare with are never freed.
beforeEach(async () => {
  const module = await Module()
  module.setup()
  manifold = module as unknown as Module3D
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

const chamfer = (size: number): PocketEdge => ({ style: 'chamfer', size })
const fillet = (size: number): PocketEdge => ({ style: 'fillet', size })

function pocket(outline: number[], more: Partial<PocketSpec> = {}): PocketSpec {
  return {
    vertices: new Float32Array(outline),
    depth: 8,
    clearance: 0.25,
    posX: 0,
    posY: 0,
    zTop: TOP,
    ...more
  }
}

const around = (points: number, radiusAt: (i: number) => number): number[] =>
  Array.from({ length: points }, (_, i) => (i / points) * Math.PI * 2).flatMap((angle, i) => [
    radiusAt(i) * Math.cos(angle),
    radiusAt(i) * Math.sin(angle)
  ])
const circle = (radius: number): number[] => around(64, () => radius)
const rect = (width: number, height: number): number[] => {
  const [x, y] = [width / 2, height / 2]
  return [-x, -y, x, -y, x, y, -x, y]
}
/** An outline mirrored left to right, then turned. */
function placed(outline: number[], degrees: number, mirrored = false): number[] {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return outline.flatMap((value, i) => {
    if (i % 2 === 1) return []
    const [x, y] = [mirrored ? -value : value, outline[i + 1]]
    return [x * cos - y * sin, x * sin + y * cos]
  })
}

const L_SHAPE = [-10, -10, 10, -10, 10, -4, -4, -4, -4, 10, -10, 10]
/** A tongue of material 4 mm wide and 14 mm long between two slots. */
const U_SHAPE = [-12, -10, 12, -10, 12, 10, 2, 10, 2, -4, -2, -4, -2, 10, -12, 10]
const STAR = around(10, (i) => (i % 2 === 0 ? 14 : 6))
/** Lobes with inside curves of about 1.2 mm, tighter than some of the edges below. */
const LOBES = around(108, (i) => 13 + 1.6 * Math.cos((i / 108) * 9 * 2 * Math.PI))
const FRAME = { starts: [4, 8], fillRule: 'evenodd' as const }

/** The space an edge stays in: `inset` mm in from the outside of the 2 × 2 bin. */
function within(inset: number): Solid {
  const half = 41.5
  const outside = new manifold.CrossSection([[[-half, -half], [half, -half], [half, half], [-half, half]]], 'NonZero') // prettier-ignore
  const corner = 3.75
  const inside = outside.offset(-corner, 'Miter', 2, 64).offset(corner - inset, 'Round', 2, 256)
  return manifold.Manifold.extrude(inside, TOP + 10)
}

/**
 * Check a bin is closed and sound, and the same solid as the one cut the other way, each cut
 * from the other. `sizes` are the sizes the edges come out at, when not as set.
 */
function expectAsReference(
  params: CSGBinParams,
  { sizes, stop }: { sizes?: number[]; stop?: number } = {}
): CSGMeshResult {
  const baked = buildBinCSG(params, manifold)
  expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 })
  const solid = solidFrom(baked, manifold)
  expect(solid.status()).toBe('NoError')

  let reference = solidFrom(buildBinCSG({ ...params, pockets: [] }, manifold), manifold)
  const inside = stop === undefined ? undefined : within(stop)
  params.pockets.forEach(({ edge, ...rest }, i) => {
    const size = sizes?.[i] ?? edge?.size ?? 0
    const cut = { ...rest, ...(edge && size > 0 && { edge: { ...edge, size } }) }
    reference = reference.subtract(referenceCut(cut, manifold, 6, inside))
  })
  // Near the top a fillet is almost level, where a hundredth off in height is more across.
  const steep = (below: number): boolean =>
    params.pockets.every(({ edge }) => edge?.style !== 'fillet' || below >= edge.size / 4)
  const heights = [0.02, 0.27, 0.51, 0.93, 1.4, 1.97, 2.6, 3.4, 5, 7.9].filter(steep)
  const apart = thickestDifference(solid, reference, heights.map((below) => TOP - below)) // prettier-ignore
  expect(apart).toBeLessThan(0.06)
  return baked
}

const asSet = (baked: CSGMeshResult): void => expect(baked.edgeLimits).toEqual([])

const SHAPES: Array<[string, number[], Partial<PocketSpec>?]> = [
  ['a circle', circle(8)],
  ['a rectangle', rect(20, 12)],
  ['a rectangle with no clearance', rect(20, 12), { clearance: 0 }],
  ['an inside corner', L_SHAPE],
  ['an inside corner, mirrored and turned', placed(L_SHAPE, 33, true), { clearance: 0 }],
  ['a clockwise outline', placed(L_SHAPE, 0, true)],
  ['a star', STAR],
  ['a path with two holes', [...rect(36, 30), ...placed(rect(9, 9), 20), ...around(48, () => 3).map((v, i) => v + (i % 2 ? 6 : 12))], FRAME], // prettier-ignore
  ['an outline that crosses itself', [-14, -10, 14, 10, 14, -10, -14, 10]]
]

describe('the edge around a pocket', () => {
  it.each(SHAPES)('is a chamfer: %s', (_name, outline, more) => {
    asSet(expectAsReference(binParams({ pockets: [pocket(outline, { ...more, edge: chamfer(1.5) })] }))) // prettier-ignore
  })

  it.each(SHAPES)('is a fillet, in a bin with no lip: %s', (_name, outline, more) => {
    const pockets = [pocket(outline, { ...more, edge: fillet(1) })]
    asSet(expectAsReference(binParams({ hasLip: false, pockets })))
  })

  it.each([chamfer(3), fillet(3)])('fills inside curves tighter than itself: %o', (edge) => {
    asSet(expectAsReference(binParams({ pockets: [pocket(LOBES, { edge })] })))
  })

  // An inside curve as tight as the edge is wide runs out all at once, in one point.
  it.each([0.3, 0.5, 1, 1.5, 2, 4])('goes around inside corners rounded by %d mm', (radius) => {
    const corner = Array.from({ length: 13 }, (_, i) => -Math.PI / 2 - (i / 12) * (Math.PI / 2))
    const curve = corner.flatMap((angle) => [2 + radius * (1 + Math.cos(angle)), 2 + radius * (1 + Math.sin(angle))]) // prettier-ignore
    const outline = [-12, -12, 12, -12, 12, 2, ...curve, 2, 12, -12, 12]
    for (const edge of [chamfer(1), chamfer(2), fillet(2)]) {
      asSet(expectAsReference(binParams({ pockets: [pocket(outline, { edge, clearance: 0 })] })))
    }
  })

  it('follows a wavy outline of 2,000 points', () => {
    const outline = around(2000, (i) => 24 + 0.35 * Math.cos((i / 2000) * 45 * 2 * Math.PI))
    const baked = buildBinCSG(binParams({ pockets: [pocket(outline, { edge: fillet(2) })] }), manifold) // prettier-ignore
    asSet(baked)
    expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 })
  })

  it('leaves no sheet of no thickness standing where another pocket crosses it', () => {
    // Its short walls run out before a 5 mm edge does, so the edge is made in pieces.
    const outline = [
      [13.187, 0],
      [4.244, 4.401],
      [2.255, 12.655],
      [-6.968, 2.621],
      [-5.789, 1.268],
      [-9.636, -1.195],
      [-1.795, -11.007],
      [0.627, -4.42],
      [3.716, -4.381]
    ].flat()
    const pockets = [pocket(outline), pocket(circle(6.461))]
    const edged = pockets.map((each) => ({ ...each, depth: 9, edge: chamfer(5) }))
    asSet(expectAsReference(binParams({ pockets: edged })))
  })

  it('cuts only the pockets that have one', () => {
    const round = pocket(circle(5), { posX: 20 })
    const square = pocket(rect(10, 10), { posX: -20, edge: chamfer(2) })
    asSet(expectAsReference(binParams({ pockets: [round, square] })))
  })

  it.each<[string, PocketSpec[]]>([
    ['overlap', [pocket(rect(20, 12)), pocket(circle(8), { posX: 9, posY: 5, depth: 5 })]],
    ['cross', [pocket(rect(30, 6)), pocket(rect(6, 30), { depth: 4 })]],
    ['share a wall', [pocket(rect(10, 10), { clearance: 0, posX: -5 }), pocket(rect(10, 14), { clearance: 0, posX: 5 })]], // prettier-ignore
    ['are one inside the other', [pocket(rect(30, 30), { depth: 4 }), pocket(circle(6), { depth: 12 })]] // prettier-ignore
  ])('runs around the outside of pockets that %s', (_name, pockets) => {
    const edged = pockets.map((each) => ({ ...each, edge: chamfer(1.5) }))
    asSet(expectAsReference(binParams({ pockets: edged })))
    expectAsReference(binParams({ pockets: [{ ...pockets[0], edge: fillet(1) }, pockets[1]] }))
  })

  it('leaves a pocket without one exactly as it was', () => {
    const params = binParams({ pockets: [pocket(L_SHAPE)] })
    const { positions, edgeLimits } = buildBinCSG(params, manifold)
    const other = buildBinCSG(
      {
        ...params,
        pockets: [...params.pockets, pocket(circle(3), { posX: 30, edge: chamfer(1) })]
      },
      manifold
    )
    expect(edgeLimits).toEqual([])
    // The L's own corners are all there still, at the same places.
    const places = new Set<string>()
    const key = (p: Float32Array, i: number): string => [p[i], p[i + 1], p[i + 2]].join()
    for (let i = 0; i < other.positions.length; i += 3) places.add(key(other.positions, i))
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.max(Math.abs(positions[i]), Math.abs(positions[i + 1])) > 11) continue
      if (positions[i + 2] > 12) expect(places).toContain(key(positions, i))
    }
  })
})

describe('an edge at the side of the bin', () => {
  const atSide = (x: number, edge: PocketEdge): PocketSpec =>
    pocket(rect(20, 30), { posX: x, edge, clearance: 0 })

  it('stops at the stacking lip and says so', () => {
    // The lip reaches 2.85 mm in from the outside at 41.5: the pocket ends 1 mm short of it,
    // on it, 0.25 mm under it, and out through the wall.
    for (const right of [37.65, 38.65, 38.9, 45]) {
      const params = binParams({ pockets: [atSide(right - 10, chamfer(2))] })
      const { edgeLimits } = expectAsReference(params, { stop: 2.85 })
      expect(edgeLimits).toMatchObject([{ pocket: 0, issue: 'lip', size: 2 }])
    }
  })

  it('does not say so where another pocket has taken all it would cut there', () => {
    const edged = pocket(rect(20, 20), { clearance: 0, posX: 28, edge: chamfer(1.5) })
    const issues = (other: PocketSpec): string[] =>
      buildBinCSG(binParams({ pockets: [edged, other] }), manifold).edgeLimits.map(({ issue }) => issue) // prettier-ignore
    // One runs along the whole side near the lip, the other along half of it.
    expect(issues(pocket(rect(3, 26), { clearance: 0, posX: 38.7 }))).toEqual([])
    expect(issues(pocket(rect(3, 13), { clearance: 0, posX: 38.7, posY: 6.5 }))).toEqual(['lip'])
  })

  it('stops at the wall of a bin with no lip, and in its corner', () => {
    const outline = pocket(rect(20, 20), { posX: 30, posY: 30, edge: fillet(2) })
    const params = binParams({ hasLip: false, pockets: [outline] })
    const { edgeLimits } = expectAsReference(params, { stop: 0.95 })
    expect(edgeLimits).toMatchObject([{ issue: 'wall', size: 2 }])
  })

  it('runs out through the side with a pocket that is open there', () => {
    asSet(expectAsReference(binParams({ hasLip: false, pockets: [atSide(35, chamfer(2))] })))
  })

  it('stops at the other walls beside a pocket that is open at one side', () => {
    // Out through the right side, and 1.2 mm from the back.
    const open = pocket(rect(30, 30), { posX: 30, posY: 25.3, clearance: 0, edge: chamfer(3) })
    const { edgeLimits, ...baked } = buildBinCSG(binParams({ hasLip: false, pockets: [open] }), manifold) // prettier-ignore
    expect(edgeLimits).toMatchObject([{ pocket: 0, issue: 'wall', size: 3 }])
    expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 })
    // The wall behind the pocket still has the 0.95 mm that stays, up to the top.
    const strip: Array<Array<[number, number]>> = [[[20, 40.58], [30, 40.58], [30, 41.48], [20, 41.48]]] // prettier-ignore
    const behind = manifold.Manifold.extrude(new manifold.CrossSection(strip, 'NonZero'), 5).translate([0, 0, TOP - 5.01]) // prettier-ignore
    expect(behind.subtract(solidFrom(baked, manifold)).volume()).toBeLessThan(1e-3)
  })

  it('keeps the wall beside a pocket that is open at just one corner', () => {
    // Turned a little, one corner is 0.1 mm out through the back and the other 0.3 mm inside.
    const turned = placed(rect(40, 20), 1.2)
    const back = Math.max(...turned.filter((_, i) => i % 2 === 1))
    const at = { clearance: 0, posY: 41.6 - back, edge: chamfer(2) }
    const baked = buildBinCSG(binParams({ hasLip: false, pockets: [pocket(turned, at)] }), manifold)
    expect(baked.edgeLimits).toMatchObject([{ issue: 'wall' }])
    expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 })
    const sharp = buildBinCSG(binParams({ hasLip: false, pockets: [pocket(turned, { ...at, edge: undefined })] }), manifold) // prettier-ignore
    const wallAt = (mesh: CSGMeshResult): number => {
      const strip: Array<Array<[number, number]>> = [[[-22, 40.6], [15, 40.6], [15, 42], [-22, 42]]] // prettier-ignore
      const beside = manifold.Manifold.extrude(new manifold.CrossSection(strip, 'NonZero'), 30)
      return solidFrom(mesh, manifold)
        .intersect(beside)
        .slice(TOP - 0.01)
        .area()
    }
    expect(wallAt(baked)).toBeGreaterThan(0.98 * wallAt(sharp))
  })

  it('is cut across a divider like the pocket is', () => {
    const dividers = [{ ax: 0, ay: -40, bx: 0, by: 40, thickness: 6 }]
    const params = binParams({ hollow: true, dividers })
    expectAsReference({ ...params, pockets: [pocket(circle(2), { edge: chamfer(1) })] })
  })
})

describe('an edge with too little room', () => {
  const limitsOf = (pockets: PocketSpec[]): unknown[] =>
    buildBinCSG(binParams({ pockets }), manifold).edgeLimits.map(({ pocket, issue, size }) => [
      pocket,
      issue,
      size
    ])

  it('stays above the pocket’s floor', () => {
    const params = binParams({ pockets: [pocket(circle(8), { depth: 1.5, edge: chamfer(3) })] })
    const { edgeLimits } = expectAsReference(params, { sizes: [1.4] })
    expect(edgeLimits).toEqual([{ pocket: 0, issue: 'shallow', wanted: chamfer(3), size: 1.4 }])
  })

  it('leaves a flat top between two pockets, sharing the room', () => {
    // 3 mm between them with their clearance: 2.6 mm for the two edges.
    const [left, right] = [-6.75, 6.75].map((posX) => pocket(rect(10, 20), { posX }))
    const both = [left, right].map((each) => ({ ...each, edge: chamfer(2) }))
    expect(expectAsReference(binParams({ pockets: both }), { sizes: [1.3, 1.3] }).edgeLimits).toHaveLength(2) // prettier-ignore
    // One that needs less than half leaves the rest to the other.
    expect(limitsOf([both[0], { ...right, edge: chamfer(0.5) }])).toEqual([])
    expect(limitsOf([{ ...left, edge: fillet(5) }, { ...right, edge: chamfer(0.5) }])).toEqual([[0, 'pocket', 2.1]]) // prettier-ignore
    expect(limitsOf([{ ...left, edge: fillet(5) }, right])).toEqual([[0, 'pocket', 2.6]])
  })

  it('leaves a pocket the room that its neighbor has no use for', () => {
    // 1.4 and 6.4 mm between them: the middle one has 0.5 mm, so the last can have its 4 mm.
    const row = [-23.9, -2.5, 23.9].map((posX) => pocket(rect(20, 20), { posX, clearance: 0, edge: chamfer(4) })) // prettier-ignore
    expect(limitsOf(row)).toEqual([[0, 'pocket', 0.5], [1, 'pocket', 0.5]]) // prettier-ignore
    // The same when the middle one is small because it opens into a pocket 1.9 mm deep.
    const at = { clearance: 0, edge: chamfer(4) }
    const shallow = pocket(rect(10, 10), { clearance: 0, posY: 14, depth: 1.9 })
    const [middle, last] = [0, 24.4].map((posX) => pocket(rect(20, 20), { ...at, posX }))
    expect(limitsOf([middle, last, shallow])).toEqual([[0, 'opening', 1.8], [1, 'pocket', 2.2]]) // prettier-ignore
  })

  it('is left off between pockets that nearly touch, and says so', () => {
    const [left, right] = [-5.4, 5.4].map((posX) => pocket(rect(10, 20), { posX, edge: fillet(1) }))
    const params = binParams({ pockets: [left, right] })
    const { edgeLimits } = expectAsReference(params, { sizes: [0, 0] })
    expect(edgeLimits).toMatchObject([{ size: 0 }, { size: 0 }])
  })

  it('leaves a flat top on a tongue, a hole and a triangle left in a hole', () => {
    // The tongue is 3.5 mm wide once the pocket has its clearance.
    const tongue = [pocket(U_SHAPE, { edge: chamfer(3) })]
    const cut = expectAsReference(binParams({ pockets: tongue }), { sizes: [1.55] })
    expect(cut.edgeLimits).toMatchObject([{ issue: 'thin', size: 1.55 }])
    const hole = { starts: [4], fillRule: 'evenodd' as const, edge: chamfer(3) }
    expect(limitsOf([pocket([...rect(30, 30), ...rect(5.5, 5.5)], hole)])).toEqual([[0, 'thin', 2.3]]) // prettier-ignore
    // 5 mm to a corner is 2.5 mm to a side, less the clearance and half a flat top.
    const [[, issue, size]] = limitsOf([pocket([...rect(30, 30), ...around(3, () => 5)], hole)]) as [[number, string, number]] // prettier-ignore
    expect(issue).toBe('thin')
    expect(size).toBeCloseTo(2.05, 1)
  })

  it('leaves a flat top on a tongue that narrows to its end', () => {
    // 7 mm wide at its root and 1 mm at its end, with no two walls quite facing.
    const outline = [-12, -10, 12, -10, 12, 10, 0.5, 10, 3.5, -4, -3.5, -4, -0.5, 10, -12, 10]
    const params = binParams({ pockets: [pocket(outline, { clearance: 0, edge: chamfer(3) })] })
    const { edgeLimits } = buildBinCSG(params, manifold)
    expect(edgeLimits).toMatchObject([{ issue: 'thin' }])
    // Half of what is left of 1 mm after a 0.4 mm flat top, and a little more: the end slopes.
    expect(edgeLimits[0].size).toBeGreaterThanOrEqual(0.25)
    expect(edgeLimits[0].size).toBeLessThanOrEqual(0.4)
    expectAsReference(params, { sizes: [edgeLimits[0].size] })
  })

  it.each([
    [10, 8, 5],
    [6, 5, 3],
    [3, 4.5, 2]
  ])('leaves a flat top on a nub %d mm wide and %d mm long, with %d mm wanted', (w, l, wanted) => {
    const outline = [-30, -25, 30, -25, 30, 25, w / 2, 25, w / 2, 25 - l, -w / 2, 25 - l, -w / 2, 25, -30, 25] // prettier-ignore
    const at = { clearance: 0, edge: chamfer(wanted) }
    const [[, issue, size]] = limitsOf([pocket(outline, at)]) as [[number, string, number]]
    expect(issue).toBe('thin')
    expect(size).toBeCloseTo((w - 0.4) / 2, 1)
  })

  it.each([0, 45, 70])('takes the point off sharp corners, turned %d°, at full size', (turn) => {
    // A chevron with material that comes to a point of 40°, and two slots that cross at 45°.
    const x = 14 * Math.tan((20 * Math.PI) / 180)
    const chevron = [-16, -12, 16, -12, 16, 8, x, 8, 0, -6, -x, 8, -16, 8]
    expect(limitsOf([pocket(placed(chevron, turn), { edge: chamfer(1) })])).toEqual([])
    const slots = [turn, turn + 45].map((degrees) => pocket(placed(rect(50, 6), degrees), { edge: chamfer(1) })) // prettier-ignore
    expect(limitsOf(slots)).toEqual([])
  })

  it('leaves a flat top on a triangle that three pockets enclose together', () => {
    const slot = rect(36, 4).map((v, i) => (i % 2 ? v + 4 : v))
    const pockets = [0, 120, 240].map((degrees) =>
      pocket(placed(slot, degrees), { clearance: 0, edge: chamfer(2) })
    )
    const { edgeLimits } = buildBinCSG(binParams({ pockets }), manifold)
    expect(edgeLimits.map(({ pocket: at, issue }) => [at, issue])).toEqual([0, 1, 2].map((at) => [at, 'thin'])) // prettier-ignore
    // 2 mm from the middle to each side, less half a flat top.
    for (const { size } of edgeLimits) expect(size).toBeCloseTo(1.8, 1)
    expectAsReference(binParams({ pockets }), { sizes: edgeLimits.map(({ size }) => size) })
  })

  it('does not reach below the floor of a shallower pocket around it', () => {
    const tray = pocket(rect(30, 30), { depth: 1 })
    const cup = pocket(circle(6), { depth: 12, edge: chamfer(3) })
    const { edgeLimits } = expectAsReference(binParams({ pockets: [tray, cup] }), {
      sizes: [0, 0.9]
    })
    expect(edgeLimits).toEqual([{ pocket: 1, issue: 'opening', wanted: chamfer(3), size: 0.9 }])
  })

  it('leaves a flat top on a tooth that comes to a point', () => {
    // 10 mm wide at its base and 14 mm long: a 5 mm chamfer would take all of it.
    const tooth = [-30, -25, 30, -25, 30, 25, 5, 25, 0, 11, -5, 25, -30, 25]
    const at = { clearance: 0, edge: chamfer(5) }
    const [[, issue, size]] = limitsOf([pocket(tooth, at)]) as [[number, string, number]]
    expect(issue).toBe('thin')
    expect(size).toBeGreaterThan(1.5)
    expect(size).toBeLessThan(3)
    expect(limitsOf([pocket(tooth, { ...at, edge: chamfer(1.5) })])).toEqual([])
  })

  it.each([45, 60, 75, 90])('has room at a corner of %d°, sharp or rounded a little', (angle) => {
    const half = (angle * Math.PI) / 360
    for (const radius of [0, 0.2, 0.5]) {
      // Material that comes to a point 14 mm in from the back of the pocket.
      const reach = 14 * Math.tan(half)
      const tip = radius / Math.sin(half) - radius
      const curve = Array.from({ length: 9 }, (_, i) => -Math.PI / 2 + (Math.PI / 2 - half) * (1 - i / 4)) // prettier-ignore
      const point = radius === 0 ? [0, 0] : curve.flatMap((a) => [radius * Math.cos(a), radius + tip + radius * Math.sin(a)]) // prettier-ignore
      const outline = [-20, -12, 20, -12, 20, 14, reach, 14, ...point, -reach, 14, -20, 14]
      expect(limitsOf([pocket(outline, { clearance: 0, edge: chamfer(2) })])).toEqual([])
    }
  })

  // Material around a slit or a nick that some edges can be carried around, and others not.
  const slit = [1.3208948, 10, 1.8570441, 9.4154091, -0.3158275, 9.9492168, 0.9838574, 9.6225539, 0.8044307, 9.5038357, -0.3079046, 9.6372652, -0.4104723, 9.2867146, -1.5917666, 9.8319941, -1.3208948, 10] // prettier-ignore
  const nick = [0.55, 10, 0.53, 9.495, -0.27, 9.847, -0.114, 9.993, -0.55, 10]
  const bent = [0.4872431, 10, 0.2886984, 8.6946087, 0.2804891, 9.4410801, 0.2888041, 9.9925928, 0.0426391, 9.4737482, -0.153613, 9.6525126, 0.0604461, 8.8566036, -0.2227844, 9.5134287, -0.48014, 8.6733036, -0.4872431, 10] // prettier-ignore
  const jagged = (part: number[], edge: PocketEdge): PocketSpec =>
    pocket([-20, -10, 20, -10, 20, 10, ...part, -20, 10], { clearance: 0, edge })
  const expectSound = (pockets: PocketSpec[]): CSGMeshResult => {
    const baked = buildBinCSG(binParams({ hasLip: false, pockets }), manifold)
    expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 }) // prettier-ignore
    return baked
  }

  it('leaves no sheets in a slit narrower than its back leans', () => {
    asSet(expectSound([jagged(slit, chamfer(3.9))]))
  })

  it('leaves no sheets where the walls beside a face run out one after the other', () => {
    asSet(expectSound([jagged(bent, chamfer(4.23))]))
    // Like an outline traced from a picture: 600 points, each up to 0.01 mm off.
    const traced = around(600, (i) => 5 + 0.35 * Math.sin((i / 60) * Math.PI) + (((i * 7919) % 101) / 101 - 0.5) / 50) // prettier-ignore
    for (const edge of [chamfer(2), fillet(2)]) asSet(expectSound([pocket(traced, { edge })]))
  })

  it('can be carried around at the size something else limits it to', () => {
    // 3.34 mm away: less than the edge needs, and a size at which it can't pass the nick.
    const beside = pocket(rect(40, 5), { clearance: 0, posY: -15.84 })
    asSet(expectSound([jagged(nick, chamfer(3.8))]))
    const { edgeLimits } = expectSound([jagged(nick, chamfer(3.8)), beside])
    expect(edgeLimits).toMatchObject([{ pocket: 0, issue: 'tight' }])
  })

  // A tongue of material 1.5 mm wide and long. An edge of 4 mm takes it for the point of a corner,
  // where one of 1.8 mm has to leave it a flat top.
  const TONGUED = [-15, -6, 15, -6, 15, 6, 0.75, 6, 0.75, 4.5, -0.75, 4.5, -0.75, 6, -15, 6]
  const beside = pocket(rect(30, 10), { posY: -15.5, edge: chamfer(4) })
  const shallow = pocket(rect(20, 10), { posY: -10, depth: 1.9 })

  it.each([
    ['a neighbor', 0.25, 1.8, [beside], [0.3, 3.3]],
    ['a shallow opening', 0.25, 1.8, [shallow], [0.3]],
    ['a turn too tight', 0, 0.74, [], [0.55]]
  ])('is the same as one set to the size %s leaves it', (_, clearance, left, others, sizes) => {
    const bake = (size: number): CSGMeshResult => {
      const edged = pocket(TONGUED, { clearance, edge: chamfer(size) })
      return buildBinCSG(binParams({ pockets: [edged, ...others] }), manifold)
    }
    const [asLarge, asLeft] = [bake(4), bake(left)]
    for (const { edgeLimits } of [asLarge, asLeft]) {
      expect(edgeLimits[0]).toMatchObject({ pocket: 0, issue: 'thin' })
      expect(edgeLimits.map(({ size }) => size)).toEqual(sizes)
    }
    expect(asLarge.positions).toEqual(asLeft.positions)
    expect(asLarge.indices).toEqual(asLeft.indices)
  })

  it('goes around both sides of an outline that touches itself at one point', () => {
    const pinched = pocket([-12, -8, 0, 0, 12, -8, 12, 8, 0, 0, -12, 8], { clearance: 0, edge: chamfer(1) }) // prettier-ignore
    asSet(expectAsReference(binParams({ pockets: [pinched] })))
  })

  it('has room where two circles overlap', () => {
    const circles = [-7.25, 7.25].map((posX) => pocket(circle(8), { posX, clearance: 0, edge: chamfer(1) })) // prettier-ignore
    expect(limitsOf(circles)).toEqual([])
  })

  it('says what was cut instead, once for each reason', () => {
    const params = binParams({ name: 'Bin 1' })
    params.pockets = ['Slot', 'Cup', 'Tray'].map((name) => pocket(circle(2), { name }))
    const wanted = chamfer(2)
    const texts = (limits: Parameters<typeof edgeWarnings>[1]): string[] =>
      edgeWarnings(params, limits)
    expect(texts([{ pocket: 0, issue: 'pocket', wanted, size: 0.6 }])).toEqual([
      'Bin 1: Slot is too close to another pocket for its 2 mm chamfer. The top edge is cut at 0.6 mm.'
    ])
    expect(texts([{ pocket: 1, issue: 'shallow', wanted: fillet(1.5), size: 0 }])).toEqual([
      'Bin 1: Cup is too shallow for its 1.5 mm fillet. The top edge is left sharp.'
    ])
    expect(texts([{ pocket: 2, issue: 'tight', wanted, size: 0.5 }])).toEqual([
      'Bin 1: Tray has curves too tight for its 2 mm chamfer. The top edge is cut at 0.5 mm.'
    ])
    expect(texts([{ pocket: 0, issue: 'opening', wanted, size: 0.9 }])).toEqual([
      'Bin 1: Slot opens into a pocket too shallow for its 2 mm chamfer. The top edge is cut at 0.9 mm.'
    ])
    expect(texts([{ pocket: 1, issue: 'lip', wanted, size: 2 }])).toEqual([
      'Bin 1: Cup reaches the stacking lip. The chamfer ends there.'
    ])
    expect(texts([{ pocket: 1, issue: 'oversized', wanted: chamfer(1000), size: 0 }])).toEqual([
      'Bin 1: Cup has a top edge too large to fit. It is left sharp. Set it to 10 mm or less.'
    ])
    expect(
      texts([
        { pocket: 0, issue: 'pocket', wanted, size: 0.6 },
        { pocket: 1, issue: 'pocket', wanted, size: 0.4 },
        { pocket: 2, issue: 'pocket', wanted, size: 0 }
      ])
    ).toEqual([
      'Bin 1: 2 shapes are too close to other pockets for their top edges. The top edges are cut at as little as 0.4 mm.',
      'Bin 1: Tray is too close to another pocket for its 2 mm chamfer. The top edge is left sharp.'
    ])
  })
})

describe('edges on copies that lie on each other', () => {
  const copies = (
    count: number,
    outline: number[],
    at: (i: number) => Partial<PocketSpec>
  ): PocketSpec[] => Array.from({ length: count }, (_, i) => pocket(outline, at(i)))

  it('run around them and the four islands between', () => {
    const round = copies(9, circle(7), (i) => ({
      posX: ((i % 3) - 1) * 13,
      posY: (Math.floor(i / 3) - 1) * 13,
      edge: chamfer(0.8)
    }))
    asSet(expectAsReference(binParams({ pockets: round })))
  })

  it('run around crossing copies, with those across shallower and rounded', () => {
    const bars = copies(8, [], (i) => {
      const at = (Math.floor(i / 2) - 1.5) * 8
      return i % 2 === 0
        ? { vertices: new Float32Array(rect(3, 30)), posX: at, edge: chamfer(1) }
        : { vertices: new Float32Array(rect(30, 3)), posY: at, depth: 5, edge: fillet(0.5) }
    })
    asSet(expectAsReference(binParams({ pockets: bars })))
  })

  it('run around copies that are each turned a little more', () => {
    const turned = copies(50, [], (i) => ({
      vertices: new Float32Array(placed(rect(24, 10), i)),
      edge: chamfer(1.5)
    }))
    asSet(expectAsReference(binParams({ pockets: turned })))
  })

  it('stop at the stacking lip, for the copies that reach it', () => {
    // The lip reaches in to 38.65: the last of these ends 1 mm short of it.
    const pockets = copies(10, rect(10, 20), (i) => ({
      posX: 23.65 + i,
      clearance: 0,
      edge: chamfer(1.5)
    }))
    const { edgeLimits } = expectAsReference(binParams({ pockets }), { stop: 2.85 })
    expect(edgeLimits.map(({ pocket, issue }) => [pocket, issue])).toEqual([[9, 'lip']])
  })
})

describe('edges on copies that lie on each other, in a bin without a lip', () => {
  it('stop at the wall, for the copies that reach it', () => {
    // 0.95 mm of the wall stays, up to 40.55: only the last of these, out to 40, gets there.
    const pockets = Array.from({ length: 10 }, (_, i) =>
      pocket(rect(10, 20), { posX: 26 + i, clearance: 0, edge: chamfer(1.5) })
    )
    const params = binParams({ hasLip: false, pockets })
    const { edgeLimits } = expectAsReference(params, { stop: 0.95 })
    expect(edgeLimits.map(({ pocket, issue }) => [pocket, issue])).toEqual([[9, 'wall']])
  })
})

describe('edges on many copies', () => {
  const grid = (columns: number, spacing: number, more: Partial<PocketSpec>): PocketSpec[] =>
    Array.from({ length: columns * columns }, (_, i) =>
      pocket(circle(1.5), {
        posX: ((i % columns) - (columns - 1) / 2) * spacing,
        posY: (Math.floor(i / columns) - (columns - 1) / 2) * spacing,
        ...more
      })
    )
  const stamped = (params: CSGBinParams): number =>
    planStamps(params).reduce((count, { copies }) => count + copies.length, 0)

  it.each([chamfer(0.8), fillet(0.8)])('are cut with a stamp, the same as one: %o', (edge) => {
    const params = binParams({ pockets: grid(8, 6, { edge }) })
    expect(stamped(params)).toBe(64)
    const baked = buildBinCSG(params, manifold)
    asSet(baked)
    expect(flaws(baked)).toEqual({ openEdges: 0, flat: 0 })
    const alone = buildBinCSG({ ...params, pockets: [params.pockets[0]] }, manifold)
    expect(farthestOutOfPlace(baked, alone, params.pockets)).toBeLessThan(1e-3)
  })

  it('are all limited alike, and still cut with a stamp', () => {
    // 5 mm apart and 3.5 mm wide: 1.5 mm between, so 0.55 mm each.
    const pockets = grid(8, 5, { edge: chamfer(2) })
    const baked = buildBinCSG(binParams({ pockets }), manifold)
    expect(baked.edgeLimits).toHaveLength(64)
    expect(new Set(baked.edgeLimits.map(({ size }) => size))).toEqual(new Set([0.55]))
    const cut = pockets.map((each) => ({ ...each, edge: chamfer(0.55) }))
    expect(stamped(binParams({ pockets: cut }))).toBe(64)
    expect(baked.positions).toEqual(buildBinCSG(binParams({ pockets: cut }), manifold).positions)
  })

  it('tells copies apart by their edge', () => {
    const pockets = grid(9, 6, {}).map((each, i) => ({ ...each, edge: i % 2 ? chamfer(1) : fillet(1) })) // prettier-ignore
    expect(planStamps(binParams({ pockets })).map(({ copies }) => copies.length)).toEqual([41, 40])
  })

  it('are cut one by one where the edge reaches the wall', () => {
    // The outer copies end 1.85 mm from the outside: clear of the wall, but not with an edge.
    const vertices = new Float32Array(circle(1.4))
    const pockets = grid(14, 5.846, { vertices, edge: chamfer(1) })
    const params = binParams({ hasLip: false, pockets })
    expect(stamped(params)).toBe(12 * 12)
    const baked = buildBinCSG(params, manifold)
    expect(flaws(baked)).toEqual({ openEdges: 0, flat: 0 })
    expect(baked.edgeLimits).toHaveLength(14 * 14 - 12 * 12)
  })
})
