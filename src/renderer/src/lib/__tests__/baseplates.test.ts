import { describe, expect, it } from 'vitest'
import type { LayoutBaseplate } from '@/layout-engine/types'
import {
  nextBaseplateName,
  placeForNewBaseplate,
  planBaseplatePaste,
  planBaseplatePasteAt
} from '../baseplates'

const UNIT = 40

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
  it('puts copies to the right of every baseplate, on the same grid, under new names', () => {
    const plates = [plate('1'), plate('2', { x: 207 })]
    const pasted = planBaseplatePaste([plates[0]], plates, UNIT, true, newId)
    // The right edge is at 327; one cell clear of it, a whole number of cells from the original.
    expect(pasted).toEqual([{ ...plates[0], id: pasted[0].id, name: 'Baseplate 1 copy', x: 400 }])
    expect(pasted[0].id).not.toBe('1')
  })

  it('keeps several in their arrangement', () => {
    const plates = [plate('1'), plate('2', { x: 120, y: 0 })]
    const pasted = planBaseplatePaste(plates, plates, UNIT, true, newId)
    expect(pasted.map(({ x, y }) => [x, y])).toEqual([
      [280, 80],
      [400, 0]
    ])
  })

  it('puts back what was cut, where it was and under its own name', () => {
    const [pasted] = planBaseplatePaste([plate('1')], [plate('2', { x: 400 })], UNIT, false, newId)
    expect(pasted).toEqual({ ...plate('1'), id: pasted.id })
  })

  it('copies the padding, features and cuts, not the objects themselves', () => {
    const original = plate('1', {
      padding: { left: 1, right: 2, front: 3, back: 4 },
      features: [{ type: 'binScrewHoles', diameter: 3 }],
      cuts: { x: [1], y: [] }
    })
    const [pasted] = planBaseplatePaste([original], [], UNIT, true, newId)
    expect(pasted).toMatchObject({
      padding: original.padding,
      features: original.features,
      cuts: original.cuts
    })
    expect(pasted.features).not.toBe(original.features)
  })
})

describe('planBaseplatePasteAt', () => {
  it('goes with its middle near the point, by whole cells', () => {
    // Its middle is at 60, 40: 100, 0 is one cell right and one up, less a bit.
    const [pasted] = planBaseplatePasteAt([plate('1')], [], UNIT, { x: 105, y: 5 }, true, newId)!
    expect([pasted.x, pasted.y]).toEqual([40, 40])
  })

  it('is refused where it would lie on another', () => {
    const there = [plate('2')]
    const at = { x: 60, y: 40 }
    expect(planBaseplatePasteAt([plate('1')], there, UNIT, at, true, newId)).toBeNull()
  })
})
