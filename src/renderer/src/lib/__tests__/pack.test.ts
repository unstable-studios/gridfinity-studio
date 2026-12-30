import { afterEach, describe, it, expect, vi } from 'vitest'
import { TakenCells, pack, packRows, packSmallest } from '../pack'
import type { PackItem, PackRect, PackResult } from '../pack'

const item = (id: string, width: number, height: number): PackItem => ({ id, width, height })

/** The rectangles a result puts its items in. */
function rects(items: PackItem[], result: PackResult): Map<string, PackRect> {
  return new Map(
    result.placed.map(({ id, x, y, turned }) => {
      const { width, height } = items.find((i) => i.id === id)!
      return [id, turned ? { x, y, width: height, height: width } : { x, y, width, height }]
    })
  )
}

function overlaps(a: PackRect, b: PackRect, gap = 0): boolean {
  const near = 1e-6
  return !(
    a.x + a.width + gap <= b.x + near ||
    b.x + b.width + gap <= a.x + near ||
    a.y + a.height + gap <= b.y + near ||
    b.y + b.height + gap <= a.y + near
  )
}

function expectApart(placed: Map<string, PackRect>, gap = 0): void {
  const list = [...placed.values()]
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      expect(overlaps(list[i], list[j], gap), `${i} and ${j} apart`).toBe(false)
    }
  }
}

describe('pack', () => {
  it('fills rows from the lower left, tallest first', () => {
    const items = [item('a', 1, 1), item('b', 2, 2), item('c', 2, 2), item('d', 1, 1)]
    const result = pack(items, { width: 4, height: Infinity })
    const placed = rects(items, result)
    expect(placed.get('b')).toMatchObject({ x: 0, y: 0 })
    expect(placed.get('c')).toMatchObject({ x: 2, y: 0 })
    expect(placed.get('a')).toMatchObject({ x: 0, y: 2 })
    expect(placed.get('d')).toMatchObject({ x: 1, y: 2 })
    expect([result.width, result.height]).toEqual([4, 3])
    expect(result.unplaced).toEqual([])
  })

  it('leaves out what does not fit, and names it in the order given', () => {
    const items = [item('wide', 5, 1), item('a', 2, 2), item('b', 2, 2), item('c', 2, 2)]
    const result = pack(items, { width: 4, height: 2 })
    expect(result.unplaced).toEqual(['wide', 'c'])
    expectApart(rects(items, result))
  })

  it('turns an item also after one of its size that may not turn found no room', () => {
    const items = [{ ...item('fixed', 3, 1), isFixed: true }, item('free', 3, 1)]
    const result = pack(items, { width: 1, height: 3, allowRotation: true })
    expect(result.unplaced).toEqual(['fixed'])
    expect(result.placed).toMatchObject([{ id: 'free', turned: true }])
  })

  it('turns an item a quarter turn only when allowed and it helps', () => {
    const items = [item('tall', 1, 3)]
    expect(pack(items, { width: 3, height: 1 }).unplaced).toEqual(['tall'])
    const turned = pack(items, { width: 3, height: 1, allowRotation: true })
    expect(turned.placed).toEqual([{ id: 'tall', x: 0, y: 0, turned: true }])
    // When it fits as it is, it stays as it is.
    expect(pack(items, { width: 3, height: 3, allowRotation: true }).placed[0].turned).toBe(false)
  })

  it('keeps clear of obstacles', () => {
    const items = [item('a', 2, 1), item('b', 1, 1)]
    const obstacles = [{ x: 0, y: 0, width: 1, height: 1 }]
    const result = pack(items, { width: 3, height: 2, obstacles })
    const placed = rects(items, result)
    for (const rect of placed.values()) expect(overlaps(rect, obstacles[0])).toBe(false)
    expect(placed.get('a')).toMatchObject({ x: 1, y: 0 })
    expect(placed.get('b')).toMatchObject({ x: 0, y: 1 })
  })

  it('packs the same around taken cells as around the obstacles they came from', () => {
    // Overlapping, touching, and partly or wholly off the frame.
    const obstacles = [
      { x: 0, y: 0, width: 2, height: 1 },
      { x: 1, y: 0, width: 2, height: 3 },
      { x: 5, y: 1, width: 1, height: 1 },
      { x: -3, y: 2, width: 4, height: 2 },
      { x: 4, y: -2, width: 1, height: 1 }
    ]
    const items = [item('a', 3, 2), item('b', 1, 1), item('c', 2, 1), item('d', 1, 3)]
    for (const allowRotation of [false, true]) {
      const options = { width: 7, height: 8, allowRotation }
      expect(pack(items, { ...options, cells: new TakenCells(obstacles) })).toEqual(
        pack(items, { ...options, obstacles })
      )
    }
  })

  it('keeps the gap between items and inside the region', () => {
    const items = [item('a', 10, 5), item('b', 10, 5), item('c', 10, 5)]
    const result = pack(items, { width: 22, height: 20, gap: 2 })
    const placed = rects(items, result)
    expectApart(placed, 2)
    expect(placed.get('a')).toMatchObject({ x: 0, y: 0 })
    expect(placed.get('b')).toMatchObject({ x: 12, y: 0 })
    expect(placed.get('c')).toMatchObject({ x: 0, y: 7 })
    for (const rect of placed.values()) expect(rect.x + rect.width).toBeLessThanOrEqual(22)
  })

  it('puts each item in the lowest, then leftmost, place it can rest', () => {
    let state = 3
    const next = (below: number): number => (state = (state * 48271) % 2147483647) % below
    for (let run = 0; run < 200; run++) {
      const [width, height, gap] = [60 + next(80), 60 + next(80), next(4)]
      const items = Array.from({ length: 12 }, (_, i) =>
        item(`${i}`, 5 + next(6) * 7.5, 5 + next(6) * 7.5)
      )
      const result = pack(items, { width, height, gap })
      const placed = [...rects(items, result).values()]
      expectApart(rects(items, result), gap)
      /** Every place `size` could rest beside `others`, trying each far side with each other. */
      const free = (size: PackItem, others: PackRect[]): PackRect[] =>
        [0, ...others.map((r) => r.y + r.height + gap)].flatMap((y) =>
          [0, ...others.map((r) => r.x + r.width + gap)]
            .map((x) => ({ x, y, width: size.width, height: size.height }))
            .filter(
              (r) =>
                r.x + r.width <= width + 1e-6 &&
                r.y + r.height <= height + 1e-6 &&
                !others.some((other) => overlaps(r, other, gap))
            )
        )
      placed.forEach((rect, i) => {
        const size = { id: '', width: rect.width, height: rect.height }
        for (const { x, y } of free(size, placed.slice(0, i))) {
          expect(y > rect.y - 1e-6 && (y > rect.y + 1e-6 || x > rect.x - 1e-6)).toBe(true)
        }
      })
      for (const id of result.unplaced) {
        expect(
          free(
            items.find((i) => i.id === id)!,
            placed
          )
        ).toEqual([])
      }
    }
  })
})

