import { describe, expect, it, vi } from 'vitest'
import { binFloorWarnings, binPocketWarnings, floorIssue, floorWarnings } from '../pocket-floor'
import { buildBinParams } from '../bin-params'
import { shapeAutoDepth } from '../pocket-depth'
import { shapeToPocketOutline } from '../pocket-vertices'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type { PocketEdge } from '../../../../shared/types/project'
import type { BinMetadata, LayoutGroup, LayoutShape } from '../../layout-engine/types'

vi.mock('../pocket-vertices', async (original) => {
  const actual = await original<typeof import('../pocket-vertices')>()
  return { ...actual, shapeToPocketOutline: vi.fn(actual.shapeToPocketOutline) }
})

const units = (heightUnits: number, unitHeight = 7): { heightUnits: number; unitHeight: number } => ({ heightUnits, unitHeight }) // prettier-ignore

describe('floorIssue', () => {
  it('has none for a pocket as deep as its bin allows, at any height', () => {
    for (const unitHeight of [7, 7.3, 10]) {
      for (let heightUnits = 1; heightUnits <= 20; heightUnits++) {
        const depth = computeDefaultPocketDepth(heightUnits, unitHeight)
        expect(floorIssue(units(heightUnits, unitHeight), depth)).toBeNull()
      }
    }
  })

  it('tells a thin floor from a cut into the base and one through the bottom', () => {
    // 14 mm high, with a base of 4.95 mm and a floor of 1 mm on it.
    expect(floorIssue(units(2), 8.1)).toBeNull()
    expect(floorIssue(units(2), 8.2)).toBe('thin-floor')
    expect(floorIssue(units(2), 9)).toBe('thin-floor')
    expect(floorIssue(units(2), 9.1)).toBe('cuts-base')
    expect(floorIssue(units(2), 12)).toBe('cuts-base')
    expect(floorIssue(units(2), 14)).toBe('no-floor')
    expect(floorIssue(units(2), 20)).toBe('no-floor')
  })
})

describe('floorWarnings', () => {
  it('says nothing while every pocket has its floor', () => {
    expect(floorWarnings({ name: 'Bin 1', ...units(3) }, [{ name: 'Slot', depth: 12 }])).toEqual([])
  })

  it('names the bin, the pocket and the depth there is room for', () => {
    expect(floorWarnings({ name: 'Bin 1', ...units(2) }, [{ name: 'Slot', depth: 12 }])).toEqual([
      'Bin 1: Slot cuts into the base. Max depth 8.1 mm.'
    ])
  })

  it('names several pockets, one warning per kind, the worst first', () => {
    const pockets = [
      { name: 'Slot', depth: 12 },
      { name: 'Cup', depth: 8.5 },
      { name: 'Tray', depth: 11 },
      { name: 'Well', depth: 15 },
      { name: 'Dish', depth: 5 }
    ]
    expect(floorWarnings(units(2), pockets)).toEqual([
      'Well cuts through the bottom. Max depth 8.1 mm.',
      'Slot and Tray cut into the base. Max depth 8.1 mm.',
      'Cup leaves a floor thinner than 1 mm. Max depth 8.1 mm.'
    ])
  })

  it('names pattern copies once, and no more than three pockets', () => {
    const copies = Array.from({ length: 40 }, () => ({ name: 'AA', depth: 12 }))
    expect(floorWarnings(units(2), copies)).toEqual(['AA cuts into the base. Max depth 8.1 mm.'])
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, depth: 12 }))
    expect(floorWarnings(units(2), many)).toEqual([
      'A, B, C and 2 more cut into the base. Max depth 8.1 mm.'
    ])
    expect(floorWarnings(units(2), [{ depth: 12 }])).toEqual([
      'A shape cuts into the base. Max depth 8.1 mm.'
    ])
  })

  it('asks for a taller bin when it is too low for any pocket', () => {
    const depth = computeDefaultPocketDepth(1, 5)
    expect(floorWarnings(units(1, 5), [{ name: 'Slot', depth }])).toEqual([
      'Slot cuts into the base. Make the bin taller.'
    ])
  })
})

