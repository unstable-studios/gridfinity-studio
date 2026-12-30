import { describe, expect, it } from 'vitest'
import type { BinMetadata, LayoutBaseplate, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import type { BakeResult } from '@/hooks/useProject'
import { NO_PADDING } from '../../../../shared/baseplates'
import { buildProblems, cannotBuildText, manyCopiesText } from '../build-limit'
import { combineBakedMeshes, placementsFromItems } from '../export-baked'
import { exportItems, hasBinsInPlace, itemLabel, itemNoun, liftOf } from '../export-items'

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
        center: { x: 220, y: -20 },
        standsOn: []
      },
      {
        id: 'p',
        kind: 'baseplate',
        name: undefined,
        widthUnits: 3,
        depthUnits: 2,
        footprint: { width: 130, depth: 84 },
        center: { x: 55, y: -38 },
        standsOn: []
      }
    ])
    expect(items.map(itemLabel)).toEqual(['Tray', 'Baseplate'])
    expect(itemNoun(items)).toBe('items')
    expect(itemNoun(items.slice(1), 2)).toBe('baseplates')
    expect(itemNoun([])).toBe('bins')
  })

  it('stands a bin on the highest of the baseplates under it', () => {
    /** The height of a bin of two cells, from `x`. */
    const lift = (x: number, ...plates: LayoutBaseplate[]): number =>
      liftOf(exportItems([bin('b', x, 0, 2)], plates, config)[0])

    expect(lift(0, plate('p'))).toBe(0)
    expect(lift(40, plate('p', { features: magnets }))).toBeCloseTo(3.4)
    // One of its two cells is off the plate, and its middle is on the edge.
    expect(lift(80, plate('p', { features: magnets }))).toBeCloseTo(3.4)
    expect(lift(120, plate('p', { features: magnets })), 'beside the plate').toBe(0)
    // Across a plate and a thicker one next to it, whichever holds its middle.
    const thick = plate('q', { x: 120, features: magnets })
    expect(lift(80, plate('p'), thick)).toBeCloseTo(3.4)
    expect(lift(80, thick, plate('p'))).toBeCloseTo(3.4)
    // Between the grid lines, or over the padding, it can't drop in: it rests on top.
    expect(lift(10, plate('p'))).toBeCloseTo(4.65)
    const padding = { ...NO_PADDING, right: 5 }
    expect(lift(40, plate('p', { padding }))).toBe(0)
    expect(lift(80, plate('p', { padding }))).toBeCloseTo(4.65)
  })

  describe('at tolerance 0 on a 25.4 mm grid, wherever the baseplate is', () => {
    const unit = 25.4
    const inches = { baseUnit: unit, tolerance: 0 }
    /**
     * How high a bin of one cell stands on a plate 3 cells wide and 2 deep, so many cells right
     * of and behind the plate's corner.
     */
    const lift = (at: number, right: number, back: number, padding = 0): number => {
      const sides = { left: padding, right: padding, front: padding, back: padding }
      const p = plate('p', { x: at * unit, y: at * unit, padding: sides, features: magnets })
      const b = { ...bin('b', (at + right) * unit, (at - back) * unit), width: unit, height: unit }
      return liftOf(exportItems([b], [p], inches)[0])
    }
    /** How high a bin in the next cell stands, on each side of the plate. */
    const beside = (at: number, padding?: number): number[] =>
      [[-1, 0], [3, 0], [0, -1], [0, 2]].map(([right, back]) => lift(at, right, back, padding)) // prettier-ignore
    const PLACES = Array.from({ length: 121 }, (_, i) => i - 60)

    it('leaves a bin beside a baseplate down', () => {
      for (const at of PLACES) {
        expect(beside(at), `plate at cell ${at}`).toEqual([0, 0, 0, 0])
        expect(lift(at, 0, 0), `on its first cell, plate at cell ${at}`).toBeCloseTo(3.4)
        expect(lift(at, 2, 1), `on its last cell, plate at cell ${at}`).toBeCloseTo(3.4)
      }
    })

    // The padding field goes down to 0.01 mm.
    it.each([0.1, 0.01])('stands a bin in the next cell on padding of %s mm', (padding) => {
      for (const at of PLACES) {
        for (const height of beside(at, padding)) {
          expect(height, `plate at cell ${at}`).toBeCloseTo(3.4 + 4.65)
        }
      }
    })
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
    expect(hasBinsInPlace(items)).toBe(true)
    expect(hasBinsInPlace(items.slice(0, 1))).toBe(false)
    expect(hasBinsInPlace(items.slice(1))).toBe(false)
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
      'Tray and Baseplate are too large to build. Make them smaller in Design.'
    )
    const bins = ['A', 'B', 'C', 'D', 'E'].map((name) => bin(name, 0, 0, 1025))
    expect(cannotBuildText(exportItems(bins.slice(0, 2), [], config), 40)).toBe(
      'A and B are too large to build. Split them in Design, or make them smaller.'
    )
    expect(cannotBuildText(exportItems(bins, [], config), 40)).toBe(
      'A, B, C and 2 more are too large to build. Split them in Design, or make them smaller.'
    )
    // Only a file can hold bins with no name.
    const without = (nameless: number[]): ReturnType<typeof exportItems> =>
      exportItems(bins, [], config).map((item, i) =>
        nameless.includes(i) ? { ...item, name: undefined } : item
      )
    const said = (nameless: number[]): string => cannotBuildText(without(nameless), 40)!
    expect(said([1])).toMatch(/^A, Bin, C and 2 more are too large/)
    expect(said([0, 1])).toMatch(/^C, D, E and 2 more are too large/)
    expect(said([0, 1, 2, 3])).toMatch(/^E and 4 more are too large/)
    const unnamed = without([0, 1, 2, 3, 4])
    expect(cannotBuildText(unnamed, 40)).toBe(
      '5 bins are too large to build. Split them in Design, or make them smaller.'
    )
    const small = unnamed.map((item) => ({ ...item, widthUnits: 1, depthUnits: 1 }))
    const failed = new Map(small.map(({ id }) => [id, 'error' as const]))
    expect(buildProblems(small, 40, failed, new Map())).toEqual([
      'Couldn’t build 5 bins. Edit them in Design to try again.'
    ])
  })

  it('says when the base unit leaves no room for a socket, and nothing when all can be built', () => {
    const items = exportItems([bin('Tray', 0, 0)], [plate('p')], config)
    expect(cannotBuildText(items, 5)).toBe('Baseplates need a base unit of at least 6 mm.')
    expect(cannotBuildText(items, 6)).toBeNull()
  })
})

