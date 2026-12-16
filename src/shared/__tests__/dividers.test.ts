import { describe, expect, it } from 'vitest'
import {
  clipToInside,
  dividerEnds,
  dividerFromEnds,
  keepInside,
  rotationOf,
  shownAngle,
  snapEnd,
  snapMove,
  type SnapTargets
} from '../dividers'

/** A bin whose walls are 40 mm either side of its center, and 20 mm above and below. */
const inside = { halfWidth: 40, halfDepth: 20 }
const empty: SnapTargets = { inside, others: [] }

const close = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
  expect(a.x).toBeCloseTo(b.x)
  expect(a.y).toBeCloseTo(b.y)
}

describe('a divider line', () => {
  it('has its ends half its length either side of its center, along its angle', () => {
    const [a, b] = dividerEnds({ x: 5, y: 2, rotation: 90, length: 10 })
    close(a, { x: 5, y: -3 })
    close(b, { x: 5, y: 7 })
  })

  it('is the same line again when made from its own ends', () => {
    const line = { x: -3, y: 4, rotation: 30, length: 12 }
    const made = dividerFromEnds(...dividerEnds(line))
    expect(made.x).toBeCloseTo(line.x)
    expect(made.y).toBeCloseTo(line.y)
    expect(made.rotation).toBeCloseTo(line.rotation)
    expect(made.length).toBeCloseTo(line.length)
  })

  it('shows its angle counterclockwise with y up, from 0 up to 180', () => {
    // Turned clockwise on the canvas, with y down, is counterclockwise with y up.
    expect(shownAngle(-30)).toBeCloseTo(30)
    expect(shownAngle(30)).toBeCloseTo(150)
    // Half a turn is the same line.
    expect(shownAngle(-210)).toBeCloseTo(30)
    expect(shownAngle(0)).toBe(0)
    expect(shownAngle(180)).toBe(0)
    expect(shownAngle(rotationOf(45))).toBeCloseTo(45)
  })
})

describe('snapEnd', () => {
  const others: SnapTargets = {
    inside,
    others: [
      [
        { x: 0, y: -20 },
        { x: 0, y: 20 }
      ]
    ]
  }

  it('snaps to a wall within reach, and to both walls near a corner', () => {
    close(snapEnd({ x: 38, y: 3 }, empty, 3)!, { x: 40, y: 3 })
    close(snapEnd({ x: -3, y: -18.5 }, empty, 3)!, { x: -3, y: -20 })
    close(snapEnd({ x: -39, y: 19 }, empty, 3)!, { x: -40, y: 20 })
  })

  it('snaps to nothing out of reach', () => {
    expect(snapEnd({ x: 30, y: 0 }, empty, 3)).toBeNull()
  })

  it('snaps to another divider’s end before its line, and to its line before a wall', () => {
    close(snapEnd({ x: 1, y: 18 }, others, 3)!, { x: 0, y: 20 })
    close(snapEnd({ x: 2, y: 5 }, others, 3)!, { x: 0, y: 5 })
  })
})

describe('snapMove', () => {
  it('moves the divider as far as makes its nearer end snap', () => {
    // The right end is 1 mm from the wall, the left 9 mm from anything.
    const offset = snapMove(
      [
        { x: 10, y: 0 },
        { x: 39, y: 0 }
      ],
      empty,
      3
    )
    close(offset, { x: 1, y: 0 })
  })

  it('moves it back inside the walls', () => {
    const offset = snapMove(
      [
        { x: 30, y: 0 },
        { x: 50, y: 0 }
      ],
      empty,
      3
    )
    close(offset, { x: -10, y: 0 })
  })
})

describe('keepInside and clipToInside', () => {
  it('keeps a point inside the walls', () => {
    close(keepInside({ x: 50, y: -30 }, inside), { x: 40, y: -20 })
  })

  it('cuts a line back to the walls, and gives null for one outside them', () => {
    const [a, b] = clipToInside({ x: -60, y: 0 }, { x: 0, y: 0 }, inside)!
    close(a, { x: -40, y: 0 })
    close(b, { x: 0, y: 0 })
    expect(clipToInside({ x: 50, y: 0 }, { x: 60, y: 10 }, inside)).toBeNull()
    const whole = clipToInside({ x: -1, y: 1 }, { x: 2, y: 3 }, inside)!
    close(whole[0], { x: -1, y: 1 })
    close(whole[1], { x: 2, y: 3 })
  })
})
