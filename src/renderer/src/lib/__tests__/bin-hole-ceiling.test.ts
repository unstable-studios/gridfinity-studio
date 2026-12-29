// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import type { BinMetadata, LayoutGroup, LayoutShape } from '../../layout-engine/types'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { PocketEdge } from '../../../../shared/types/project'
import type { CSGBinParams } from '../../../../shared/types/worker'
import { buildBinCSG } from '../bin-csg-builder'
import type { CSGMesh } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { holesUnder } from '../pocket-holes'

/**
 * The holes under a bin as a printer makes them, measured on the finished mesh: it is cut into
 * layers at the heights a slicer cuts it, and each layer has to hold on to the one below.
 */

type Point = [number, number]

/** What this file uses of Manifold. */
interface Area {
  offset(by: number, join: 'Round', miterLimit: number, segments: number): Area
  subtract(other: Area): Area
  intersect(other: Area): Area
  rotate(degrees: number): Area
  simplify(within: number): Area
  translate(by: Point): Area
  decompose(): Area[]
  toPolygons(): Point[][]
  area(): number
}
interface Solid {
  slice(height: number): Area
  translate(by: [number, number, number]): Solid
  subtract(other: Solid): Solid
  intersect(other: Solid): Solid
  volume(): number
  status(): string
  genus(): number
  decompose(): Solid[]
}
interface Manifold3D {
  Manifold: { new (mesh: unknown): Solid; cube(size: [number, number, number], center: boolean): Solid } // prettier-ignore
  Mesh: new (mesh: object) => unknown
  CrossSection: { square(size: Point, center: boolean): Area }
}

let manifold: Manifold3D

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module as unknown as Manifold3D
})

const hole = (diameter: number, depth: number): CSGBinParams['magnetHoles'] => ({
  enabled: true,
  diameter,
  depth
})
const none = { enabled: false, diameter: 3, depth: 6 }

function binParams(over: Partial<CSGBinParams> = {}): CSGBinParams {
  return {
    widthUnits: 1,
    depthUnits: 1,
    heightUnits: 3,
    baseUnit: 42,
    unitHeight: 7,
    tolerance: 0.5,
    hasLip: true,
    magnetHoles: hole(6.5, 2.4),
    screwHoles: hole(3, 6),
    pockets: [],
    ...over
  }
}

/**
 * The solid a slicer reads: corners joined by the vertex of the solid they came from. Manifold
 * refuses one that isn't closed.
 */
function solidOf({ positions, indices, solidVertices }: CSGMesh): Solid {
  const vertices = new Float32Array((solidVertices.reduce((a, b) => Math.max(a, b), 0) + 1) * 3)
  solidVertices.forEach((vertex, i) =>
    vertices.set(positions.subarray(i * 3, i * 3 + 3), vertex * 3)
  )
  const triVerts = indices.map((corner) => solidVertices[corner])
  const solid = new manifold.Manifold(
    new manifold.Mesh({ numProp: 3, vertProperties: vertices, triVerts })
  )
  expect(solid.status()).toBe('NoError')
  return solid
}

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

/** The usual layer height and line width, in mm. */
const LAYER = 0.2
const LINE = 0.4

/** Where a line along x at height `y` is inside the area, from left to right. */
function spans(area: Area, y: number): Point[] {
  const at = area
    .toPolygons()
    .flatMap((polygon) =>
      polygon.flatMap(([bx, by], i) => {
        const [ax, ay] = polygon[(i || polygon.length) - 1]
        return ay > y === by > y ? [] : [ax + ((y - ay) / (by - ay)) * (bx - ax)]
      })
    )
    .sort((a, b) => a - b)
  return at.flatMap((x, i): Point[] => (i % 2 === 0 ? [[x, at[i + 1]]] : []))
}

const isIn = (area: Area, [x, y]: Point): boolean =>
  spans(area, y).some(([from, to]) => x > from && x < to)

/**
 * Whether the line a printer draws along the edge of an opening holds on to the layer below:
 * wherever it is over air, it goes from solid to solid, and turns by less than a right angle.
 */
