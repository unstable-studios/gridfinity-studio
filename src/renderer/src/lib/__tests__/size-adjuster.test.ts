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
import { CURVE_TOLERANCE } from '../curve-segments'
import { shapeToPocketOutline } from '../pocket-vertices'
import { MAX_OUTLINE_SIZE, shapeSize } from '../shape-size'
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

  it.each<[string, LayoutShape]>([
    [
      'polygon',
      {
        ...base,
        id: 's',
        type: 'polygon',
        rotation: 30,
        points: [
          { x: -5, y: -10 },
          { x: 5, y: -10 },
          { x: 0, y: 10 }
        ]
      }
    ],
    ['path', { ...base, id: 's', type: 'svgPath', rotation: 30, pathData: 'M-5 -10H5V10H-5Z' }]
  ])('sizes a %s, on the canvas too, as one change', (_, shape) => {
    engine.addShape(shape)
    const start = engine.getShapeBounds('s')!
    const updates: string[] = []
    engine.on('shapeUpdated', () => updates.push('shapeUpdated'))
    const adjuster = sizeAdjuster(engine)
    for (const width of [0.1, 7.3, 30]) adjuster.adjust(['s'], 'width', width, 'typed')
    expect(updates).toEqual([])
    adjuster.commit('width')
    expect(updates).toEqual(['shapeUpdated'])

    expect(sizeValue(engine.getShape('s')!, 'width')).toBeCloseTo(30)
    expect(sizeValue(engine.getShape('s')!, 'height')).toBeCloseTo(20)
    const grown = engine.getShapeBounds('s')!
    expect(grown.maxX - grown.minX).toBeGreaterThan(start.maxX - start.minX + 10)
    // What is saved is what is shown.
    const saved = engine.toSnapshot()
    engine.loadSnapshot(JSON.parse(JSON.stringify(saved)) as typeof saved)
    const reopened = engine.getShapeBounds('s')!
    expect(reopened.minX).toBeCloseTo(grown.minX)
    expect(reopened.maxY).toBeCloseTo(grown.maxY)
  })

  it('makes no change of a polygon or path that ends at the size it began', () => {
    const points = [
      { x: -3.3, y: -10.1 },
      { x: 3.3, y: -10.1 },
      { x: 0, y: 10.1 }
    ]
    engine.addShape({ ...base, id: 'polygon', type: 'polygon', points })
    engine.addShape({
      ...base,
      id: 'path',
      type: 'svgPath',
      pathData: 'M-3.3 -7H3.3V7H-3.3Z',
      scaleX: 1.7,
      scaleY: 1.1
    })
    let updates = 0
    engine.on('shapeUpdated', () => updates++)
    const adjuster = sizeAdjuster(engine)
    for (const id of ['polygon', 'path']) {
      const start = sizeValue(engine.getShape(id)!, 'width')
      for (const width of [start + 1, 0.1, 13.7, start]) adjuster.adjust([id], 'width', width)
      adjuster.commit('width')
    }
    expect(updates).toBe(0)
    expect(engine.getShape('polygon')).toMatchObject({ points })
    expect(engine.getShape('path')).toMatchObject({ scaleX: 1.7, scaleY: 1.1 })
  })

  it('goes back to what was saved when the first size is typed again', () => {
    const points = [
      { x: 4.1, y: -10.3 },
      { x: 24.1, y: -10.3 },
      { x: 11.7, y: 10.7 }
    ]
    engine.addShape({ ...base, id: 'polygon', type: 'polygon', x: 12.345, rotation: 30, points })
    // As an import leaves one: around its center, to a ten-thousandth of a mm.
    const pathData = 'M-10 -5C-10 5.0001 10 5.0001 10 -5Z'
    const [x, y] = [Math.PI * 9, Math.SQRT2]
    engine.addShape({ ...base, id: 'path', type: 'svgPath', x, y, rotation: 30, pathData })
    const saved = JSON.stringify(engine.toSnapshot())
    const adjuster = sizeAdjuster(engine)
    const type = (id: string, width: number): void => {
      adjuster.adjust([id], 'width', width, 'typed')
      adjuster.commit('width')
    }
    for (const id of ['polygon', 'path']) {
      type(id, 33.3)
      expect(JSON.stringify(engine.toSnapshot())).not.toBe(saved)
      type(id, 0.1)
      type(id, 20)
      expect(JSON.stringify(engine.toSnapshot())).toBe(saved)
    }
  })

  it('keeps the center of a polygon where it is, wherever its points are', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 }
    ]
    engine.addShape({ ...base, id: 's', type: 'polygon', x: 50, y: 60, points })
    const adjuster = sizeAdjuster(engine)
    adjuster.adjust(['s'], 'width', 40, 'typed')
    const expected = { minX: 30, minY: 55, maxX: 70, maxY: 65 }
    expect(engine.getShapeBounds('s')).toEqual(expected)
    adjuster.commit('width')
    const snapshot = engine.toSnapshot()
    engine.loadSnapshot(snapshot)
    expect(engine.getShapeBounds('s')).toEqual(expected)
  })

  it.each([
    ['a small curve', 'M-0.5 0C-0.5 0.6667 0.5 0.6667 0.5 0Z', 100],
    ['one made as large as it can be', 'M-0.5 0C-0.5 0.6667 0.5 0.6667 0.5 0Z', 1e9]
  ])('cuts %s to the size typed', (_, pathData, typed) => {
    engine.addShape({ ...base, id: 's', type: 'svgPath', pathData })
    const adjuster = sizeAdjuster(engine)
    for (const key of ['height', 'width'] as const) {
      adjuster.adjust(['s'], key, typed, 'typed')
      adjuster.commit(key)
    }
    const size = Math.min(typed, MAX_OUTLINE_SIZE)
    const shape = engine.getShape('s')!
    expect(sizeValue(shape, 'height')).toBeCloseTo(size, 6)
    const { vertices } = shapeToPocketOutline(shape)!
    const ys = [...vertices].filter((_, i) => i % 2 === 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(size - 2 * CURVE_TOLERANCE)
    const bounds = engine.getShapeBounds('s')!
    expect(bounds.maxY - bounds.minY).toBeCloseTo(size, 6)
  })

  it('shows a path at the scale it is given', () => {
    engine.addShape({
      ...base,
      id: 's',
      type: 'svgPath',
      pathData: 'M-5 -5H5V5H-5Z',
      scaleX: 3
    })
    engine.updateShape('s', { scaleX: 1 })
    expect(engine.getShape('s')).not.toHaveProperty('scaleX')
    expect(engine.getShapeBounds('s')).toEqual({ minX: -5, minY: -5, maxX: 5, maxY: 5 })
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

    // A step of R, then one of W before R's adjustment has ended.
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
