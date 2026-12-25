/**
 * @vitest-environment jsdom
 */
import 'vitest-canvas-mock'

// jsdom doesn't provide ResizeObserver — stub it
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { LayoutEngine } from '../interface'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '../types'
import { createLayoutEngine } from '../create-engine'

/**
 * Patterns in the engine (spec 015 step 2): kept, drawn, selected as one item, stepped into
 * level by level, and moved by their source.
 */

function makeContainer(): HTMLDivElement {
  const div = document.createElement('div')
  Object.defineProperty(div, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(div, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(div)
  return div
}

function socket(overrides: Partial<LayoutShape> = {}): LayoutShape {
  return {
    id: 'socket',
    type: 'rect' as const,
    x: 0,
    y: 0,
    width: 20,
    height: 20,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null,
    ...overrides
  } as LayoutShape
}

function bin(overrides: Partial<LayoutGroup> = {}): LayoutGroup {
  return {
    id: 'bin',
    x: 200,
    y: 300,
    width: 200,
    height: 200,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
    ...overrides
  }
}

/** Three copies 30 mm apart along X, or along Y (up) when `along` is 'y'. */
function row(id: string, sourceId: string, along: 'x' | 'y' = 'x'): LayoutPattern {
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 },
        count: 3,
        spacing: { mode: 'pitch', value: 30, measure: 'center' }
      }
    ]
  }
}

/** The items a rubber band drawn 2 mm around a world point takes. */
function itemsAt(engine: LayoutEngine, x: number, y: number): string[] {
  return engine.objectsInRect({ x: x - 2, y: y - 2, width: 4, height: 4 }).map((hit) => hit.id)
}

