import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { refusesNewPockets } from '../pattern-edits'
import { notifyPocketLimit } from '../project-notices'

vi.mock('../project-notices', () => ({ notifyPocketLimit: vi.fn() }))

const pocket = (id: string, groupId: string | null = null): LayoutShape =>
  ({ id, groupId }) as LayoutShape

const bin = (id: string): LayoutGroup => ({ id, width: 42, height: 42 }) as LayoutGroup

/** A pattern of 100 by 100 copies of `sourceId`, a pocket or a bin: 10,000 copies. */
const grid = (sourceId: string): LayoutPattern => ({
  id: `p-${sourceId}`,
  sourceId,
  groupId: null,
  axes: [0, 1].map((y) => ({
    direction: { x: 1 - y, y },
    count: 100,
    spacing: { mode: 'pitch' as const, value: 2, measure: 'center' as const }
  }))
})

/** An engine holding these pockets, bins and patterns, as far as the count reads it. */
function engineWith(
  shapes: LayoutShape[],
  patterns: LayoutPattern[],
  groups: LayoutGroup[] = []
): LayoutEngine {
  return {
    getAllShapes: () => shapes,
    getAllGroups: () => groups,
    getPatterns: () => patterns
  } as unknown as LayoutEngine
}

describe('refusesNewPockets', () => {
  beforeEach(() => vi.mocked(notifyPocketLimit).mockClear())

  it('refuses a pocket that takes the layout past 50,000, every copy counted, and says so', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    // Five patterns of 10,000: the layout is at its limit.
    const full = engineWith(
      ids.map((id) => pocket(id)),
      ids.map(grid)
    )

    expect(refusesNewPockets(full, [pocket('new')])).toBe(true)
    expect(notifyPocketLimit).toHaveBeenCalledWith(50_000, 'added')
  })

  it('lets pockets in while the layout has room, saying nothing', () => {
    const ids = ['a', 'b', 'c', 'd']
    const roomy = engineWith(
      ids.map((id) => pocket(id)),
      ids.map(grid)
    )

    expect(refusesNewPockets(roomy, [pocket('new')])).toBe(false)
    expect(refusesNewPockets(engineWith([pocket('a')], []), [])).toBe(false)
    expect(notifyPocketLimit).not.toHaveBeenCalled()
  })

  it('counts plain pockets too, as a paste of many can pass the limit', () => {
    const many = Array.from({ length: 50_000 }, (_, i) => pocket(`n${i}`))
    expect(refusesNewPockets(engineWith([pocket('a')], []), many)).toBe(true)
  })

  it('counts a pocket added to a patterned bin once for each copy of the bin', () => {
    // A bin patterned 10,000 times, holding 4 pockets: 40,000.
    const holding = engineWith(
      ['a', 'b', 'c', 'd'].map((id) => pocket(id, 'bin')),
      [grid('bin')],
      [bin('bin')]
    )

    expect(refusesNewPockets(holding, [pocket('loose')])).toBe(false)
    expect(refusesNewPockets(holding, [pocket('one', 'bin')])).toBe(false)
    expect(refusesNewPockets(holding, [pocket('one', 'bin'), pocket('two', 'bin')])).toBe(true)
  })

  it('counts pockets pasted in a new bin once, as the new bin is not patterned', () => {
    const holding = engineWith(
      ['a', 'b', 'c', 'd'].map((id) => pocket(id, 'bin')),
      [grid('bin')],
      [bin('bin')]
    )
    const pasted = [pocket('one', 'copy'), pocket('two', 'copy')]

    expect(refusesNewPockets(holding, pasted, [bin('copy')])).toBe(false)
  })

  it('counts every copy in a pasted pattern', () => {
    const ids = ['a', 'b', 'c', 'd']
    const holding = engineWith(
      ids.map((id) => pocket(id)),
      ids.map(grid)
    )

    // 40,000, and 10,000 more: at the limit, then one past it.
    expect(refusesNewPockets(holding, [pocket('e')], [], [grid('e')])).toBe(false)
    expect(refusesNewPockets(holding, [pocket('e'), pocket('f')], [], [grid('e')])).toBe(true)
  })
})
