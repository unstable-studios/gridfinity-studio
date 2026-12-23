import { describe, it, expect } from 'vitest'
import { patternCounts, patternLabel, patternLevelsByRoot } from '../pattern-tree'
import type { LayoutPatternData } from '../../../../shared/types/project'

function pattern(id: string, sourceId: string, counts: number[]): LayoutPatternData {
  return {
    id,
    sourceId,
    groupId: null,
    axes: counts.map((count, i) => ({
      direction: i === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 },
      count,
      spacing: { mode: 'pitch' as const, value: 10, measure: 'center' as const }
    }))
  }
}

describe('pattern tree', () => {
  it('lists a nested pattern under its source, outermost first', () => {
    const layout = {
      shapes: [
        { id: 'socket', type: 'rect', groupId: null },
        { id: 'loose', type: 'rect', groupId: null }
      ],
      groups: [],
      patterns: [pattern('inner', 'socket', [3]), pattern('outer', 'inner', [2])]
    }

    const levels = patternLevelsByRoot(layout)

    expect(levels.get('socket')?.map((p) => p.id)).toEqual(['outer', 'inner'])
    expect(levels.has('loose')).toBe(false)
  })

  it('labels a pattern by its name, or as a pattern, with its counts', () => {
    expect(patternLabel({ ...pattern('p', 's', [3, 2]), name: 'Row' })).toBe('Row')
    expect(patternLabel({ ...pattern('p', 's', [3, 2]), name: '  ' })).toBe('Pattern')
    expect(patternCounts(pattern('p', 's', [3, 2]))).toBe('3 × 2')
  })
})
