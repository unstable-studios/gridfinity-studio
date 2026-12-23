import { describe, expect, it } from 'vitest'
import type { BinMetadata, LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import type { BakeResult } from '@/hooks/useProject'
import { NO_PADDING } from '../../../../shared/baseplates'
import { cannotBuildText } from '../build-limit'
import { combineBakedMeshes, placementsFromItems } from '../export-baked'
import { exportItems, itemLabel, itemNoun } from '../export-items'

const config = { baseUnit: 40, tolerance: 0.5 }

function bin(
  id: string,
  x: number,
  y: number,
  widthUnits = 1
): LayoutGroup & { metadata: BinMetadata } {
  // prettier-ignore
  return {
    id,
    x,
    y,
    width: widthUnits * 40,
    height: 40,
    rotation: 0,
    childIds: [],
    style: { fill: '', stroke: '', strokeWidth: 1 },
    metadata: { type: 'bin', widthUnits, depthUnits: 1, heightUnits: 3, hasLip: true, name: id }
  }
}

function plate(id: string, overrides: Partial<LayoutBaseplate> = {}): LayoutBaseplate {
  return { id, x: 0, y: 0, widthUnits: 3, depthUnits: 2, padding: NO_PADDING, features: [], ...overrides } // prettier-ignore
}

const magnets = [{ type: 'magnetHoles' as const, diameter: 6.5, depth: 2.4 }]

describe('exportItems', () => {
  it('lists bins, then baseplates, each by the size and middle of what is printed', () => {
    const padding = { left: 10, right: 0, front: 4, back: 0 }
    const items = exportItems([bin('Tray', 200, 0)], [plate('p', { padding })], config)
    expect(items).toEqual([
      {
        id: 'Tray',
        kind: 'bin',
        name: 'Tray',
        widthUnits: 1,
        depthUnits: 1,
        heightUnits: 3,
        footprint: { width: 39, depth: 39 },
        center: { x: 220, y: -20 }
      },
      {
        id: 'p',
        kind: 'baseplate',
        name: undefined,
        widthUnits: 3,
        depthUnits: 2,
        footprint: { width: 130, depth: 84 },
        center: { x: 55, y: -38 }
      }
    ])
    expect(items.map(itemLabel)).toEqual(['Tray', 'Baseplate'])
    expect(itemNoun(items)).toBe('items')
    expect(itemNoun(items.slice(1), 2)).toBe('baseplates')
    expect(itemNoun([])).toBe('bins')
  })

  it('stands a bin in the sockets of the baseplate its middle is on', () => {
    const standsOn = (
      x: number,
      plates: LayoutBaseplate[]
    ): { id: string; lift: number } | undefined => exportItems([bin('b', x, 0, 2)], plates, config)[0].standsOn // prettier-ignore

    expect(standsOn(0, [plate('p')])).toEqual({ id: 'p', lift: 0 })
    expect(standsOn(40, [plate('p', { features: magnets })])?.lift).toBeCloseTo(3.4)
    // Two of the three cells it is over are off the plate.
    expect(standsOn(100, [plate('p')])).toBeUndefined()
    // Between the grid lines it can't drop in: it rests on top.
    expect(standsOn(10, [plate('p')])?.lift).toBeCloseTo(4.65)
    // Of two that overlap, the one with the nearest middle.
    expect(standsOn(40, [plate('p'), plate('q', { x: 40 })])?.id).toBe('p')
    expect(standsOn(80, [plate('p'), plate('q', { x: 40 })])?.id).toBe('q')
  })
})

describe('one file', () => {
  const mesh = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 2]),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    solidVertices: new Uint32Array([0, 1, 2]),
    colors: new Float32Array(0)
  }
  const baked: BakeResult = { mesh, timestamp: 0, warnings: [] }

  it('raises a bin only when its baseplate is in it', () => {
    const items = exportItems([bin('b', 40, 0)], [plate('p', { features: magnets })], config)
    const heights = (inFile: typeof items): number[] => {
      const meshes = new Map(inFile.map(({ id }) => [id, baked]))
      const position = combineBakedMeshes(meshes, placementsFromItems(inFile))!.getAttribute('position') // prettier-ignore
      return inFile.map((_, i) => position.getZ(i * 3))
    }
    expect(heights(items)[0]).toBeCloseTo(3.4)
    expect(heights(items)[1]).toBe(0)
    expect(heights(items.slice(0, 1))).toEqual([0])
  })
})

describe('cannotBuildText', () => {
  const large = exportItems([bin('Tray', 0, 0, 1025)], [plate('p', { widthUnits: 100, depthUnits: 11 })], config) // prettier-ignore

  it('says what is too large and what to do, which for a baseplate is not to split it', () => {
    expect(cannotBuildText(large.slice(0, 1), 40)).toBe(
      'Tray is too large to build. Split it in Design, or make it smaller.'
    )
    expect(cannotBuildText(large.slice(1), 40)).toBe(
      'Baseplate is too large to build. Make it smaller in Design.'
    )
    expect(cannotBuildText(large, 40)).toBe(
      '2 items are too large to build. Make them smaller in Design.'
    )
  })

  it('says when the base unit leaves no room for a socket, and nothing when all can be built', () => {
    const items = exportItems([bin('Tray', 0, 0)], [plate('p')], config)
    expect(cannotBuildText(items, 5)).toBe('Baseplates need a base unit of at least 6 mm.')
    expect(cannotBuildText(items, 6)).toBeNull()
  })
})
