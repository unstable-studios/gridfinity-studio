import { describe, it, expect } from 'vitest'
import {
  PATTERN_LIMITS,
  axisOffsets,
  expandPattern,
  layoutInstanceCount,
  livePatterns,
  loosePocketCount,
  outermostPatterns,
  patternInstanceCount,
  patternLimitBreaches,
  patternRoot,
  type PatternLayout
} from '../patterns'
import type { LayoutPatternData, PatternAxis, PatternSpacing } from '../types/project'

// ─── Helpers ────────────────────────────────────────────────────────

const X = { x: 1, y: 0 }
const Y = { x: 0, y: 1 }

const pitch = (value: number, measure: 'center' | 'gap' = 'center'): PatternSpacing => ({
  mode: 'pitch',
  value,
  measure
})
const array = (values: number[], measure: 'offset' | 'gap' = 'offset'): PatternSpacing => ({
  mode: 'array',
  values,
  measure
})
const axis = (direction: { x: number; y: number }, count: number, spacing: PatternSpacing) =>
  ({ direction, count, spacing }) satisfies PatternAxis

function pattern(
  id: string,
  sourceId: string,
  axes: PatternAxis[],
  groupId: string | null = null
): LayoutPatternData {
  return { id, sourceId, groupId, axes }
}

function layoutOf(
  patterns: LayoutPatternData[],
  shapes: PatternLayout['shapes'] = [{ id: 'socket', type: 'rect', groupId: 'bin' }],
  groups: PatternLayout['groups'] = [{ id: 'bin', width: 84, height: 42 }]
): PatternLayout {
  return { shapes, groups, patterns }
}

/** A 10 × 10 mm square socket. */
const options = { baseUnit: 42, shapeExtent: () => ({ width: 10, height: 10 }) }

const offsetsOf = (p: LayoutPatternData, layout: PatternLayout): [number, number][] =>
  expandPattern(p, layout, options).map(({ dx, dy }) => [dx, dy])

// ─── Tests ──────────────────────────────────────────────────────────

describe('axisOffsets', () => {
  it('spaces a center-to-center pitch from center to center', () => {
    expect(axisOffsets(axis(X, 3, pitch(15)), 10)).toEqual([0, 15, 30])
  })

  it('adds the source’s extent to a gap pitch', () => {
    expect(axisOffsets(axis(X, 3, pitch(15, 'gap')), 10)).toEqual([0, 25, 50])
    // A gap of 0 puts the copies edge to edge.
    expect(axisOffsets(axis(X, 3, pitch(0, 'gap')), 10)).toEqual([0, 10, 20])
  })

  it('places array offsets from the source, the first row being the source', () => {
    expect(axisOffsets(axis(X, 3, array([0, 12, 40])), 10)).toEqual([0, 12, 40])
    // A wrong first value is still the source.
    expect(axisOffsets(axis(X, 3, array([5, 12, 40])), 10)).toEqual([0, 12, 40])
  })

  it('adds up array gaps between neighbors, each after the copy before it', () => {
    // 12 mm, then 40 mm, between 10 mm copies.
    expect(axisOffsets(axis(X, 3, array([0, 12, 40], 'gap')), 10)).toEqual([0, 22, 72])
  })

  it('counts an array by its values, whatever its count says', () => {
    expect(axisOffsets(axis(X, 7, array([0, 12])), 10)).toEqual([0, 12])
  })

  it('scales values, but not the extent, for a pattern of bins', () => {
    expect(axisOffsets(axis(X, 3, pitch(2)), 84, 42)).toEqual([0, 84, 168])
    expect(axisOffsets(axis(X, 2, pitch(1, 'gap')), 84, 42)).toEqual([0, 126])
  })
})

