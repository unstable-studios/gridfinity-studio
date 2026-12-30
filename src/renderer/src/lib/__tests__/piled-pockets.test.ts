// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest'
import Module from 'manifold-3d'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGBinParams, CSGMesh, PocketSpec } from '../bin-csg-builder'
import { EDGE_PAIR_LIMIT, FIT_LIMITS, edgeWarnings, fitEdges } from '../fit-edges'
import type { FitWork, PocketCuts } from '../fit-edges'

/**
 * Pockets, or holes, that lie on each other. Manifold's time to join solids goes up with every
 * pair that overlaps, so the solids are counted: a pile makes a few, however high it is.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let manifold: any

beforeAll(async () => {
  manifold = await Module()
  manifold.setup()
})

function binParams(overrides: Partial<CSGBinParams> = {}): CSGBinParams {
  return {
    widthUnits: 2,
    depthUnits: 2,
    heightUnits: 3,
    baseUnit: 42,
    unitHeight: 7,
    tolerance: 0.5,
    hasLip: true,
    magnetHoles: { enabled: false, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 },
    pockets: [],
    ...overrides
  }
}

const square = (posX: number, more: Partial<PocketSpec> = {}): PocketSpec => ({
  vertices: new Float32Array([-5, -5, 5, -5, 5, 5, -5, 5]),
  depth: 8,
  clearance: 0,
  zTop: 21,
  posX,
  posY: 0,
  ...more
})

/** `count` copies `apart` mm from each other, the first at -10. */
const row = (count: number, apart: number, more?: Partial<PocketSpec>): PocketSpec[] =>
  Array.from({ length: count }, (_, i) => square(-10 + i * apart, more))

function volumeOf({ positions: p, indices }: CSGMesh): number {
  let volume = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    volume +=
      (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
        p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) /
      6
  }
  return volume
}

function areaOf({ positions: p, indices }: CSGMesh): number {
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    const [ux, uy, uz] = [0, 1, 2].map((axis) => p[b + axis] - p[a + axis])
    const [vx, vy, vz] = [0, 1, 2].map((axis) => p[c + axis] - p[a + axis])
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return area
}

/** Build a bin, and count the solids made for it from flat outlines and as cylinders. */
function build(params: CSGBinParams): { mesh: ReturnType<typeof buildBinCSG>; solids: number } {
  const spies = [vi.spyOn(manifold, '_Extrude'), vi.spyOn(manifold.Manifold, 'cylinder')]
  try {
    const mesh = buildBinCSG(params, manifold)
    return { mesh, solids: spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0) }
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
}

/** How many solids are handed over to be cut out of a bin for its holes. */
function holeSolids(params: CSGBinParams): number {
  /** Every solid that goes into a union while the bin is built. */
  const joined = (bin: CSGBinParams): number => {
    const spy = vi.spyOn(manifold.Manifold, 'union')
    try {
      buildBinCSG(bin, manifold)
      return spy.mock.calls.reduce((sum, [solids]) => sum + (solids as unknown[]).length, 0)
    } finally {
      spy.mockRestore()
    }
  }
  const off = { enabled: false, diameter: 1, depth: 1 }
  return joined(params) - joined({ ...params, magnetHoles: off, screwHoles: off })
}

/** What the bin loses, by volume, to its pockets and holes. */
function lost(params: CSGBinParams): number {
  const { magnetHoles, screwHoles } = binParams()
  const whole = build({ ...params, pockets: [], magnetHoles, screwHoles })
  return volumeOf(whole.mesh) - volumeOf(build(params).mesh)
}

