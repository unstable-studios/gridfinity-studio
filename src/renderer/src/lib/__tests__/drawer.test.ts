/**
 * @vitest-environment jsdom
 *
 * Lining baseplates up in a drawer, filling it and padding out to it (spec 014, story 3), on a
 * real engine.
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import { BASEPLATE_LIMITS, NO_PADDING, outerRect } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { planBaseplatePaste } from '../baseplates'
import {
  alignInDrawer,
  fillDrawer,
  gridOriginFor,
  newDrawer,
  padToDrawer,
  planFill,
  planPad
} from '../drawer'
import type { DrawerAlign } from '../drawer'

const UNIT = 42
const CENTERED: DrawerAlign = { across: 'center', deep: 'middle' }
/** Its lower-left corner is at the canvas origin, so it goes from y -200 to 0. */
const DRAWER: DrawerData = { x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 }

function plate(id: string, overrides: Partial<LayoutBaseplate> = {}): LayoutBaseplate {
  return {
    id,
    name: `Baseplate ${id}`,
    x: 0,
    y: 0,
    widthUnits: 2,
    depthUnits: 1,
    padding: NO_PADDING,
    features: [],
    ...overrides
  }
}

function bin(id: string, x: number, y: number): LayoutGroup {
  return {
    id,
    x,
    y,
    width: UNIT,
    height: UNIT,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
  }
}

let engine: LayoutEngine

beforeEach(() => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  engine.setBaseplateMode(true)
  engine.setDrawer(DRAWER)
})
afterEach(() => {
  engine.dispose()
  document.body.replaceChildren()
})

const only = (): LayoutBaseplate => {
  const plates = engine.getAllBaseplates()
  expect(plates).toHaveLength(1)
  return plates[0]
}
const place = (id: string): { x: number; y: number } => {
  const { x, y } = (engine.getGroup(id) ?? engine.getBaseplate(id))!
  return { x, y }
}

describe('Fill space', () => {
  it('adds the largest baseplate that fits, where the alignment puts it', () => {
    const id = fillDrawer(engine, CENTERED)
    // 299 × 199 mm less the clearance: 7 × 4 cells, with 2.5 and 15.5 mm to spare on each side.
    expect(only()).toMatchObject({ id, name: 'Baseplate 1', widthUnits: 7, depthUnits: 4 })
    expect(only().x).toBeCloseTo(3, 9)
    expect(only().y).toBeCloseTo(-16, 9)
    expect(engine.getSelectedIds()).toEqual([only().id])
  })

  it.each<[DrawerAlign, number, number]>([
    [{ across: 'left', deep: 'front' }, 0.5, -0.5],
    [{ across: 'right', deep: 'back' }, 299.5 - 294, -199.5 + 168]
  ])('goes by %o', (align, x, y) => {
    fillDrawer(engine, align)
    expect(only().x).toBeCloseTo(x, 9)
    expect(only().y).toBeCloseTo(y, 9)
  })

  it('counts cells that fit exactly, and no more than a baseplate can have', () => {
    const cells = (width: number): unknown =>
      planFill({ ...DRAWER, width, clearance: 0 }, CENTERED, 25.4)
    expect(cells(25.4 * 3)).toMatchObject({ widthUnits: 3 })
    expect(cells(25.4 * 3 - 0.01)).toMatchObject({ widthUnits: 2 })
    expect(cells(90_000)).toMatchObject({ widthUnits: BASEPLATE_LIMITS.cells })
  })

  it('says why there is none for a drawer smaller than a cell', () => {
    const small = { ...DRAWER, depth: 42.9 }
    expect(planFill(small, CENTERED, UNIT)).toEqual({
      problem: 'No 42 mm cell fits in the space. Make the space larger or its clearance smaller.'
    })
    engine.setDrawer(small)
    expect(fillDrawer(engine, CENTERED)).toBeNull()
    expect(engine.getAllBaseplates()).toEqual([])
  })
})

