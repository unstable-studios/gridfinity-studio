import { describe, expect, it, vi } from 'vitest'
import {
  binFloorWarnings,
  binPocketWarnings,
  floorFix,
  floorIssue,
  floorWarnings
} from '../pocket-floor'
import { buildBinParams } from '../bin-params'
import { shapeAutoDepth } from '../pocket-depth'
import { binPocketShapes } from '../pattern-pockets'
import { shapeToPocketOutline } from '../pocket-vertices'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type {
  BinMetadata,
  LayoutGroup,
  LayoutPattern,
  LayoutShape
} from '../../layout-engine/types'

vi.mock('../pocket-vertices', async (original) => {
  const actual = await original<typeof import('../pocket-vertices')>()
  return { ...actual, shapeToPocketOutline: vi.fn(actual.shapeToPocketOutline) }
})

const units = (heightUnits: number, unitHeight = 7, hasLip = true): { heightUnits: number; unitHeight: number; hasLip: boolean } => ({ heightUnits, unitHeight, hasLip }) // prettier-ignore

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

  // The bin is raised to the 7 mm its base takes, and the pocket is cut from the height set.
  it.each([
    [5, false, false, 'closed-top'],
    [6.9, false, false, 'closed-top'],
    [7, false, false, 'no-floor'],
    [5, true, false, 'no-floor'],
    // A lip is 4.4 mm high, and is cut 1 mm past.
    [1.7, true, false, 'no-floor'],
    [1.5, true, false, 'closed-top'],
    // An edge is cut 1 mm past the height.
    [5.9, false, true, 'closed-top'],
    [6, false, true, 'no-floor']
  ])('in a bin %s mm high, lip %s, edge %s: %s', (height, hasLip, edge, issue) => {
    const bin = units(1, height, hasLip)
    expect(floorIssue(bin, height, undefined, edge)).toBe(issue)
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

  it('says a pocket doesn’t open at the top of a low bin without a lip', () => {
    const slot = { name: 'Slot', depth: 9 }
    const low = units(1, 6.5, false)
    expect(floorWarnings(low, [slot])).toEqual([
      'Slot doesn’t open at the top. Make the bin taller.'
    ])
    expect(floorWarnings(low, [slot, { name: 'Cup', depth: 7 }])).toEqual([
      'Slot and Cup don’t open at the top. Make the bin taller.'
    ])
    // No depth opens it, so none is given for any other issue either.
    expect(floorWarnings(low, [{ name: 'Slot', depth: 3 }])).toEqual([
      'Slot cuts into the base. Make the bin taller.'
    ])
    expect(floorWarnings(units(1, 6.5), [slot])).toEqual([
      'Slot cuts through the bottom. Max depth 0.5 mm.'
    ])
    expect(floorFix(units(1, 7, false))).toBe('Max depth 1.0 mm.')
  })

  it('names a copy only when nothing is said about its source', () => {
    const source = { id: 'a', name: 'AA', depth: 12 }
    const copy = { name: 'AA copy', copyOf: 'a', depth: 12 }
    const base = 'into the base. Max depth 8.1 mm.'
    expect(floorWarnings(units(2), [source, copy, copy])).toEqual([`AA cuts ${base}`])
    expect(floorWarnings(units(2), [copy, source])).toEqual([`AA cuts ${base}`])
    expect(floorWarnings(units(2), [{ ...source, depth: 5 }, copy])).toEqual([
      `AA copy cuts ${base}`
    ])
    // Only the copy is left, as when its source is outside the bin.
    expect(floorWarnings(units(2), [copy])).toEqual([`AA copy cuts ${base}`])
    // A pasted shape can be named "AA copy" and is no copy in a pattern.
    expect(floorWarnings(units(2), [source, { name: 'AA copy', depth: 12 }])).toEqual([
      `AA and AA copy cut ${base}`
    ])
  })

  it('names a copy as well when a hole under it leaves room for less', () => {
    const source = { id: 'a', name: 'AA', depth: 17 }
    const copy = { name: 'AA copy', copyOf: 'a', depth: 17 }
    const over = { ...copy, under: { floorZ: 7, opens: true } }
    const both = 'AA and AA copy cut into the base. Max depth 14.0 mm.'
    expect(floorWarnings(units(3), [source, copy])).toEqual([
      'AA cuts into the base. Max depth 15.1 mm.'
    ])
    expect(floorWarnings(units(3), [source, copy, over])).toEqual([both])
    expect(floorWarnings(units(3), [over, copy, source])).toEqual([both])
    // The hole is under both, or no depth helps either.
    expect(floorWarnings(units(3), [{ ...source, under: over.under }, over])).toEqual([
      'AA cuts into the base. Max depth 14.0 mm.'
    ])
    expect(floorWarnings(units(1, 5), [source, over])).toEqual([
      'AA cuts through the bottom. Make the bin taller.'
    ])
  })

  it('doesn’t name a copy when only its source is over a hole', () => {
    const under = { floorZ: 7, opens: true }
    const pair = (depth: number): Parameters<typeof floorWarnings>[1] => [
      { id: 'a', name: 'AA', depth, under },
      { name: 'AA copy', copyOf: 'a', depth }
    ]
    expect(floorWarnings(units(3), pair(17))).toEqual(['AA cuts into the base. Max depth 14.0 mm.'])
    expect(floorWarnings(units(1), pair(3))).toEqual([
      'AA cuts into the base. Make the bin taller.'
    ])
    // The copy has another issue, and the depth given for its source is enough for it too.
    expect(floorWarnings(units(3), pair(15.5))).toEqual([
      'AA opens into a hole under it. Max depth 14.0 mm.'
    ])
    // The other way around, the depth for the source isn't.
    const [source, copy] = pair(15.5)
    expect(
      floorWarnings(units(3), [
        { ...source, under: undefined },
        { ...copy, under }
      ])
    ).toEqual([
      'AA copy opens into a hole under it. Max depth 14.0 mm.',
      'AA leaves a floor thinner than 1 mm. Max depth 15.1 mm.'
    ])
  })

  it('names a copy with a worse issue than its source, also when no depth helps either', () => {
    const under = { floorZ: 7, opens: true }
    const pockets = [
      { id: 'a', name: 'AA', depth: 0.1 },
      { name: 'AA copy', copyOf: 'a', depth: 0.1, under }
    ]
    expect(floorWarnings(units(1, 5.5), pockets)).toEqual([
      'AA copy opens into a hole under it. Make the bin taller.',
      'AA leaves a floor thinner than 1 mm. Make the bin taller.'
    ])
  })

  it('tells the sources of copies apart when they have the same name', () => {
    const under = { floorZ: 7, opens: true }
    const pockets = [
      { id: '1', name: 'Slot', depth: 15.1 },
      { id: '2', name: 'Slot', depth: 15.1, under },
      { name: 'Slot copy', copyOf: '1', depth: 15.1, under }
    ]
    const both = 'Slot and Slot copy open into holes under them. Max depth 14.0 mm.'
    expect(floorWarnings(units(3), pockets)).toEqual([both])
    expect(floorWarnings(units(3), [...pockets].reverse())).toEqual([both])
  })

  // Without a lip, an edge opens a pocket at the top from 6 mm up, if it has room for one.
  it.each([
    [6, true, 'Make the bin taller.'],
    [6.2, true, 'Max depth 0.3 mm.'],
    [6.5, true, 'Max depth 0.5 mm.'],
    [7, true, 'Max depth 1.0 mm.'],
    [6, false, 'Make the bin taller.'],
    [6.2, false, 'Make the bin taller.'],
    [6.5, false, 'Make the bin taller.'],
    [7, false, 'Max depth 1.0 mm.']
  ])('in a bin %s mm high without a lip, edge %s: %s', (height, edged, fix) => {
    const slot = { name: 'Slot', depth: 3, ...(edged && { edge: { style: 'chamfer', size: 1 } }) }
    expect(floorWarnings(units(1, height, false), [slot])).toEqual([
      `Slot cuts into the base. ${fix}`
    ])
  })

  it('gives a depth only when it suits every pocket named', () => {
    const edge = { style: 'chamfer', size: 1 }
    const pockets = [
      { name: 'Slot', depth: 3, edge },
      { name: 'Cup', depth: 3 }
    ]
    expect(floorWarnings(units(1, 6.5, false), pockets)).toEqual([
      'Slot and Cup cut into the base. Make the bin taller.'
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

  it('names a patterned pocket the same as Preview does', () => {
    const config = DEFAULT_GRIDFINITY_CONFIG
    const source = shape('Slot', 12)
    const pattern: LayoutPattern = {
      id: 'p',
      sourceId: 'Slot',
      groupId: 'bin',
      axes: [{ direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'pitch', value: 25, measure: 'center' } }] // prettier-ignore
    }
    const options = { baseUnit: 42, tolerance: 0.25, shapeExtent: () => ({ width: 20, height: 10 }) } // prettier-ignore
    const cut = binPocketShapes(
      'bin',
      { shapes: [source], groups: [bin(2)], patterns: [pattern] },
      options
    )
    const params = buildBinParams(bin(2), cut, config)
    expect(params.pockets.map(({ name, copyOf }) => [name, copyOf])).toEqual([
      ['Slot', undefined],
      ['Slot copy', 'Slot']
    ])
    const design = binFloorWarnings(bin(2), [source], config, true)
    expect(design).toEqual(['Bin 1: Slot cuts into the base. Max depth 8.1 mm.'])
    expect(binPocketWarnings(params, params.pockets)).toEqual(design)
  })

  it('names only the source over a hole, the same as Preview, at every height', () => {
    const { screwHoles } = DEFAULT_GRIDFINITY_CONFIG
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, screwHoles: { ...screwHoles, enabled: true } }
    const pocketAt = (id: string, name: string, x: number, depth: number): LayoutShape =>
      ({ ...shape(name, depth), id, x, y: 8, width: 6, height: 6 }) as LayoutShape
    const cut = (heightUnits: number, shapes: LayoutShape[]): string[] => {
      const params = buildBinParams(bin(heightUnits), shapes, config)
      return binPocketWarnings(params, params.pockets)
    }
    // A hole is 8 mm from the bin's middle each way, and none is near 21 mm.
    for (const [heightUnits, depth, fix] of [
      [3, 17, 'Max depth 14.0 mm.'],
      [1, 3, 'Make the bin taller.']
    ] as const) {
      const source = pocketAt('a', 'AA', 8, depth)
      const design = binFloorWarnings(bin(heightUnits), [source], config, true)
      expect(design).toEqual([`Bin 1: AA cuts into the base. ${fix}`])
      expect(cut(heightUnits, [source, pocketAt('a@1', 'AA copy', 21, depth)])).toEqual(design)
    }
    // Two pockets of one name: the copy of the clear one is over a hole.
    const slots = [
      pocketAt('1', 'Slot', 21, 15.1),
      pocketAt('2', 'Slot', 8, 15.1),
      pocketAt('1@1', 'Slot copy', -8, 15.1)
    ]
    expect(cut(3, slots)).toEqual([
      'Bin 1: Slot and Slot copy open into holes under them. Max depth 14.0 mm.'
    ])
  })

  it('says the same as Preview in a bin lower than its base without a lip', () => {
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, unitHeight: 6 }
    const low = bin(1)
    low.metadata.hasLip = false
    const chamfered = shape('Cup', 12)
    chamfered.metadata!.pocket = { depth: 12, edge: { style: 'chamfer', size: 1 } }
    const params = buildBinParams(low, [shape('Slot', 12), chamfered], config)
    const design = binFloorWarnings(low, [shape('Slot', 12), chamfered], config, false)
    expect(design).toEqual([
      'Slot doesn’t open at the top. Make the bin taller.',
      'Cup cuts through the bottom. Make the bin taller.'
    ])
    expect(binPocketWarnings({ ...params, name: undefined }, params.pockets)).toEqual(design)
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