describe('pockets on almost the same spot', () => {
  it.each([
    [200, 0.05],
    [2000, 0.01],
    [2000, 1e-9]
  ])('%d copies %d mm apart are cut as one', (count, apart) => {
    const params = binParams({ pockets: row(count, apart) })
    const { mesh, solids } = build(params)
    // The bin's own trunk, and the pile.
    expect(solids).toBe(2)
    expect(mesh.skippedPockets).toEqual([])
    const length = 10 + (count - 1) * apart
    expect(lost(params)).toBeCloseTo(length * 10 * 8, 1)
  })

  it('cuts each depth as deep as it is, and a pocket beside the pile on its own', () => {
    const beside = { ...square(0), posY: 25 }
    const pockets = [...row(100, 0.05), ...row(100, 0.05, { depth: 4 }), beside]
    const params = binParams({ pockets })
    expect(build(params).solids).toBe(4)
    expect(lost(params)).toBeCloseTo(14.95 * 10 * 8 + 10 * 10 * 8, 1)
  })

  it('leaves the many islands between crossing copies, and no wall across the opening', () => {
    // 32 bars each way, 1 mm wide and 2.3 mm apart: 961 islands.
    const length = 31 * 2.3 + 3
    const bar = (w: number, h: number): Float32Array =>
      new Float32Array([-w, -h, w, -h, w, h, -w, h].map((value) => value / 2))
    const pockets = Array.from({ length: 32 }, (_, i) => (i - 15.5) * 2.3).flatMap((at) => [
      square(at, { vertices: bar(1, length) }),
      square(0, { vertices: bar(length, 1), posY: at })
    ])
    const params = binParams({ pockets })
    expect(lost(params)).toBeCloseTo((2 * 32 * length - 32 * 32) * 8, 0)
    // The floor is as large as the top it takes away, so only walls add to the surface: those of
    // the islands, and on each side the ends of the bars and what is between them.
    const { mesh } = build(params)
    const added = areaOf(mesh) - areaOf(build(binParams()).mesh)
    expect(added).toBeCloseTo((961 * 4 * 1.3 + 4 * (32 + 64 + 31 * 1.3)) * 8, 0)
    const { solidVertices, indices } = mesh
    const edges = new Map<string, number>()
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [0, 1, 2].map((e) => solidVertices[indices[t + e]])
      corners.forEach((from, e) => {
        const to = corners[(e + 1) % 3]
        const key = [Math.min(from, to), Math.max(from, to)].join()
        edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1))
      })
    }
    expect([...edges.values()].every((uses) => uses === 0)).toBe(true)
  })

  it('says which pocket in a pile cuts nothing', () => {
    const pockets = row(100, 0.05)
    pockets[40] = square(0, { vertices: new Float32Array([-5, 0, 0, 0, 5, 0]) })
    expect(build(binParams({ pockets })).mesh.skippedPockets).toEqual([40])
  })

  // Thousands of copies with an edge used to crash: 4,900 circles did, 2,500 did not. Those take
  // half a minute now, too long for here: `pnpm bench:pattern-cut 4900 --only=overlapping-chamfer`.
  it.each(['chamfer', 'fillet'] as const)('are cut as one with a %s around them', (style) => {
    const edge = { style, size: 1 }
    const params = binParams({ pockets: row(100, 0.05, { edge }) })
    const { mesh, solids } = build(params)
    expect(solids).toBe(2)
    expect(mesh.edgeLimits).toEqual([])
    // The same as one pocket as long as all of them, with that edge.
    const vertices = new Float32Array([-5, -5, 9.95, -5, 9.95, 5, -5, 5])
    const whole = binParams({ pockets: [square(-10, { vertices, edge })] })
    expect(lost(params)).toBeCloseTo(lost(whole), 1)
  })

  it('limits the edge of a pile alike where it leaves too thin a wall', () => {
    const edge = { style: 'chamfer', size: 1 } as const
    // A sharp slot joins the pile below and runs back up beside it, 1 mm away.
    const vertices = new Float32Array([-5, -8, 9, -8, 9, 5, 6, 5, 6, -6, 2, -6, 2, -4, -5, -4])
    const slot = square(-5.05, { vertices })
    const pockets = [...row(100, 0.05, { edge }), slot]
    const { mesh, solids } = build(binParams({ pockets }))
    expect(solids).toBe(3)
    expect(mesh.edgeLimits).toHaveLength(100)
    expect(new Set(mesh.edgeLimits.map(({ issue }) => issue))).toEqual(new Set(['thin']))
    expect(new Set(mesh.edgeLimits.map(({ size }) => size)).size).toBe(1)
  })

  it('cuts a pile with top edges sharp, as one', () => {
    const edge = { style: 'chamfer', size: 1 } as const
    const pockets = row(400, 0.02, { edge })
    const { mesh, solids } = build(binParams({ pockets }))
    expect(solids).toBe(2)
    expect(mesh.edgeLimits).toHaveLength(400)
    expect(edgeWarnings(binParams({ pockets }), mesh.edgeLimits)).toEqual([
      '400 shapes have too many pockets on or near them for their top edges. The top edges are left sharp.'
    ])
  })
})

