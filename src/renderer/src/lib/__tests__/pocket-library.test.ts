// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import Module from 'manifold-3d'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { build3MFArrayBuffer } from '../export-baked'
import {
  POCKET_LIBRARY,
  outlineBox,
  outlineShape,
  sizeText,
  type LibraryItem
} from '../pocket-library'
import { SHAPE_STYLE } from '../shape-style'

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

type Point = [number, number]

const BIN_HEIGHT = 21

/** The corners of the floor of the one pocket in a 1×1 bin: as Preview shows it, and exported. */
async function cutFloor(item: LibraryItem, turned: boolean): Promise<Record<string, Point[]>> {
  const bin = {
    metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
  } as LayoutGroup & { metadata: BinMetadata }
  const shape: LayoutShape = {
    ...SHAPE_STYLE,
    ...outlineShape(item.outline, turned),
    id: 'pocket',
    x: 0,
    y: 0,
    groupId: 'bin',
    metadata: { pocket: { depth: item.depth, clearance: item.clearance } }
  }
  const params = buildBinParams(bin, [shape], DEFAULT_GRIDFINITY_CONFIG)
  const mesh = { ...buildBinCSG(params, manifold), colors: new Float32Array(0) }
  const preview: Point[] = []
  const onFloor = (z: number): boolean => Math.abs(z - (BIN_HEIGHT - item.depth)) < 1e-3
  for (let i = 0; i < mesh.positions.length; i += 3) {
    if (onFloor(mesh.positions[i + 2])) preview.push([mesh.positions[i], mesh.positions[i + 1]])
  }
  const buffer = await build3MFArrayBuffer(
    new Map([['bin', { mesh, timestamp: 0, warnings: [] }]]),
    'bin'
  )
  const xml = await (await JSZip.loadAsync(buffer!)).file('3D/3dmodel.model')!.async('string')
  const exported = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)]
    .filter((m) => onFloor(Number(m[3])))
    .map((m): Point => [Number(m[1]), Number(m[2])])
  return { preview, exported }
}

/** How wide the points are, measured along the direction at `degrees`. */
function widthAlong(points: Point[], degrees: number): number {
  const angle = (degrees * Math.PI) / 180
  const reach = points.map(([x, y]) => x * Math.cos(angle) + y * Math.sin(angle))
  return Math.max(...reach) - Math.min(...reach)
}

describe('POCKET_LIBRARY', () => {
  it.each(POCKET_LIBRARY.map((item) => [item.name, item] as const))(
    '%s has a size, a depth, a clearance and a source',
    (_, item) => {
      const { width, height } = outlineBox(item.outline, false)
      expect(Math.min(width, height, item.depth, item.clearance)).toBeGreaterThan(0)
      expect(item.source.title).not.toBe('')
      expect(new URL(item.source.url).protocol).toBe('https:')
      expect(sizeText(item.outline)).toMatch(/mm/)
    }
  )

  it('has no two items with one id or name', () => {
    expect(new Set(POCKET_LIBRARY.map((item) => item.id)).size).toBe(POCKET_LIBRARY.length)
    expect(new Set(POCKET_LIBRARY.map((item) => item.name)).size).toBe(POCKET_LIBRARY.length)
  })

  it.each(
    POCKET_LIBRARY.flatMap((item) => [
      [item.name, 'upright', item, false] as const,
      [item.name, 'turned', item, true] as const
    ])
  )('cuts %s, %s, to its size and one clearance on each side', async (_, _way, item, turned) => {
    const size = outlineBox(item.outline, turned)
    for (const [where, floor] of Object.entries(await cutFloor(item, turned))) {
      expect(floor.length, where).toBeGreaterThan(2)
      expect(widthAlong(floor, 0), where).toBeCloseTo(size.width + 2 * item.clearance, 1)
      expect(widthAlong(floor, 90), where).toBeCloseTo(size.height + 2 * item.clearance, 1)
    }
  })

  it('cuts a true hexagon: six flats, each pair the right width apart', async () => {
    const bit = POCKET_LIBRARY.find((item) => item.outline.type === 'hex')!
    const across = (bit.outline as { acrossFlats: number }).acrossFlats + 2 * bit.clearance
    for (const [turned, first] of [
      [false, 0],
      [true, 30]
    ] as const) {
      for (const [where, floor] of Object.entries(await cutFloor(bit, turned))) {
        for (const degrees of [first, first + 60, first + 120]) {
          expect(widthAlong(floor, degrees), `${where} at ${degrees}°`).toBeCloseTo(across, 3)
        }
        // Between two flats it is wider: a circle would be as wide every way.
        for (const degrees of [first + 30, first + 90, first + 150]) {
          expect(widthAlong(floor, degrees), `${where} at ${degrees}°`).toBeGreaterThan(7.18)
        }
      }
    }
  })
})
