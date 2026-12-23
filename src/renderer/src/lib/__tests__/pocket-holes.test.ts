// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import type { BinMetadata, LayoutGroup, LayoutShape } from '../../layout-engine/types'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type { GridfinityConfig, PocketEdge } from '../../../../shared/types/project'
import type { CSGBinParams } from '../../../../shared/types/worker'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { edgeWarnings } from '../fit-edges'
import { binPocketShapes } from '../pattern-pockets'
import { holesUnder, overAnyHole } from '../pocket-holes'

/** Auto pockets over screw and magnet holes, from the layout to the finished solid. */

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

const config = (holes: { screw?: number; magnet?: number }): GridfinityConfig => ({
  ...DEFAULT_GRIDFINITY_CONFIG,
  magnetHoles: { enabled: holes.magnet !== undefined, diameter: 6.5, depth: holes.magnet ?? 2.4 },
  screwHoles: { enabled: holes.screw !== undefined, diameter: 3, depth: holes.screw ?? 6 }
})
const SCREWS = config({ screw: 6 })

const bin = (heightUnits = 3): LayoutGroup & { metadata: BinMetadata } =>
  ({
    id: 'bin',
    x: 0,
    y: 84,
    width: 84,
    height: 84,
    childIds: [],
    metadata: { type: 'bin', name: 'Bin 1', widthUnits: 2, depthUnits: 2, heightUnits, hasLip: true } // prettier-ignore
  }) as unknown as LayoutGroup & { metadata: BinMetadata }

/** A 20 × 10 mm pocket on Auto at (x, y) from the bin's center, unless told otherwise. */
const shape = (over: Record<string, unknown> = {}, pocket = {}): LayoutShape =>
  ({
    id: 'slot',
    type: 'rect',
    x: 0,
    y: 0,
    width: 20,
    height: 10,
    rotation: 0,
    groupId: 'bin',
    metadata: { name: 'Slot', pocket: { clearance: 0.25, ...pocket } },
    ...over
  }) as unknown as LayoutShape

const depthOf = (over: Record<string, unknown>, holes = SCREWS, pocket = {}): number =>
  buildBinParams(bin(), [shape(over, pocket)], holes).pockets[0].depth

/** The bin is 21 mm high. In a 2 × 2 bin, holes are 8 and 34 mm from the center each way. */
const STANDARD = computeDefaultPocketDepth(3, 7)
const OVER_SCREW = 14

/** How much of the solid faces down at height z, in mm²: the ends of holes that are closed. */
function ceilingAt(shapes: LayoutShape[], holes: GridfinityConfig, z: number): number {
  const { positions, indices } = buildBinCSG(buildBinParams(bin(), shapes, holes), manifold)
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => positions.subarray(indices[t + i] * 3).subarray(0, 3))
    if (![a, b, c].every((corner) => Math.abs(corner[2] - z) < 1e-4)) continue
    area -= Math.min(0, (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
  }
  return area
}

/** The height of the lowest surface over a hole at (x, y), above the hole's own top at 6 mm. */
function leastAbove(params: CSGBinParams, x: number, y: number, radius: number): number {
  const { positions, indices } = buildBinCSG(params, manifold)
  let least = Infinity
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * 2 * Math.PI
    const [px, py] = [x + (radius - 1e-3) * Math.cos(angle), y + (radius - 1e-3) * Math.sin(angle)]
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((n) => positions.subarray(indices[t + n] * 3))
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      if (area < 1e-9) continue
      const v = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area
      const w = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area
      if (v < 0 || w < 0 || v + w > 1) continue
      const z = a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2])
      if (z > 6.0001) least = Math.min(least, z)
    }
  }
  return least
}

