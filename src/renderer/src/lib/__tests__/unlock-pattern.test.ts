/**
 * @vitest-environment jsdom
 *
 * Unlocking patterns (spec 015, User Story 4) through the real canvas engine: the separate
 * pockets land where the copies were and are cut the same, and one undo brings the pattern back.
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { createEmptyProject } from '../../../../shared/types/project'
import type { LayoutSnapshotData, ProjectData } from '../../../../shared/types/project'
import { layoutInstanceCount } from '../../../../shared/patterns'
import { repairLayout, validateProject } from '../../../../shared/validation/project-validator'
import { describeChange } from '../describe-change'
import { MAX_NAME_LENGTH } from '../item-name'
import { engineExpandOptions } from '../pattern-edits'
import { binPocketShapes } from '../pattern-pockets'
import { SELECT_PATTERN_TEXT, UNLOCK_OUTER_TEXT, unlockProblem } from '../pattern-settings'

/** A 5×5 bin with its center at 105, 105. */
function bin(): LayoutGroup {
  return {
    id: 'bin',
    x: 0,
    y: 210,
    width: 210,
    height: 210,
    rotation: 0,
    childIds: ['socket'],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: {
      type: 'bin',
      widthUnits: 5,
      depthUnits: 5,
      heightUnits: 3,
      hasLip: true,
      name: 'Bin 1'
    }
  }
}

/** A pocket in the bin, stored from the bin's center with Y down. */
function socket(patch: Record<string, unknown> = {}): LayoutShape {
  return {
    id: 'socket',
    type: 'rect',
    x: -80,
    y: 80,
    width: 10,
    height: 8,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: 'bin',
    metadata: {
      name: 'Socket',
      pocket: { depth: 6, clearance: 0.1, edge: { style: 'chamfer', size: 0.8 } }
    },
    ...patch
  } as LayoutShape
}

function pattern(
  id: string,
  sourceId: string,
  counts: { x?: number; y?: number },
  pitch = 15
): LayoutPattern {
  const axis = (count: number, direction: { x: number; y: number }): LayoutPattern['axes'][0] => ({
    direction,
    count,
    spacing: { mode: 'pitch', value: pitch, measure: 'center' }
  })
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      ...(counts.x ? [axis(counts.x, { x: 1, y: 0 })] : []),
      ...(counts.y ? [axis(counts.y, { x: 0, y: 1 })] : [])
    ]
  }
}

const nameOf = (shape: LayoutShape): unknown => shape.metadata?.name