describe('expandPattern', () => {
  it('places copies right along +X, left to right from the source', () => {
    const row = pattern('row', 'socket', [axis(X, 4, pitch(15))], 'bin')
    expect(offsetsOf(row, layoutOf([row]))).toEqual([
      [0, 0],
      [15, 0],
      [30, 0],
      [45, 0]
    ])
  })

  it('places copies along +Y up, which is toward smaller stored y', () => {
    const column = pattern('column', 'socket', [axis(Y, 2, pitch(20))], 'bin')
    expect(offsetsOf(column, layoutOf([column]))).toEqual([
      [0, 0],
      [0, -20]
    ])
  })

  it('makes a grid of two axes row by row, X fastest, each axis with its own mode', () => {
    const grid = pattern('grid', 'socket', [axis(X, 2, pitch(15)), axis(Y, 2, array([0, 30]))])
    const instances = expandPattern(grid, layoutOf([grid]), options)
    expect(instances.map(({ index, dx, dy }) => [index, dx, dy])).toEqual([
      [[0], 0, 0],
      [[1], 15, 0],
      [[2], 0, -30],
      [[3], 15, -30]
    ])
  })

  it('repeats an inner pattern as a set at each place of the outer one', () => {
    const inner = pattern('inner', 'socket', [axis(X, 4, pitch(15))], 'bin')
    const outer = pattern('outer', 'inner', [axis(Y, 3, pitch(20))], 'bin')
    const layout = layoutOf([inner, outer])
    const instances = expandPattern(outer, layout, options)
    expect(instances).toHaveLength(12)
    // Outer place first in the index, and the source is all zeros.
    expect(instances[0]).toEqual({ index: [0, 0], dx: 0, dy: 0 })
    expect(instances[5]).toEqual({ index: [1, 1], dx: 15, dy: -20 })
    expect(instances[11]).toEqual({ index: [2, 3], dx: 45, dy: -40 })
    // The inner pattern on its own is still its four copies.
    expect(expandPattern(inner, layout, options)).toHaveLength(4)
  })

  it('measures an outer gap from the box around all of the inner pattern’s copies', () => {
    // Inner row: 4 copies 15 apart, 10 wide, so 55 mm across. A 5 mm gap puts the next row
    // 60 mm along.
    const inner = pattern('inner', 'socket', [axis(X, 4, pitch(15))])
    const outer = pattern('outer', 'inner', [axis(X, 2, pitch(5, 'gap'))])
    const offsets = offsetsOf(outer, layoutOf([inner, outer])).map(([dx]) => dx)
    expect(offsets).toEqual([0, 15, 30, 45, 60, 75, 90, 105])
  })

  it('spaces a pattern of bins in grid units, gaps from the bin’s own size', () => {
    const centers = pattern('centers', 'bin', [axis(X, 3, pitch(3))])
    expect(offsetsOf(centers, layoutOf([centers])).map(([dx]) => dx)).toEqual([0, 126, 252])
    // The 84 mm bin plus a 1-unit gap.
    const gaps = pattern('gaps', 'bin', [axis(X, 3, pitch(1, 'gap'))])
    expect(offsetsOf(gaps, layoutOf([gaps])).map(([dx]) => dx)).toEqual([0, 126, 252])
  })

  it('measures a gap along X by the source’s width and along Y by its height', () => {
    const wide = { baseUnit: 42, shapeExtent: () => ({ width: 30, height: 10 }) }
    const row = pattern('row', 'socket', [axis(X, 2, pitch(0, 'gap'))])
    expect(expandPattern(row, layoutOf([row]), wide)[1]).toMatchObject({ dx: 30, dy: 0 })
    const column = pattern('column', 'socket', [axis(Y, 2, pitch(0, 'gap'))])
    expect(expandPattern(column, layoutOf([column]), wide)[1]).toMatchObject({ dx: 0, dy: -10 })
  })

  it('takes a direction of any length as the unit direction it points along', () => {
    const long = pattern('long', 'socket', [axis({ x: 0, y: 5 }, 2, pitch(20))])
    expect(offsetsOf(long, layoutOf([long]))[1]).toEqual([0, -20])
    // Diagonal: a 10 mm square's box is 10√2 long along the axis, so the next copy is edge
    // to edge at 10 mm right and 10 mm up.
    const diagonal = pattern('diagonal', 'socket', [axis({ x: 1, y: 1 }, 2, pitch(0, 'gap'))])
    const [dx, dy] = offsetsOf(diagonal, layoutOf([diagonal]))[1]
    expect(dx).toBeCloseTo(10)
    expect(dy).toBeCloseTo(-10)
  })

  it('has no copies when the chain is broken', () => {
    const lost = pattern('lost', 'nothing', [axis(X, 4, pitch(15))])
    const a = pattern('a', 'b', [axis(X, 2, pitch(15))])
    const b = pattern('b', 'a', [axis(X, 2, pitch(15))])
    expect(expandPattern(lost, layoutOf([lost]), options)).toEqual([])
    expect(expandPattern(a, layoutOf([a, b]), options)).toEqual([])
  })
})

