import { describe, it, expect } from 'vitest'
import { pack, packSmallest } from '../pack'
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