function edgeHolds(opening: Area, air: Area): boolean {
  return opening
    .offset(LINE / 2, 'Round', 2, 128)
    .simplify(1e-3)
    .toPolygons()
    .every((loop) => {
      const steps = loop.flatMap((from, i): Array<{ middle: Point; angle: number }> => {
        const to = loop[(i + 1) % loop.length]
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
        const count = Math.ceil(Math.hypot(dx, dy) / 0.05)
        return Array.from({ length: count }, (_, n) => {
          const along = (n + 0.5) / count
          return {
            middle: [from[0] + dx * along, from[1] + dy * along],
            angle: Math.atan2(dy, dx)
          }
        })
      })
      const over = steps.map(({ middle }) => isIn(air, middle))
      const start = over.indexOf(false)
      if (start < 0) return false
      let turned = 0
      return steps.every((_, n) => {
        const [last, next] = [(start + n) % steps.length, (start + n + 1) % steps.length]
        if (!over[next] || !over[last]) turned = 0
        else {
          const turn = steps[next].angle - steps[last].angle
          turned += Math.atan2(Math.sin(turn), Math.cos(turn))
        }
        return Math.abs(turned) < Math.PI / 2
      })
    })
}

/**
 * Whether one direction can be found in which every straight line over a part of a layer goes
 * on from solid plastic to solid plastic, with no opening in between.
 */
function bridges(part: Area, opening: Area, air: Area): boolean {
  return Array.from({ length: 36 }, (_, i) => i * 5).some((degrees) => {
    const [turned, open, over] = [part, opening, air].map((area) => area.rotate(degrees))
    const ys = turned.toPolygons().flatMap((polygon) => polygon.map(([, y]) => y))
    const low = Math.min(...ys)
    const lines = Math.ceil((Math.max(...ys) - low) / 0.05)
    return Array.from({ length: lines }, (_, n) => low + (n + 0.503) * 0.05).every((y) => {
      const gaps = spans(over, y)
      const openings = spans(open, y)
      return spans(turned, y).every(([from, to]) => {
        const middle = (from + to) / 2
        const gap = gaps.find((one) => one[0] < middle && one[1] > middle)
        return !gap || openings.every((one) => one[1] <= gap[0] || one[0] >= gap[1])
      })
    })
  })
}

/** The heights, in mm, at which a layer over the hole at `at` doesn't hold on to the one below. */
function sagging(mesh: CSGMesh, at: Point, reach: number): string[] {
  const solid = solidOf(mesh)
  const around = manifold.CrossSection.square([2 * reach, 2 * reach], true).translate(at)
  const found: string[] = []
  let air: Area | null = null
  for (let layer = 0; layer * LAYER < 9; layer++) {
    const opening = around.subtract(solid.slice((layer + 0.5) * LAYER))
    if (air && opening.area() < air.area() - 1e-3) {
      const below = air
      const printed = below.subtract(opening)
      const rest = opening.area() > 0 ? printed.subtract(opening.offset(LINE, 'Round', 2, 128)) : printed // prettier-ignore
      const holds =
        edgeHolds(opening, below) &&
        rest
          .decompose()
          .filter((part) => part.area() > 1e-3)
          .every((part) => bridges(part, opening, below))
      if (!holds) found.push((layer * LAYER).toFixed(1))
    }
    air = opening
  }
  return found
}

/** Magnet holes and screw holes, by what is special about them. */
const SIZES: Array<[string, CSGBinParams['magnetHoles'], CSGBinParams['screwHoles']]> = [
  ['the usual sizes', hole(6.5, 2.4), hole(3, 6)],
  ['a screw that passes through', hole(6.5, 2.4), hole(3.4, 6)],
  ['a square whose corners are past the magnet', hole(6.5, 2.4), hole(5.6, 6)],
  ['a screw hole nearly as wide as the magnet', hole(6.5, 2.4), hole(6.3, 6)],
  ['a screw hole as wide as the magnet', hole(6.5, 2.4), hole(6.5, 6)],
  ['a screw hole wider than the magnet', hole(5, 2.4), hole(6.5, 6)],
  ['a screw hole wider than a deeper magnet', hole(3, 4), hole(6.5, 2)],
  ['magnets deeper than the base', hole(6.5, 6), hole(3, 8)],
  ['screw holes as deep as the magnet', hole(6.5, 2.4), hole(3, 2.4)],
  ['screw holes one layer deeper', hole(6.5, 2.4), hole(3, 2.6)],
  ['screw holes two layers deeper', hole(6.5, 2.4), hole(3, 2.8)],
  ['screw holes three layers deeper', hole(6.5, 2.4), hole(3, 3)],
  ['a small screw', hole(6.5, 2.4), hole(1, 6)],
  ['magnets only', hole(6.5, 2.4), none],
  ['screws only', none, hole(3, 6)]
]

