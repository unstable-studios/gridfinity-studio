import { describe, expect, it } from 'vitest'
import {
  BASEPLATE_LIMITS,
  NO_PADDING,
  outerRect,
  overlappingBaseplates,
  resizedBaseplate,
  shiftWithinLimits,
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

describe('the limits', () => {
  const { cells, position } = BASEPLATE_LIMITS

  it('stop a resize at the most cells, with the other edge where it was', () => {
    const at = { x: 0, y: 0, widthUnits: 4, depthUnits: 3 }
    expect(resizedBaseplate(plate(), { ...at, widthUnits: 1e12 }, 40)).toMatchObject({
      x: 0,
      widthUnits: cells
    })
    // The left edge and the front one, dragged far out: the right one is at 160, the back at -120.
    const out = { x: -40_000, y: 40_000, widthUnits: 1004, depthUnits: 1003 }
    expect(resizedBaseplate(plate(), out, 40)).toMatchObject({
      x: 160 - cells * 40,
      y: cells * 40 - 120,
      widthUnits: cells,
      depthUnits: cells
    })
  })

  it('stop a resize that would take the corner too far off, either way', () => {
    // Two cells of 40 from the limit at the left, then the right edge that is past it.
    const left = plate({ x: -position + 90 })
    const wider = resizedBaseplate(left, { ...left, x: left.x - 400, widthUnits: 14 }, 40)
    expect(wider).toMatchObject({ x: -position + 10, widthUnits: 6 })
    const right = plate({ x: position - 50 })
    const narrower = resizedBaseplate(right, { ...right, x: right.x + 120, widthUnits: 1 }, 40)
    expect(narrower).toMatchObject({ x: position - 10, widthUnits: 3 })
  })

  it('leave a plate at one of them at least one cell and at most the most', () => {
    // With a unit like this one, whole cells from the far edge come out a rounding error off.
    const unit = 25.4
    for (let units = 1; units <= cells; units++) {
      for (const at of [position, -position]) {
        const there = plate({ x: at, y: at, widthUnits: units, depthUnits: units })
        for (const by of [-1, 1]) {
          const to = {
            x: at + by * unit,
            y: at + by * unit,
            widthUnits: units - by,
            depthUnits: units + by
          }
          const next = resizedBaseplate(there, to, unit)
          for (const [now, wanted] of [
            [next.widthUnits, units - by],
            [next.depthUnits, units + by]
          ]) {
            expect(now, `${units} cells at ${at}`).toBeGreaterThanOrEqual(1)
            expect(now, `${units} cells at ${at}`).toBeLessThanOrEqual(cells)
            // As it was, or as asked: never a step the other way.
            expect([units, wanted]).toContain(now)
          }
          expect(Math.max(Math.abs(next.x), Math.abs(next.y))).toBeLessThanOrEqual(position)
        }
      }
    }
  })

  it('stop a move by whole cells, for all that move together', () => {
    const plates = [plate({ x: 10 }), plate({ x: 210, y: -30 })]
    const far = shiftWithinLimits(plates, 1e308, -Infinity, 40)
    expect(far).toEqual({ dx: 99_760, dy: -99_960 })
    expect(shiftWithinLimits(plates, 95, -21, 40)).toEqual({ dx: 80, dy: -40 })
  })
})