describe('packSmallest', () => {
  it('finds the smallest rectangle, with no gaps', () => {
    // Four 1×1 and one 2×2: 8 cells, which a 4×2 or 2×4 holds.
    const items = [item('big', 2, 2), ...['a', 'b', 'c', 'd'].map((id) => item(id, 1, 1))]
    const result = packSmallest(items, {})
    expect(result.width * result.height).toBe(8)
    expect(result.unplaced).toEqual([])
    expectApart(rects(items, result))
  })

  it('prefers the squarer of two rectangles of one area', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => item(id, 1, 1))
    const result = packSmallest(items, {})
    expect([result.width, result.height]).toEqual([2, 2])
  })

  it('turns items to fill the rectangle when allowed', () => {
    // Two 1×3 and a 3×1: as given they need 3×4; turning the 3×1 makes a 3×3 square.
    const items = [item('a', 1, 3), item('b', 1, 3), item('c', 3, 1)]
    expect(packSmallest(items, {}).width * packSmallest(items, {}).height).toBeGreaterThan(9)
    const turned = packSmallest(items, { allowRotation: true })
    expect([turned.width, turned.height]).toEqual([3, 3])
    expectApart(rects(items, turned))
  })

  it('packs nothing into nothing', () => {
    expect(packSmallest([], {})).toEqual({ placed: [], unplaced: [], width: 0, height: 0 })
  })
})