describe('Patterns in the engine', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('adds a pattern, reports it and saves it', () => {
    engine.addShape(socket())
    const changed = vi.fn()
    engine.on('patternsChanged', changed)

    expect(engine.addPattern(row('p', 'socket'))).toBe(true)

    expect(changed).toHaveBeenCalledWith({ ids: ['p'] })
    expect(engine.getPatterns().map((p) => p.id)).toEqual(['p'])
    expect(engine.toSnapshot().patterns).toEqual([row('p', 'socket')])
  })

  it('refuses a pattern of nothing, of something already repeated, or with a taken id', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))

    expect(engine.addPattern(row('q', 'missing'))).toBe(false)
    expect(engine.addPattern(row('q', 'socket'))).toBe(false)
    expect(engine.addPattern(row('socket', 'p'))).toBe(false)
    expect(engine.getPatterns().map((p) => p.id)).toEqual(['p'])
  })

  it('refuses a change that would make a pattern repeat itself', () => {
    engine.addShape(socket())
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 'y'))

    expect(engine.updatePattern('inner', { sourceId: 'outer' })).toBe(false)
    expect(engine.getPattern('inner')?.sourceId).toBe('socket')
  })

  it('draws a copy at every place, which a rubber band takes as the pattern', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))

    // Copies at 30 and 60 mm along X, not the source alone.
    expect(itemsAt(engine, 60, 0)).toEqual(['p'])
    expect(itemsAt(engine, 30, 0)).toEqual(['p'])
    expect(itemsAt(engine, 0, 0)).toEqual(['p'])
    expect(itemsAt(engine, 90, 0)).toEqual([])
  })

  it('draws a nested pattern as copies of copies, up being up', () => {
    engine.addShape(socket())
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 'y'))

    // The inner row repeated 30 mm up: stored Y runs down.
    expect(itemsAt(engine, 60, -60)).toEqual(['outer'])
    expect(itemsAt(engine, 60, 60)).toEqual([])
  })

  it('selects a pattern as one item', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))

    engine.select(['p'])

    expect(engine.getSelectedIds()).toEqual(['p'])
  })

  it('steps in one level at a time to the source, and out again', () => {
    engine.addShape(socket())
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 'y'))
    engine.select(['outer'])

    expect(engine.stepIn()).toBe(true)
    expect(engine.getSelectedIds()).toEqual(['inner'])
    expect(engine.stepIn()).toBe(true)
    expect(engine.getSelectedIds()).toEqual(['socket'])
    expect(engine.stepIn()).toBe(false)

    expect(engine.stepOut()).toBe(true)
    expect(engine.getSelectedIds()).toEqual(['inner'])
    expect(engine.stepOut()).toBe(true)
    expect(engine.getSelectedIds()).toEqual(['outer'])
    expect(engine.stepOut()).toBe(false)
  })

  it('does not step into a shape that is in no pattern', () => {
    engine.addShape(socket())
    engine.select(['socket'])

    expect(engine.stepIn()).toBe(false)
    expect(engine.stepOut()).toBe(false)
    expect(engine.getSelectedIds()).toEqual(['socket'])
  })

  it('moves the copies with the source', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))

    engine.translateShapes([{ id: 'socket', dx: 0, dy: 100 }])

    expect(itemsAt(engine, 60, 100)).toEqual(['p'])
    expect(itemsAt(engine, 60, 0)).toEqual([])
  })

  it('redraws the copies when the source changes size', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))

    engine.updateShape('socket', { width: 50 })

    // The third copy now reaches 25 mm right of its center at 60 mm.
    expect(itemsAt(engine, 84, 0)).toEqual(['p'])
  })

  it('puts every level in the bin its source is in', () => {
    engine.createGroup(bin())
    engine.addShape(socket({ groupId: 'bin' }))
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 'y'))

    expect(engine.getPatterns().map((p) => p.groupId)).toEqual(['bin', 'bin'])

    engine.removeFromGroup('socket')
    expect(engine.getPatterns().map((p) => p.groupId)).toEqual([null, null])
  })

  it('removes a pattern and every pattern around it, and keeps the source', () => {
    engine.addShape(socket())
    engine.addPattern(row('inner', 'socket'))
    engine.addPattern(row('outer', 'inner', 'y'))

    engine.removePattern('inner')

    expect(engine.getPatterns()).toEqual([])
    expect(engine.getShape('socket')).toBeDefined()
    expect(itemsAt(engine, 60, 0)).toEqual([])
    expect(itemsAt(engine, 0, 0)).toEqual(['socket'])
  })

  it('removes the patterns of a shape that is removed, in the same change', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))
    const changed = vi.fn()
    engine.on('patternsChanged', changed)
    // What a listener to the removal sees, as the undo stack does.
    const seen: number[] = []
    engine.on('shapeDeleted', () => seen.push(engine.getPatterns().length))

    engine.removeShape('socket')

    expect(engine.getPatterns()).toEqual([])
    expect(changed).toHaveBeenCalledWith({ ids: ['p'] })
    expect(seen).toEqual([0])
  })

  it('refuses axes a project file may not hold', () => {
    engine.addShape(socket())
    const axis = row('p', 'socket').axes[0]

    expect(engine.addPattern({ ...row('p', 'socket'), axes: [{ ...axis, count: 0 }] })).toBe(false)
    expect(
      engine.addPattern({
        ...row('p', 'socket'),
        axes: [
          { ...axis, count: 3, spacing: { mode: 'array', values: [0, 10], measure: 'offset' } }
        ]
      })
    ).toBe(false)
    expect(engine.getPatterns()).toEqual([])
  })

  it('draws the patterns of a snapshot it loads, and drops the drawing of the last one', () => {
    engine.addShape(socket({ id: 'old' }))
    engine.addPattern(row('old-p', 'old'))
    const snapshot = {
      version: '1.0.0',
      shapes: [socket()],
      groups: [],
      patterns: [row('p', 'socket')],
      itemGroups: [],
      baseplates: [],
      gridConfig: engine.getGridConfig()
    }

    engine.loadSnapshot(snapshot)

    expect(engine.getPatterns().map((p) => p.id)).toEqual(['p'])
    expect(itemsAt(engine, 60, 0)).toEqual(['p'])
  })

  it('gives back the item groups of a snapshot it loads, and none of the last one', () => {
    const group = { id: 'g', name: 'Sockets', kind: 'pockets' as const, parentId: null }
    const empty = engine.toSnapshot()
    const snapshot = {
      ...empty,
      shapes: [socket({ itemGroupId: 'g' }), socket({ id: 'other', itemGroupId: 'g' })],
      groups: [],
      itemGroups: [group]
    }

    engine.loadSnapshot(snapshot)

    expect(engine.toSnapshot().itemGroups).toEqual([group])
    expect(engine.toSnapshot().shapes.map(({ itemGroupId }) => itemGroupId)).toEqual(['g', 'g'])

    engine.loadSnapshot(empty)
    expect(engine.toSnapshot().itemGroups).toEqual([])
  })

  it('keeps a selected pattern selected when its copies are drawn again', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))
    engine.select(['p'])

    engine.updatePattern('p', { axes: [{ ...row('p', 'socket').axes[0], count: 5 }] })

    expect(engine.getSelectedIds()).toEqual(['p'])
    expect(itemsAt(engine, 120, 0)).toEqual(['p'])
  })

  it('drops a removed pattern from the selection', () => {
    engine.addShape(socket())
    engine.addPattern(row('p', 'socket'))
    engine.select(['p'])
    const selection = vi.fn()
    engine.on('selectionChanged', selection)

    engine.removePattern('p')

    expect(engine.getSelectedIds()).toEqual([])
    expect(selection).toHaveBeenCalledWith({ ids: [] })
  })
})
