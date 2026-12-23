import { describe, expect, it } from 'vitest'
import type { LayoutShape } from '@/layout-engine/types'
import { MIN_SHAPE_SIZE, maxCornerRadius, shapeSize, sizeFields, sizePatch } from '../shape-size'

const base = {
  id: 's',
  x: 5,
  y: 7,
  rotation: 30,
  fill: '',
  stroke: '',
  strokeWidth: 1,
  groupId: null
}
const rect = (patch: Partial<{ width: number; height: number; cornerRadius: number }> = {}) =>
  ({ ...base, type: 'rect', width: 20, height: 10, ...patch }) as LayoutShape
const ellipse = (radiusX: number, radiusY: number): LayoutShape => ({
  ...base,
  type: 'circle',
  radiusX,
  radiusY
})

const triangle: LayoutShape = {
  ...base,
  type: 'polygon',
  points: [
    { x: -5, y: -10 },
    { x: 5, y: -10 },
    { x: 0, y: 10 }
  ]
}
/** 10 wide and 40 high, shown 20 × 20 and mirrored. */
const path: LayoutShape = {
  ...base,
  type: 'svgPath',
  pathData: 'M-5 -20H5V20H-5Z',
  scaleX: -2,
  scaleY: 0.5
}

describe('shapeSize', () => {
  it('gives a rectangle W, H and a corner radius, before it is turned', () => {
    expect(shapeSize(rect())).toEqual({ kind: 'rect', width: 20, height: 10, cornerRadius: 0 })
    expect(shapeSize(rect({ cornerRadius: 2 }))).toMatchObject({ cornerRadius: 2 })
  })

  it('gives a circle its diameter and an ellipse W and H', () => {
    expect(shapeSize(ellipse(4, 4))).toEqual({ kind: 'circle', diameter: 8 })
    expect(shapeSize(ellipse(4, 3))).toEqual({ kind: 'ellipse', width: 8, height: 6 })
  })

  it('keeps an ellipse being edited as W and H when they come to the same size', () => {
    expect(shapeSize(ellipse(4, 4), true)).toEqual({ kind: 'ellipse', width: 8, height: 8 })
    expect(shapeSize(ellipse(4, 3), true)).toEqual({ kind: 'ellipse', width: 8, height: 6 })
  })

  it('gives a polygon and a path the size of the box around them, before they are turned', () => {
    expect(shapeSize(triangle)).toEqual({ kind: 'outline', width: 10, height: 20 })
    // A half circle 20 across: its curve reaches 10 up, though its handles reach farther.
    const half: LayoutShape = {
      ...base,
      type: 'svgPath',
      pathData: 'M-10 0A10 10 0 0 1 10 0Z'
    }
    const size = shapeSize(half) as { width: number; height: number }
    expect(size.width).toBeCloseTo(20)
    expect(size.height).toBeCloseTo(10, 2)
    // Scaled, and turned over, as its handles can leave it.
    expect(shapeSize(path)).toEqual({ kind: 'outline', width: 20, height: 20 })
  })

  it('gives none to one with nothing to measure', () => {
    expect(shapeSize({ ...base, type: 'polygon', points: [] })).toBeNull()
    expect(shapeSize({ ...base, type: 'svgPath', pathData: 'M0 0' })).toBeNull()
    expect(shapeSize({ ...base, type: 'svgPath', pathData: 'what' })).toBeNull()
    expect(shapeSize({ ...base, type: 'svgPath', pathData: 'M0 0H9Z' })).toBeNull()
    expect(shapeSize({ ...base, type: 'meshImport', meshRef: 'm' })).toBeNull()
  })
})

