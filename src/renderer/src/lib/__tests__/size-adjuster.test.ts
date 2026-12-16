/**
 * @vitest-environment jsdom
 *
 * Adjusting a pocket's size through the sidebar's fields, against the real canvas engine.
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
import { KonvaEngine } from '@/layout-engine/konva-engine'
import type { LayoutShape } from '@/layout-engine/types'
import { shapeSize } from '../shape-size'
import { sizeAdjuster, sizeValue, staysEllipse } from '../size-adjuster'

const base = {
  x: 0,
  y: 0,
  rotation: 0,
  fill: '#000',
  stroke: '#000',
  strokeWidth: 1,
  groupId: null
}

describe('sizeAdjuster', () => {
  let container: HTMLDivElement
  let engine: KonvaEngine

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('records an open adjustment when another field starts one', () => {
    engine.addShape({ ...base, id: 'r', type: 'rect', width: 40, height: 20, cornerRadius: 8 })
    const recorded: Array<Partial<LayoutShape>> = []
    const updateShape = engine.updateShape.bind(engine)
    const adjuster = sizeAdjuster({
      getShape: (id) => engine.getShape(id),
      updateShape: (id, patch, options) => {
        if (!options?.transient) recorded.push(patch)
        updateShape(id, patch, options)
      },
      batch: (fn) => engine.batch(fn)
    })

    // The wheel on R, then on W before R's adjustment has ended.
    adjuster.adjust(['r'], 'cornerRadius', 2)
    adjuster.adjust(['r'], 'width', 30)
    expect(recorded, 'R is recorded when W starts').toEqual([
      { width: 40, height: 20, cornerRadius: 2 }
    ])
    // R's own end comes late: W's adjustment stays open.
    adjuster.commit('cornerRadius')
    expect(recorded).toHaveLength(1)
    adjuster.commit('width')
    expect(recorded).toHaveLength(2)
    // W started from R 2, so the R edit is kept.
    expect(engine.getShape('r')).toMatchObject({ width: 30, height: 20, cornerRadius: 2 })
  })

  it('gives back a radius a side takes in during one adjustment', () => {
    engine.addShape({ ...base, id: 'r', type: 'rect', width: 40, height: 20, cornerRadius: 8 })
    const adjuster = sizeAdjuster(engine)
    for (const height of [10, 4, 10, 20]) adjuster.adjust(['r'], 'height', height)
    adjuster.commit('height')
    expect(engine.getShape('r')).toMatchObject({ height: 20, cornerRadius: 8 })
  })

  /** An adjuster that notes each recorded change and the batch it was made in. */
  const recordingAdjuster = (): {
    adjuster: ReturnType<typeof sizeAdjuster>
    recorded: Array<{ id: string; batch: number }>
  } => {
    const recorded: Array<{ id: string; batch: number }> = []
    let batches = 0
    let inBatch = 0
    const adjuster = sizeAdjuster({
      getShape: (id) => engine.getShape(id),
      updateShape: (id, patch, options) => {
        if (!options?.transient) recorded.push({ id, batch: inBatch })
        engine.updateShape(id, patch, options)
      },
      batch: (fn) => {
        inBatch = ++batches
        engine.batch(fn)
        inBatch = 0
      }
    })
    return { adjuster, recorded }
  }

  it('gives a typed width to every selected shape, recorded as one change', () => {
    engine.addShape({ ...base, id: 'r', type: 'rect', width: 40, height: 20 })
    engine.addShape({ ...base, id: 'e', type: 'circle', radiusX: 5, radiusY: 8 })
    const { adjuster, recorded } = recordingAdjuster()

    adjuster.adjust(['r', 'e'], 'width', 30, 'typed')
    adjuster.commit('width')

    expect(engine.getShape('r')).toMatchObject({ width: 30, height: 20 })
    expect(engine.getShape('e')).toMatchObject({ radiusX: 15, radiusY: 8 })
    expect(recorded.map((change) => change.id).sort()).toEqual(['e', 'r'])
    expect(new Set(recorded.map((change) => change.batch)), 'both in one batch').toEqual(
      new Set([1])
    )
  })

  it('moves every shape by the same step, so shapes of different sizes stay different', () => {
    engine.addShape({ ...base, id: 'a', type: 'rect', width: 40, height: 20 })
    engine.addShape({ ...base, id: 'b', type: 'rect', width: 10, height: 20 })
    const { adjuster } = recordingAdjuster()

    // A scrub from the first shape's 40 to 45, then 46.
    adjuster.adjust(['a', 'b'], 'width', 45, 'stepped')
    adjuster.adjust(['a', 'b'], 'width', 46, 'stepped')
    adjuster.commit('width')

    expect(engine.getShape('a')).toMatchObject({ width: 46 })
    expect(engine.getShape('b')).toMatchObject({ width: 16 })
  })

  it('records nothing for shapes an adjustment leaves as they were', () => {
    engine.addShape({ ...base, id: 'a', type: 'rect', width: 40, height: 20 })
    engine.addShape({ ...base, id: 'b', type: 'rect', width: 30, height: 20 })
    const { adjuster, recorded } = recordingAdjuster()

    adjuster.adjust(['a', 'b'], 'width', 40, 'typed')
    adjuster.commit('width')

    expect(recorded.map((change) => change.id)).toEqual(['b'])
  })
})

describe('sizeValue', () => {
  it('shows a circle’s diameter as its W and H, and no radius for one', () => {
    const ellipse: LayoutShape = { ...base, id: 'c', type: 'circle', radiusX: 5, radiusY: 8 }
    expect(sizeValue(ellipse, 'width')).toBe(10)
    expect(sizeValue(ellipse, 'height')).toBe(16)
    expect(sizeValue(ellipse, 'diameter')).toBe(10)
    const rect: LayoutShape = { ...base, id: 'r', type: 'rect', width: 4, height: 6 }
    expect(sizeValue(rect, 'cornerRadius')).toBe(0)
  })
})

describe('staysEllipse', () => {
  const circle = (radiusX: number, radiusY: number): LayoutShape => ({
    ...base,
    id: 'c',
    type: 'circle',
    radiusX,
    radiusY
  })

  it('keeps a circle stretched to an ellipse as W and H when its sides come equal again', () => {
    let asEllipse = staysEllipse(false, circle(10, 10))
    expect(asEllipse, 'a circle when selected').toBe(false)
    // Stretched by a handle, or by an undo.
    asEllipse = staysEllipse(asEllipse, circle(15, 10))
    expect(asEllipse).toBe(true)
    // W scrubbed back to equal H: still W and H.
    asEllipse = staysEllipse(asEllipse, circle(10, 10))
    expect(shapeSize(circle(10, 10), asEllipse)).toEqual({ kind: 'ellipse', width: 20, height: 20 })
  })
})
