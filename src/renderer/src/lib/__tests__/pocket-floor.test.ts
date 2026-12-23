import { describe, expect, it } from 'vitest'
import { binFloorWarnings, floorIssue, floorWarnings } from '../pocket-floor'
import {
  computeDefaultPocketDepth,
  DEFAULT_GRIDFINITY_CONFIG
} from '../../../../shared/types/project'
import type { BinMetadata, LayoutGroup, LayoutShape } from '../../layout-engine/types'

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
})