describe('TakenCells', () => {
  afterEach(() => vi.restoreAllMocks())

  it('looks only at the rows that are taken, however high a place is', () => {
    const cells = new TakenCells([
      { x: 5, y: 2, width: 3, height: 2 },
      { x: 9, y: 40_000, width: 1, height: 1 }
    ])
    const rows = vi.spyOn(Map.prototype, 'get')
    const untils = [0, 3, 4, 40_000, 40_001].map((y) =>
      cells.blockedUntil({ x: 0, y, width: 100_000, height: 100_000 })
    )
    const looks = rows.mock.calls.length
    rows.mockRestore()
    expect(untils).toEqual([8, 8, 10, 10, null])
    expect(looks).toBeLessThanOrEqual(5)
  })
})

describe('packSmallest with sides of a million', () => {
  it('ends, with every item placed and none on another', () => {
    const items = Array.from({ length: 12 }, (_, i) =>
      item(String(i), 1_000_000 - i * 70_000, i + 1)
    )
    const result = packSmallest(items, {})
    expect(result.unplaced).toEqual([])
    expectApart(rects(items, result))
  })
})

describe('packRows', () => {
  it('spaces a row evenly, the ends included', () => {
    const items = [item('a', 10, 10), item('b', 20, 10)]
    const result = packRows(items, { width: 60, height: 30, gap: 2 })
    // 30 mm left over in a row of two: three gaps of 10. The larger goes in first.
    expect(rects(items, result).get('b')).toEqual({ x: 10, y: 10, width: 20, height: 10 })
    expect(rects(items, result).get('a')).toEqual({ x: 40, y: 10, width: 10, height: 10 })
    expect(result.unplaced).toEqual([])
  })

  it('starts a row above when one is full, with equal gaps between rows', () => {
    const items = [item('a', 30, 10), item('b', 30, 10), item('c', 30, 10)]
    const result = packRows(items, { width: 70, height: 40, gap: 2 })
    const placed = rects(items, result)
    expect(placed.get('a')!.y).toBe(placed.get('b')!.y)
    // Two rows of 10 in 40: three gaps of 20/3.
    expect(placed.get('a')!.y).toBeCloseTo(20 / 3)
    expect(placed.get('c')!.y).toBeCloseTo(10 + 40 / 3)
    expect(placed.get('c')!.x).toBe(20)
  })

  it('needs no gap at the edges: when equal gaps are too small, items keep the least', () => {
    const items = [item('a', 20, 10), item('b', 20, 10)]
    // Equal gaps would be 5/3; the two keep 4 between them and share the 1 left at the ends.
    const result = packRows(items, { width: 45, height: 10, gap: 4 })
    const xs = result.placed.map((p) => p.x).sort((m, n) => m - n)
    expect(xs[0]).toBeCloseTo(0.5)
    expect(xs[1]).toBeCloseTo(24.5)
    expect(result.placed.map((p) => p.y)).toEqual([0, 0])
    // One item on its own needs no gap at all.
    expect(packRows([item('w', 30, 10)], { width: 30, height: 10, gap: 4 }).unplaced).toEqual([])
  })

  it('centers a short item in its row', () => {
    const items = [item('tall', 10, 20), item('short', 10, 10)]
    const result = packRows(items, { width: 40, height: 30, gap: 1 })
    const placed = rects(items, result)
    expect(placed.get('tall')!.y).toBe(5)
    expect(placed.get('short')!.y).toBe(10)
  })

  it('keeps the least gap between items, and lists what has no room in the order given', () => {
    const items = [item('a', 20, 10), item('b', 20, 10), item('c', 20, 10)]
    // Three of 20 and two gaps of 5 take 70, more than 55; a second row needs 25, more than 20.
    const result = packRows(items, { width: 55, height: 20, gap: 5 })
    expect(result.placed.map((p) => p.id)).toEqual(['a', 'b'])
    expect(result.unplaced).toEqual(['c'])
  })

  it('turns an item only when rotation is allowed and it fits no other way', () => {
    const items = [item('long', 10, 40)]
    expect(packRows(items, { width: 50, height: 20, gap: 2 }).unplaced).toEqual(['long'])
    const turned = packRows(items, { width: 50, height: 20, gap: 2, allowRotation: true })
    expect(turned.placed).toEqual([{ id: 'long', x: 5, y: 5, turned: true }])
    expect(
      packRows([item('a', 10, 5)], { width: 50, height: 20, allowRotation: true }).placed[0].turned
    ).toBe(false)
  })
})
