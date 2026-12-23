import { describe, expect, it } from 'vitest'
import { roomFor } from '../fit-edges'

/** The room found for `wanted` where all up to `most` fits, and how many sizes were tried. */
function search(wanted: number, most: number): { room: number; steps: number } {
  let steps = 0
  const room = roomFor(wanted, (size) => {
    // A search that never ends fails here, not by freezing the test.
    if (++steps > 1000) throw new Error('The search does not end')
    return size <= most
  })
  return { room, steps }
}

describe('roomFor', () => {
  it('finds the largest size that fits, to a hundredth', () => {
    expect(search(3, 5)).toEqual({ room: 3, steps: 1 })
    expect(search(3, 1.234).room).toBe(1.23)
    expect(search(3, 0).room).toBe(0)
    expect(search(0, 5)).toEqual({ room: 0, steps: 0 })
  })

  it.each([2 ** 30 / 100, 2 ** 31 / 100, 2 ** 32 / 100, 3e7, 1e9, 1e14, 1e300, Number.MAX_VALUE])(
    'ends for a size of %d',
    (wanted) => {
      for (const most of [0, 1.23, 9775.13]) {
        const { room, steps } = search(wanted, most)
        expect(room).toBe(most)
        expect(steps).toBeLessThan(60)
      }
    }
  )
})
