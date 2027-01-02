/**
 * Where the view goes to show an area whole (`viewToFit`), which `LayoutEngine.fitView` applies.
 */
import { describe, expect, it } from 'vitest'
import { SPACE_VIEW } from '@/lib/window-layout'
import { viewToFit } from '../fit-view'
import type { ViewArea, ViewportState } from '../types'

/** A cell of 42 mm at 64 px, and the furthest out the view goes. */
const LIMITS = { min: 0.1, max: 64 / 42 }
/** 400 × 300 mm with its lower-left corner at the canvas origin, as a new project's space. */
const SPACE: ViewArea = { minX: 0, maxX: 400, minY: -300, maxY: 0 }

/** Where an area is drawn in this view, in px of the canvas. */
function drawn(area: ViewArea, { zoom, panX, panY }: ViewportState): ViewArea {
  return {
    minX: area.minX * zoom - panX,
    maxX: area.maxX * zoom - panX,
    minY: area.minY * zoom - panY,
    maxY: area.maxY * zoom - panY
  }
}

describe('a view fitted to an area', () => {
  it('shows it whole between the insets, with the margin around it', () => {
    const canvas = { width: 800, height: 600 }
    const fit = { insets: { left: 200, right: 50, top: 30, bottom: 100 }, margin: 20 }
    const view = viewToFit(SPACE, canvas, fit, { min: 0.1, max: 10 })
    const at = drawn(SPACE, view)

    // 510 × 430 px of room: the width decides.
    expect(view.zoom).toBeCloseTo(510 / 400, 9)
    expect(at.minX).toBeCloseTo(220, 9)
    expect(at.maxX).toBeCloseTo(730, 9)
    // Centered in what the depth leaves.
    expect(at.minY - 50).toBeCloseTo(480 - at.maxY, 9)
    expect(at.minY).toBeGreaterThan(50)
  })

  it('goes by the side with less room', () => {
    const view = viewToFit(SPACE, { width: 2000, height: 400 }, {}, { min: 0.1, max: 10 })
    const at = drawn(SPACE, view)

    expect(view.zoom).toBeCloseTo(400 / 300, 9)
    expect(at.minY).toBeCloseTo(0, 9)
    expect(at.maxY).toBeCloseTo(400, 9)
    expect(at.minX).toBeCloseTo(2000 - at.maxX, 9)
  })

  it('shows an area that is not at the origin', () => {
    const area = { minX: 120, maxX: 320, minY: 40, maxY: 140 }
    const view = viewToFit(area, { width: 400, height: 400 }, {}, { min: 0.1, max: 10 })

    const at = drawn(area, view)

    expect(view.zoom).toBe(2)
    expect([at.minX, at.maxX, at.minY, at.maxY]).toEqual([0, 400, 100, 300])
  })

  it('gets no closer than its limit, so a small area is not blown up', () => {
    const small = { minX: 0, maxX: 42, minY: -42, maxY: 0 }
    const view = viewToFit(small, { width: 800, height: 600 }, {}, LIMITS)
    const at = drawn(small, view)

    expect(view.zoom).toBe(LIMITS.max)
    expect(at.maxX - at.minX).toBeCloseTo(64, 9)
    // Centered in the canvas.
    expect((at.minX + at.maxX) / 2).toBeCloseTo(400, 9)
    expect((at.minY + at.maxY) / 2).toBeCloseTo(300, 9)
  })

  it('goes no further out than its limit, and centers what is then too large to show', () => {
    const huge = { minX: 0, maxX: 100_000, minY: -100_000, maxY: 0 }
    const fit = { insets: { left: 200 } }
    const view = viewToFit(huge, { width: 800, height: 600 }, fit, LIMITS)
    const at = drawn(huge, view)

    expect(view.zoom).toBe(LIMITS.min)
    expect((at.minX + at.maxX) / 2).toBeCloseTo(500, 6)
    expect((at.minY + at.maxY) / 2).toBeCloseTo(300, 6)
  })

  it('shows an area with no size as a point, at its closest', () => {
    const point = { minX: 10, maxX: 10, minY: 20, maxY: 20 }
    const view = viewToFit(point, { width: 800, height: 600 }, {}, LIMITS)

    expect(view.zoom).toBe(LIMITS.max)
    expect(drawn(point, view).minX).toBeCloseTo(400, 9)
    expect(drawn(point, view).minY).toBeCloseTo(300, 9)
  })

  it('gives a zoom on a canvas the insets leave nothing of', () => {
    const fit = { insets: { left: 300, right: 300 }, margin: 24 }
    const view = viewToFit(SPACE, { width: 500, height: 600 }, fit, LIMITS)

    expect(view.zoom).toBe(LIMITS.min)
    expect(Number.isFinite(view.panX) && Number.isFinite(view.panY)).toBe(true)
  })

  describe('with sides to stay clear of where there is room', () => {
    const fit = { insets: { left: 100 }, clearOf: { right: 300 }, margin: 10 }
    const limits = { min: 0.1, max: 1 }

    it('centers the area in the room that is clear of them', () => {
      // 400 px wide at its closest, in 110 to 690 px.
      const at = drawn(SPACE, viewToFit(SPACE, { width: 1000, height: 600 }, fit, limits))

      expect(at.maxX - at.minX).toBeCloseTo(400, 9)
      expect(at.minX - 110).toBeCloseTo(690 - at.maxX, 9)
    })

    it('never makes the area smaller for them, and lets it reach under them no further than it has to', () => {
      // The clear room is 110 to 390 px, and the area is 400 px wide between the insets.
      const view = viewToFit(SPACE, { width: 700, height: 600 }, fit, limits)
      const at = drawn(SPACE, view)

      expect(view.zoom).toBe(1)
      expect(at.minX).toBeCloseTo(110, 9)
      expect(at.maxX).toBeCloseTo(510, 9)
    })

    it('keeps the area between the insets when the clear room is none at all', () => {
      const view = viewToFit(SPACE, { width: 380, height: 600 }, fit, limits)
      const at = drawn(SPACE, view)

      // 260 px of room between the insets: 110 to 370.
      expect(at.minX).toBeCloseTo(110, 9)
      expect(at.maxX).toBeCloseTo(370, 9)
    })
  })

  describe('of a new project’s space', () => {
    /** The canvas under the top bar, in the window as it first opens and at its smallest. */
    const CANVASES = [
      { width: 1280, height: 748 },
      { width: 800, height: 548 }
    ]
    const { insets, clearOf, margin } = SPACE_VIEW

    it.each(CANVASES)('shows all of it clear of the panels in a canvas of $width px', (canvas) => {
      const view = viewToFit(SPACE, canvas, SPACE_VIEW, LIMITS)
      const at = drawn(SPACE, view)

      // Right of the left panel and the rail, over the hint, and inside the window.
      expect(at.minX).toBeGreaterThanOrEqual(insets.left + margin - 1e-9)
      expect(at.maxX).toBeLessThanOrEqual(canvas.width - margin + 1e-9)
      expect(at.minY).toBeGreaterThanOrEqual(margin - 1e-9)
      expect(at.maxY).toBeLessThanOrEqual(canvas.height - insets.bottom - margin + 1e-9)
      expect(view.zoom).toBeLessThanOrEqual(LIMITS.max)
    })

    it('is clear of where Properties opens in the window as it first opens', () => {
      const [canvas] = CANVASES
      const view = viewToFit(SPACE, canvas, SPACE_VIEW, LIMITS)

      // At the size things are drawn at to start with: the window has the room.
      expect(view.zoom).toBe(LIMITS.max)
      expect(drawn(SPACE, view).maxX).toBeLessThanOrEqual(canvas.width - clearOf.right - margin)
    })

    it('takes the room Properties opens in where the window is at its smallest', () => {
      const [, canvas] = CANVASES
      const view = viewToFit(SPACE, canvas, SPACE_VIEW, LIMITS)
      const at = drawn(SPACE, view)

      // As wide as the room right of the rail, not as the strip that is clear of Properties.
      expect(at.maxX - at.minX).toBeCloseTo(canvas.width - insets.left - 2 * margin, 9)
      expect(at.maxX).toBeGreaterThan(canvas.width - clearOf.right)
    })
  })
})
