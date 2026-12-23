import { describe, expect, it } from 'vitest'
import { binCells, limitBinUnits, tooLargeToBuild } from '../bin-limits'

const size = (
  widthUnits: number,
  depthUnits: number
): { widthUnits: number; depthUnits: number } => ({ widthUnits, depthUnits })

describe('binCells', () => {
  it('counts a part of a unit as one', () => {
    expect(binCells(size(3, 2))).toBe(6)
    expect(binCells(size(2.5, 2))).toBe(6)
    expect(binCells(size(0.001, 1_000_000))).toBe(1_000_000)
    expect(binCells(size(-3, -2))).toBe(0)
  })
})

describe('tooLargeToBuild', () => {
  it('goes by the cells, not the sides', () => {
    expect(tooLargeToBuild(size(32, 32))).toBe(false)
    expect(tooLargeToBuild(size(100, 10))).toBe(false)
    expect(tooLargeToBuild(size(33, 32))).toBe(true)
    expect(tooLargeToBuild(size(0.001, 1_000_000))).toBe(true)
  })
})

describe('limitBinUnits', () => {
  it('stops at the limit, and lets a larger bin only shrink', () => {
    expect(limitBinUnits('widthUnits', 1e12)).toBe(100)
    expect(limitBinUnits('heightUnits', 1e12)).toBe(1000)
    expect(limitBinUnits('widthUnits', 151, 150)).toBe(150)
    expect(limitBinUnits('widthUnits', 149, 150)).toBe(149)
  })
})
