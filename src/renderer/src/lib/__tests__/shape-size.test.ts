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

describe('shapeSize', () => {
  it('gives a rectangle W, H and a corner radius, before it is turned', () => {
    expect(shapeSize(rect())).toEqual({ kind: 'rect', width: 20, height: 10, cornerRadius: 0 })
    expect(shapeSize(rect({ cornerRadius: 2 }))).toMatchObject({ cornerRadius: 2 })
  })

  it('gives a circle its diameter and an ellipse W and H', () => {
    expect(shapeSize(ellipse(4, 4))).toEqual({ kind: 'circle', diameter: 8 })
    expect(shapeSize(ellipse(4, 3))).toEqual({ kind: 'ellipse', width: 8, height: 6 })
  })

  it('gives polygons and paths none', () => {
    expect(shapeSize({ ...base, type: 'polygon', points: [] })).toBeNull()
    expect(shapeSize({ ...base, type: 'svgPath', pathData: 'M0 0' })).toBeNull()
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

  it('has nothing to change for a field the shape does not have', () => {
    expect(sizePatch(rect(), { diameter: 5 })).toBeNull()
    expect(sizePatch(ellipse(4, 4), { cornerRadius: 1 })).toBeNull()
    expect(sizePatch({ ...base, type: 'polygon', points: [] }, { width: 5 })).toBeNull()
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
