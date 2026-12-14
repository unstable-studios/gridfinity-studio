import { describe, expect, it } from 'vitest'
import { addCut, cutPieces, moveCut, nearestLine, removeCut, validCuts } from '../split-cuts'

const bin = { widthUnits: 6, depthUnits: 3 }

describe('validCuts', () => {
  it('keeps whole grid lines inside the bin, sorted, each once', () => {
    expect(validCuts({ x: [4, 0, 2, 2, 6, 2.5], y: [1, 3] }, bin)).toEqual({ x: [2, 4], y: [1] })
  })
})

describe('moveCut', () => {
  it('snaps a cut to the nearest grid line', () => {
    expect(moveCut({ x: [2], y: [] }, bin, 'x', 0, 3.4)).toEqual({ x: [3], y: [] })
  })

  it('stops a unit in from the edges', () => {
    expect(nearestLine(bin, 'x', -5)).toBe(1)
    expect(nearestLine(bin, 'x', 99)).toBe(5)
    expect(moveCut({ x: [2], y: [] }, bin, 'x', 0, 0.2)).toEqual({ x: [1], y: [] })
    expect(moveCut({ x: [], y: [1] }, bin, 'y', 0, 7)).toEqual({ x: [], y: [2] })
  })

  it('does not put two cuts on one line, and keeps them sorted', () => {
    const cuts = { x: [2, 4], y: [] }
    expect(moveCut(cuts, bin, 'x', 0, 4)).toBe(cuts)
    expect(moveCut(cuts, bin, 'x', 0, 5)).toEqual({ x: [4, 5], y: [] })
  })
})

describe('addCut', () => {
  it('cuts the widest piece in the middle', () => {
    expect(addCut({ x: [], y: [] }, bin, 'x')).toEqual({ x: [3], y: [] })
    expect(addCut({ x: [1], y: [] }, bin, 'x')).toEqual({ x: [1, 3], y: [] })
  })

  it('gives none when every line has a cut', () => {
    expect(addCut({ x: [], y: [1, 2] }, bin, 'y')).toBeNull()
    expect(addCut({ x: [], y: [] }, { widthUnits: 1, depthUnits: 1 }, 'x')).toBeNull()
  })
})

describe('removeCut', () => {
  it('takes one cut out', () => {
    expect(removeCut({ x: [2, 4], y: [1] }, 'x', 0)).toEqual({ x: [4], y: [1] })
  })
})

describe('cutPieces', () => {
  it('lists the pieces left to right, then bottom to top', () => {
    expect(cutPieces({ x: [4], y: [1] }, bin)).toEqual([
      { x: 0, y: 0, widthUnits: 4, depthUnits: 1 },
      { x: 4, y: 0, widthUnits: 2, depthUnits: 1 },
      { x: 0, y: 1, widthUnits: 4, depthUnits: 2 },
      { x: 4, y: 1, widthUnits: 2, depthUnits: 2 }
    ])
  })
})
