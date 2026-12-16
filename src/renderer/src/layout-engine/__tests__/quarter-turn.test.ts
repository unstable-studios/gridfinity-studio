import { describe, it, expect } from 'vitest'
import {
  quarterTurnPoint,
  quarterTurnRotation,
  quarterTurnShape,
  quarterTurnSize,
  quarterTurnStoredPoint
} from '../quarter-turn'

describe('quarter turn', () => {
  it('turns a point right of the center to below it, as shown and as stored', () => {
    // Spec 016: (+10, 0) shown goes to (0, −10); stored with Y down, to (0, +10).
    expect(quarterTurnPoint({ x: 10, y: 0 })).toEqual({ x: 0, y: -10 })
    expect(quarterTurnStoredPoint({ x: 10, y: 0 })).toEqual({ x: -0, y: 10 })
    expect(quarterTurnStoredPoint({ x: 3, y: 4 })).toEqual({ x: -4, y: 3 })
  })

  it('comes back to the start after four turns', () => {
    let point = { x: 7, y: -2 }
    let rotation = 300
    let size = { width: 84, height: 42 }
    for (let i = 0; i < 4; i++) {
      point = quarterTurnStoredPoint(point)
      rotation = quarterTurnRotation(rotation)
      size = quarterTurnSize(size)
    }
    expect(point).toEqual({ x: 7, y: -2 })
    expect(rotation).toBe(300)
    expect(size).toEqual({ width: 84, height: 42 })
  })

  it('keeps a rotation in [0, 360)', () => {
    expect(quarterTurnRotation(270)).toBe(0)
    expect(quarterTurnRotation(-30)).toBe(60)
  })

  it('swaps a box’s sides and turns any other shape', () => {
    const shape = { x: 10, y: 0, rotation: 30 }
    expect(quarterTurnShape(shape, true)).toEqual({ x: -0, y: 10, rotation: 30, swapSides: true })
    expect(quarterTurnShape(shape, false)).toEqual({
      x: -0,
      y: 10,
      rotation: 120,
      swapSides: false
    })
  })
})
