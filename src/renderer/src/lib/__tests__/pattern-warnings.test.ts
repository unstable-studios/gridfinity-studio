import { describe, it, expect } from 'vitest'
import { patternWarningText, patternWarnings } from '../pattern-warnings'
import type { LayoutPatternData, PatternSpacing } from '../../../../shared/types/project'

/** A 10 × 10 mm pocket centered at 21, 21 (stored, Y down) in an 84 mm bin at 0, 84. */
const box = { minX: 16, minY: 16, maxX: 26, maxY: 26 }
const bin = { x: 0, y: 84, width: 84, height: 84 }
const options = { baseUnit: 42, shapeExtent: () => ({ width: 10, height: 10 }) }

function row(count: number, spacing: PatternSpacing, along: 'x' | 'y' = 'x'): LayoutPatternData {
  return {
    id: 'p',
    sourceId: 'socket',
    groupId: 'bin',
    axes: [{ direction: along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 }, count, spacing }]
  }
}

const center = (value: number): PatternSpacing => ({ mode: 'pitch', value, measure: 'center' })
const gap = (value: number): PatternSpacing => ({ mode: 'pitch', value, measure: 'gap' })

function warningsFor(pattern: LayoutPatternData, inner?: LayoutPatternData): string[] {
  const layout = {
    shapes: [{ id: 'socket', type: 'rect', groupId: 'bin' }],
    groups: [{ id: 'bin', width: 84, height: 84 }],
    patterns: inner ? [inner, pattern] : [pattern]
  }
  return patternWarnings(pattern, layout, options, box, bin)
}

describe('patternWarnings', () => {
  it('finds nothing wrong with copies apart and inside the bin', () => {
    expect(warningsFor(row(4, center(15)))).toEqual([])
  })

  it('says a copy reaches outside the bin when the last one passes its wall', () => {
    // Centers at 21 ... 81: the last reaches to 86, past the wall at 84.
    expect(warningsFor(row(5, center(15)))).toEqual(['outside-bin'])
  })

  it('says copies reach outside the bin going up, Y being up', () => {
    // Up from 21 (stored, Y down): the third copy's top is at 16 - 2 × 20 = -24, above the bin.
    expect(warningsFor(row(3, center(20), 'y'))).toEqual(['outside-bin'])
  })

  it('says copies overlap when they are closer than the pocket is wide', () => {
    expect(warningsFor(row(3, center(8)))).toEqual(['overlap'])
  })

  it('does not count copies edge to edge as overlapping', () => {
    expect(warningsFor(row(3, gap(0)))).toEqual([])
    expect(warningsFor(row(3, center(10)))).toEqual([])
  })

  it('finds an overlap between the copies of a nested pattern', () => {
    const inner = { ...row(2, center(12)), id: 'inner' }
    // The outer row is 20 mm along X: its copies of the inner pair land 2 mm into each other.
    const outer = { ...row(2, center(20)), id: 'outer', sourceId: 'inner' }
    expect(warningsFor(outer, inner)).toEqual(['overlap'])
    expect(
      warningsFor({ ...outer, axes: [{ ...outer.axes[0], spacing: center(24) }] }, inner)
    ).toEqual([])
  })

  it('says only that a pattern is in no bin when it is in none', () => {
    const layout = {
      shapes: [{ id: 'socket', type: 'rect', groupId: null }],
      groups: [],
      patterns: []
    }
    const loose = { ...row(20, center(15)), groupId: null }
    expect(patternWarnings(loose, { ...layout, patterns: [loose] }, options, box, null)).toEqual([
      'no-bin'
    ])
  })

  it('says which warning it is', () => {
    expect(patternWarningText('no-bin')).toBe('In no bin, so it isn’t cut.')
    expect(patternWarningText('outside-bin')).toBe('Copies reach outside the bin.')
    expect(patternWarningText('overlap')).toBe('Copies overlap.')
  })
})
