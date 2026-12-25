/**
 * @vitest-environment jsdom
 *
 * How Konva draws a pocket in no bin. What is drawn is not part of the LayoutEngine
 * interface, so these tests look at the engine's Konva nodes.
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
import type Konva from 'konva'
import { KonvaEngine, LOOSE_POCKET_STYLE } from '../konva-engine'
import { PATTERN_COPY } from '../konva-pattern-renderer'
import type { LayoutGroup, LayoutShape } from '../types'
import { SHAPE_STYLE } from '@/lib/shape-style'

/** A 2 by 2 bin covering x 0..84 and y 0..84. */
const bin: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: 'transparent', stroke: '#60a5fa', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin 1' }
}

const socket = (id: string, x: number): LayoutShape => ({
  ...SHAPE_STYLE,
  id,
  type: 'rect',
  x,
  y: 42,
  width: 10,
  height: 10,
  groupId: null
})

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  mainLayer: Konva.Layer
  transformer: Konva.Transformer
}

describe('a pocket in no bin', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement

  const internals = (): EngineInternals => engine as unknown as EngineInternals
  const isMarked = (node: Konva.Shape): boolean => {
    const { fill, stroke, strokeWidth, dash } = node.attrs
    if (stroke === LOOSE_POCKET_STYLE.stroke) {
      expect({ fill, stroke, strokeWidth, dash }).toEqual(LOOSE_POCKET_STYLE)
      return true
    }
    expect(SHAPE_STYLE).toMatchObject({ fill, stroke, strokeWidth })
    expect(dash).toEqual([])
    return false
  }
  const marked = (id: string): boolean => isMarked(internals().konvaMap.get(id)!)

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    engine.createGroup(bin)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('is marked until it is in a bin, and again once it is out', () => {
    engine.addShape(socket('a', 120))
    expect(marked('a')).toBe(true)
    engine.translateShapes([{ id: 'a', dx: -80, dy: 0 }])
    expect(engine.getShape('a')!.groupId).toBe('bin')
    expect(marked('a')).toBe(false)
    engine.removeFromGroup('a')
    expect(marked('a')).toBe(true)
  })

  it('is marked when its bin shrinks away from it or is removed', () => {
    engine.addShape({ ...socket('left', 20), groupId: null })
    engine.addShape({ ...socket('right', 70), groupId: null })
    for (const id of ['left', 'right']) engine.addToGroup(id, 'bin')
    engine.updateGroup('bin', { width: 42 })
    expect([marked('left'), marked('right')]).toEqual([false, true])
    engine.removeGroup('bin')
    expect(marked('left')).toBe(true)
  })

  it('is not marked once a bin is made with it', () => {
    engine.addShape(socket('a', 220))
    engine.createGroup({ ...bin, id: 'new', x: 200, childIds: ['a'] })
    expect(marked('a')).toBe(false)
  })

  it('is marked in every copy of a pattern', () => {
    engine.addShape(socket('a', 220))
    const spacing = { mode: 'pitch', value: 15, measure: 'center' } as const
    const axes = [{ direction: { x: 1, y: 0 }, count: 3, spacing }]
    engine.addPattern({ id: 'p', sourceId: 'a', groupId: null, axes })
    const copies = (): boolean[] =>
      internals()
        .mainLayer.find<Konva.Shape>(`.${PATTERN_COPY}`)
        .map((copy) => isMarked(copy))
    expect(copies()).toEqual([true, true, true])
    engine.translateShapes([{ id: 'a', dx: -193, dy: 0 }])
    expect(engine.getShape('a')!.groupId).toBe('bin')
    expect(copies()).toEqual([false, false, false])
  })

  it('is resized by its own size, not with its heavier line', () => {
    engine.addShape(socket('a', 120))
    engine.select(['a'])
    // The frame is measured on the screen.
    const { transformer, mainLayer } = internals()
    const { x, y } = mainLayer.getAbsoluteScale()
    expect(transformer.width() / x).toBeCloseTo(10, 6)
    expect(transformer.height() / y).toBeCloseTo(10, 6)
  })

  it('keeps its own colors in the file, and stays marked as they change', () => {
    engine.addShape(socket('a', 120))
    expect(engine.getShape('a')).toMatchObject(SHAPE_STYLE)
    engine.updateShape('a', { stroke: '#123456' })
    expect(marked('a')).toBe(true)
    engine.updateShape('a', { strokeWidth: 1 })
    expect(marked('a')).toBe(true)
    expect(engine.toSnapshot().shapes[0]).toMatchObject({ ...SHAPE_STYLE, stroke: '#123456' })
    engine.loadSnapshot(engine.toSnapshot())
    expect(marked('a')).toBe(true)
  })
})
