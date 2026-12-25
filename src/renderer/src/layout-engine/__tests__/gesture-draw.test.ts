/**
 * @vitest-environment jsdom
 *
 * Drawing by dragging on empty canvas, as in baseplate mode, where a drag on a baseplate still
 * moves it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { GestureRecognizer } from '../gesture-recognizer'
import type { DrawHandler } from '../gesture-recognizer'
import type { InputActionHandler } from '../input-action-handler'

let hit: string | null
let interacting: boolean
let handler: InputActionHandler
let draw: { [K in keyof DrawHandler]: Mock<DrawHandler[K]> }
let recognizer: GestureRecognizer
let container: HTMLDivElement

function fire(type: string, x: number, y: number, init: MouseEventInit = {}): void {
  container.dispatchEvent(
    new MouseEvent(type, { button: 0, clientX: x, clientY: y, bubbles: true, ...init })
  )
}

beforeEach(() => {
  hit = null
  interacting = false
  handler = {
    applyPan: vi.fn(),
    applyZoom: vi.fn(),
    setDragEnabled: vi.fn(),
    objectAt: () => (hit === null ? null : { type: 'baseplate', id: hit }),
    objectsInRect: () => [{ type: 'baseplate', id: 'a' }],
    selectIds: vi.fn(),
    addToSelection: vi.fn(),
    removeFromSelection: vi.fn(),
    getSelectedIds: () => [],
    clearSelection: vi.fn(),
    selectionFor: (id) => [id],
    stepIn: vi.fn(() => true),
    // World units are half of a screen pixel.
    screenToWorld: (x, y) => ({ x: x / 2, y: y / 2 }),
    showRubberBand: vi.fn(),
    hideRubberBand: vi.fn(),
    isInteracting: () => interacting
  }
  draw = { move: vi.fn(), end: vi.fn(), cancel: vi.fn() }
  container = document.createElement('div')
  container.setPointerCapture = vi.fn()
  container.releasePointerCapture = vi.fn()
  recognizer = new GestureRecognizer()
  recognizer.attach(container)
  recognizer.setActionHandler(handler)
  recognizer.setDrawHandler(draw)
})

describe('a drag from empty canvas', () => {
  it('draws from where it started to where it ends', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    fire('pointermove', 80, 90)
    fire('pointerup', 100, 110)
    expect(draw.move.mock.calls).toEqual([
      [
        { x: 5, y: 5 },
        { x: 30, y: 20 }
      ],
      [
        { x: 5, y: 5 },
        { x: 40, y: 45 }
      ]
    ])
    expect(draw.end.mock.calls).toEqual([
      [
        { x: 5, y: 5 },
        { x: 50, y: 55 }
      ]
    ])
    expect(draw.cancel).not.toHaveBeenCalled()
    expect(handler.showRubberBand).not.toHaveBeenCalled()
    expect(vi.mocked(handler.setDragEnabled).mock.calls).toEqual([[false], [true]])
  })

  it('selects with Shift held, as the rubber band does', () => {
    fire('pointerdown', 10, 10, { shiftKey: true })
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(draw.move).not.toHaveBeenCalled()
    expect(handler.addToSelection).toHaveBeenCalledWith(['a'])
  })

  it('is a click when it goes nowhere', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 12, 11)
    fire('pointerup', 12, 11)
    expect(draw.end).not.toHaveBeenCalled()
    expect(handler.clearSelection).toHaveBeenCalled()
  })

  it('draws nothing once it is called off, however it goes on', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    expect(recognizer.isDrawing()).toBe(true)
    recognizer.cancel()
    expect(recognizer.isDrawing()).toBe(false)
    fire('pointermove', 80, 90)
    fire('pointerup', 100, 110)
    expect(draw.cancel).toHaveBeenCalledTimes(1)
    expect(draw.end).not.toHaveBeenCalled()
    expect(handler.setDragEnabled).toHaveBeenLastCalledWith(true)
  })

  it('is called off when the drawing tool is put away', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    recognizer.setDrawHandler(null)
    fire('pointerup', 100, 110)
    expect(draw.cancel).toHaveBeenCalledTimes(1)
    expect(draw.end).not.toHaveBeenCalled()
  })

  it('keeps its first corner in place when the view zooms meanwhile', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    handler.screenToWorld = (x, y) => ({ x, y })
    fire('pointerup', 100, 110)
    expect(draw.end).toHaveBeenCalledWith({ x: 5, y: 5 }, { x: 100, y: 110 })
  })

  it('is the rubber band when nothing draws', () => {
    recognizer.setDrawHandler(null)
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(handler.showRubberBand).toHaveBeenCalled()
    expect(handler.selectIds).toHaveBeenCalledWith(['a'])
  })
})

it.each(['a baseplate', 'a resize handle'])('a drag from %s does not draw', (what) => {
  if (what === 'a baseplate') hit = 'a'
  else interacting = true
  fire('pointerdown', 10, 10)
  fire('pointermove', 60, 40)
  fire('pointerup', 100, 110)
  expect(draw.move).not.toHaveBeenCalled()
  expect(draw.end).not.toHaveBeenCalled()
})