describe.each(SIZES)('the holes under a bin with %s', (_what, magnetHoles, screwHoles) => {
  const bins: Array<[string, Partial<CSGBinParams>]> = [
    ['solid', {}],
    ['hollow', { hollow: true }],
    ['on inches', { baseUnit: 25.4, widthUnits: 2, hasLip: false }]
  ]
  it.each(bins)('print without support: %s', (_which, over) => {
    const params = binParams({ magnetHoles, screwHoles, ...over })
    const mesh = buildBinCSG(params, manifold)
    expect(openEdges(mesh)).toBe(0)
    expect(solidOf(mesh).decompose()).toHaveLength(1)
    expect(solidOf(mesh).genus()).toBe(0)
    const at = (params.widthUnits * params.baseUnit) / 2 - 8
    const deep = params.baseUnit / 2 - 8
    for (const sides of [
      [at, deep],
      [-at, -deep]
    ] as Point[]) {
      // prettier-ignore
      expect(sagging(mesh, sides, 3.8)).toEqual([])
    }
  })
})

describe('the ceiling over a magnet with a screw above it', () => {
  /** How large the opening around the hole at 13, 13 is at height `z`, in mm². */
  const opening = (params: CSGBinParams, z: number): number => {
    const around = manifold.CrossSection.square([7.6, 7.6], true).translate([13, 13])
    return around.subtract(solidOf(buildBinCSG(params, manifold)).slice(z)).area()
  }
  const circle = (radius: number): number => Math.PI * radius ** 2
  /** A slot of `2 * half` mm across a circle. */
  const slot = (radius: number, half: number): number =>
    2 * (half * Math.sqrt(radius ** 2 - half ** 2) + radius ** 2 * Math.asin(half / radius))

  it('is a slot, then a square, then the round hole, each step 0.2 mm high', () => {
    const params = binParams()
    const steps: Point[] = [
      [2.35, circle(3.25)],
      [2.45, slot(3.25, 1.5)],
      [2.55, slot(3.25, 1.5)],
      [2.65, 9],
      [2.75, 9],
      [2.85, circle(1.5)],
      [5.95, circle(1.5)],
      [6.05, 0]
    ]
    for (const [z, area] of steps) {
      expect(Math.abs(opening(params, z) - area), `${z} mm up`).toBeLessThan(0.1)
    }
  })

  it('goes no higher than the screw hole', () => {
    for (const depth of [2.45, 2.5, 2.7]) {
      const params = binParams({ screwHoles: hole(3, depth) })
      expect(opening(params, depth - 0.02)).toBeGreaterThan(8)
      expect(opening(params, depth + 0.02)).toBe(0)
    }
  })
})

