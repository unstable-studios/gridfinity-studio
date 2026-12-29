import { describe, it, expect } from 'vitest'
import { depthChoices, movesIntoBin, movesOutOfBins, sizeSteps } from '../menu-actions'
import type { LayoutGroup } from '@/layout-engine/types'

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
    expect(enabled).toEqual(['Remove a column', 'Add a row', 'Remove a row', 'Shorter'])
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
    expect(disabled).toEqual(['Remove a column', 'Remove a row', 'Shorter'])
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
    expect(movesIntoBin([box('s', 0, 0, 10, 20)], bin('b', 100, 100), ROOM)).toEqual([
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

  it('puts pockets in the middle on their own when each fits with its copies', () => {
    // The row is 70 wide and fits. With the other pocket it is 95, and a copy would be outside.
    const row = { ...box('s', 0, 0, 70, 10), source: { minX: 0, minY: 0, maxX: 10, maxY: 10 } }
    expect(movesIntoBin([row, box('t', -25, 0, -15, 10)], bin('b', 0, 84), ROOM)).toEqual([
      { id: 's', dx: 7, dy: 37 },
      { id: 't', dx: 62, dy: 37 }
    ])
  })

  it('keeps the copies that fit inside beside a pattern whose copies don’t', () => {
    const source = { minX: 0, minY: 0, maxX: 10, maxY: 10 }
    const long = { ...box('s', 0, 0, 200, 10), source }
    const short = { ...box('t', 60, 0, 120, 10), source: { ...source, minX: 60, maxX: 70 } }
    // The row of 60 goes to the middle, 12..72, and the long one starts at the wall.
    expect(movesIntoBin([long, short], bin('b', 0, 84), ROOM)).toEqual([
      { id: 's', dx: 3, dy: 37 },
      { id: 't', dx: -48, dy: 37 }
    ])
  })

  it('keeps each source inside the walls when together they fit only over them', () => {
    // 80 wide together, in a bin of 84 with 78 between its walls.
    const long = {
      ...box('s', 0, 0, 200, 10),
      source: { minX: 0, minY: 0, maxX: 10, maxY: 10 }
    }
    expect(movesIntoBin([long, box('t', 70, 0, 80, 10)], bin('b', 0, 84), ROOM)).toEqual([
      { id: 's', dx: 3, dy: 37 },
      { id: 't', dx: -33, dy: 37 }
    ])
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
