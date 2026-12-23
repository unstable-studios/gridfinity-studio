import { describe, it, expect } from 'vitest'
import { repairLayout, validateProject } from '../project-validator'
import {
  createEmptyProject,
  type LayoutGroupData,
  type LayoutPatternData,
  type LayoutShapeData,
  type LayoutSnapshotData,
  type PatternAxis
} from '../../types/project'

// ─── Helpers ────────────────────────────────────────────────────────

function rect(id: string, groupId: string | null): LayoutShapeData {
  return {
    id,
    type: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#000',
    stroke: '#000',
    strokeWidth: 1,
    groupId
  }
}

function bin(id: string, childIds: string[] = []): LayoutGroupData {
  return {
    id,
    x: 0,
    y: 0,
    width: 84,
    height: 42,
    rotation: 0,
    childIds,
    style: { fill: '#fff', stroke: '#000', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true }
  }
}

const alongX = (count = 3, value = 15): PatternAxis => ({
  direction: { x: 1, y: 0 },
  count,
  spacing: { mode: 'pitch', value, measure: 'center' }
})

function pattern(
  id: string,
  sourceId: string,
  groupId: string | null,
  more: Partial<LayoutPatternData> = {}
): LayoutPatternData {
  return { id, sourceId, groupId, axes: [alongX()], ...more }
}

/** A bin holding the shape "socket", with the given patterns. */
function layoutWith(patterns: LayoutPatternData[]): LayoutSnapshotData {
  return {
    ...createEmptyProject().layoutSnapshot,
    shapes: [rect('socket', 'bin')],
    groups: [bin('bin', ['socket'])],
    patterns
  }
}

function projectWith(patterns: unknown[], layout: Partial<LayoutSnapshotData> = {}): unknown {
  return {
    ...createEmptyProject(),
    layoutSnapshot: { ...layoutWith([]), ...layout, patterns }
  }
}

const fields = (data: unknown): string[] => validateProject(data).errors.map((e) => e.field)

// ─── Validation ─────────────────────────────────────────────────────