describe('a pocket on Auto depth', () => {
  it('leaves 1 mm of floor above a screw hole, and does not open it', () => {
    expect(depthOf({ x: 8, y: 8 })).toBe(OVER_SCREW)
    const closed = ceilingAt([], SCREWS, 6)
    expect(closed).toBeGreaterThan(100)
    expect(ceilingAt([shape({ x: 8, y: 8 })], SCREWS, 6)).toBeCloseTo(closed, 3)
    // A pocket with a set depth does open it.
    expect(ceilingAt([shape({ x: 8, y: 8 }, { depth: STANDARD })], SCREWS, 6)).toBeLessThan(closed)
  })

  it('keeps its depth beside the holes, and in a bin without them', () => {
    expect(STANDARD).toBeGreaterThan(OVER_SCREW)
    expect(depthOf({ x: 21, y: 21 })).toBe(STANDARD)
    expect(depthOf({ x: 8, y: 8 }, config({}))).toBe(STANDARD)
    expect(depthOf({ x: 8, y: 8 }, config({ magnet: 2.4 }))).toBe(STANDARD)
  })

  it('counts its clearance', () => {
    // Its side is 10 mm from its center, and the hole's 9.5 mm from the bin's.
    const at = { x: 19.7, y: 8 }
    expect(depthOf(at, SCREWS, { clearance: 0.1 })).toBe(STANDARD)
    expect(depthOf(at, SCREWS, { clearance: 0.25 })).toBe(OVER_SCREW)
  })

  it('follows its outline as it is turned, not the box around it', () => {
    const slot = { x: 21, y: 21, width: 34, height: 2 }
    expect(depthOf(slot)).toBe(STANDARD)
    expect(depthOf({ ...slot, rotation: 45 })).toBe(OVER_SCREW)
    // The box around a circle covers the hole, the circle does not.
    const circle = { type: 'circle', x: 21, y: 21, radiusX: 16, radiusY: 16 }
    expect(depthOf(circle)).toBe(STANDARD)
    expect(depthOf({ ...circle, radiusX: 17, radiusY: 17 })).toBe(OVER_SCREW)
  })

  it('keeps its depth when the hole is under a part left standing in it', () => {
    const square = (r: number): string => `M${-r} ${-r}H${r}V${r}H${-r}Z`
    const ring = { type: 'svgPath', x: 8, y: 8, pathData: square(7) + square(3) }
    expect(depthOf({ ...ring, fillRule: 'evenodd' })).toBe(STANDARD)
    expect(depthOf({ ...ring, fillRule: 'nonzero' })).toBe(OVER_SCREW)
  })

  it('goes by each copy of a pattern, and each of the pockets that overlap', () => {
    const axes = [{ direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'pitch', value: 13, measure: 'center' } }] // prettier-ignore
    const source = shape({ x: 8, y: 8, width: 6, height: 6 })
    const layout = {
      shapes: [source],
      groups: [bin()],
      patterns: [{ id: 'row', sourceId: 'slot', groupId: 'bin', axes }]
    } as unknown as Parameters<typeof binPocketShapes>[1]
    const options = { shapeExtent: () => ({ width: 6, height: 6 }) } as unknown as Parameters<
      typeof binPocketShapes
    >[2]
    const copies = buildBinParams(bin(), binPocketShapes('bin', layout, options), SCREWS).pockets
    expect(copies.map(({ depth }) => depth)).toEqual([OVER_SCREW, STANDARD])

    const overlapping = [source, shape({ id: 'next', x: 16, y: 8, width: 12, height: 6 })]
    const { pockets } = buildBinParams(bin(), overlapping, SCREWS)
    expect(pockets.map(({ depth }) => depth)).toEqual([OVER_SCREW, STANDARD])
    expect(ceilingAt(overlapping, SCREWS, 6)).toBeCloseTo(ceilingAt([], SCREWS, 6), 3)
  })

  it('goes by the kind of hole it is over', () => {
    // Beside the screw hole, over the edge of the wider magnet hole around it.
    const beside = { x: 21, y: 8 }
    expect(depthOf(beside, config({ screw: 6, magnet: 2.4 }))).toBe(STANDARD)
    expect(depthOf(beside, config({ screw: 6, magnet: 8 }))).toBe(12)
    expect(depthOf({ x: 8, y: 8 }, config({ screw: 6, magnet: 5.5 }))).toBe(OVER_SCREW)
  })

  it('keeps its depth beside a hole, and its edge is cut smaller to leave 1 mm above it', () => {
    // A pocket whose cut side is `gap` from the hole at (8, 8).
    const beside = (gap: number, edge?: PocketEdge, pocket = {}): LayoutShape =>
      shape({ x: 8 + 1.5 + gap + 0.25 + 5, y: 8, width: 10, height: 10 }, { edge, ...pocket })
    const cases: Array<[number, number, PocketEdge, object?]> = [
      [1, 0.1, { style: 'chamfer', size: 0.3 }],
      [1, 0.3, { style: 'fillet', size: 0.9 }],
      [2, 0.1, { style: 'chamfer', size: 8 }],
      [2, 0.03, { style: 'fillet', size: 8 }],
      [2, 0.5, { style: 'chamfer', size: 8 }],
      [3, 0.1, { style: 'chamfer', size: 10 }, { depth: 15 }],
      [3, 0.1, { style: 'chamfer', size: 15 }],
      [3, 0.03, { style: 'fillet', size: 15 }, { depth: 15 }]
    ]
    for (const [heightUnits, gap, edge, set] of cases) {
      const params = buildBinParams(bin(heightUnits), [beside(gap, edge, set)], SCREWS)
      const plain = buildBinParams(bin(heightUnits), [beside(gap, undefined, set)], SCREWS)
      expect(params.pockets[0].depth).toBe(plain.pockets[0].depth)
      // The solid has Y the other way up from the canvas.
      expect(leastAbove(params, 8, -8, 1.5) - 6).toBeGreaterThan(0.995)
      const { edgeLimits } = buildBinCSG(params, manifold)
      if (edge.size === 10) {
        // It ends high above the hole.
        expect(edgeLimits).toEqual([])
        continue
      }
      expect(edgeLimits).toMatchObject([{ issue: 'hole', wanted: edge }])
      expect(edgeLimits[0].size).toBeGreaterThanOrEqual(0.1)
    }
    const small = buildBinParams(bin(1), [beside(0.1, { style: 'chamfer', size: 0.3 })], SCREWS)
    expect(edgeWarnings(small, buildBinCSG(small, manifold).edgeLimits)).toEqual([
      'Bin 1: Slot is too close to a hole for its 0.3 mm chamfer. The top edge is cut at 0.1 mm.'
    ])
  })

  it('tells when copies, or pockets that overlap, are cut to different depths', () => {
    const over = shape({ x: 8, y: 8, width: 6, height: 6 })
    const uneven = (shapes: LayoutShape[]): boolean[] => {
      const params = buildBinParams(bin(), shapes, SCREWS)
      return [params.unevenCopies === true, buildBinCSG(params, manifold).unevenOverlap]
    }
    const copy = { ...over, id: 'slot@1', x: 21 }
    expect(uneven([over, copy])).toEqual([true, false])
    expect(uneven([over, { ...copy, x: 34 }])).toEqual([false, false])
    const next = (x: number, pocket = {}): LayoutShape => shape({ id: 'next', x, y: 8, width: 12, height: 6 }, pocket) // prettier-ignore
    expect(uneven([over, next(16)])).toEqual([false, true])
    expect(uneven([over, next(21)])).toEqual([false, false])
    // A depth that was set is no surprise.
    expect(uneven([over, next(16, { depth: 5 })])).toEqual([false, false])
    // The boxes around them overlap, the pockets do not.
    const corner = { type: 'polygon', points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }] } // prettier-ignore
    expect(uneven([shape({ x: 8, y: 8, width: 6, height: 6 }), shape({ id: 'next', x: 16, y: -6, ...corner })])).toEqual([false, false]) // prettier-ignore
  })

  it('is the least there is in a bin with no room above the holes', () => {
    const { pockets } = buildBinParams(bin(1), [shape({ x: 8, y: 8 })], SCREWS)
    expect(pockets[0].depth).toBe(0.1)
  })
})