describe('fitting edges in a pile', () => {
  /** Fit the edges, and count how often the solid's maker is asked something. */
  function fit(pockets: PocketSpec[]): {
    issues: Array<string | null>
    /** The size of each edge that isn't cut as it is set. */
    sizes: number[]
    warnings: string[]
    asked: number
    work: FitWork
  } {
    let asked = 0
    const ask = <T>(answer: T): T => {
      asked++
      return answer
    }
    const outline = ({ vertices: v }: PocketSpec): Array<[number, number]> =>
      Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2], v[i * 2 + 1]])
    const cuts: PocketCuts = {
      outlinesOf: (pocket) => ask([outline(pocket)]),
      losesTop: () => ask(false),
      canFollow: () => ask(true),
      clearsHoles: () => ask(null),
      stopOf: () => ask(null),
      outlinesOfAll: (all) => ask(all.map(outline)),
      stopsOf: () => ask(new Map())
    }
    const work = { pairs: 0, compared: 0, walls: 0 }
    const params = binParams({ pockets })
    const { limits } = fitEdges(params, cuts, work)
    const issueOf = new Map(limits.map(({ pocket, issue }) => [pocket, issue]))
    return {
      issues: pockets.map((_, i) => issueOf.get(i) ?? null),
      sizes: limits.map(({ size }) => size),
      warnings: edgeWarnings(params, limits),
      asked,
      work
    }
  }
  const edge = { style: 'fillet', size: 1 } as const

  it('keeps them on overlapping copies up to the limit', () => {
    expect(fit(row(300, 0.001, { edge })).issues.every((issue) => issue === null)).toBe(true)
  })

  /** Slots of 120 x 1 mm at 45 degrees, side by side 1 mm apart. Only their boxes overlap. */
  const slots = (count: number, size = 0.2): PocketSpec[] => {
    const [long, thin] = [60 * Math.SQRT1_2, 0.5 * Math.SQRT1_2]
    const corners = [
      [-long + thin, -long - thin],
      [long + thin, long - thin],
      [long - thin, long + thin],
      [-long - thin, -long + thin]
    ]
    const vertices = new Float32Array(corners.flat())
    const style = 'chamfer'
    return Array.from({ length: count }, (_, i) =>
      square(i * 2 * Math.SQRT2, { vertices, edge: { style, size } })
    )
  }

  it.each([1211, 5000, 50_000])('does nothing for pairs among %d slanted slots', (count) => {
    const { issues, work } = fit(slots(count))
    expect(new Set(issues)).toEqual(new Set([null]))
    // 30 others are level with each, twice: to count those on each other, and to fit.
    expect(work.compared).toBeLessThan(count * 61)
    expect(work.pairs).toBe(0)
  })

  it('works out only the slot on each side when their edges could meet', () => {
    const { issues, work } = fit(slots(1211, 0.5))
    expect(new Set(issues)).toEqual(new Set(['pocket']))
    expect(work.pairs).toBe(1210)
  })

  it.each<[string, (i: number) => Partial<PocketSpec>]>([
    ['on one spot', (i) => ({ posX: i * 1e-6 })],
    ['in one column', (i) => ({ posX: 0, posY: i * 20 })]
  ])('gives up in time on the most pockets a layout can hold, %s', (_, at) => {
    const pockets = Array.from({ length: 50_000 }, (_, i) => square(0, { edge, ...at(i) }))
    const { issues, warnings, work } = fit(pockets)
    expect(new Set(issues)).toEqual(new Set(['crowded']))
    expect(warnings).toEqual([
      '50000 shapes have too many pockets on or near them for their top edges. The top edges are left sharp.'
    ])
    expect(work.pairs).toBeLessThanOrEqual(FIT_LIMITS.pairs + 1)
    expect(work.compared).toBeLessThanOrEqual(FIT_LIMITS.compared + pockets.length)
  })

  it('has room for a dense grid of the most pockets a layout can hold', () => {
    const at = (i: number): Partial<PocketSpec> => ({
      posX: (i % 250) * 12,
      posY: Math.floor(i / 250) * 12
    })
    const pockets = Array.from({ length: 50_000 }, (_, i) => square(0, { edge, ...at(i) }))
    const { issues, work } = fit(pockets)
    expect(new Set(issues)).toEqual(new Set(['pocket']))
    expect(work.pairs).toBeLessThan(FIT_LIMITS.pairs / 5)
    expect(work.compared).toBeLessThan(FIT_LIMITS.compared / 5)
  })

  /** `count` pockets of 64 sides, spaced unevenly: hardly any two are the same way apart. */
  const round = (count: number, size: number): PocketSpec[] => {
    const corners = Array.from({ length: 64 }, (_, i) => {
      const angle = (i / 64) * Math.PI * 2
      return [5 * Math.cos(angle), 5 * Math.sin(angle)]
    })
    const vertices = new Float32Array(corners.flat())
    return Array.from({ length: count }, (_, i) => {
      const [column, line] = [i % 20, Math.floor(i / 20)]
      const posX = column * 12 + column ** 2 * 0.01 + column * line * 0.003
      const posY = line * 12 + line ** 2 * 0.013
      return square(posX, { vertices, posY, depth: 2000, edge: { style: 'chamfer', size } })
    })
  }

  /** Two pockets 10 mm apart with thousands of walls each, as a drawing can have. */
  const jagged = (size: number, teeth = 6400): PocketSpec[] => {
    const top = Array.from({ length: teeth }, (_, i) => [5 - i * 0.0015, 5 + (i % 2) * 0.01])
    const vertices = new Float32Array([[-5, -5], [5, -5], ...top].flat())
    return [0, 20].map((posX) =>
      square(posX, { vertices, depth: 2000, edge: { style: 'chamfer', size } })
    )
  }

  // These go through millions of walls, which takes seconds on a busy machine.
  const LONG = 60_000

  it(
    'gives up by the walls it goes through for edges no field of the app can set',
    () => {
      // As in a file written by hand: few pairs of pockets, and 4096 pairs of walls in each.
      const { issues, warnings, work } = fit(round(400, 1000))
      expect(new Set(issues)).toEqual(new Set(['oversized']))
      expect(warnings).toEqual([
        'Some top edges are too large to fit, so all are left sharp. Set each to 10 mm or less.'
      ])
      expect(work.pairs).toBeLessThan(FIT_LIMITS.pairs / 20)
      expect(work.walls).toBeGreaterThan(FIT_LIMITS.walls)
      expect(work.walls).toBeLessThan(FIT_LIMITS.walls * 1.01)
    },
    LONG
  )

  it(
    'gives up in the middle of one pair with very many walls',
    () => {
      const { issues, work } = fit(jagged(1000))
      expect(issues).toEqual(['oversized', 'oversized'])
      expect(work.walls).toBeGreaterThan(FIT_LIMITS.walls)
      expect(work.walls).toBeLessThan(FIT_LIMITS.walls * 1.01)
    },
    LONG
  )

  it(
    'leaves every edge off when only one is too large, and says which size fits',
    () => {
      const [large, small] = jagged(1000)
      const { issues, warnings } = fit([large, { ...small, edge }])
      expect(issues).toEqual(['oversized', 'oversized'])
      expect(warnings).toEqual([
        'Some top edges are too large to fit, so all are left sharp. Set each to 10 mm or less.'
      ])
      const alone = fit([
        { ...large, name: 'Cup' },
        { ...small, edge: undefined }
      ])
      expect(alone.warnings).toEqual([
        'Cup has a top edge too large to fit. It is left sharp. Set it to 10 mm or less.'
      ])
    },
    LONG
  )

  it(
    'fits larger edges just under the limit',
    () => {
      const { issues, sizes, work } = fit(jagged(1000, 4400))
      expect(issues).toEqual(['pocket', 'pocket'])
      for (const size of sizes) expect(size).toBeGreaterThan(4)
      expect(work.walls).toBeLessThan(FIT_LIMITS.walls)
      expect(work.walls).toBeGreaterThan(FIT_LIMITS.walls * 0.95)
    },
    LONG
  )

  it(
    'fits edges as large as the fields go to, however many walls that takes',
    () => {
      const { issues, work } = fit(jagged(10))
      expect(issues).toEqual(['pocket', 'pocket'])
      expect(work.walls).toBeGreaterThan(FIT_LIMITS.walls)
    },
    LONG
  )

  it('counts every wall of two pockets near each other, though few are close', () => {
    const { work } = fit(round(2, 0.9))
    expect(work.pairs).toBeGreaterThan(0)
    expect(work.walls).toBeGreaterThanOrEqual(2 * 64)
    expect(work.walls).toBeLessThan(64 * 64)
  })

  it('counts the pairs gone through to share the room out, though all are alike', () => {
    // Evenly spaced, so what is between two is measured once for all of them.
    const pockets = Array.from({ length: 500 }, (_, i) => square(i * 12, { edge }))
    const { work } = fit(pockets)
    expect(work.pairs).toBeGreaterThanOrEqual(499)
    expect(work.walls).toBeGreaterThanOrEqual(499)
  })

  it('fits larger edges too when there is little to go through', () => {
    const { issues, work } = fit(round(20, 1000))
    expect(new Set(issues)).toEqual(new Set(['pocket']))
    expect(work.walls).toBeLessThan(FIT_LIMITS.walls)
  })

  it('leaves them off past the limit, but not on a pocket that stands clear', () => {
    const count = 1000
    expect((count * (count - 1)) / 2).toBeGreaterThan(EDGE_PAIR_LIMIT)
    const clear = { ...square(0, { edge }), posY: 25 }
    const { issues, asked } = fit([...row(count, 0.001, { edge }), clear])
    expect(new Set(issues.slice(0, count))).toEqual(new Set(['crowded']))
    expect(issues[count]).toBeNull()
    expect(asked).toBeLessThan(20)
  })
})

describe('holes that run into each other', () => {
  it('are cut as one on a small grid', () => {
    const magnetHoles = { enabled: true, diameter: 6.5, depth: 2.4 }
    // Nine cells of 10 mm: the four holes of each are 6 mm apart.
    const small = binParams({ baseUnit: 10, widthUnits: 3, depthUnits: 3, magnetHoles })
    expect(holeSolids(small)).toBe(1)
    // The same holes on the standard grid stay apart.
    expect(holeSolids(binParams({ magnetHoles }))).toBe(16)
  })

  it('leave what cutting them one by one leaves', () => {
    const magnetHoles = { enabled: true, diameter: 6.5, depth: 2.4 }
    // Up to 7 cells the holes are too few to join. Each cell more loses the same.
    const of = (widthUnits: number): number =>
      lost(binParams({ baseUnit: 10, widthUnits, depthUnits: 1, magnetHoles }))
    const perCell = of(5) - of(4)
    expect(of(12) - of(5)).toBeCloseTo(7 * perCell, 1)
  })
})