describe('sizePatch', () => {
  it('changes one side of a rectangle and leaves its position alone', () => {
    expect(sizePatch(rect(), { width: 30 })).toEqual({ width: 30, height: 10 })
    expect(sizePatch(rect(), { height: 4 })).toEqual({ width: 20, height: 4 })
  })

  it('keeps sizes above zero', () => {
    expect(sizePatch(rect(), { width: 0 })).toEqual({ width: MIN_SHAPE_SIZE, height: 10 })
    expect(sizePatch(ellipse(4, 4), { diameter: -3 })).toEqual({
      radiusX: MIN_SHAPE_SIZE / 2,
      radiusY: MIN_SHAPE_SIZE / 2
    })
  })

  it('keeps a corner radius from 0 to half the smaller side', () => {
    expect(maxCornerRadius({ width: 20, height: 10 })).toBe(5)
    expect(sizePatch(rect(), { cornerRadius: 3 })).toEqual({ cornerRadius: 3 })
    expect(sizePatch(rect(), { cornerRadius: 50 })).toEqual({ cornerRadius: 5 })
    expect(sizePatch(rect(), { cornerRadius: -1 })).toEqual({ cornerRadius: 0 })
  })

  it('takes in the corners of a rectangle made too small for them', () => {
    expect(sizePatch(rect({ cornerRadius: 4 }), { height: 6 })).toEqual({
      width: 20,
      height: 6,
      cornerRadius: 3
    })
  })

  it('sizes a circle by its diameter and an ellipse by each side', () => {
    expect(sizePatch(ellipse(4, 4), { diameter: 12 })).toEqual({ radiusX: 6, radiusY: 6 })
    expect(sizePatch(ellipse(4, 3), { width: 10 })).toEqual({ radiusX: 5 })
    expect(sizePatch(ellipse(4, 3), { height: 10 })).toEqual({ radiusY: 5 })
  })

  it('stretches a polygon along the side changed', () => {
    expect(sizePatch(triangle, { width: 30 })).toEqual({
      x: 5,
      y: 7,
      points: [
        { x: -15, y: -10 },
        { x: 15, y: -10 },
        { x: 0, y: 10 }
      ]
    })
    expect(sizePatch(triangle, { height: 0 })).toMatchObject({
      points: [{ y: -MIN_SHAPE_SIZE / 2 }, { y: -MIN_SHAPE_SIZE / 2 }, { y: MIN_SHAPE_SIZE / 2 }]
    })
  })

  it('scales a path, keeping it turned over', () => {
    expect(sizePatch(path, { width: 30 })).toEqual({ x: 5, y: 7, scaleX: -3, scaleY: 0.5 })
    expect(sizePatch(path, { height: 10 })).toEqual({ x: 5, y: 7, scaleX: -2, scaleY: 0.25 })
  })

  it('keeps the center of a path drawn off to one side where it is', () => {
    // Its center is 15 along from its origin, which a quarter turn puts 15 below it.
    const aside: LayoutShape = {
      ...base,
      rotation: 90,
      type: 'svgPath',
      pathData: 'M10 -5H20V5H10Z'
    }
    const patch = sizePatch(aside, { width: 20 }) as { x: number; y: number; scaleX: number }
    expect(patch.scaleX).toBe(2)
    expect(patch.x).toBeCloseTo(5)
    expect(patch.y).toBeCloseTo(7 + 15 - 30)
  })

  it('has nothing to change for a field the shape does not have', () => {
    expect(sizePatch(rect(), { diameter: 5 })).toBeNull()
    expect(sizePatch(ellipse(4, 4), { cornerRadius: 1 })).toBeNull()
    expect(sizePatch({ ...base, type: 'polygon', points: [] }, { width: 5 })).toBeNull()
    expect(sizePatch(triangle, { diameter: 5 })).toBeNull()
    expect(sizePatch(path, { cornerRadius: 5 })).toBeNull()
  })
})

describe('sizePatch through a scrub', () => {
  it('gives back a corner radius taken in partway through', () => {
    // 40 × 20 with R 8: H scrubbed down to 4 takes R in to 2, and back up to 20 gives 8 back.
    let shape = rect({ width: 40, height: 20, cornerRadius: 8 })
    const start = 8
    for (const height of [10, 4, 10, 20]) {
      shape = { ...shape, ...sizePatch(shape, { height }, start) } as LayoutShape
    }
    expect(shape).toMatchObject({ height: 20, cornerRadius: 8 })
    // Without the starting radius, the smallest one passed through is kept.
    expect(sizePatch(rect({ width: 40, height: 4, cornerRadius: 2 }), { height: 20 })).toEqual({
      width: 40,
      height: 20,
      cornerRadius: 2
    })
  })
})

describe('sizeFields', () => {
  it('records the size as it is, adding no corner radius that was not there', () => {
    expect(sizeFields(rect())).toEqual({ width: 20, height: 10 })
    expect(sizeFields(rect({ cornerRadius: 1 }))).toEqual({
      width: 20,
      height: 10,
      cornerRadius: 1
    })
    expect(sizeFields(ellipse(4, 3))).toEqual({ radiusX: 4, radiusY: 3 })
  })
})
