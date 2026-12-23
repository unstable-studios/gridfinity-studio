// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import Module from 'manifold-3d'
import type { BinMetadata, LayoutGroup, LayoutShape, SvgPathShape } from '@/layout-engine/types'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { CURVE_TOLERANCE } from '../curve-segments'
import { build3MFArrayBuffer } from '../export-baked'
import { shapeToPocketOutline } from '../pocket-vertices'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'

/** Pockets cut from path shapes: their holes, fill rules, scale and turn, as Manifold cuts them. */

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

const DEPTH = 5

function path(pathData: string, overrides: Partial<SvgPathShape> = {}): SvgPathShape {
  return {
    id: 'path',
    type: 'svgPath',
    x: 0,
    y: 0,
    rotation: 0,
    fill: '',
    stroke: '',
    strokeWidth: 1,
    groupId: 'bin',
    pathData,
    metadata: { name: 'Path 1', pocket: { depth: DEPTH, clearance: 0 } },
    ...overrides
  }
}

const bin = {
  id: 'bin',
  x: 0,
  y: 0,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '', stroke: '', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: false }
} as LayoutGroup & { metadata: BinMetadata }

function bake(shapes: LayoutShape[]): ReturnType<typeof buildBinCSG> {
  return buildBinCSG(buildBinParams(bin, shapes, DEFAULT_GRIDFINITY_CONFIG), manifold)
}

function volume({
  positions: p,
  indices
}: {
  positions: Float32Array
  indices: Uint32Array
}): number {
  let sum = 0
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
    sum +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])
  }
  return sum / 6
}

/** The area the shapes are cut to, from what the bin loses. */
function areaCut(...shapes: LayoutShape[]): number {
  return (volume(bake([])) - volume(bake(shapes))) / DEPTH
}

const FRAME = 'M-20 -20H20V20H-20Z'

describe('a pocket cut from a path', () => {
  it('leaves an island standing in a hole', () => {
    expect(areaCut(path(FRAME))).toBeCloseTo(1600, 0)
    // The hole runs the other way round, so it is one under the nonzero rule.
    expect(areaCut(path(`${FRAME}M-10 -10V10H10V-10Z`))).toBeCloseTo(1200, 0)
  })

  it('cuts what its fill rule fills, where outlines overlap or cross themselves', () => {
    const inner = `${FRAME}M-10 -10H10V10H-10Z`
    expect(areaCut(path(inner))).toBeCloseTo(1600, 0)
    expect(areaCut(path(inner, { fillRule: 'evenodd' }))).toBeCloseTo(1200, 0)
    // A bow tie: two triangles, 20 wide and 40 tall.
    expect(areaCut(path('M-20 -20L20 20V-20L-20 20Z'))).toBeCloseTo(800, 0)
  })

  it('grows by its clearance into the hole as well as outward', () => {
    const shape = path(`${FRAME}M-10 -10V10H10V-10Z`, {
      metadata: { pocket: { depth: DEPTH, clearance: 1 } }
    })
    // 42 × 42 with rounded corners, less an 18 × 18 island.
    expect(areaCut(shape)).toBeCloseTo(42 * 42 - (4 - Math.PI) - 18 * 18, 0)
  })

  it('cuts every part of a path', () => {
    expect(areaCut(path('M-20 0h10v10h-10zM10 0h10v10h-10z'))).toBeCloseTo(200, 0)
  })

  it('is scaled, then turned clockwise as on the canvas, about its origin', () => {
    // 10 right and 4 down from its origin on the canvas, y down.
    const { vertices } = shapeToPocketOutline(
      path('M0 0H10V4H0Z', { scaleX: 2, scaleY: 3, rotation: 90 })
    )!
    // 20 × 12 after scaling. A quarter turn clockwise puts right at down, and down at left.
    const xs = [...vertices].filter((_, i) => i % 2 === 0)
    const ys = [...vertices].filter((_, i) => i % 2 === 1)
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([-12, 0])
    expect([Math.min(...ys), Math.max(...ys)].map(Math.round)).toEqual([-20, 0])
  })

  it('stays as smooth when it is made larger', () => {
    const disc = path('M1 0A1 1 0 0 1 -1 0A1 1 0 0 1 1 0Z', { scaleX: 20, scaleY: 20 })
    const { vertices } = shapeToPocketOutline(disc)!
    for (let i = 0; i < vertices.length; i += 2) {
      const next = (i + 2) % vertices.length
      const middle = Math.hypot(
        (vertices[i] + vertices[next]) / 2,
        (vertices[i + 1] + vertices[next + 1]) / 2
      )
      expect(20 - middle).toBeLessThan(CURVE_TOLERANCE + 1e-3)
    }
  })

  it('gives each caller its own points: a bake takes them away', () => {
    const shape = path(FRAME)
    const first = shapeToPocketOutline(shape)!.vertices
    structuredClone(first, { transfer: [first.buffer] })
    expect(first).toHaveLength(0)
    expect(shapeToPocketOutline(shape)!.vertices).toHaveLength(8)
  })

  it('reports a path with nothing to cut, and still bakes the bin', () => {
    const shapes = ['', 'not a path', 'M0 0L10 10', 'M0 0'].map((data) => path(data))
    const baked = bake([...shapes, path(FRAME)])
    expect(baked.skippedPockets).toEqual([0, 1, 2, 3])
    expect((volume(bake([])) - volume(baked)) / DEPTH).toBeCloseTo(1600, 0)
  })

  it('exports as one closed solid', async () => {
    const ring = 'M20 0A20 20 0 0 1 -20 0A20 20 0 0 1 20 0ZM8 0A8 8 0 0 0 -8 0A8 8 0 0 0 8 0Z'
    const mesh = bake([
      path(ring, { x: -15 }),
      path('M0 0C30 40 -30 40 0 0Z', { x: 24, y: -20, rotation: 33 }),
      path('M-6 -6L6 6V-6L-6 6Z', { x: 30, y: 25 })
    ])
    const colors = new Float32Array(mesh.positions.length)
    const buffer = await build3MFArrayBuffer(
      new Map([['a', { mesh: { ...mesh, colors }, timestamp: 0, warnings: [] }]]),
      'bin'
    )
    const zip = await JSZip.loadAsync(buffer!)
    const xml = await zip.file('3D/3dmodel.model')!.async('string')
    const uses = new Map<string, number>()
    for (const [, a, b, c] of xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
      for (const edge of [`${a}>${b}`, `${b}>${c}`, `${c}>${a}`]) {
        uses.set(edge, (uses.get(edge) ?? 0) + 1)
      }
    }
    expect(uses.size).toBeGreaterThan(0)
    // Closed: every edge is used once each way.
    const open = [...uses].filter(
      ([edge, count]) => count !== 1 || uses.get(edge.split('>').reverse().join('>')) !== 1
    )
    expect(open).toEqual([])
  })
})
