import { describe, it, expect } from 'vitest'
import { binsToArrange, planAutoArrange } from '../auto-arrange'
import type { GroupPlacement, LayoutGroup } from '@/layout-engine/types'

const U = 42

/** A bin `w` × `d` units with its lower-left corner at grid cell (cx, cy), y down. */
function bin(id: string, cx: number, cy: number, w = 1, d = 1): LayoutGroup {
  return {
    id,
    x: cx * U,
    y: cy * U,
    width: w * U,
    height: d * U,
    rotation: 0,
    childIds: [],
    style: { fill: '', stroke: '', strokeWidth: 1 },
    metadata: { widthUnits: w, depthUnits: d, heightUnits: 3, hasLip: true }
  }
}

/** Each bin's place after the plan, as [x, y, width, height] in cells. */
function after(groups: LayoutGroup[], placements: GroupPlacement[]): Map<string, number[]> {
  return new Map(
    groups.map((g) => {
      const p = placements.find((placement) => placement.id === g.id)
      const [w, h] = p?.turn ? [g.height, g.width] : [g.width, g.height]
      return [g.id, [(p?.x ?? g.x) / U, (p?.y ?? g.y) / U, w / U, h / U]]
    })
  )
}

function expectNoOverlap(places: Map<string, number[]>): void {
  const list = [...places.entries()]
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [, [ax, ay, aw, ah]] = list[i]
      const [, [bx, by, bw, bh]] = list[j]
      const apart = ax + aw <= bx || bx + bw <= ax || ay <= by - bh || by <= ay - ah
      expect(apart, `${list[i][0]} and ${list[j][0]} apart`).toBe(true)
    }
  }
}

describe('binsToArrange', () => {
  it('takes the selected bins, or all when none is selected', () => {
    const groups = [bin('a', 0, 1), bin('b', 3, 1), bin('c', 6, 1)]
    expect(binsToArrange(groups, ['b', 'shape']).map((g) => g.id)).toEqual(['b'])
    expect(binsToArrange(groups, ['shape']).map((g) => g.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('planAutoArrange', () => {
  it('packs scattered bins into the smallest rectangle from their lower-left corner', () => {
    const groups = [bin('a', 0, 1, 2, 2), bin('b', 5, 1), bin('c', 9, 4), bin('d', 2, 8, 2, 1)]
    const ids = groups.map((g) => g.id)
    const plan = planAutoArrange(groups, ids, { kind: 'smallest' }, false, U)
    const places = after(groups, plan.placements)
    expectNoOverlap(places)
    expect(plan.left).toEqual([])
    // 4 + 1 + 1 + 2 cells: a 2 × 4 or 4 × 2 rectangle, from x 0 and the lowest edge, y 8.
    const xs = [...places.values()].flatMap(([x, , w]) => [x, x + w])
    const ys = [...places.values()].flatMap(([, y, , h]) => [y, y - h])
    expect(Math.min(...xs)).toBe(0)
    expect(Math.max(...ys)).toBe(8)
    expect((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))).toBe(8)
    // Every bin stays on the grid.
    for (const p of plan.placements) {
      expect(Number.isInteger(p.x / U) && Number.isInteger(p.y / U)).toBe(true)
    }
  })

  it('packs into a size in mm, and leaves the bins that do not fit where they are', () => {
    const groups = [bin('a', 0, 1, 2, 2), bin('b', 5, 1, 2, 2), bin('c', 9, 1, 2, 2)]
    const ids = groups.map((g) => g.id)
    // 4 × 2 units, with a little to spare that holds no more.
    const plan = planAutoArrange(groups, ids, { kind: 'size', width: 180, depth: 90 }, false, U)
    expect(plan.left.map((g) => g.id)).toEqual(['c'])
    expect(plan.placements.find((p) => p.id === 'c')).toBeUndefined()
    const places = after(groups, plan.placements)
    expectNoOverlap(places)
    expect(places.get('a')).toEqual([0, 1, 2, 2])
    expect(places.get('b')).toEqual([2, 1, 2, 2])
  })

  it('turns bins to fit when rotation is allowed', () => {
    const groups = [bin('a', 0, 3, 1, 3), bin('b', 4, 3, 3, 1)]
    const ids = ['a', 'b']
    const into = { kind: 'size', width: 3 * U, depth: 2 * U } as const
    // As it is, a is too deep; left where it is, it is in b's way too.
    expect(planAutoArrange(groups, ids, into, false, U).left.map((g) => g.id)).toEqual(['a', 'b'])
    const plan = planAutoArrange(groups, ids, into, true, U)
    expect(plan.left).toEqual([])
    expect(plan.placements.find((p) => p.id === 'a')?.turn).toBe(true)
    expectNoOverlap(after(groups, plan.placements))
  })

  it('keeps clear of bins it is not arranging, and of the bins it leaves out', () => {
    // b is not selected and stands in the middle of where a and c would go.
    const groups = [bin('a', 0, 1), bin('b', 1, 1), bin('c', 4, 1), bin('big', 6, 1, 3, 3)]
    const plan = planAutoArrange(
      groups,
      ['a', 'c', 'big'],
      { kind: 'size', width: 3 * U, depth: 1 * U },
      false,
      U
    )
    expect(plan.left.map((g) => g.id)).toEqual(['big'])
    const places = after(groups, plan.placements)
    expect(places.get('b')).toEqual([1, 1, 1, 1])
    expect(places.get('a')).toEqual([0, 1, 1, 1])
    expect(places.get('c')).toEqual([2, 1, 1, 1])
    expectNoOverlap(places)
  })
})