describe('validating patterns', () => {
  it('accepts a pattern with pitch and array axes', () => {
    const grid = pattern('row', 'socket', 'bin', {
      name: 'Socket × 6',
      itemGroupId: null,
      axes: [
        alongX(3),
        {
          direction: { x: 0, y: 1 },
          count: 2,
          spacing: { mode: 'array', values: [0, 20], measure: 'offset' }
        }
      ]
    })
    expect(validateProject(projectWith([grid])).errors).toEqual([])
  })

  it('needs a list of patterns', () => {
    const project = createEmptyProject()
    const withoutPatterns: Partial<LayoutSnapshotData> = { ...project.layoutSnapshot }
    delete withoutPatterns.patterns
    expect(fields({ ...project, layoutSnapshot: withoutPatterns })).toEqual([
      'layoutSnapshot.patterns'
    ])
  })

  it('shares one set of ids across bins, shapes and patterns', () => {
    expect(fields(projectWith([pattern('socket', 'bin', null)]))).toEqual([
      'layoutSnapshot.patterns[0].id'
    ])
  })

  it('checks a pattern’s references are ids and its axes are a list', () => {
    const broken = {
      id: 'p',
      name: 5,
      sourceId: '',
      groupId: 3,
      itemGroupId: false,
      axes: []
    }
    expect(fields(projectWith([broken]))).toEqual([
      'layoutSnapshot.patterns[0].name',
      'layoutSnapshot.patterns[0].sourceId',
      'layoutSnapshot.patterns[0].groupId',
      'layoutSnapshot.patterns[0].itemGroupId',
      'layoutSnapshot.patterns[0].axes'
    ])
  })

  it('checks each axis has a direction, a whole count and a known spacing', () => {
    const axes = [
      { direction: { x: 0, y: 0 }, count: 1.5, spacing: { mode: 'pitch', value: 1, measure: 'x' } },
      { direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'spiral' } },
      { direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'array', values: [] } }
    ]
    expect(fields(projectWith([{ id: 'p', sourceId: 'socket', groupId: 'bin', axes }]))).toEqual([
      'layoutSnapshot.patterns[0].axes[0].direction',
      'layoutSnapshot.patterns[0].axes[0].count',
      'layoutSnapshot.patterns[0].axes[0].spacing.measure',
      'layoutSnapshot.patterns[0].axes[1].spacing.mode',
      'layoutSnapshot.patterns[0].axes[2].spacing.measure',
      'layoutSnapshot.patterns[0].axes[2].spacing.values'
    ])
  })

  it('refuses spacing the app never writes: below 0, or a 0 pitch or offset', () => {
    const spaced = (spacing: unknown): unknown =>
      projectWith([
        { id: 'p', sourceId: 'socket', groupId: 'bin', axes: [{ ...alongX(), spacing }] }
      ])
    const at = 'layoutSnapshot.patterns[0].axes[0].spacing'
    expect(fields(spaced({ mode: 'pitch', value: 0, measure: 'center' }))).toEqual([`${at}.value`])
    expect(fields(spaced({ mode: 'pitch', value: -1, measure: 'gap' }))).toEqual([`${at}.value`])
    expect(fields(spaced({ mode: 'pitch', value: 0, measure: 'gap' }))).toEqual([])
    expect(fields(spaced({ mode: 'array', values: [0, 0], measure: 'offset' }))).toEqual([
      `${at}.values[1]`
    ])
    expect(fields(spaced({ mode: 'array', values: [0, 4, -2], measure: 'gap' }))).toEqual([
      `${at}.values[2]`
    ])
    expect(fields(spaced({ mode: 'array', values: [0, 0], measure: 'gap' }))).toEqual([])
    // The first value is the source, which repair sets to 0: it is not refused.
    expect(fields(spaced({ mode: 'array', values: [-5, 10], measure: 'offset' }))).toEqual([])
  })

  it('refuses a file over the nesting limits, naming the pattern', () => {
    const levels = Array.from({ length: 5 }, (_, i) =>
      pattern(`p${i}`, i === 0 ? 'socket' : `p${i - 1}`, 'bin', { axes: [alongX(1)] })
    )
    const result = validateProject(projectWith(levels))
    expect(result.errors).toEqual([
      {
        field: 'layoutSnapshot.patterns[4]',
        message: 'A pattern is nested 5 deep. The most is 4.',
        value: 5,
        overLimit: true
      }
    ])
    const big = pattern('big', 'socket', 'bin', { axes: [alongX(101), alongX(100)] })
    expect(validateProject(projectWith([big])).errors[0].message).toBe(
      'A pattern holds 10,100 copies. The most is 10,000.'
    )
  })

  it('refuses a file holding more pockets than the layout limit', () => {
    const row = pattern('row', 'socket', 'bin', { axes: [alongX(100), alongX(100)] })
    const bins = pattern('bins', 'bin', null, { axes: [alongX(6, 2)] })
    expect(validateProject(projectWith([row, bins])).errors).toEqual([
      {
        field: 'layoutSnapshot.patterns',
        message: 'The layout holds 60,000 pockets. The most is 50,000.',
        value: 60_000,
        overLimit: true
      }
    ])
  })

  it('marks only the limit problems as over a limit, so a sound file is not called damaged', () => {
    const big = pattern('big', 'socket', 'bin', { axes: [alongX(101), alongX(100)] })
    expect(validateProject(projectWith([big])).errors.every((e) => e.overLimit)).toBe(true)
    const negative = pattern('p', 'socket', 'bin', { axes: [alongX(3, -1)] })
    expect(validateProject(projectWith([negative])).errors.some((e) => e.overLimit)).toBe(false)
  })

  it('marks the summary of unlisted problems as over a limit when every one of them is', () => {
    // 25 patterns of 10,100 copies, each of its own pocket: 25 problems, and the layout's.
    const ids = Array.from({ length: 25 }, (_, i) => `s${i}`)
    const project = projectWith(
      ids.map((id) => pattern(`p-${id}`, id, null, { axes: [alongX(101), alongX(100)] })),
      { shapes: ids.map((id) => rect(id, null)), groups: [] }
    )
    const { errors } = validateProject(project)
    expect(errors.at(-1)).toMatchObject({ message: 'and 6 more problems', overLimit: true })
    expect(errors.every((e) => e.overLimit)).toBe(true)
  })

  it('checks a 20,000-long chain in one walk, whether it ends at nothing or at a pocket', () => {
    // Each pattern repeats the next one. Every step along a chain reads a `sourceId`: walking
    // each chain from the start would read them 200 million times.
    let reads = 0
    const chain = (end: string): LayoutPatternData[] =>
      Array.from({ length: 20_000 }, (_, i) => {
        const sourceId = i === 19_999 ? end : `p${i + 1}`
        return Object.defineProperty(
          pattern(`p${i}`, sourceId, 'bin', { axes: [alongX(1)] }),
          'sourceId',
          { enumerable: true, get: () => (reads++, sourceId) }
        )
      })
    expect(validateProject(projectWith(chain('missing'))).valid).toBe(true)
    expect(repairLayout(layoutWith(chain('missing'))).patterns).toEqual([])
    const deep = validateProject(projectWith(chain('socket')))
    expect(deep.errors.map((e) => e.message)).toEqual([
      'A pattern is nested 20,000 deep. The most is 4.'
    ])
    expect(reads).toBeLessThan(20_000 * 50)
  })
})

