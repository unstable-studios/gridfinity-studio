import { afterEach, describe, it, expect, vi } from 'vitest'
import type { ArrangeInto } from '../auto-arrange'
import { binsToArrange, planAutoArrange, unitsIn } from '../auto-arrange'
import { TakenCells } from '../pack'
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

  it('takes the others of a selected bin’s group along', () => {
    const groups = [bin('a', 0, 1), bin('b', 3, 1), bin('c', 6, 1)]
    const itemGroupOf = (id: string): string | null => (id === 'b' ? null : 'g')
    expect(binsToArrange(groups, ['c'], itemGroupOf).map((g) => g.id)).toEqual(['a', 'c'])
    expect(binsToArrange(groups, ['b'], itemGroupOf).map((g) => g.id)).toEqual(['b'])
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

  describe('with a group of bins', () => {
    const itemGroupOf = (id: string): string | null => (id === 'a' || id === 'b' ? 'g' : null)
    // Together a and b are 3 wide and 2 high, with a gap in the middle.
    const groups = [bin('a', 5, 4), bin('b', 7, 3), bin('c', 0, 9, 3, 1), bin('d', 9, 9, 3, 1)]
    const ids = groups.map((g) => g.id)
    const plan = (into: ArrangeInto, allowRotation = false): ReturnType<typeof planAutoArrange> =>
      planAutoArrange(groups, ids, into, allowRotation, U, 0, [], undefined, itemGroupOf)

    it('packs it as one, each bin in its place in it', () => {
      const { placements, left } = plan({ kind: 'smallest' })
      const places = after(groups, placements)
      expect(left).toEqual([])
      expectNoOverlap(places)
      const [[ax, ay], [bx, by]] = [places.get('a')!, places.get('b')!]
      expect([bx - ax, by - ay]).toEqual([2, -1])
      const xs = [...places.values()].flatMap(([x, , w]) => [x, x + w])
      const ys = [...places.values()].flatMap(([, y, , h]) => [y, y - h])
      expect(Math.max(...xs) - Math.min(...xs)).toBe(3)
      expect(Math.max(...ys) - Math.min(...ys)).toBe(4)
    })

    it('is not too large when only another bin is in its way', () => {
      // It fits in 3 by 2, but one that isn't arranged is there.
      const all = [...groups.slice(0, 2), bin('x', 6, 4)]
      const into: ArrangeInto = { kind: 'size', width: 3 * U, depth: 2 * U }
      const args = [into, false, U, 0, [], undefined, itemGroupOf] as const
      const { left, groupsTooLarge } = planAutoArrange(all, ['a', 'b'], ...args)
      expect(left.map((g) => g.id)).toEqual(['a', 'b'])
      expect(groupsTooLarge).toEqual([])
    })

    it('leaves all of it where there is no room, and does not turn it', () => {
      const into: ArrangeInto = { kind: 'size', width: 2 * U, depth: 8 * U }
      const { placements, left, groupsTooLarge } = plan(into, true)
      expect(left.map((g) => g.id)).toEqual(['a', 'b'])
      expect(groupsTooLarge).toEqual([itemGroupOf('a')])
      expect(placements.map(({ id, turn }) => [id, turn])).toEqual([
        ['c', true],
        ['d', true]
      ])
    })
  })

  it('packs on a grid that has moved', () => {
    const at = { x: 3, y: -16 }
    const groups = [bin('a', 0, 1), bin('b', 5, 1), bin('c', 9, 4)].map((group) => ({
      ...group,
      x: group.x + at.x,
      y: group.y + at.y
    }))
    const ids = groups.map((g) => g.id)
    const plan = planAutoArrange(groups, ids, { kind: 'smallest' }, false, U, 0, [], at)
    expect(plan.placements.length).toBeGreaterThan(0)
    for (const p of plan.placements) {
      const [column, row] = [(p.x - at.x) / U, (p.y - at.y) / U]
      expect(column).toBeCloseTo(Math.round(column), 9)
      expect(row).toBeCloseTo(Math.round(row), 9)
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

  it('leaves out the bin outside the area, whatever order the bins were made in', () => {
    // b was made first but stands outside a one-cell area; a is already in it.
    const groups = [bin('b', 1, 1), bin('a', 0, 1)]
    const into = { kind: 'size', width: U, depth: U } as const
    const plan = planAutoArrange(groups, ['b', 'a'], into, false, U)
    expect(plan.left.map((g) => g.id)).toEqual(['b'])
    const places = after(groups, plan.placements)
    expect(places.get('a')).toEqual([0, 1, 1, 1])
    expectNoOverlap(places)
  })

  it('counts whole units in a size typed in mm, allowing for the tolerance', () => {
    expect(unitsIn(126, U, 0)).toBe(3)
    expect(unitsIn(125.9, U, 0)).toBe(2)
    // Three bins side by side measure 126 − 2 × 0.25 mm.
    expect(unitsIn(125.5, U, 0.25)).toBe(3)
    const groups = [bin('a', 0, 1), bin('b', 2, 1), bin('c', 4, 1)]
    const into = { kind: 'size', width: 125.5, depth: 41.5 } as const
    expect(planAutoArrange(groups, ['a', 'b', 'c'], into, false, U, 0.25).left).toEqual([])
    expect(planAutoArrange(groups, ['a', 'b', 'c'], into, false, U, 0).left).toHaveLength(3)
  })

  it('keeps packed bins on the grid when the bins start off it', () => {
    const groups = [{ ...bin('a', 0, 1), x: 5, y: 40 }, bin('b', 3, 1)]
    const plan = planAutoArrange(groups, ['a', 'b'], { kind: 'smallest' }, false, U)
    for (const p of plan.placements) {
      expect(Number.isInteger(p.x / U) && Number.isInteger(p.y / U)).toBe(true)
    }
  })

  it('arranges a hundred bins of mixed sizes without trying every place', () => {
    const sizes = [
      [1, 1],
      [2, 1],
      [1, 3],
      [2, 2],
      [3, 2]
    ]
    const groups = Array.from({ length: 100 }, (_, i) => {
      const [w, d] = sizes[i % sizes.length]
      return bin(`b${i}`, (i % 10) * 4, Math.floor(i / 10) * 4 + 3, w, d)
    })
    const ids = groups.map((g) => g.id)
    // Each place tried is checked against the rectangles already placed with one `find`,
    // or one `every`.
    const checks = [vi.spyOn(Array.prototype, 'find'), vi.spyOn(Array.prototype, 'every')]
    const plan = planAutoArrange(groups, ids, { kind: 'smallest' }, true, U)
    const tried = checks.reduce((sum, check) => sum + check.mock.calls.length, 0)
    for (const check of checks) check.mockRestore()
    expect(tried).toBeGreaterThan(0)
    expect(tried).toBeLessThan(500_000)
    expect(plan.left).toEqual([])
    expectNoOverlap(after(groups, plan.placements))
  })

  it('packs a bin that is not a whole number of units as the cells it covers', () => {
    // Two 1u bins joined 10 mm apart make a 94 mm bin: it takes three cells, not two.
    const joined = { ...bin('j', 0, 1), width: 94 }
    const groups = [joined, bin('b', 5, 1)]
    const plan = planAutoArrange(groups, ['j', 'b'], { kind: 'smallest' }, false, U)
    const places = new Map(
      groups.map((g) => {
        const p = plan.placements.find((placement) => placement.id === g.id)!
        return [g.id, [p.x / U, p.y / U, g.width / U, g.height / U]]
      })
    )
    expectNoOverlap(places)
    expect(plan.left).toEqual([])
  })

  it('keeps bins clear of shapes in no bin', () => {
    const groups = [bin('a', 0, 1), bin('b', 3, 1)]
    // A loose shape in the cell right of a's: b goes past it.
    const loose = { minX: U + 5, minY: 5, maxX: U + 30, maxY: 30 }
    const plan = planAutoArrange(groups, ['a', 'b'], { kind: 'smallest' }, false, U, 0, [loose])
    const places = after(groups, plan.placements)
    for (const [x, y, w, h] of places.values()) {
      const apart = x + w <= 1 || x >= 2 || y <= 0 || y - h >= 1
      expect(apart, 'clear of the loose shape').toBe(true)
    }
    expectNoOverlap(places)
  })
})

describe('auto-arrange beside a shape of any size', () => {
  it('keeps clear of a shape billions of units tall', () => {
    const tall = { minX: 0, maxX: 2 * U, minY: -1e11, maxY: 1e11 }
    const { placements, left } = planAutoArrange(
      [bin('a', 0, 0), bin('b', 5, 0)],
      ['a', 'b'],
      { kind: 'smallest' },
      false,
      U,
      0,
      [tall]
    )
    expect(left).toEqual([])
    expect(placements).toHaveLength(2)
    for (const { x, y } of placements) expect(x >= tall.maxX || y <= tall.minY).toBe(true)
  })
})

describe('auto-arrange of bins as large as only a file can hold', () => {
  afterEach(() => vi.restoreAllMocks())

  /** The rows of cells looked at for each place tried for three bins, sides of about `side`. */
  function rowsLookedAt(side: number): number {
    const groups = [0, 1, 2].map((i) => bin(`b${i}`, i * 2 * side, 0, side - i, side - i))
    const loose = { minX: 0, maxX: 2 * U, minY: -2 * U, maxY: 0 }
    // Counted by hand: a spy that keeps millions of calls runs out of memory.
    let looks = 0
    const get = Map.prototype.get
    const places = vi.spyOn(TakenCells.prototype, 'blockedUntil')
    const ids = groups.map((group) => group.id)
    let placements: ReturnType<typeof planAutoArrange>['placements']
    try {
      Map.prototype.get = function (key) {
        looks++
        return get.call(this, key)
      }
      placements = planAutoArrange(groups, ids, { kind: 'smallest' }, true, U, 0, [
        loose
      ]).placements
    } finally {
      Map.prototype.get = get
    }
    const tried = places.mock.calls.length
    expect(tried).toBeGreaterThan(0)
    const placed = after(groups, placements)
    expect(placed.size).toBe(3)
    expectNoOverlap(placed)
    for (const [, [x, y]] of placed) expect(x >= 2 || y <= -2).toBe(true)
    return looks / tried
  }

  it('looks only at the few rows with a shape for each place, however tall the bins are', () => {
    expect(rowsLookedAt(20_000)).toBeLessThan(10)
  })
})

describe('auto-arrange around thousands of loose copies', () => {
  afterEach(() => vi.restoreAllMocks())

  /** The places looked at to pack 20 bins past `side` × `side` copies, `pitch` mm apart. */
  function placesLookedAt(side: number, pitch: number, into: ArrangeInto): number {
    const groups = Array.from({ length: 20 }, (_, i) => bin(`b${i}`, i * 3, 0, 2, 1))
    const loose = Array.from({ length: side * side }, (_, i) => {
      const left = (i % side) * pitch
      const bottom = -Math.floor(i / side) * pitch
      return { minX: left, maxX: left + 10, minY: bottom - 10, maxY: bottom }
    })
    const looks = vi.spyOn(TakenCells.prototype, 'blockedUntil')
    looks.mockClear()
    const ids = groups.map((group) => group.id)
    const plan = planAutoArrange(groups, ids, into, true, U, 0, loose)
    expect(plan.placements.length + plan.left.length).toBe(20)
    expectNoOverlap(after(groups, plan.placements))
    return looks.mock.calls.length
  }

  it.each([
    ['45 mm apart, smallest area', 45, { kind: 'smallest' }],
    ['85 mm apart, smallest area', 85, { kind: 'smallest' }],
    ['45 mm apart, a drawer', 45, { kind: 'size', width: 2100, depth: 2100 }],
    ['85 mm apart, a drawer', 85, { kind: 'size', width: 2100, depth: 2100 }]
  ] as const)('looks at no more places the more copies there are: %s', (_, pitch, into) => {
    const some = placesLookedAt(50, pitch, into)
    const many = placesLookedAt(100, pitch, into)
    expect(some).toBeLessThan(200_000)
    // Four times the copies, twice as many rows of them.
    expect(many).toBeLessThan(some * 2.5)
  })
})