describe('chains', () => {
  const inner = pattern('inner', 'socket', [axis(X, 4, pitch(15))], 'bin')
  const outer = pattern('outer', 'inner', [axis(Y, 3, pitch(20))], 'bin')

  it('finds the shape or bin at the end of a chain', () => {
    const layout = layoutOf([inner, outer])
    expect(patternRoot(outer, layout)).toEqual({ kind: 'shape', id: 'socket' })
    const bins = pattern('bins', 'bin', [axis(X, 2, pitch(2))])
    expect(patternRoot(bins, layoutOf([bins]))).toEqual({ kind: 'bin', id: 'bin' })
    expect(patternRoot(pattern('lost', 'gone', []), layout)).toBeNull()
  })

  it('selects outermost patterns: the ones no pattern repeats', () => {
    expect(outermostPatterns(layoutOf([inner, outer])).map(({ id }) => id)).toEqual(['outer'])
  })

  it('multiplies the copies of every level', () => {
    expect(patternInstanceCount(outer, layoutOf([inner, outer]))).toBe(12)
  })

  it('keeps the first pattern of a source and the ones whose chain ends at an item', () => {
    const twin = pattern('twin', 'socket', [axis(X, 2, pitch(15))])
    const a = pattern('a', 'b', [axis(X, 2, pitch(15))])
    const b = pattern('b', 'a', [axis(X, 2, pitch(15))])
    const lost = pattern('lost', 'gone', [axis(X, 2, pitch(15))])
    const onLost = pattern('onLost', 'lost', [axis(X, 2, pitch(15))])
    const live = livePatterns(layoutOf([inner, twin, a, b, onLost, lost, outer]))
    expect(live.map(({ id }) => id)).toEqual(['inner', 'outer'])
  })
})

describe('loosePocketCount', () => {
  it('counts the pockets in no bin, every copy of one in a pattern, and no divider', () => {
    const shapes = [
      { id: 'socket', type: 'rect', groupId: null },
      { id: 'alone', type: 'circle', groupId: null },
      { id: 'cut', type: 'rect', groupId: 'bin' },
      { id: 'wall', type: 'divider', groupId: null }
    ]
    const inner = pattern('inner', 'socket', [axis(X, 4, pitch(15))])
    const outer = pattern('outer', 'inner', [axis(Y, 3, pitch(20))])
    const row = pattern('row', 'cut', [axis(X, 5, pitch(15))], 'bin')
    expect(loosePocketCount(layoutOf([inner, outer, row], shapes))).toBe(13)
    expect(loosePocketCount(layoutOf([row], [shapes[2]]))).toBe(0)
  })
})

