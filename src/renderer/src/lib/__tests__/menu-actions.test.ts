import { describe, it, expect } from 'vitest'
import { depthChoices, movesIntoBin, movesOutOfBins, sizeSteps } from '../menu-actions'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutGroup } from '@/layout-engine/types'
import { COMMAND_NAMES } from '../../../../shared/names'

function bin(id: string, x: number, y: number, width = 84, height = 84): LayoutGroup {
  return {
    id,
    x,
    y,
    width,
    height,
    rotation: 0,
    childIds: [],
    style: { fill: '', stroke: '', strokeWidth: 1 }
  }
}

const box = (id: string, minX: number, minY: number, maxX: number, maxY: number) => ({
  id,
  minX,
  minY,
  maxX,
  maxY
})

describe('sizeSteps', () => {
  it('offers no step up from the size limit', () => {
    const enabled = sizeSteps({ widthUnits: 100, depthUnits: 99, heightUnits: 1000, hasLip: true })
      .filter((step) => step.enabled)
      .map((step) => step.label)
    expect(enabled).toEqual([
      COMMAND_NAMES.removeColumn,
      COMMAND_NAMES.addRow,
      COMMAND_NAMES.removeRow,
      COMMAND_NAMES.shorter
    ])
  })

  const steps = (widthUnits: number, depthUnits: number, heightUnits: number) =>
    sizeSteps({ widthUnits, depthUnits, heightUnits, hasLip: true })

  it('offers one unit more or less each way', () => {
    expect(steps(2, 3, 4).map(({ label, patch }) => [label, patch])).toEqual([
      ['Add a column', { widthUnits: 3 }],
      ['Remove a column', { widthUnits: 1 }],
      ['Add a row', { depthUnits: 4 }],
      ['Remove a row', { depthUnits: 2 }],
      ['Taller', { heightUnits: 5 }],
      ['Shorter', { heightUnits: 3 }]
    ])
    expect(steps(2, 3, 4).every((step) => step.enabled)).toBe(true)
  })

  it('does not offer to go below one unit', () => {
    const disabled = steps(1, 1, 1)
      .filter((step) => !step.enabled)
      .map((step) => step.label)
    expect(disabled).toEqual([
      COMMAND_NAMES.removeColumn,
      COMMAND_NAMES.removeRow,
      COMMAND_NAMES.shorter
    ])
  })
})

describe('depthChoices', () => {
  it('offers the full depth and three shares of it', () => {
    expect(depthChoices(15)).toEqual([
      { label: 'Full depth (15.0 mm)', depth: null },
      { label: 'Three quarters (11.3 mm)', depth: 11.3 },
      { label: 'Half (7.5 mm)', depth: 7.5 },
      { label: 'One quarter (3.8 mm)', depth: 3.8 }
    ])
  })

  it('never offers less than the shallowest pocket there is', () => {
    expect(depthChoices(0.2).map((choice) => choice.depth)).toEqual([null, 0.2, 0.1, 0.1])
  })
})