describe('a pocket with a set depth', () => {
  it('keeps it over a hole', () => {
    expect(depthOf({ x: 8, y: 8 }, SCREWS, { depth: 15 })).toBe(15)
  })
})

type Outline = Array<[number, number]>

/** Every hole compared with every side, whatever that takes. */
function overAnyHoleSimply(
  outlines: Outline[],
  reach: number,
  size: { widthUnits: number; depthUnits: number; baseUnit: number },
  evenOdd: boolean
): boolean {
  const centers = (units: number): number[] =>
    Array.from({ length: units }, (_, i) => size.baseUnit * (i - units / 2)).flatMap((edge) => [
      edge + 8,
      edge + size.baseUnit - 8
    ])
  return centers(size.widthUnits).some((x) =>
    centers(size.depthUnits).some((y) => {
      let winding = 0
      let crossings = 0
      for (const outline of outlines) {
        for (let i = 0; i < outline.length; i++) {
          const [ax, ay] = outline[i]
          const [bx, by] = outline[(i + 1) % outline.length]
          const [dx, dy] = [bx - ax, by - ay]
          const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)
          const t = Math.min(1, Math.max(0, along))
          if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < reach) return true
          if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) {
            crossings++
            winding += by > ay ? 1 : -1
          }
        }
      }
      return evenOdd ? crossings % 2 === 1 : winding !== 0
    })
  )
}