describe('Pad to space', () => {
  it('fills the drawer less its clearance', () => {
    fillDrawer(engine, CENTERED)
    padToDrawer(engine, [only().id], CENTERED)
    expect(only().padding).toEqual({ left: 2.5, right: 2.5, front: 15.5, back: 15.5 })
    const { minX, maxX, minY, maxY } = outerRect(only(), UNIT)
    expect([minX, maxX, minY, maxY].map((at) => Math.round(at * 1e6) / 1e6)).toEqual([
      0.5, 299.5, -199.5, -0.5
    ])
  })

  it('puts the space across from where the baseplate is aligned, and moves it there', () => {
    engine.addBaseplate(plate('a', { x: 84, widthUnits: 7, depthUnits: 4 }))
    padToDrawer(engine, ['a'], { across: 'left', deep: 'back' })
    expect(only().padding).toEqual({ left: 0, right: 5, front: 31, back: 0 })
    expect(place('a').x).toBeCloseTo(0.5, 9)
    expect(place('a').y).toBeCloseTo(-31.5, 9)
  })

  it('pads several on the outside, not where they meet', () => {
    const padding = { left: 9, right: 9, front: 9, back: 9 }
    engine.addBaseplate(plate('a', { depthUnits: 4, padding }))
    engine.addBaseplate(plate('b', { x: 84, widthUnits: 5, depthUnits: 4, padding }))
    padToDrawer(engine, ['a', 'b'], CENTERED)
    expect(engine.getAllBaseplates().map((each) => each.padding)).toEqual([
      { left: 2.5, right: 0, front: 15.5, back: 15.5 },
      { left: 0, right: 2.5, front: 15.5, back: 15.5 }
    ])
  })

  it('says why it can’t be done, and changes nothing', () => {
    const wide = plate('a', { widthUnits: 8 })
    const problem = (plates: LayoutBaseplate[], drawer = DRAWER): unknown =>
      planPad(plates, drawer, CENTERED, UNIT)
    expect(problem([wide])).toEqual({
      problem: 'The baseplate doesn’t fit in the space. Remove cells or make the space larger.'
    })
    expect(problem([wide, plate('b')])).toEqual({
      problem: 'The baseplates don’t fit in the space. Remove cells or make the space larger.'
    })
    expect(problem([wide], { ...DRAWER, width: 5000 })).toEqual({
      problem: 'Padding can be 1,000 mm at most. Add cells first.'
    })
    engine.addBaseplate(wide)
    const before = engine.toSnapshot()
    padToDrawer(engine, ['a'], CENTERED)
    expect(engine.toSnapshot()).toEqual(before)
  })

  it('changes nothing with no baseplate to pad, or with one that is gone', () => {
    engine.addBaseplate(plate('a'))
    const before = engine.toSnapshot()
    padToDrawer(engine, [], CENTERED)
    padToDrawer(engine, ['gone'], CENTERED)
    expect(engine.toSnapshot()).toEqual(before)
  })
})

describe('aligning in the drawer', () => {
  it('moves the baseplates together along the axis chosen, their padding included', () => {
    engine.addBaseplate(plate('a', { padding: { ...NO_PADDING, left: 10 } }))
    engine.addBaseplate(plate('b', { x: 126, y: 42 }))
    alignInDrawer(engine, ['a', 'b'], { across: 'right' })
    // From -10 to 210, and then up to 299.5.
    expect(place('a')).toEqual({ x: 89.5, y: 0 })
    expect(place('b')).toEqual({ x: 215.5, y: 42 })
    alignInDrawer(engine, ['a', 'b'], { deep: 'front' })
    expect(place('a')).toEqual({ x: 89.5, y: -42.5 })
    expect(place('b')).toEqual({ x: 215.5, y: -0.5 })
  })

  it('takes the grid along, so bins snap to the cells of the baseplate', () => {
    engine.addBaseplate(plate('a'))
    engine.createGroup(bin('on', 42, 0))
    alignInDrawer(engine, ['a'], CENTERED)
    const { x, y } = place('a')
    expect([x, y]).toEqual([108, -79])
    expect(place('on')).toEqual({ x: x + 42, y })
    const { origin } = engine.getGridConfig()
    // 108 is 18 less than three cells, and -79 is 5 past two of them.
    expect(origin).toEqual({ x: -18, y: 5 })
  })

  it('leaves a grid that is in line already where it is', () => {
    engine.setGridOrigin({ x: 0.5, y: -0.5 })
    engine.addBaseplate(plate('a', { x: 42.5, y: -84.5 }))
    alignInDrawer(engine, ['a'], { across: 'left', deep: 'front' })
    expect(place('a')).toEqual({ x: 0.5, y: -0.5 })
    expect(engine.getGridConfig().origin).toEqual({ x: 0.5, y: -0.5 })
  })

  it('can leave two out of step, and a cut and paste puts one back in step', () => {
    engine.addBaseplate(plate('a'))
    engine.addBaseplate(plate('b', { x: 126 }))
    alignInDrawer(engine, ['a'], { across: 'left' })
    alignInDrawer(engine, ['b'], { across: 'right' })
    // Five cells and 5 mm apart: the grid is in line with the last one.
    expect([place('a').x, place('b').x]).toEqual([0.5, 215.5])
    const cut = { plates: [engine.getBaseplate('a')!], contents: null }
    const there = { plates: [engine.getBaseplate('b')!], bins: [] }
    const pasted = planBaseplatePaste(cut, there, engine.getGridConfig(), false, () => 'c')!
    expect(pasted.plates[0]).toMatchObject({ x: 5.5, y: 0 })
  })

  it('leaves the bins with contents set to stay', () => {
    engine.setMoveContents(false)
    engine.addBaseplate(plate('a'))
    engine.createGroup(bin('on', 42, 0))
    alignInDrawer(engine, ['a'], CENTERED)
    expect(place('on')).toEqual({ x: 42, y: 0 })
  })

  it.each([
    ['align', (ids: string[]) => alignInDrawer(engine, ids, CENTERED)],
    ['pad', (ids: string[]) => padToDrawer(engine, ids, CENTERED)]
  ])('changes nothing when a bin would land on another: %s', (_, act) => {
    engine.addBaseplate(plate('a'))
    engine.createGroup(bin('on', 0, 0))
    engine.createGroup(bin('stays', 126, -84))
    const before = engine.toSnapshot()
    const refused: string[][] = []
    engine.on('baseplateMoveRefused', ({ groupIds }) => refused.push(groupIds))
    act(['a'])
    expect(refused).toEqual([['on']])
    expect(engine.toSnapshot()).toEqual(before)
  })
})