describe('a pocket on Auto depth beside a screw hole, over the magnet under it', () => {
  // In a bin of one unit, a hole is 13 mm from the middle each way. The pocket's left side, with
  // its clearance, is `from` mm to the right of that.
  const depthsAt = (
    from: number,
    [magnet, screw]: [CSGBinParams['magnetHoles'], CSGBinParams['screwHoles']],
    edge?: PocketEdge
  ): { params: CSGBinParams; alone: CSGBinParams } => {
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, magnetHoles: magnet, screwHoles: screw }
    const bin = {
      metadata: { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: false }
    } as unknown as LayoutGroup & { metadata: BinMetadata }
    const shape = {
      id: 'slot',
      type: 'rect',
      x: -13 + from + 0.25 + 5,
      y: 13,
      width: 10,
      height: 8,
      rotation: 0,
      metadata: { pocket: { clearance: 0.25, ...(edge && { edge }) } }
    } as unknown as LayoutShape
    const params = buildBinParams(bin, [shape], config)
    return { params, alone: { ...params, pockets: [] } }
  }
  const DEEP: [CSGBinParams['magnetHoles'], CSGBinParams['screwHoles']] = [hole(6.5, 6), hole(3, 8)]

  /** What of the pocket is less than 1 mm over a hole, in mm³. */
  const tooClose = ({ params, alone }: ReturnType<typeof depthsAt>): number => {
    const whole = solidOf(buildBinCSG(alone, manifold))
    const pocket = whole.subtract(solidOf(buildBinCSG(params, manifold)))
    expect(pocket.volume()).toBeGreaterThan(100)
    const inside = manifold.Manifold.cube([34, 34, 18], true).translate([0, 0, 9])
    const holes = inside.subtract(whole)
    // Raised bit by bit, so no part of the 1 mm is passed over.
    return [0.25, 0.5, 0.75, 0.999].reduce(
      (sum, up) => sum + holes.translate([0, 0, up]).intersect(pocket).volume(),
      0
    )
  }

  it.each([
    [1.4, 'the screw hole', 9],
    [1.6, 'the square', 7.4],
    [2.2, 'the slot', 7.2],
    [3.3, 'the base', 5.95]
  ])('from %f mm out stops 1 mm above %s', (from, _what, floorZ) => {
    const bin = depthsAt(from, DEEP)
    expect(holesUnder(bin.params.pockets[0], bin.params).floorZ).toBeCloseTo(floorZ, 6)
    expect(tooClose(bin)).toBeLessThan(1e-6)
  })

  it('and so does its top edge', () => {
    for (const style of ['chamfer', 'fillet'] as const) {
      for (const from of [1.6, 2.2, 3.3, 5]) {
        expect(tooClose(depthsAt(from, DEEP, { style, size: 20 })), `${style}, ${from}`).toBeLessThan(1e-6) // prettier-ignore
      }
    }
  })

  it('is as deep as before with the usual sizes, where the steps are inside the base', () => {
    const usual = [hole(6.5, 2.4), hole(3, 6)] as typeof DEEP
    expect(depthsAt(1.4, usual).params.pockets[0].depth).toBe(14)
    expect(depthsAt(1.6, usual).params.pockets[0].depth).toBe(depthsAt(9, usual).params.pockets[0].depth) // prettier-ignore
  })
})

describe('a hole with a size of 0, which only a file can hold', () => {
  const NO_HOLE: Array<[string, CSGBinParams['magnetHoles']]> = [
    ['no diameter', hole(0, 4)],
    ['no depth', hole(5, 0)],
    ['neither', hole(0, 0)]
  ]
  it.each(NO_HOLE)('is as if it were off: %s', (_what, zero) => {
    const usual = binParams()
    const pairs: Array<[Partial<CSGBinParams>, Partial<CSGBinParams>]> = [
      [{ magnetHoles: zero }, { magnetHoles: none }],
      [{ screwHoles: zero }, { screwHoles: none }],
      [
        { magnetHoles: zero, screwHoles: zero },
        { magnetHoles: none, screwHoles: none }
      ]
    ]
    for (const [withZero, withNone] of pairs) {
      for (const over of [{}, { hollow: true }]) {
        const mesh = buildBinCSG({ ...usual, ...over, ...withZero }, manifold)
        expect(openEdges(mesh)).toBe(0)
        const off = solidOf(buildBinCSG({ ...usual, ...over, ...withNone }, manifold))
        expect(solidOf(mesh).volume()).toBeCloseTo(off.volume(), 6)
      }
    }
  })
})

it('stays closed where the holes of a small grid run into each other', () => {
  for (const baseUnit of [10, 12, 17, 20]) {
    for (const screwHoles of [hole(3, 6), hole(5.6, 6), hole(8, 2)]) {
      const params = binParams({ baseUnit, widthUnits: 4, depthUnits: 5, screwHoles })
      expect(openEdges(buildBinCSG(params, manifold)), `${baseUnit} mm`).toBe(0)
    }
  }
}, 60_000)
