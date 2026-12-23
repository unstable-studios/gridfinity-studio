import { describe, expect, it } from 'vitest'
import {
  NO_PADDING,
  outerRect,
  overlappingBaseplates,
  resizedBaseplate,
  type LayoutBaseplateData
} from '../baseplates'

function plate(overrides: Partial<LayoutBaseplateData> = {}): LayoutBaseplateData {
  return {
    id: 'a',
    x: 0,
    y: 0,
    widthUnits: 4,
    depthUnits: 3,
    padding: NO_PADDING,
    features: [],
    ...overrides
  }
}

describe('outerRect', () => {
  it('is the cells with the padding outside them, front at the bottom', () => {
    const padding = { left: 1, right: 2, front: 3, back: 4 }
    expect(outerRect(plate({ x: 10, y: 200, padding }), 40)).toEqual({
      minX: 9,
      maxX: 172,
      minY: 76,
      maxY: 203
    })
  })
})

describe('overlappingBaseplates', () => {
  it('names each plate that covers part of another, not ones that only touch', () => {
    const plates = [
      plate({ id: 'a' }),
      plate({ id: 'b', x: 160 }),
      plate({ id: 'c', x: 280 }),
      plate({ id: 'far', x: 4000 })
    ]
    expect([...overlappingBaseplates(plates, 40)].sort()).toEqual(['b', 'c'])
  })

  it('counts the padding', () => {
    const padded = plate({ id: 'a', padding: { ...NO_PADDING, right: 1 } })
    expect(overlappingBaseplates([padded, plate({ id: 'b', x: 160 })], 40).size).toBe(2)
  })
})

describe('resizedBaseplate', () => {
  const cut = plate({ cuts: { x: [1, 3], y: [2] } })

  it('keeps the cuts that are still inside it and drops the others', () => {
    const narrow = resizedBaseplate(cut, { x: 0, y: 0, widthUnits: 3, depthUnits: 3 }, 40)
    expect(narrow).toEqual({ ...cut, widthUnits: 3, cuts: { x: [1], y: [2] } })
  })

  it('leaves the cuts where they are on the canvas when the left or front edge moves', () => {
    // One cell gone at the left, one more at the front.
    const next = resizedBaseplate(cut, { x: 40, y: 40, widthUnits: 3, depthUnits: 4 }, 40)
    expect(next.cuts).toEqual({ x: [2], y: [3] })
  })

  it('is in one piece once no cut is left, and stays without cuts when it had none', () => {
    const one = { x: 0, y: 0, widthUnits: 1, depthUnits: 1 }
    expect(resizedBaseplate(cut, one, 40)).not.toHaveProperty('cuts')
    expect(resizedBaseplate(plate(), one, 40)).not.toHaveProperty('cuts')
  })
})
