import { describe, it, expect } from 'vitest'
import {
  NO_BIN_PATTERNS_TEXT,
  NO_DIVIDER_PATTERNS_TEXT,
  SELECT_ONE_TEXT,
  axesFromSettings,
  defaultPatternSettings,
  patternLimitHint,
  patternTarget,
  settingsFromAxes,
  sourceExtent,
  switchMeasure
} from '../pattern-settings'
import type { LayoutPatternData, PatternAxis } from '../../../../shared/types/project'

function pitch(along: 'x' | 'y', count: number, value = 15): PatternAxis {
  return {
    direction: along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 },
    count,
    spacing: { mode: 'pitch', value, measure: 'center' }
  }
}

function pattern(id: string, sourceId: string, axes: PatternAxis[]): LayoutPatternData {
  return { id, sourceId, groupId: null, axes }
}

const layout = (patterns: LayoutPatternData[] = []): Parameters<typeof patternTarget>[0] => ({
  shapes: [
    { id: 'socket', groupId: 'bin', type: 'rect' },
    { id: 'loose', groupId: null, type: 'circle' }
  ],
  groups: [{ id: 'bin', width: 84, height: 84 }],
  patterns
})

describe('patternTarget', () => {
  it('patterns one pocket in no pattern as itself', () => {
    expect(patternTarget(layout(), ['loose'])).toEqual({ ok: true, sourceId: 'loose' })
  })

  it('patterns the outermost pattern for its source or any level of it', () => {
    const nested = layout([
      pattern('inner', 'socket', [pitch('x', 4)]),
      pattern('outer', 'inner', [pitch('y', 3)])
    ])
    for (const selected of ['socket', 'inner', 'outer']) {
      expect(patternTarget(nested, [selected]), selected).toEqual({
        ok: true,
        sourceId: 'outer'
      })
    }
  })

  it('is unavailable for a bin, saying what to select instead', () => {
    expect(patternTarget(layout(), ['bin'])).toEqual({ ok: false, reason: NO_BIN_PATTERNS_TEXT })
  })

  it('is unavailable for a divider, saying it can’t be patterned yet', () => {
    const divided = layout()
    divided.shapes = [...divided.shapes, { id: 'wall', groupId: 'bin', type: 'divider' }]
    expect(patternTarget(divided, ['wall'])).toEqual({
      ok: false,
      reason: NO_DIVIDER_PATTERNS_TEXT
    })
  })

  it('is unavailable for nothing, several items or an unknown id', () => {
    expect(patternTarget(layout(), [])).toEqual({ ok: false, reason: SELECT_ONE_TEXT })
    expect(patternTarget(layout(), ['socket', 'loose'])).toEqual({
      ok: false,
      reason: SELECT_ONE_TEXT
    })
    expect(patternTarget(layout(), ['gone'])).toEqual({ ok: false, reason: SELECT_ONE_TEXT })
  })

  it('is unavailable for a pattern already at the depth limit, giving the limit', () => {
    const deep = layout([
      pattern('p1', 'socket', [pitch('x', 2)]),
      pattern('p2', 'p1', [pitch('x', 2, 100)]),
      pattern('p3', 'p2', [pitch('x', 2, 200)]),
      pattern('p4', 'p3', [pitch('x', 2, 400)])
    ])
    expect(patternTarget(deep, ['p4'])).toEqual({
      ok: false,
      reason: 'Patterns nest at most 4 levels deep.'
    })
    // One level less still nests.
    expect(patternTarget(layout(deep.patterns.slice(0, 3)), ['socket'])).toEqual({
      ok: true,
      sourceId: 'p3'
    })
  })
})