describe('layoutInstanceCount', () => {
  it('counts an outermost pattern’s full expansion, its source once among them', () => {
    const inner = pattern('inner', 'socket', [axis(X, 4, pitch(15))], 'bin')
    const outer = pattern('outer', 'inner', [axis(Y, 3, pitch(20))], 'bin')
    expect(layoutInstanceCount(layoutOf([inner, outer]))).toBe(12)
  })

  it('counts each pocket in no pattern once, in a bin or loose', () => {
    const shapes = [
      { id: 'socket', type: 'rect', groupId: 'bin' },
      { id: 'loose', type: 'rect', groupId: null },
      { id: 'other', type: 'rect', groupId: 'bin' }
    ]
    const row = pattern('row', 'socket', [axis(X, 4, pitch(15))], 'bin')
    expect(layoutInstanceCount(layoutOf([row], shapes))).toBe(6)
  })

  it('counts a bin’s pockets once per copy of the bin, nested bin patterns multiplied', () => {
    const shapes = [
      { id: 'socket', type: 'rect', groupId: 'bin' },
      { id: 'other', type: 'rect', groupId: 'bin' },
      { id: 'elsewhere', type: 'rect', groupId: 'two' }
    ]
    const groups = [
      { id: 'bin', width: 42, height: 42 },
      { id: 'two', width: 42, height: 42 }
    ]
    const row = pattern('row', 'socket', [axis(X, 3, pitch(12))], 'bin')
    const bins = pattern('bins', 'bin', [axis(X, 2, pitch(1))])
    const grid = pattern('grid', 'bins', [axis(Y, 5, pitch(1))])
    // (3 in the row + 1 other) × 10 copies of the bin, + 1 in the other bin.
    expect(layoutInstanceCount(layoutOf([row, bins, grid], shapes, groups))).toBe(41)
  })

  it('counts an array by its values, so repair setting count cannot change it', () => {
    const row = pattern('row', 'socket', [axis(X, 99, array([0, 10, 20]))], 'bin')
    expect(layoutInstanceCount(layoutOf([row]))).toBe(3)
  })

  it('counts pockets only: no divider, and no pattern of one', () => {
    const shapes = [
      { id: 'socket', type: 'rect', groupId: 'bin' },
      { id: 'wall', type: 'divider', groupId: 'two' }
    ]
    const groups = [
      { id: 'bin', width: 42, height: 42 },
      { id: 'two', width: 42, height: 42 }
    ]
    const walls = pattern('walls', 'wall', [axis(X, 100, pitch(15))], 'two')
    const bins = pattern('bins', 'two', [axis(X, 5, pitch(1))])
    expect(layoutInstanceCount(layoutOf([walls, bins], shapes, groups))).toBe(1)
  })

  it('leaves out patterns dropped on open', () => {
    const lost = pattern('lost', 'gone', [axis(X, 100, pitch(15))])
    const twin = pattern('twin', 'socket', [axis(X, 100, pitch(15))])
    const row = pattern('row', 'socket', [axis(X, 2, pitch(15))], 'bin')
    expect(layoutInstanceCount(layoutOf([row, lost, twin]))).toBe(2)
  })
})

describe('patternLimitBreaches', () => {
  it('is empty for a layout within the limits', () => {
    const row = pattern('row', 'socket', [axis(X, 100, pitch(15)), axis(Y, 100, pitch(15))])
    expect(patternLimitBreaches(layoutOf([row]))).toEqual([])
  })

  it('names a chain deeper than the limit', () => {
    const levels = Array.from({ length: PATTERN_LIMITS.depth + 1 }, (_, i) =>
      pattern(`p${i}`, i === 0 ? 'socket' : `p${i - 1}`, [axis(X, 1, pitch(15))])
    )
    expect(patternLimitBreaches(layoutOf(levels))).toEqual([
      { limit: 'depth', patternId: 'p4', value: 5, max: 4 }
    ])
    expect(patternLimitBreaches(layoutOf(levels.slice(0, 4)))).toEqual([])
  })

  it('names an outermost pattern holding more copies than the limit', () => {
    const inner = pattern('inner', 'socket', [axis(X, 101, pitch(15))])
    const outer = pattern('outer', 'inner', [axis(Y, 100, pitch(15))])
    expect(patternLimitBreaches(layoutOf([inner, outer]))).toEqual([
      { limit: 'instances', patternId: 'outer', value: 10_100, max: 10_000 }
    ])
  })

  it('names a layout holding more pockets than the limit', () => {
    const shapes = [
      { id: 'socket', type: 'rect', groupId: 'bin' },
      { id: 'loose', type: 'rect', groupId: null }
    ]
    const row = pattern('row', 'socket', [axis(X, 100, pitch(15)), axis(Y, 100, pitch(15))])
    const bins = pattern('bins', 'bin', [axis(X, 5, pitch(2))])
    // 10,000 pockets × 5 bins, + 1 loose.
    expect(patternLimitBreaches(layoutOf([row, bins], shapes))).toEqual([
      { limit: 'layout', value: 50_001, max: 50_000 }
    ])
  })
})