// ─── Repair ─────────────────────────────────────────────────────────

describe('repairing patterns', () => {
  it('returns the same layout when nothing needs repair', () => {
    const sound = layoutWith([pattern('row', 'socket', 'bin')])
    expect(repairLayout(sound)).toBe(sound)
  })

  it('1. keeps only the first pattern that repeats an item', () => {
    const repaired = repairLayout(
      layoutWith([pattern('first', 'socket', 'bin'), pattern('second', 'socket', 'bin')])
    )
    expect(repaired.patterns.map(({ id }) => id)).toEqual(['first'])
  })

  it('2. drops a pattern whose chain loops back to itself', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('row', 'socket', 'bin'),
        pattern('a', 'b', 'bin'),
        pattern('b', 'a', 'bin'),
        pattern('self', 'self', 'bin')
      ])
    )
    expect(repaired.patterns.map(({ id }) => id)).toEqual(['row'])
  })

  it('2. drops a pattern whose chain ends at nothing, and every pattern repeating it', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('outer', 'lost', 'bin'),
        pattern('lost', 'gone', 'bin'),
        pattern('row', 'socket', 'bin'),
        pattern('twin', 'socket', 'bin'),
        // Repeats a pattern dropped in step 1.
        pattern('onTwin', 'twin', 'bin')
      ])
    )
    expect(repaired.patterns.map(({ id }) => id)).toEqual(['row'])
  })

  it('2. drops a pattern of a divider, and every pattern repeating it', () => {
    const wall: LayoutShapeData = {
      id: 'wall',
      type: 'divider',
      x: 0,
      y: 0,
      length: 20,
      thickness: 1,
      rotation: 0,
      fill: '#000',
      stroke: '#000',
      strokeWidth: 1,
      groupId: 'bin'
    }
    const layout: LayoutSnapshotData = {
      ...layoutWith([pattern('walls', 'wall', 'bin'), pattern('grid', 'walls', 'bin')]),
      shapes: [wall],
      groups: [bin('bin', ['wall'])]
    }
    layout.groups[0].metadata!.hollow = true
    const repaired = repairLayout(layout)
    expect(repaired.patterns).toEqual([])
    expect(repaired.shapes.map(({ id }) => id)).toEqual(['wall'])
  })

  it('3. puts every level in its root source’s bin, null for a pattern of bins', () => {
    const repaired = repairLayout({
      ...layoutWith([]),
      // The shape's own bin is put right first: it names a bin that is not in the file.
      shapes: [rect('socket', 'bin'), rect('stray', 'gone')],
      patterns: [
        pattern('inner', 'socket', null),
        pattern('outer', 'inner', 'elsewhere'),
        pattern('bins', 'bin', 'bin'),
        pattern('loose', 'stray', 'gone')
      ]
    })
    expect(repaired.patterns.map(({ id, groupId }) => [id, groupId])).toEqual([
      ['inner', 'bin'],
      ['outer', 'bin'],
      ['bins', null],
      ['loose', null]
    ])
  })

  it('4. moves an inner pattern’s item group to the outermost pattern, innermost first', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('outer', 'middle', 'bin'),
        pattern('middle', 'inner', 'bin'),
        pattern('inner', 'socket', 'bin', { itemGroupId: 'group' })
      ])
    )
    expect(repaired.patterns.map(({ id, itemGroupId }) => [id, itemGroupId])).toEqual([
      ['outer', 'group'],
      ['middle', null],
      ['inner', null]
    ])
  })

  it('4. keeps a pattern’s own item group and clears its source’s', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('inner', 'socket', 'bin', { itemGroupId: 'theirs' }),
        pattern('outer', 'inner', 'bin', { itemGroupId: 'mine' })
      ])
    )
    expect(repaired.patterns.map(({ itemGroupId }) => itemGroupId)).toEqual([null, 'mine'])
  })

  it('5. sets an array axis’s count from its values, and its first value to 0', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('row', 'socket', 'bin', {
          axes: [
            {
              direction: { x: 1, y: 0 },
              count: 7,
              spacing: { mode: 'array', values: [-3, 12, 40], measure: 'offset' }
            }
          ]
        })
      ])
    )
    expect(repaired.patterns[0].axes[0]).toMatchObject({
      count: 3,
      spacing: { values: [0, 12, 40] }
    })
  })

  it('6. rounds a pattern of bins to whole units, at least 1 where it must be above 0', () => {
    const repaired = repairLayout(
      layoutWith([
        pattern('bins', 'bin', null, {
          axes: [
            alongX(3, 0.4),
            { ...alongX(2), spacing: { mode: 'pitch', value: 1.6, measure: 'gap' } },
            { ...alongX(2), spacing: { mode: 'pitch', value: 0.4, measure: 'gap' } },
            {
              ...alongX(3),
              spacing: { mode: 'array', values: [0, 0.3, 2.5], measure: 'offset' }
            },
            { ...alongX(2), spacing: { mode: 'array', values: [0, 0.3], measure: 'gap' } }
          ]
        })
      ])
    )
    expect(repaired.patterns[0].axes.map(({ spacing }) => spacing)).toEqual([
      { mode: 'pitch', value: 1, measure: 'center' },
      { mode: 'pitch', value: 2, measure: 'gap' },
      { mode: 'pitch', value: 0, measure: 'gap' },
      { mode: 'array', values: [0, 1, 3], measure: 'offset' },
      { mode: 'array', values: [0, 0], measure: 'gap' }
    ])
    // A pattern of pockets keeps its millimeters.
    const pockets = repairLayout(
      layoutWith([pattern('row', 'socket', 'bin', { axes: [alongX(3, 0.4)] })])
    )
    expect(pockets.patterns[0].axes[0].spacing).toMatchObject({ value: 0.4 })
  })

  it('changes nothing on a second pass', () => {
    const messy: LayoutSnapshotData = {
      ...layoutWith([]),
      shapes: [rect('socket', 'bin'), rect('stray', 'gone')],
      patterns: [
        pattern('outer', 'inner', 'elsewhere', { itemGroupId: null }),
        pattern('inner', 'socket', null, {
          itemGroupId: 'group',
          axes: [{ ...alongX(9), spacing: { mode: 'array', values: [4, 10, 20], measure: 'gap' } }]
        }),
        pattern('twin', 'socket', 'bin'),
        pattern('a', 'b', null),
        pattern('b', 'a', null),
        pattern('bins', 'bin', 'bin', { axes: [alongX(2, 0.2)] }),
        pattern('loose', 'stray', 'gone')
      ]
    }
    const once = repairLayout(messy)
    expect(once).not.toBe(messy)
    expect(repairLayout(once)).toBe(once)
    // The file as read is left alone.
    expect(messy.patterns).toHaveLength(7)
    expect(messy.patterns[1].itemGroupId).toBe('group')
  })
})