describe('manyCopiesText', () => {
  /** A 5 mm square and its copies, each `apart` mm from the one before. It is cut 5.5 mm wide. */
  const pockets = (source: string, count: number, apart: number, name?: string): LayoutShape[] =>
    Array.from({ length: count }, (_, i) => ({
      id: i === 0 ? source : `${source}@${i}`,
      type: 'rect',
      x: i * apart,
      y: 0,
      width: 5,
      height: 5,
      rotation: 0,
      fill: '',
      stroke: '',
      strokeWidth: 1,
      groupId: 'bin',
      ...(name && { metadata: { name: i === 0 ? name : `${name} copy` } })
    }))
  const tray = bin('Tray', 0, 0)

  it('names the pattern with the most copies and says what to change', () => {
    const several = [...pockets('a', 600, 0.1, 'Slot'), ...pockets('b', 900, 4.9, 'Cup')]
    expect(manyCopiesText(tray, several)).toBe(
      'Couldn’t build Tray. Too many overlapping copies of Cup can cause this. Use fewer copies, or space them farther apart.'
    )
    expect(manyCopiesText(bin('', 0, 0), pockets('a', 600, 0.1))).toMatch(
      /^Couldn’t build a bin\. Too many overlapping copies of one pocket can/
    )
  })

  it('passes over a pattern whose copies are clear of each other, however many it has', () => {
    const apart = pockets('b', 900, 5.5, 'Cup')
    expect(manyCopiesText(tray, apart)).toBeNull()
    expect(manyCopiesText(tray, [...apart, ...pockets('a', 600, 0.1, 'Slot')])).toMatch(/copies of Slot can/) // prettier-ignore
  })

  it('goes by what is cut: copies that only touch overlap by their clearance', () => {
    const circles = (clearance?: number): LayoutShape[] =>
      pockets('a', 600, 4, 'Bit').map((pocket) => ({
        ...pocket,
        type: 'circle',
        radiusX: 2,
        radiusY: 2,
        metadata: { ...pocket.metadata, ...(clearance !== undefined && { pocket: { clearance } }) }
      }))
    expect(manyCopiesText(tray, circles())).toMatch(/copies of Bit can/)
    expect(manyCopiesText(tray, circles(0.1))).toMatch(/copies of Bit can/)
    expect(manyCopiesText(tray, circles(0))).toBeNull()
  })

  it('says nothing of a few copies, or of many pockets that are not copies', () => {
    const each = pockets('p', 900, 0.1).map((pocket, i) => ({ ...pocket, id: `p${i}` }))
    expect(manyCopiesText(tray, [...each, ...pockets('a', 20, 0.1, 'Slot')])).toBeNull()
  })
})
