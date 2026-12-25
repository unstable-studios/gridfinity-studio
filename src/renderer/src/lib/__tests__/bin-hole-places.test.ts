// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { computeBinArtwork } from '../../layout-engine/bin-artwork'
import type { ArtworkCircle } from '../../layout-engine/bin-artwork'
import type { BinMetadata, LayoutGroup, LayoutShape } from '../../layout-engine/types'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type { GridfinityConfig } from '../../../../shared/types/project'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'

/** The holes marked on the canvas, the ones that are built, and the ones Auto depth goes by. */

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

const UNIT = 42
const MAGNET = { enabled: true, diameter: 6.5, depth: 2.4 }
const SCREW = { enabled: true, diameter: 3, depth: 6 }
const config = (over: Partial<GridfinityConfig>): GridfinityConfig => ({
  ...DEFAULT_GRIDFINITY_CONFIG,
  baseUnit: UNIT,
  magnetHoles: { ...MAGNET, enabled: false },
  screwHoles: { ...SCREW, enabled: false },
  ...over
})

const bin = (widthUnits: number, depthUnits: number): LayoutGroup & { metadata: BinMetadata } =>
  ({
    id: 'bin',
    x: 0,
    y: depthUnits * UNIT,
    width: widthUnits * UNIT,
    height: depthUnits * UNIT,
    childIds: [],
    metadata: { type: 'bin', name: 'Bin 1', widthUnits, depthUnits, heightUnits: 3, hasLip: true }
  }) as unknown as LayoutGroup & { metadata: BinMetadata }

const slot = (x: number, y: number): LayoutShape =>
  ({
    id: 'slot',
    type: 'rect',
    x,
    y,
    width: 2,
    height: 2,
    rotation: 0,
    groupId: 'bin',
    metadata: { name: 'Slot', pocket: { clearance: 0 } }
  }) as unknown as LayoutShape

const marks = (size: [number, number], holes: GridfinityConfig): ArtworkCircle[] =>
  computeBinArtwork(bin(...size).metadata, holes, true).circles

/** The corners of the ceilings of the magnet holes as built, on the canvas: y down. */
function ceilings(size: [number, number], holes: GridfinityConfig): Array<[number, number]> {
  const { positions } = buildBinCSG(buildBinParams(bin(...size), [], holes), manifold)
  const found: Array<[number, number]> = []
  for (let i = 0; i < positions.length; i += 3) {
    if (Math.abs(positions[i + 2] - MAGNET.depth) < 1e-4) {
      found.push([positions[i], -positions[i + 1]])
    }
  }
  return found
}

const SIZES: Array<[number, number]> = [
  [1, 1],
  [3, 2],
  [1, 1.5],
  [1.5, 1],
  [2.5, 1],
  [2.25, 1.75]
]

describe.each(SIZES)('the holes of a bin of %s × %s units', (...size) => {
  it('are marked where they are built', () => {
    const holes = config({ magnetHoles: MAGNET })
    const marked = marks(size, holes)
    expect(marked).toHaveLength(4 * Math.ceil(size[0]) * Math.ceil(size[1]))
    const corners = ceilings(size, holes)
    const around = marked.map(
      ({ cx, cy, radius }) =>
        corners.filter(([x, y]) => Math.abs(Math.hypot(x - cx, y - cy) - radius) < 1e-3).length
    )
    // Every mark has a hole all the way around it, and no hole is without a mark.
    expect(Math.min(...around)).toBeGreaterThanOrEqual(8)
    expect(around.reduce((sum, count) => sum + count)).toBe(corners.length)
  })

  it('are in line with a baseplate under the bin, whose lower-left corner is on the grid', () => {
    const [width, depth] = size.map((units) => units * UNIT)
    const marked = marks(size, config({ magnetHoles: MAGNET }))
    // How far into its cell a mark is, with the cells counted from the bin's left and front.
    const inCell = marked
      .flatMap(({ cx, cy }) => [cx + width / 2, depth / 2 - cy])
      .map((at) => Number((at % UNIT).toFixed(6)))
    expect([...new Set(inCell)].sort((a, b) => a - b)).toEqual([8, 34])
  })

  it('are where a pocket on Auto is less deep', () => {
    const holes = config({ screwHoles: SCREW })
    const [halfWidth, halfDepth] = size.map((units) => (units * UNIT) / 2)
    const standard = computeDefaultPocketDepth(3, holes.unitHeight)
    const depthAt = (x: number, y: number): number =>
      buildBinParams(bin(...size), [slot(x, y)], holes).pockets[0].depth
    const under = marks(size, holes).filter(
      ({ cx, cy }) => Math.abs(cx) < halfWidth && Math.abs(cy) < halfDepth
    )
    expect(under.length).toBeGreaterThanOrEqual(4)
    for (const { cx, cy } of under) {
      expect(depthAt(cx, cy)).toBeLessThan(standard)
      expect(depthAt(cx + 5, cy)).toBe(standard)
      expect(depthAt(cx, cy + 5)).toBe(standard)
    }
  })
})