describe('movesIntoBin', () => {
  /** The inside of the walls of a bin at 0..84 both ways. */
  const ROOM = { minX: 3, minY: 3, maxX: 81, maxY: 81 }

  it('puts one shape in the middle of the bin', () => {
    // The bin spans x 100..184 and y 16..100, so its middle is (142, 58).
    const room = { minX: 103, minY: 19, maxX: 181, maxY: 97 }
    expect(movesIntoBin([box('s', 0, 0, 10, 20)], bin('b', 100, 100), room)).toEqual([
      { id: 's', dx: 137, dy: 48 }
    ])
  })

  it('moves several shapes together, keeping how they are arranged', () => {
    const pair = [box('s', 0, 0, 10, 10), box('t', 30, 0, 40, 10)]
    const moves = movesIntoBin(pair, bin('b', 0, 84), ROOM)
    // The pair spans x 0..40, y 0..10: middle (20, 5). The bin's middle is (42, 42).
    expect(moves).toEqual([
      { id: 's', dx: 22, dy: 37 },
      { id: 't', dx: 22, dy: 37 }
    ])
  })

  it('puts each shape in the middle on its own when together they do not fit', () => {
    // 100 apart on an 84 mm bin: arranged as they are, both would land outside it.
    const pair = [box('s', 0, 0, 10, 10), box('t', 100, 0, 110, 10)]
    const moves = movesIntoBin(pair, bin('b', 0, 84), ROOM)
    expect(moves).toEqual([
      { id: 's', dx: 37, dy: 37 },
      { id: 't', dx: -63, dy: 37 }
    ])
  })

  // The bin spans 0..84 both ways, and each source is 10 by 10.
  it.each([
    ['that fit, by the middle of them all', [0, 0, 60, 10], [0, 0], [12, 37]],
    ['that just fit inside the walls', [0, 0, 78, 10], [0, 0], [3, 37]],
    ['that would fit only over a wall', [0, 0, 80, 10], [0, 0], [3, 37]],
    ['too wide, going right, with the source at the left wall', [0, 0, 200, 10], [0, 0], [3, 37]],
    ['too wide, going left', [0, 0, 200, 10], [190, 0], [-119, 37]],
    ['too tall, going down', [0, 0, 10, 200], [0, 0], [37, 3]],
    ['too tall, going up', [0, 0, 10, 200], [0, 190], [37, -119]],
    ['too wide, with the source in the middle of them', [0, 0, 200, 10], [95, 0], [-58, 37]]
  ] as const)('moves a pocket with copies %s', (_, [minX, minY, maxX, maxY], [x, y], [dx, dy]) => {
    const source = { minX: x, minY: y, maxX: x + 10, maxY: y + 10 }
    const patterned = { ...box('s', minX, minY, maxX, maxY), source }
    const moves = movesIntoBin([patterned], bin('b', 0, 84), ROOM)
    expect(moves).toEqual([{ id: 's', dx, dy }])
  })

  it('puts a source larger than the bin in the middle, whatever its copies do', () => {
    const source = { minX: 0, minY: 0, maxX: 100, maxY: 10 }
    const moves = movesIntoBin([{ ...box('s', 0, 0, 300, 10), source }], bin('b', 0, 84), ROOM)
    expect(moves).toEqual([{ id: 's', dx: -8, dy: 37 }])
  })

  it('keeps pockets apart as they are when only their copies don’t fit', () => {
    // Two rows of 90 mm, 40 mm apart. Each would go to the same place on its own.
    const rows = [0, 40].map((y) => ({
      ...box(`s${y}`, 0, y, 90, y + 10),
      source: { minX: 0, minY: y, maxX: 10, maxY: y + 10 }
    }))
    expect(movesIntoBin(rows, bin('b', 0, 84), ROOM)).toEqual([
      { id: 's0', dx: 3, dy: 17 },
      { id: 's40', dx: 3, dy: 17 }
    ])
  })

  // On their own they would land on each other. Each row's own pocket is 10 by 10, at its left.
  it.each([
    ['a long row over a short one', [0, 0, 200], [0, 40, 60], [3, 17]],
    ['two rows that fit alone, not together', [0, 0, 70], [12, 40, 82], [3, 17]],
    ['a row and a pocket beside it that fit over the walls', [0, 0, 70], [73, 0, 83], [0.5, 37]],
    ['a long row and a pocket that fit over the walls', [0, 0, 200], [70, 0, 80], [2, 37]]
  ] as const)('keeps %s arranged as they are', (_, first, second, [dx, dy]) => {
    const rows = [first, second].map(([minX, minY, maxX], i) => ({
      ...box(`s${i}`, minX, minY, maxX, minY + 10),
      source: { minX, minY, maxX: minX + 10, maxY: minY + 10 }
    }))
    expect(movesIntoBin(rows, bin('b', 0, 84), ROOM)).toEqual([
      { id: 's0', dx, dy },
      { id: 's1', dx, dy }
    ])
  })

  describe('with copies on both sides of the pocket', () => {
    /** The inside of the walls of a 2 by 2 bin with a lip. */
    const WALLS = { minX: 3.1, minY: 3.1, maxX: 80.9, maxY: 80.9 }
    const inBin = bin('b', 0, 84)

    /** A row of `size` mm pockets along X, or Y, one for each offset. The first is the source. */
    const row = (offsets: number[], size = 10, alongY = false, id = 's') => {
      const copies = offsets.map((at) =>
        alongY
          ? { minX: 0, minY: at, maxX: size, maxY: at + size }
          : { minX: at, minY: 0, maxX: at + size, maxY: size }
      )
      const [least, most] = [Math.min(...offsets), Math.max(...offsets) + size]
      const around = alongY ? box(id, 0, least, size, most) : box(id, least, 0, most, size)
      return { ...around, source: copies[0], copies }
    }
    /** `offsets`, and the same again `by` further on. */
    const twice = (offsets: number[], by: number) => [...offsets, ...offsets.map((at) => at + by)]
    const down = (count: number, spacing: number) =>
      Array.from({ length: count }, (_, i) => (i === 0 ? 0 : -i * spacing))

    /** How many of a row's pockets are wholly inside the walls, and cut at all, moved by `by`. */
    const kept = (offsets: number[], size: number, by: number): [number, number] => {
      const ends = offsets.map((at) => [at + by, at + by + size])
      return [
        ends.filter(([from, to]) => from > 3.1 - 1e-6 && to < 80.9 + 1e-6).length,
        ends.filter(([from, to]) => to > 1e-6 && from < 84 - 1e-6).length
      ]
    }
    /** Fewer wholly inside, or as many and fewer cut at all. */
    const isLess = ([a, b]: number[], [c, d]: number[]) => a < c || (a === c && b < d)
    /** The pocket itself in the middle. */
    const byPocket = (size: number): number => 42 - size / 2
    /** All of them in the middle, as near as keeps the pocket inside the walls. */
    const byAll = (offsets: number[], size: number): number => {
      const middle = (Math.min(...offsets) + Math.max(...offsets) + size) / 2
      return Math.min(80.9 - size, Math.max(3.1, 42 - middle))
    }

    it.each([
      ['3 copies, again at 200 mm', twice(down(3, 15), 200), [3, 3], [1, 1]],
      ['3 copies, again at 120 mm', twice(down(3, 15), 120), [3, 3], [1, 1]],
      ['3 copies, again at 100 mm', twice(down(3, 15), 100), [3, 3], [1, 2]],
      ['5 copies, again at 145 mm', twice(down(5, 15), 145), [3, 4], [1, 1]],
      ['a pocket inside a lopsided box', [0, -15, -30, 200], [3, 3], [1, 1]]
    ])('keeps the pocket in the middle when that keeps more: %s', (_, offsets, now, before) => {
      expect(kept(offsets, 10, byAll(offsets, 10))).toEqual(before)
      expect(kept(offsets, 10, 37)).toEqual(now)
      for (const alongY of [false, true])
        for (const sign of [1, -1]) {
          const signed = offsets.map((at) => (at === 0 ? 0 : at * sign))
          const [move] = movesIntoBin([row(signed, 10, alongY)], inBin, WALLS)
          expect(alongY ? move.dy : move.dx).toBeCloseTo(37, 6)
          expect(alongY ? move.dx : move.dy).toBeCloseTo(37, 6)
        }
    })

    it('goes by the middle of them all when that keeps more, or as many', () => {
      const more = [0, 30, 60, 200, -60]
      expect(kept(more, 10, 37)).toEqual([2, 2])
      expect(kept(more, 10, byAll(more, 10))).toEqual([3, 3])
      expect(movesIntoBin([row(more)], inBin, WALLS)[0].dx).toBeCloseTo(3.1, 6)
      const same = [0, 200, -100]
      expect(kept(same, 10, 37)).toEqual(kept(same, 10, byAll(same, 10)))
      expect(movesIntoBin([row(same)], inBin, WALLS)[0].dx).toBeCloseTo(3.1, 6)
    })

    it('counts a pocket wholly inside the walls before those that run through them', () => {
      const offsets = twice(down(3, 12), 80)
      expect(kept(offsets, 6, byAll(offsets, 6))).toEqual([2, 4])
      expect(kept(offsets, 6, 39)).toEqual([3, 3])
      expect(movesIntoBin([row(offsets, 6)], inBin, WALLS)[0].dx).toBeCloseTo(39, 6)
    })

    it('does the same for two selected items that run opposite ways', () => {
      // One row runs left from its pocket, and the other a long way right, 20 mm lower.
      const left = row([0, -15, -30], 10, false, 'left')
      const right = row([0, 200], 10, false, 'right')
      const lower = (each: ShapeAABB) => ({ ...each, minY: each.minY + 20, maxY: each.maxY + 20 })
      const moved = {
        ...right,
        ...lower(right),
        source: lower(right.source),
        copies: right.copies.map(lower)
      }
      expect(movesIntoBin([left, { ...moved, id: 'right' }], inBin, WALLS)).toEqual([
        { id: 'left', dx: 37, dy: 27 },
        { id: 'right', dx: 37, dy: 27 }
      ])
    })

    it('never keeps fewer than either middle would, over many rows', () => {
      let rows = 0
      let pocketWins = 0
      let allWins = 0
      for (const size of [6, 10, 16, 20, 30])
        for (const spacing of [12, 15, 20, 25, 33, 45])
          for (const count of [2, 3, 4, 5, 6])
            for (const by of [60, 80, 100, 120, 145, 170, 200, 260])
              for (const sign of [1, -1])
                for (const alongY of [false, true]) {
                  const offsets = twice(down(count, spacing), by).map((at) => at * sign + 0)
                  const [move] = movesIntoBin([row(offsets, size, alongY)], inBin, WALLS)
                  const found = kept(offsets, size, alongY ? move.dy : move.dx)
                  const pocket = kept(offsets, size, byPocket(size))
                  const all = kept(offsets, size, byAll(offsets, size))
                  const name = `${count} × ${size} mm every ${spacing}, again at ${by * sign}`
                  expect(isLess(found, pocket), `${name}: fewer than by the pocket`).toBe(false)
                  expect(isLess(found, all), `${name}: fewer than by them all`).toBe(false)
                  rows++
                  if (isLess(all, pocket)) pocketWins++
                  if (isLess(pocket, all)) allWins++
                }
      // Each of the two is the better one for many of them.
      expect(Math.min(pocketWins, allWins)).toBeGreaterThan(rows / 50)
    })

    it('chooses along X and along Y apart', () => {
      // One way in X, so at the wall there. Both ways in Y, so in the middle there.
      const copies = [0, 50, 100, 150, 200].flatMap((x) =>
        [0, -15, -30, 200].map((y) => ({ minX: x, minY: y, maxX: x + 10, maxY: y + 10 }))
      )
      const patterned = { ...box('s', 0, -30, 210, 210), source: copies[0], copies }
      const [move] = movesIntoBin([patterned], inBin, WALLS)
      expect(move.dx).toBeCloseTo(3.1, 6)
      expect(move.dy).toBeCloseTo(37, 6)
    })

    it('leaves rows that run one way at the wall their pocket starts from', () => {
      for (const size of [6, 10, 20])
        for (const spacing of [12, 25, 45])
          for (const count of [5, 8, 20])
            for (const sign of [1, -1]) {
              const offsets = Array.from({ length: count }, (_, i) => i * spacing * sign + 0)
              const [move] = movesIntoBin([row(offsets, size)], inBin, WALLS)
              expect(move.dx).toBeCloseTo(byAll(offsets, size), 6)
            }
    })
  })

  it('has nothing to move when nothing is given', () => {
    expect(movesIntoBin([], bin('b', 0, 84), ROOM)).toEqual([])
  })
})

describe('movesOutOfBins', () => {
  it('moves shapes straight right, to just past the last bin', () => {
    const bins = [bin('a', 0, 84), bin('b', 126, 84)]
    // The last bin ends at x 210. The shapes start at x 20, so they move 200.
    expect(movesOutOfBins([box('s', 20, 30, 30, 40), box('t', 50, 30, 60, 40)], bins)).toEqual([
      { id: 's', dx: 200, dy: 0 },
      { id: 't', dx: 200, dy: 0 }
    ])
  })

  it('has nothing to do without bins or without shapes', () => {
    expect(movesOutOfBins([box('s', 0, 0, 1, 1)], [])).toEqual([])
    expect(movesOutOfBins([], [bin('a', 0, 84)])).toEqual([])
  })
})