describe('finding the holes under a pocket', () => {
  it('gives what comparing every hole with every side gives', () => {
    let seed = 731
    const random = (from: number, to: number): number => {
      seed = (seed * 48271) % 2147483647
      return from + ((to - from) * seed) / 2147483647
    }
    const whole = (from: number, to: number): number => Math.floor(random(from, to + 1))
    const answers = { true: 0, false: 0 }
    for (let n = 0; n < 5000; n++) {
      const size = { widthUnits: whole(1, 6), depthUnits: whole(1, 6), baseUnit: whole(0, 4) ? 42 : random(5, 60) } // prettier-ignore
      const [x, y] = [size.widthUnits, size.depthUnits].map((units) => random(-25, 25) * units)
      const reach = random(20, 100)
      const outlines = Array.from({ length: whole(1, 3) }, (): Outline =>
        // Points in any order, so sides are long and cross. Some lie in line with the holes.
        Array.from({ length: whole(3, 9) }, () =>
          whole(0, 3) === 0
            ? [21 * whole(-6, 6) - 8, 21 * whole(-6, 6) + 8]
            : [x + (random(-1, 1) * reach) / whole(1, 8), y + (random(-1, 1) * reach) / whole(1, 8)]
        )
      )
      const near = n % 2 === 0 ? random(0.01, 1) : random(1, 5)
      const evenOdd = whole(0, 1) === 1
      // Small ones too, or nearly all would be over a hole.
      const shrink = n % 3 === 0 ? 1 : 0.1
      const placed = outlines.map((outline) =>
        outline.map(([px, py]): [number, number] => [x + (px - x) * shrink, y + (py - y) * shrink])
      )
      const expected = overAnyHoleSimply(placed, near, size, evenOdd)
      expect(overAnyHole(placed, near, size, evenOdd).over).toBe(expected)
      answers[`${expected}`]++
    }
    expect(Math.min(answers.true, answers.false)).toBeGreaterThan(1000)
  })

  it('compares each side with few holes, in the largest bin that is built', () => {
    // A thin frame along the bin's sides: around every hole, and over none.
    const frame = (width: number, depth: number, points: number): Outline[] =>
      [1, 2].map((inset) => {
        const [hw, hd] = [width * 21 - inset, depth * 21 - inset]
        const corners: Outline = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] // prettier-ignore
        const each = points / 8
        return corners.flatMap(([ax, ay], i) => {
          const [bx, by] = corners[(i + 1) % 4]
          return Array.from({ length: each }, (_, n): [number, number] => [
            ax + ((bx - ax) * n) / each,
            ay + ((by - ay) * n) / each
          ])
        })
      })
    for (const [widthUnits, depthUnits] of [
      [32, 32],
      [1, 1024],
      [1024, 1]
    ]) {
      // prettier-ignore
      const size = { widthUnits, depthUnits, baseUnit: 42 }
      const points = 8000
      const { over, steps } = overAnyHole(frame(widthUnits, depthUnits, points), 1.75, size, true)
      expect(over).toBe(false)
      const holes = 4 * widthUnits * depthUnits
      expect(steps).toBeLessThan(2 * points + 2 * holes)
    }
  })

  it('reads no outline in a bin too large to build', () => {
    const [pocket] = buildBinParams(bin(), [shape({ x: 21, y: 21 })], SCREWS).pockets
    const unread = new Proxy(pocket, {
      get: () => {
        throw new Error('The outline was read')
      }
    })
    const size = { ...SCREWS, widthUnits: 1_000_000, depthUnits: 1_000_000, heightUnits: 3 }
    expect(holesUnder(unread, size)).toEqual({ floorZ: 7, opens: false })
  })
})