describe('newDrawer', () => {
  it('starts at the baseplates there are', () => {
    expect(newDrawer([], UNIT)).toEqual({ x: 0, y: 0, width: 400, depth: 300, clearance: 0.5 })
    const plates = [plate('a', { x: 84 }), plate('b', { y: 42 })]
    expect(newDrawer(plates, UNIT)).toMatchObject({ x: -0.5, y: 42.5 })
  })

  it('is the size it is given, with the clearance one starts with', () => {
    const size = { width: 250, depth: 180.5 }
    expect(newDrawer([], UNIT, size)).toEqual({ x: 0, y: 0, ...size, clearance: 0.5 })
    expect(newDrawer([plate('a', { x: 84 })], UNIT, size)).toMatchObject({ x: 83.5, ...size })
  })
})

describe('gridOriginFor', () => {
  const grid = { size: UNIT, origin: { x: 0, y: 0 } }

  it('is the corner of a baseplate’s grid nearest the canvas origin', () => {
    const origin = gridOriginFor({ x: 87, y: -39 }, grid)!
    expect(origin.x).toBeCloseTo(3, 9)
    expect(origin.y).toBeCloseTo(3, 9)
  })

  it('is none for a baseplate the grid is in line with', () => {
    expect(gridOriginFor({ x: 84, y: -42 }, grid)).toBeNull()
    expect(gridOriginFor({ x: 87, y: -39 }, { ...grid, origin: { x: 3, y: 3 } })).toBeNull()
  })

  it('is where Fill space leaves the grid', () => {
    const id = fillDrawer(engine, CENTERED)!
    const filled = engine.getBaseplate(id)!
    expect(engine.getGridConfig().origin).toEqual(gridOriginFor(filled, grid))
  })
})

it('makes nothing that a file may not hold, wherever the drawer and baseplates are', () => {
  const { position, padding } = BASEPLATE_LIMITS
  const project = createEmptyProject()
  const plates = [
    plate('a', { x: position, y: position }),
    plate('b', { x: position - 84, y: -position })
  ]
  const corner: DrawerAlign = { across: 'right', deep: 'front' }
  for (const x of [-position, position]) {
    for (const [width, clearance, align] of [
      [0.5, padding, CENTERED],
      [300, 0, corner],
      [position, 0.5, CENTERED],
      [position, 0, corner]
    ] as const) {
      engine.loadSnapshot({ ...engine.toSnapshot(), baseplates: plates })
      engine.setDrawer({ x, y: -x, width, depth: width, clearance })
      alignInDrawer(engine, ['a', 'b'], align)
      fillDrawer(engine, align)
      padToDrawer(engine, engine.getSelectedIds(), align)
      const layoutSnapshot = engine.toSnapshot()
      expect(validateProject({ ...project, layoutSnapshot }).errors).toEqual([])
    }
  }
}, 30_000)