describe('pattern settings', () => {
  it('starts with two copies along X, 5 mm apart, center to center', () => {
    const settings = defaultPatternSettings({ width: 10, height: 20 })
    expect(settings.x).toEqual({ count: 2, spacing: 15, measure: 'center' })
    expect(settings.y).toEqual({ count: 1, spacing: 25, measure: 'center' })
  })

  it('shows an axis that runs left or down as X or Y, and keeps its direction', () => {
    // As a quarter turn of its bin leaves a pattern along X: down, along -Y.
    const down: PatternAxis = { ...pitch('y', 3), direction: { x: 0, y: -1 } }
    const settings = settingsFromAxes([down], { width: 10, height: 10 })!
    expect(settings.y).toMatchObject({ count: 3, spacing: 15, measure: 'center' })
    settings.y = { ...settings.y, count: 4 }
    expect(axesFromSettings(settings)).toEqual([{ ...down, count: 4 }])
  })

  it('shows no fields for two axes along the same line, as an edit would drop one', () => {
    const left: PatternAxis = { ...pitch('x', 3), direction: { x: -1, y: 0 } }
    expect(settingsFromAxes([pitch('x', 2), left], { width: 10, height: 10 })).toBeNull()
  })

  it('leaves out an axis with one copy', () => {
    const settings = defaultPatternSettings({ width: 10, height: 10 })
    expect(axesFromSettings(settings)).toEqual([
      {
        direction: { x: 1, y: 0 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      }
    ])
    expect(axesFromSettings({ ...settings, x: { ...settings.x, count: 1 } })).toEqual([])
  })

  it('reads the axes back as the same settings', () => {
    const settings = {
      x: { count: 4, spacing: 15, measure: 'center' as const },
      y: { count: 3, spacing: 2, measure: 'gap' as const }
    }
    expect(settingsFromAxes(axesFromSettings(settings), { width: 10, height: 10 })).toEqual(
      settings
    )
  })

  it('shows a pattern along Y only with one copy along X', () => {
    const settings = settingsFromAxes([pitch('y', 3, 12)], { width: 10, height: 10 })
    expect(settings?.x.count).toBe(1)
    expect(settings?.y).toEqual({ count: 3, spacing: 12, measure: 'center' })
  })

  it('has no fields for list spacing or another direction', () => {
    const list: PatternAxis = {
      direction: { x: 1, y: 0 },
      count: 2,
      spacing: { mode: 'array', values: [0, 12], measure: 'offset' }
    }
    expect(settingsFromAxes([list], { width: 10, height: 10 })).toBeNull()
    const diagonal = { ...pitch('x', 2), direction: { x: 1, y: 1 } }
    expect(settingsFromAxes([diagonal], { width: 10, height: 10 })).toBeNull()
  })

  it('keeps the copies in place when the measure is switched', () => {
    const center = { count: 3, spacing: 15, measure: 'center' as const }
    const gap = switchMeasure(center, 'gap', 10)
    expect(gap).toEqual({ count: 3, spacing: 5, measure: 'gap' })
    expect(switchMeasure(gap, 'center', 10)).toEqual(center)
    // A center pitch closer than the source is wide has no gap below 0.
    expect(switchMeasure({ ...center, spacing: 4 }, 'gap', 10).spacing).toBe(0)
  })
})

describe('sourceExtent', () => {
  const options = { baseUnit: 42, shapeExtent: () => ({ width: 10, height: 6 }) }

  it('is a shape’s own box', () => {
    expect(sourceExtent('loose', layout(), options)).toEqual({ width: 10, height: 6 })
  })

  it('is the box around every copy of a pattern', () => {
    const rows = layout([pattern('p', 'socket', [pitch('x', 4, 15), pitch('y', 2, 10)])])
    expect(sourceExtent('p', rows, options)).toEqual({ width: 10 + 45, height: 6 + 10 })
  })
})

describe('patternLimitHint', () => {
  it('refuses more than 10,000 copies in one pattern, giving the limit', () => {
    const big = pattern('p', 'socket', [pitch('x', 101), pitch('y', 100)])
    expect(patternLimitHint(layout(), big)).toBe(
      'A pattern holds at most 10,000 copies. Lower a count.'
    )
    const fits = pattern('p', 'socket', [pitch('x', 100), pitch('y', 100)])
    expect(patternLimitHint(layout(), fits)).toBeNull()
  })

  it('counts a changed pattern in place of the one with its id', () => {
    const current = pattern('p', 'socket', [pitch('x', 100), pitch('y', 100)])
    const raised = pattern('p', 'socket', [pitch('x', 100), pitch('y', 101)])
    expect(patternLimitHint(layout([current]), current)).toBeNull()
    expect(patternLimitHint(layout([current]), raised)).toMatch(/at most 10,000 copies/)
  })

  it('refuses a pattern that takes the layout past 50,000 pockets', () => {
    const first = pattern('p', 'socket', [pitch('x', 100), pitch('y', 100)])
    const many = layout([first])
    many.shapes = [
      ...many.shapes,
      ...Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, groupId: null, type: 'rect' }))
    ]
    const others = [0, 1, 2, 3].map((i) =>
      pattern(`q${i}`, `s${i}`, [pitch('x', 100), pitch('y', 100)])
    )
    many.patterns = [first, ...others.slice(0, 3)]
    expect(patternLimitHint(many, others[2])).toBeNull()
    // A fifth pattern of 10,000, with two loose pockets besides: 50,002.
    expect(patternLimitHint(many, others[3])).toBe(
      'A layout holds at most 50,000 pockets. Lower a count.'
    )
  })

  it('refuses a fifth level, giving the depth limit', () => {
    const levels = [
      pattern('p1', 'socket', [pitch('x', 2)]),
      pattern('p2', 'p1', [pitch('x', 2, 100)]),
      pattern('p3', 'p2', [pitch('x', 2, 200)]),
      pattern('p4', 'p3', [pitch('x', 2, 400)])
    ]
    expect(patternLimitHint(layout(levels), pattern('p5', 'p4', [pitch('x', 2, 800)]))).toBe(
      'Patterns nest at most 4 levels deep.'
    )
  })
})
