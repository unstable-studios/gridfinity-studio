import { describe, expect, it } from 'vitest'
import { hasRoomInside, hollowFloorZ } from '../hollow-room'

const noHoles = { enabled: false, depth: 6 }

describe('room inside a hollow bin', () => {
  const bin = (heightUnits: number, screwDepth?: number): Parameters<typeof hasRoomInside>[0] => ({
    heightUnits,
    unitHeight: 7,
    magnetHoles: { enabled: true, depth: 2.4 },
    screwHoles: screwDepth === undefined ? noHoles : { enabled: true, depth: screwDepth }
  })

  it('puts the floor 1 mm over the base, or over holes deeper than the base', () => {
    expect(hollowFloorZ(bin(1))).toBeCloseTo(5.95)
    expect(hollowFloorZ(bin(1, 6))).toBeCloseTo(7)
  })

  it('has room in a bin 1 unit tall, but not over 6 mm screw holes until it is 2 units', () => {
    expect(hasRoomInside(bin(1))).toBe(true)
    expect(hasRoomInside(bin(1, 6))).toBe(false)
    expect(hasRoomInside(bin(2, 6))).toBe(true)
  })
})