describe('unlocking a pattern', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let nextId: number
  const newId = (): string => `new-${nextId++}`

  /** What the bin is cut with: each pocket's outline, place and depth, in no set order. */
  const cuts = (): string[] =>
    binPocketShapes('bin', engine.toSnapshot(), engineExpandOptions(engine))
      .map((shape) =>
        JSON.stringify({ ...shape, id: null, metadata: { ...shape.metadata, name: null } })
      )
      .sort()

  beforeEach(() => {
    nextId = 1
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = createLayoutEngine()
    engine.mount(container)
    engine.createGroup(bin())
    engine.addShape(socket())
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('puts a named pocket in place of each copy, counted row by row, and drops the pattern', () => {
    engine.addPattern(pattern('p', 'socket', { x: 3, y: 2 }))
    const before = cuts()

    const ids = engine.unlockPattern('p', newId)

    expect(ids).toEqual(['socket', 'new-1', 'new-2', 'new-3', 'new-4', 'new-5'])
    expect(engine.getPatterns()).toEqual([])
    // From the bin's center, with Y down: the second row is above the first.
    expect(engine.getAllShapes().map((s) => [nameOf(s), s.x, s.y])).toEqual([
      ['Socket', -80, 80],
      ['Socket 2', -65, 80],
      ['Socket 3', -50, 80],
      ['Socket 4', -80, 65],
      ['Socket 5', -65, 65],
      ['Socket 6', -50, 65]
    ])
    expect(engine.getGroup('bin')?.childIds).toEqual(ids)
    expect(cuts(), 'cut as the copies were').toEqual(before)
  })

  it('leaves the pockets unrelated: changing the source changes only it', () => {
    engine.addPattern(pattern('p', 'socket', { x: 3 }))
    engine.unlockPattern('p', newId)

    engine.updateShape('socket', { width: 20 })

    const widths = engine.getAllShapes().map((s) => (s.type === 'rect' ? s.width : null))
    expect(widths).toEqual([20, 10, 10])
  })

  it('is one change, named "Unlock pattern", and loading the step before it undoes it', () => {
    engine.addPattern(pattern('p', 'socket', { x: 3 }))
    const before = engine.toSnapshot()
    const revision = engine.getRevision()
    const seen = new Set<number>()
    for (const event of ['shapeCreated', 'groupChanged', 'patternsChanged'] as const) {
      engine.on(event, () => seen.add(engine.getRevision()))
    }

    engine.unlockPattern('p', newId)

    expect([...seen]).toEqual([revision + 1])
    const after = engine.toSnapshot()
    expect(describeChange(before, after)).toBe('Unlock pattern')
    engine.loadSnapshot(before)
    expect(engine.toSnapshot()).toEqual(before)
    engine.loadSnapshot(after)
    expect(engine.toSnapshot()).toEqual(after)
  })

  it('unlocks a pattern of loose pockets into loose pockets', () => {
    engine.addShape(socket({ id: 'loose', x: 400, y: 50, groupId: null, metadata: undefined }))
    engine.addPattern(pattern('p', 'loose', { x: 2 }))

    const [, copy] = engine.unlockPattern('p', newId)

    expect(engine.getShape(copy)).toMatchObject({ x: 415, y: 50, groupId: null })
    // One with no name is named after what the sidebar calls it.
    expect(nameOf(engine.getShape(copy)!)).toBe('Rectangle 2')
  })

  it('keeps a copy that reaches past the wall in the bin, and lets go of one wholly outside', () => {
    // Copies at -80, 25, 106.5 (over the wall at 105) and beyond from the bin's center.
    engine.addPattern({
      ...pattern('p', 'socket', { x: 4 }),
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 4,
          spacing: { mode: 'array', values: [0, 105, 186.5, 230], measure: 'offset' }
        }
      ]
    })
    const before = cuts()
    expect(before).toHaveLength(3)

    const ids = engine.unlockPattern('p', newId)

    expect(ids.map((id) => engine.getShape(id)?.groupId)).toEqual(['bin', 'bin', 'bin', null])
    // Loose, it is stored on the canvas: the bin's center is at 105, 105.
    expect(engine.getShape(ids[3])).toMatchObject({ x: 255, y: 185 })
    expect(cuts()).toEqual(before)
  })

  it('goes by where a path is drawn, not by its origin', () => {
    // Drawn 100 to 110 mm right of its origin, which is left of the bin.
    const path = {
      ...socket({ id: 'path', type: 'svgPath', x: -160, y: 0 }),
      pathData: 'M100 0 L110 0 L110 10 L100 10 Z',
      scaleX: 1,
      scaleY: 1
    } as unknown as LayoutShape
    engine.addShape(path)
    engine.addPattern(pattern('p', 'path', { x: 2 }, 15))

    const [, copy] = engine.unlockPattern('p', newId)

    expect(engine.getShape(copy)).toMatchObject({ x: -145, groupId: 'bin' })
  })

  it('unlocks an outer pattern into independent patterns, each with its own source', () => {
    engine.addPattern({ ...pattern('row', 'socket', { x: 4 }), name: 'Row' })
    engine.addPattern(pattern('outer', 'row', { y: 3 }))
    const before = cuts()
    const count = layoutInstanceCount(engine.toSnapshot())

    const ids = engine.unlockPattern('outer', newId)

    expect(engine.getPatterns().map((p) => [p.id, p.name, p.sourceId, p.groupId])).toEqual([
      ['row', 'Row', 'socket', 'bin'],
      ['new-2', 'Row 2', 'new-1', 'bin'],
      ['new-4', 'Row 3', 'new-3', 'bin']
    ])
    expect(ids).toEqual(['row', 'new-2', 'new-4'])
    expect(engine.getAllShapes().map(nameOf)).toEqual(['Socket', 'Socket 2', 'Socket 3'])
    expect(cuts()).toEqual(before)
    expect(layoutInstanceCount(engine.toSnapshot())).toBe(count)

    engine.updateShape('new-1', { width: 12 })
    const wide = cuts().filter((cut) => JSON.parse(cut).width === 12)
    expect(wide, 'only its own four').toHaveLength(4)
  })

  it('refuses a pattern inside another, changing nothing', () => {
    engine.addPattern(pattern('row', 'socket', { x: 4 }))
    engine.addPattern(pattern('outer', 'row', { y: 3 }))
    const before = engine.toSnapshot()
    const changed = vi.fn()
    engine.on('patternsChanged', changed)

    expect(engine.unlockPattern('row')).toEqual([])
    expect(engine.unlockPattern('nothing')).toEqual([])

    expect(engine.toSnapshot()).toEqual(before)
    expect(changed).not.toHaveBeenCalled()
  })

  it('says why it can’t run', () => {
    engine.addPattern(pattern('row', 'socket', { x: 4 }))
    engine.addPattern(pattern('outer', 'row', { y: 3 }))
    const patterns = engine.getPatterns()

    expect(unlockProblem(patterns, ['outer'])).toBeNull()
    expect(unlockProblem(patterns, ['row'])).toBe(UNLOCK_OUTER_TEXT)
    expect(unlockProblem(patterns, ['socket'])).toBe(SELECT_PATTERN_TEXT)
    expect(unlockProblem(patterns, [])).toBe(SELECT_PATTERN_TEXT)
  })

  it('keeps names within the limit', () => {
    engine.updateShape('socket', { metadata: { name: 'S'.repeat(MAX_NAME_LENGTH) } })
    engine.addPattern(pattern('p', 'socket', { x: 12 }))

    const names = engine.unlockPattern('p', newId).map((id) => String(nameOf(engine.getShape(id)!)))

    expect(names.every((name) => name.length <= MAX_NAME_LENGTH)).toBe(true)
    expect(names[1]).toMatch(/S 2$/)
    expect(names[11]).toMatch(/S 12$/)
  })

  it('unlocks a pattern at the 10,000-copy limit, and the layout still saves and opens', () => {
    engine.addPattern(pattern('p', 'socket', { x: 100, y: 100 }, 1.9))
    const before = engine.toSnapshot()

    expect(engine.unlockPattern('p')).toHaveLength(10_000)

    const layoutSnapshot = engine.toSnapshot()
    const project = { ...createEmptyProject('Unlocked'), layoutSnapshot } as unknown as ProjectData
    expect(validateProject(JSON.parse(JSON.stringify(project))).valid).toBe(true)
    const data = layoutSnapshot as unknown as LayoutSnapshotData
    expect(repairLayout(data), 'nothing to put right on open').toBe(data)
    engine.loadSnapshot(layoutSnapshot)
    expect(engine.getAllShapes()).toHaveLength(10_000)
    engine.loadSnapshot(before)
    expect(engine.toSnapshot()).toEqual(before)
  }, 30_000)
})