describe('binFloorWarnings', () => {
  const shape = (name: string, depth: number | null): LayoutShape => ({
    id: name,
    type: 'rect',
    x: 0,
    y: 0,
    width: 20,
    height: 10,
    rotation: 0,
    groupId: 'bin',
    metadata: { name, pocket: { clearance: 0.25, depth } }
  }) as unknown as LayoutShape // prettier-ignore
  const bin = (heightUnits: number, hollow = false): LayoutGroup & { metadata: BinMetadata } =>
    ({
      id: 'bin',
      childIds: ['Slot', 'Cup'],
      metadata: { type: 'bin', name: 'Bin 1', widthUnits: 2, depthUnits: 2, heightUnits, hasLip: true, hollow } // prettier-ignore
    }) as unknown as LayoutGroup & { metadata: BinMetadata }
  const shapes = [shape('Slot', 12), shape('Cup', null)]

  it('names the pockets a lower bin has no room for, and never one on Auto', () => {
    const config = DEFAULT_GRIDFINITY_CONFIG
    expect(binFloorWarnings(bin(3), shapes, config, true)).toEqual([])
    const warning = 'Slot cuts into the base. Max depth 8.1 mm.'
    expect(binFloorWarnings(bin(2), shapes, config, false)).toEqual([warning])
    expect(binFloorWarnings(bin(2), shapes, config, true)).toEqual([`Bin 1: ${warning}`])
    expect(binFloorWarnings(bin(2, true), shapes, config, true)).toEqual([])
  })

  it('names a pocket with a set depth that opens into a hole, the same as Preview', () => {
    const { screwHoles } = DEFAULT_GRIDFINITY_CONFIG
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, screwHoles: { ...screwHoles, enabled: true } }
    // The bin's holes are 8 mm from its middle each way, and it is 21 mm high.
    const over = (name: string, depth: number | null): LayoutShape =>
      ({ ...shape(name, depth), x: 8, y: 8 }) as LayoutShape
    const warnings = (shapes: LayoutShape[], heightUnits = 3): string[] => {
      const params = buildBinParams(bin(heightUnits), shapes, config)
      const found = binFloorWarnings(bin(heightUnits), shapes, config, true)
      expect(binPocketWarnings(params, params.pockets)).toEqual(found)
      return found
    }
    expect(warnings([over('Slot', 15), over('Cup', null), shape('Tray', 15)])).toEqual([
      'Bin 1: Slot opens into a hole under it. Max depth 14.0 mm.'
    ])
    expect(warnings([over('Slot', 15), over('Cup', 15.1)])).toEqual([
      'Bin 1: Slot and Cup open into holes under them. Max depth 14.0 mm.'
    ])
    expect(warnings([over('Slot', 14.5)])).toEqual([
      'Bin 1: Slot leaves a floor thinner than 1 mm. Max depth 14.0 mm.'
    ])
    expect(warnings([over('Slot', 14)])).toEqual([])
    // No room above the holes, even on Auto.
    expect(warnings([over('Cup', null)], 1)).toEqual([
      'Bin 1: Cup goes only 0.1 mm deep over a hole. Make the bin taller.'
    ])
  })

  it('names a set depth whose edge comes too close to a hole beside the pocket', () => {
    const { screwHoles } = DEFAULT_GRIDFINITY_CONFIG
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, screwHoles: { ...screwHoles, enabled: true } }
    // Its cut side is 0.1 mm from the hole at (8, 8).
    const beside = (edge?: PocketEdge): LayoutShape =>
      ({ ...shape('Slot', 15), x: 19.85, y: 8, metadata: { name: 'Slot', pocket: { clearance: 0.25, depth: 15, edge } } }) as LayoutShape // prettier-ignore
    expect(binFloorWarnings(bin(3), [beside()], config, false)).toEqual([])
    // It leaves a thin floor there, and does not open the hole.
    expect(binFloorWarnings(bin(3), [beside({ style: 'chamfer', size: 15 })], config, false)).toEqual([
      'Slot leaves a floor thinner than 1 mm. Max depth 14.0 mm.'
    ]) // prettier-ignore
  })

  it('reads each outline once until its pocket, the bin or the settings change', () => {
    const { screwHoles } = DEFAULT_GRIDFINITY_CONFIG
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, screwHoles: { ...screwHoles, enabled: true } }
    const paths = Array.from(
      { length: 50 },
      (_, i): LayoutShape =>
      ({ ...shape(`Path ${i}`, 15.1), type: 'svgPath', x: i / 10, y: 8, pathData: `M0 0H${i + 5}V9Z` }) as unknown as LayoutShape // prettier-ignore
    )
    const read = vi.mocked(shapeToPocketOutline)
    const reads = (shapes: LayoutShape[], heightUnits = 3, settings = config): number => {
      read.mockClear()
      // The engine gives a new copy of every shape each time.
      binFloorWarnings(bin(heightUnits), shapes.map((each) => ({ ...each })), settings, false) // prettier-ignore
      return read.mock.calls.length
    }
    expect(reads(paths)).toBe(50)
    expect(reads(paths)).toBe(0)
    expect(reads([{ ...paths[0], x: 9 }, ...paths.slice(1)])).toBe(1)
    expect(reads(paths, 2)).toBe(50)
    const wider = { ...config, screwHoles: { ...config.screwHoles, diameter: 4 } }
    expect(reads(paths, 2, wider)).toBe(50)
    expect(reads(paths, 2, structuredClone(wider))).toBe(0)
    // Pockets clear of every hole are never read.
    expect(reads(paths.map((each) => ({ ...each, metadata: { pocket: { depth: 9 } } })))).toBe(0)
  })

  it('claims no hole in a bin too large to build, and gives a depth that clears them all', () => {
    const { screwHoles } = DEFAULT_GRIDFINITY_CONFIG
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, screwHoles: { ...screwHoles, enabled: true } }
    const large = bin(3)
    large.metadata.widthUnits = 1_000_000
    large.metadata.depthUnits = 1_000_000
    const at = (name: string, depth: number | null): LayoutShape =>
      ({ ...shape(name, depth), x: 8, y: 8 }) as LayoutShape
    expect(shapeAutoDepth(large, at('Cup', null), config)).toBe(14)
    expect(binFloorWarnings(large, [at('Slot', 15), at('Cup', null)], config, false)).toEqual([])
    expect(binFloorWarnings(large, [at('Slot', 17)], config, false)).toEqual([
      'Slot cuts into the base. Max depth 14.0 mm.'
    ])
  })
})
