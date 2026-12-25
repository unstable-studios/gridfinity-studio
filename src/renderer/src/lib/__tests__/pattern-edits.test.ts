/**
 * @vitest-environment jsdom
 *
 * Making, changing and deleting patterns through the real canvas engine, with the undo
 * history wired up as the app wires it: each edit is one named step, and one undo puts the
 * layout back as it was before it.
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern, LayoutShape, LayoutSnapshot } from '@/layout-engine/types'
import { UndoRedoStack } from '@/layout-engine/undo-redo-stack'
import { describeChange } from '../describe-change'
import { removeItems } from '../remove-items'
import {
  NO_COPIES_TEXT,
  cancelPatternPreview,
  createPattern,
  enginePatternWarnings,
  patternAdjuster,
  showPatternPreview
} from '../pattern-edits'

function socket(): LayoutShape {
  return {
    id: 'socket',
    type: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  }
}

function row(id: string, sourceId: string, count = 4, along: 'x' | 'y' = 'x'): LayoutPattern {
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 },
        count,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      }
    ]
  }
}

describe('pattern edits', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let history: UndoRedoStack
  let steps: string[]
  let undoing = false

  const snapshot = (): string => JSON.stringify(engine.toSnapshot())
  /** The layout on the canvas now, to compare with an earlier one. */
  const layout = (): LayoutSnapshot => engine.toSnapshot()
  const undo = (): void => {
    const json = history.undo()
    // As in the app, putting a step back is not itself recorded.
    undoing = true
    if (json) engine.loadSnapshot(JSON.parse(json) as LayoutSnapshot)
    undoing = false
  }
  /** Start recording, as `useEngineUndoRedo` does, from the layout as it is now. */
  const record = (): void => {
    history = new UndoRedoStack()
    history.init(snapshot())
    steps = []
    const events = [
      'shapeMoved',
      'shapeResized',
      'groupMoved',
      'groupResized',
      'shapeCreated',
      'shapeDeleted',
      'shapeUpdated',
      'groupChanged',
      'patternsChanged'
    ] as const
    for (const event of events) {
      engine.on(event, () => {
        if (undoing) return
        const before = JSON.parse(history.currentJson!) as LayoutSnapshot
        const label = describeChange(before, engine.toSnapshot())
        if (history.push(snapshot(), label)) steps.push(label)
      })
    }
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = createLayoutEngine()
    engine.mount(container)
    engine.addShape(socket())
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('draws the preview without recording it, and Cancel leaves layout and history', () => {
    engine.select(['socket'])
    record()
    const before = layout()

    expect(showPatternPreview(engine, 'p', row('p', 'socket'))).toBeNull()
    expect(engine.getPattern('p')?.axes[0].count).toBe(4)
    showPatternPreview(engine, 'p', row('p', 'socket', 6))
    expect(engine.getPattern('p')?.axes[0].count).toBe(6)
    cancelPatternPreview(engine, 'p', ['socket'])

    expect(steps).toEqual([])
    expect(layout()).toEqual(before)
    expect(engine.getSelectedIds()).toEqual(['socket'])
  })

  it('leaves the preview out of what is saved, and saves the pattern once created', () => {
    // A save while the dialog is open, as the close guard makes, writes the layout as it was.
    showPatternPreview(engine, 'p', row('p', 'socket'))
    showPatternPreview(engine, 'p', row('p', 'socket', 6))
    expect(engine.getPattern('p')).toBeDefined()
    expect(engine.toSnapshot().patterns).toEqual([])

    createPattern(engine, row('p', 'socket', 6))
    expect(engine.toSnapshot().patterns.map((p) => p.axes[0].count)).toEqual([6])
  })

  it('takes the preview away while it has no copies or passes a limit', () => {
    showPatternPreview(engine, 'p', row('p', 'socket'))

    expect(showPatternPreview(engine, 'p', { ...row('p', 'socket'), axes: [] })).toBe(
      NO_COPIES_TEXT
    )
    expect(engine.getPattern('p')).toBeUndefined()
    expect(showPatternPreview(engine, 'p', row('p', 'socket', 10_001))).toBe(
      'A pattern holds at most 10,000 copies. Use fewer copies.'
    )
    expect(engine.getPattern('p')).toBeUndefined()
  })

  it('creates the pattern as one step, "Add pattern", selected, and one undo removes it', () => {
    record()
    const before = layout()
    showPatternPreview(engine, 'p', row('p', 'socket'))

    expect(createPattern(engine, row('p', 'socket'))).toBe(true)

    expect(steps).toEqual(['Add pattern'])
    expect(engine.getSelectedIds()).toEqual(['p'])
    undo()
    expect(layout()).toEqual(before)
    expect(engine.getPatterns()).toEqual([])
  })

  it('refuses to create a pattern past a limit, recording nothing', () => {
    record()

    expect(createPattern(engine, row('p', 'socket', 10_001))).toBe(false)

    expect(steps).toEqual([])
    expect(engine.getPatterns()).toEqual([])
  })

  it('patterns a pattern, and one undo removes only the outer one', () => {
    engine.addPattern(row('inner', 'socket'))
    record()
    const before = layout()

    createPattern(engine, row('outer', 'inner', 3, 'y'))

    expect(steps).toEqual(['Add pattern'])
    expect(engine.getPatterns().map((p) => p.id)).toEqual(['inner', 'outer'])
    undo()
    expect(layout()).toEqual(before)
    expect(engine.getPatterns().map((p) => p.id)).toEqual(['inner'])
  })

  it('records a scrub of a count as one step, "Change pattern", that one undo takes back', () => {
    engine.addPattern(row('p', 'socket'))
    record()
    const before = layout()
    const adjuster = patternAdjuster(engine)

    for (const count of [5, 6, 7]) {
      expect(adjuster.adjust('p', { axes: row('p', 'socket', count).axes })).toBeNull()
    }
    expect(engine.getPattern('p')?.axes[0].count, 'shown at once').toBe(7)
    expect(steps, 'nothing recorded mid-scrub').toEqual([])
    adjuster.commit()

    expect(steps).toEqual(['Change pattern'])
    undo()
    expect(layout()).toEqual(before)
  })

  it('records a rename as one step', () => {
    engine.addPattern(row('p', 'socket'))
    record()

    expect(patternAdjuster(engine).change('p', { name: 'Sockets' })).toBeNull()

    expect(steps).toEqual(['Change pattern'])
    expect(engine.getPattern('p')?.name).toBe('Sockets')
  })

  it('refuses a change past a limit or to no copies, giving the reason', () => {
    engine.addPattern(row('p', 'socket'))
    record()
    const adjuster = patternAdjuster(engine)

    expect(adjuster.adjust('p', { axes: row('p', 'socket', 10_001).axes })).toBe(
      'A pattern holds at most 10,000 copies. Use fewer copies.'
    )
    expect(adjuster.adjust('p', { axes: [] })).toBe(NO_COPIES_TEXT)
    adjuster.commit()

    expect(engine.getPattern('p')?.axes[0].count).toBe(4)
    expect(steps).toEqual([])
  })

  it('takes a list for the spacing as one step, counting its rows, within the limit', () => {
    engine.addPattern(row('p', 'socket'))
    record()
    const before = layout()
    const listed = (values: number[]): LayoutPattern['axes'] => [
      {
        direction: { x: 1, y: 0 },
        count: values.length,
        spacing: { mode: 'array', values, measure: 'offset' }
      }
    ]
    const adjuster = patternAdjuster(engine)

    expect(adjuster.change('p', { axes: listed([0, 12, 40]) })).toBeNull()
    expect(steps).toEqual(['Change pattern'])
    expect(engine.toSnapshot().patterns[0].axes).toEqual(listed([0, 12, 40]))
    const tooMany = Array.from({ length: 10_001 }, (_, i) => i * 12)
    expect(adjuster.change('p', { axes: listed(tooMany) })).toBe(
      'A pattern holds at most 10,000 copies. Use fewer copies.'
    )
    expect(steps).toHaveLength(1)

    undo()
    expect(layout()).toEqual(before)
  })

  it('records nothing for a scrub that ends where it began', () => {
    engine.addPattern(row('p', 'socket'))
    record()
    const adjuster = patternAdjuster(engine)

    adjuster.adjust('p', { axes: row('p', 'socket', 5).axes })
    adjuster.adjust('p', { axes: row('p', 'socket', 4).axes })
    adjuster.commit()

    expect(steps).toEqual([])
  })

  it('deletes a selected pattern with its source as one step, and one undo brings both back', () => {
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 3, 'y'))
    record()
    const before = layout()

    removeItems(engine, ['inner'])

    expect(steps).toEqual(['Delete pattern'])
    expect(engine.getAllShapes()).toEqual([])
    expect(engine.getPatterns()).toEqual([])
    undo()
    expect(layout()).toEqual(before)
  })

  it('warns about copies that overlap, and stops once they are apart', () => {
    engine.addPattern({
      ...row('p', 'socket'),
      axes: [
        { ...row('p', 'socket').axes[0], spacing: { mode: 'pitch', value: 5, measure: 'center' } }
      ]
    })
    expect(enginePatternWarnings(engine).get('p')).toEqual(['no-bin', 'overlap'])

    engine.updatePattern('p', { axes: row('p', 'socket').axes })
    expect(enginePatternWarnings(engine).get('p')).toEqual(['no-bin'])
  })
})
