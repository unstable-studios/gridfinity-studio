import { describe, expect, it } from 'vitest'
import type { LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { BASEPLATE_LIMITS, NO_PADDING, resizedBaseplate } from '../../../../shared/baseplates'
import {
  baseplateFromDrag,
  nextBaseplateName,
  placeForNewBaseplate,
  planBaseplatePaste,
  planBaseplatePasteAt
} from '../baseplates'
import type { ClipboardContent } from '../clipboard'

const UNIT = 40
const GRID = { size: UNIT, origin: { x: 0, y: 0 } }

function plate(id: string, overrides: Partial<LayoutBaseplate> = {}): LayoutBaseplate {
  return {
    id,
    name: `Baseplate ${id}`,
    x: 0,
    y: 80,
    widthUnits: 3,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: [],
    ...overrides
  }
}

function bin(id: string, x: number, y = 80, width = 40): LayoutGroup {
  return {
    id,
    x,
    y,
    width,
    height: 40,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: { widthUnits: width / 40, depthUnits: 1, heightUnits: 3, hasLip: true, name: id }
  }
}

/** What a copy of a baseplate with these bins on it holds. */
const holding = (...groups: LayoutGroup[]): ClipboardContent => ({
  groups,
  shapes: [],
  liesOn: {},
  wasIn: {},
  patterns: [],
  middles: {},
  itemGroups: []
})

let ids = 0
const newId = (): string => `new-${++ids}`

describe('nextBaseplateName', () => {
  it('goes one past the highest number, so a name is not handed out twice', () => {
    expect(nextBaseplateName([])).toBe('Baseplate 1')
    expect(nextBaseplateName([plate('1'), plate('4'), plate('x', { name: 'Drawer 9' })])).toBe(
      'Baseplate 5'
    )
    expect(nextBaseplateName([plate('2', { name: 'Baseplate 2 copy' })])).toBe('Baseplate 1')
  })
})

describe('placeForNewBaseplate', () => {
  it('leaves the baseplates there are clear, their padding too', () => {
    expect(placeForNewBaseplate([], 2, 2, UNIT)).toEqual({ x: 0, y: 0 })
    const padded = plate('1', { padding: { left: 0, right: 30, front: 0, back: 0 } })
    const { x } = placeForNewBaseplate([padded], 2, 2, UNIT)
    expect(x).toBe(200)
  })
})

describe('planBaseplatePaste', () => {
  const paste = (
    plates: LayoutBaseplate[],
    there: LayoutBaseplate[],
    isCopy = true
  ): LayoutBaseplate[] =>
    planBaseplatePaste(
      { plates, contents: null },
      { plates: there, bins: [] },
      GRID,
      isCopy,
      newId
    )!.plates

  it('puts copies to the right of every baseplate, on the same grid, under new names', () => {
    const plates = [plate('1'), plate('2', { x: 207 })]
    const pasted = paste([plates[0]], plates)
    // The right edge is at 327; one cell clear of it, a whole number of cells from the original.
    expect(pasted).toEqual([{ ...plates[0], id: pasted[0].id, name: 'Baseplate 1 copy', x: 400 }])
    expect(pasted[0].id).not.toBe('1')
  })

  it('keeps several in their arrangement', () => {
    const plates = [plate('1'), plate('2', { x: 120, y: 0 })]
    const pasted = paste(plates, plates)
    expect(pasted.map(({ x, y }) => [x, y])).toEqual([
      [280, 80],
      [400, 0]
    ])
  })

  it('puts back what was cut, where it was and under its own name', () => {
    const [pasted] = paste([plate('1')], [plate('2', { x: 400 })], false)
    expect(pasted).toEqual({ ...plate('1'), id: pasted.id })
  })

  it('copies the padding, features and cuts, not the objects themselves', () => {
    const original = plate('1', {
      padding: { left: 1, right: 2, front: 3, back: 4 },
      features: [{ type: 'binScrewHoles', diameter: 3 }],
      cuts: { x: [1], y: [] }
    })
    const [pasted] = paste([original], [])
    expect(pasted).toMatchObject({
      padding: original.padding,
      features: original.features,
      cuts: original.cuts
    })
    expect(pasted.features).not.toBe(original.features)
  })

  describe('with the bins on them', () => {
    const contents = holding(bin('Bin 1', 40))
    const copied = { plates: [plate('1')], contents }

    it('keeps each bin where it is on its baseplate, under a new id and name', () => {
      const there = { plates: copied.plates, bins: contents.groups }
      const pasted = planBaseplatePaste(copied, there, GRID, true, newId)!
      expect(pasted.plates.map(({ x, y }) => [x, y])).toEqual([[160, 80]])
      const [copy] = pasted.contents!.groups
      expect([copy.x, copy.y, copy.metadata?.name]).toEqual([200, 80, 'Bin 1 copy'])
      expect(copy.id).not.toBe('Bin 1')
    })

    it('goes past the bins that stand to the right of every baseplate', () => {
      const there = { plates: copied.plates, bins: [...contents.groups, bin('far', 200)] }
      const pasted = planBaseplatePaste(copied, there, GRID, true, newId)!
      expect(pasted.plates[0].x).toBe(280)
      expect(pasted.contents!.groups[0].x).toBe(320)
    })

    it('clears the baseplates by the bins that reach out of the copied one, too', () => {
      const wide = { plates: [plate('1')], contents: holding(bin('wide', -40, 80, 120)) }
      const there = { plates: wide.plates, bins: wide.contents.groups }
      const pasted = planBaseplatePaste(wide, there, GRID, true, newId)!
      expect(pasted.contents!.groups[0].x).toBe(160)
      expect(pasted.plates[0].x).toBe(200)
    })

    it('does not go back where it was cut from onto a bin that is there now', () => {
      const there = { plates: [], bins: [bin('new', 40)] }
      const pasted = planBaseplatePaste(copied, there, GRID, false, newId)!
      expect(pasted.plates[0].x).toBe(120)
      expect(pasted.contents!.groups[0]).toMatchObject({ x: 160, metadata: { name: 'Bin 1' } })
    })

    it('goes back beside a bin it only touches, whatever the last digit of its place', () => {
      const there = { plates: [], bins: [bin('next', 80 - 1e-10)] }
      expect(planBaseplatePaste(copied, there, GRID, false, newId)!.plates[0].x).toBe(0)
    })

    it('is refused when the limits leave no place clear of the bins', () => {
      const { position } = BASEPLATE_LIMITS
      const last = { plates: [plate('1', { x: position })], contents: holding(bin('b', position)) }
      const there = { plates: last.plates, bins: last.contents.groups }
      expect(planBaseplatePaste(last, there, GRID, true, newId)).toBeNull()
    })
  })
})

describe('a paste after the grid has moved', () => {
  const grid = { size: UNIT, origin: { x: 5, y: -3 } }
  const copied = { plates: [plate('1')], contents: holding(bin('on it', 40)) }

  it('puts baseplates on it, with their bins where they were on them', () => {
    // The original was lined up since, and is out of the way.
    const there = { plates: [plate('1', { x: 405, y: 77 })], bins: [] }
    const { plates, contents } = planBaseplatePaste(copied, there, grid, true, newId)!
    expect(plates[0]).toMatchObject({ x: 5, y: 77 })
    expect(contents!.groups[0]).toMatchObject({ x: 45, y: 77 })
  })

  it('goes at least a cell past one that is still off it', () => {
    const there = { plates: [plate('1')], bins: [] }
    const { plates } = planBaseplatePaste(copied, there, grid, true, newId)!
    // That ends at 120. The first line at least a cell past it is 165.
    expect(plates[0]).toMatchObject({ x: 165, y: 77 })
  })

  it('puts them on it at the point, too', () => {
    const at = { x: 260, y: 240 }
    const { plates } = planBaseplatePasteAt(copied, { plates: [], bins: [] }, grid, at, true, newId)! // prettier-ignore
    expect(plates[0]).toMatchObject({ x: 205, y: 277 })
  })
})

describe('planBaseplatePasteAt', () => {
  const one = { plates: [plate('1')], contents: null }

  it('goes with its middle near the point, by whole cells', () => {
    // Its middle is at 60, 40: 100, 0 is one cell right and one up, less a bit.
    const there = { plates: [], bins: [] }
    const pasted = planBaseplatePasteAt(one, there, GRID, { x: 105, y: 5 }, true, newId)!
    expect(pasted.plates.map(({ x, y }) => [x, y])).toEqual([[40, 40]])
  })

  it('is refused where it would lie on another', () => {
    const there = { plates: [plate('2')], bins: [] }
    const at = { x: 60, y: 40 }
    expect(planBaseplatePasteAt(one, there, GRID, at, true, newId)).toBeNull()
  })

  it('takes its bins along, and is refused where one would land on another bin', () => {
    const copied = { ...one, contents: holding(bin('Bin 1', 40)) }
    const at = { x: 60, y: 440 }
    const pasted = planBaseplatePasteAt(copied, { plates: [], bins: [] }, GRID, at, false, newId)!
    expect(pasted.plates[0]).toMatchObject({ x: 0, y: 480 })
    expect(pasted.contents!.groups[0]).toMatchObject({ x: 40, y: 480, metadata: { name: 'Bin 1' } })
    // Beside the bin it is fine: it ends up on the baseplate.
    const beside = { plates: [], bins: [bin('there', 0, 480)] }
    expect(planBaseplatePasteAt(copied, beside, GRID, at, false, newId)).not.toBeNull()
    const inTheWay = { plates: [], bins: [bin('there', 40, 480)] }
    expect(planBaseplatePasteAt(copied, inTheWay, GRID, at, false, newId)).toBeNull()
  })
})

describe('baseplateFromDrag', () => {
  it('covers the cells dragged over, up to the most there can be', () => {
    expect(baseplateFromDrag({ x: 50, y: 70 }, { x: 10, y: 90 }, UNIT)).toEqual({
      x: 0,
      y: 120,
      width: 80,
      height: 80,
      widthUnits: 2,
      depthUnits: 2
    })
    // Left and down from the cell at 0, 0, which stays in it.
    const { cells } = BASEPLATE_LIMITS
    expect(baseplateFromDrag({ x: 5, y: 5 }, { x: -9e4, y: 9e4 }, UNIT)).toMatchObject({
      x: -(cells - 1) * UNIT,
      y: cells * UNIT,
      widthUnits: cells,
      depthUnits: cells
    })
  })
})

describe('on a grid that has moved', () => {
  const at = { x: 3, y: -16 }

  it('draws and adds in line with it', () => {
    expect(baseplateFromDrag({ x: 4, y: -17 }, { x: 44, y: -17 }, UNIT, at)).toMatchObject({
      ...at,
      widthUnits: 2,
      depthUnits: 1
    })
    expect(placeForNewBaseplate([], 2, 2, UNIT, at)).toEqual(at)
  })
})

describe('nothing makes a baseplate that a file may not hold', () => {
  // Always the same numbers, so a failure comes back.
  let seed = 1
  const random = (): number => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]
  const { position } = BASEPLATE_LIMITS
  const place = (): number =>
    pick([0, position, -position, 1e308, -1e308]) + (random() - 0.5) * pick([10, 9000, 1e6])

  const units = [0.7, 10, 41.3, 42, 90_000, 250_000, 1e9]
  const cases = units.flatMap((unit) =>
    [0, Math.min(0.4 * unit, BASEPLATE_LIMITS.position)].map((line) => [unit, line])
  )
  it.each(cases)('with a base unit of %d and a grid from %d', (unit, line) => {
    const origin = { x: line, y: -line }
    const grid = { size: unit, origin }
    const project = createEmptyProject()
    let plates: LayoutBaseplate[] = []
    for (let step = 0; step < 400; step++) {
      const plate = plates.length > 0 ? pick(plates) : undefined
      const act = pick(['draw', 'add', 'resize', 'paste', 'paste here'] as const)
      const [x, y] = [place(), place()]
      const size = pick([1, 6, 100, 1e12])
      const there = { plates, bins: [] }
      const copied = { plates: plate ? [plate] : [], contents: null }
      if (!plate || act === 'draw' || act === 'add') {
        const drawn = baseplateFromDrag({ x, y }, { x: place(), y: place() }, unit, origin)
        const at =
          act === 'draw'
            ? drawn
            : {
                ...placeForNewBaseplate(plates, 6, 5, unit, origin),
                widthUnits: 6,
                depthUnits: 5
              }
        const { widthUnits, depthUnits } = at
        const added = { x: at.x, y: at.y, widthUnits, depthUnits }
        plates.push({ id: newId(), ...added, padding: NO_PADDING, features: [] })
      } else if (act === 'resize') {
        const to = pick([
          { x: plate.x, y: plate.y },
          { x: plate.x - 5 * unit, y: plate.y + 5 * unit }
        ])
        const next = resizedBaseplate(plate, { ...to, widthUnits: size, depthUnits: size }, unit)
        plates = plates.map((each) => (each === plate ? next : each))
      } else if (act === 'paste') {
        plates.push(...planBaseplatePaste(copied, there, grid, true, newId)!.plates)
      } else {
        const pasted = planBaseplatePasteAt(copied, there, grid, { x, y }, true, newId)
        plates.push(...(pasted?.plates ?? []))
      }
      const layoutSnapshot = { ...project.layoutSnapshot, baseplates: plates }
      expect(validateProject({ ...project, layoutSnapshot }).errors, act).toEqual([])
      if (plates.length > 30) plates = []
    }
  })
})
