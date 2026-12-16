import { describe, expect, it, vi } from 'vitest'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { refusesNewPockets } from '../pattern-edits'
import { notifyPocketLimit } from '../project-notices'

vi.mock('../project-notices', () => ({ notifyPocketLimit: vi.fn() }))

const pocket = (id: string): LayoutShape => ({ id, groupId: null }) as LayoutShape

/** A pattern of 100 by 100 copies of the pocket `sourceId`: 10,000 pockets. */
const grid = (sourceId: string): LayoutPattern => ({
  id: `p-${sourceId}`,
  sourceId,
  groupId: null,
  axes: [0, 1].map((y) => ({
    direction: { x: 1 - y, y },
    count: 100,
    spacing: { mode: 'pitch' as const, value: 20, measure: 'center' as const }
  }))
})

/** An engine holding these pockets and patterns, as far as the count reads it. */
function engineWith(shapes: LayoutShape[], patterns: LayoutPattern[]): LayoutEngine {
  return {
    getAllShapes: () => shapes,
    getAllGroups: () => [],
    getPatterns: () => patterns
  } as unknown as LayoutEngine
}

describe('refusesNewPockets', () => {
  it('refuses a pocket that takes the layout past 50,000, every copy counted, and says so', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    // Five patterns of 10,000: the layout is at its limit.
    const full = engineWith(ids.map(pocket), ids.map(grid))

    expect(refusesNewPockets(full, 1)).toBe(true)
    expect(notifyPocketLimit).toHaveBeenCalledWith(50_000)
  })

  it('lets pockets in while the layout has room, saying nothing', () => {
    vi.mocked(notifyPocketLimit).mockClear()
    const ids = ['a', 'b', 'c', 'd']
    const roomy = engineWith(ids.map(pocket), ids.map(grid))

    expect(refusesNewPockets(roomy, 10_000)).toBe(false)
    expect(refusesNewPockets(engineWith([pocket('a')], []), 0)).toBe(false)
    expect(notifyPocketLimit).not.toHaveBeenCalled()
  })

  it('counts plain pockets too, as a paste of many can pass the limit', () => {
    expect(refusesNewPockets(engineWith([pocket('a')], []), 50_000)).toBe(true)
  })
})
