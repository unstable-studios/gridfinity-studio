/**
 * @vitest-environment jsdom
 *
 * Drawing by dragging, as the Baseplate tool does: while something draws, a press is taken
 * whole, so it selects, moves and resizes nothing, whatever is under it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { addPendingCommit, flushPendingCommits } from '@/lib/pending-commits'
import { GestureRecognizer } from '../gesture-recognizer'
import type { DrawHandler } from '../gesture-recognizer'
import type { InputActionHandler } from '../input-action-handler'

let hit: string | null
let interacting: boolean
let handler: InputActionHandler
let draw: { [K in keyof DrawHandler]: Mock<DrawHandler[K]> }
let recognizer: GestureRecognizer
let container: HTMLDivElement
/** The engine's canvas, inside the container: what it hears, the engine acts on. */
let canvas: HTMLDivElement
/** The presses that reached the engine's canvas. */
let reached: Mock<(e: Event) => void>

function fire(type: string, x: number, y: number, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, {
    button: 0,
    clientX: x,
    clientY: y,
    bubbles: true,
    cancelable: true,
    ...init
  })
  canvas.dispatchEvent(event)
  return event
}

beforeEach(() => {
  hit = null
  interacting = false
  handler = {
    applyPan: vi.fn(),
    applyZoom: vi.fn(),
    setDragEnabled: vi.fn(),
    objectAt: vi.fn(() => (hit === null ? null : { type: 'baseplate' as const, id: hit })),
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
  canvas = container.appendChild(document.createElement('div'))
  reached = vi.fn()
  canvas.addEventListener('pointerdown', reached)
  recognizer = new GestureRecognizer()
  recognizer.attach(container)
  recognizer.setActionHandler(handler)
  recognizer.setDrawHandler(draw)
})

describe('a drag while something draws', () => {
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

  it('draws with Shift held too: the rubber band is the Select tool’s', () => {
    fire('pointerdown', 10, 10, { shiftKey: true })
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(draw.end).toHaveBeenCalledWith({ x: 5, y: 5 }, { x: 50, y: 55 })
    expect(handler.showRubberBand).not.toHaveBeenCalled()
    expect(handler.addToSelection).not.toHaveBeenCalled()
    expect(handler.selectIds).not.toHaveBeenCalled()
  })

  it('is a click when it goes nowhere', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 12, 11)
    fire('pointerup', 12, 11)
    expect(draw.move).not.toHaveBeenCalled()
    expect(draw.end).not.toHaveBeenCalled()
    expect(handler.clearSelection).toHaveBeenCalled()
    expect(vi.mocked(handler.setDragEnabled).mock.calls).toEqual([[false], [true]])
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

describe('a press while something draws', () => {
  /** Put a baseplate, or one of its resize handles, under the pointer. */
  const under = (what: string): void => {
    hit = 'a'
    interacting = what === 'a resize handle'
  }
  const ON_SOMETHING = ['a baseplate', 'a resize handle']

  it.each(ON_SOMETHING)('on %s is taken whole: the engine never hears of it', (what) => {
    under(what)
    const press = fire('pointerdown', 10, 10)
    expect(reached, 'so the engine starts no drag and no resize').not.toHaveBeenCalled()
    expect(press.defaultPrevented, 'nor do the mouse events that follow a press').toBe(true)
    expect(handler.objectAt, 'what is under it is not looked for').not.toHaveBeenCalled()
    expect(handler.setDragEnabled).toHaveBeenLastCalledWith(false)
    expect(container.setPointerCapture).toHaveBeenCalled()
  })

  it.each(ON_SOMETHING)('on %s draws when it is dragged, as from empty canvas', (what) => {
    under(what)
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(draw.move).toHaveBeenCalledWith({ x: 5, y: 5 }, { x: 30, y: 20 })
    expect(draw.end).toHaveBeenCalledWith({ x: 5, y: 5 }, { x: 50, y: 55 })
    expect(handler.selectIds).not.toHaveBeenCalled()
    expect(handler.setDragEnabled).toHaveBeenLastCalledWith(true)
  })

  it.each(ON_SOMETHING)('on %s that goes nowhere selects nothing: what was is cleared', (what) => {
    under(what)
    fire('pointerdown', 10, 10)
    fire('pointerup', 11, 10)
    expect(handler.selectIds).not.toHaveBeenCalled()
    expect(handler.addToSelection).not.toHaveBeenCalled()
    expect(handler.stepIn).not.toHaveBeenCalled()
    expect(handler.clearSelection).toHaveBeenCalledTimes(1)
    expect(draw.end).not.toHaveBeenCalled()
    expect(handler.setDragEnabled).toHaveBeenLastCalledWith(true)
    expect(container.releasePointerCapture).toHaveBeenCalled()
  })

  it('with Shift held that goes nowhere leaves the selection as it is', () => {
    under('a baseplate')
    fire('pointerdown', 10, 10, { shiftKey: true })
    fire('pointerup', 11, 10)
    expect(handler.clearSelection).not.toHaveBeenCalled()
    expect(handler.addToSelection).not.toHaveBeenCalled()
    expect(handler.removeFromSelection).not.toHaveBeenCalled()
  })

  it('lets the engine have its drags back when it is called off before it moved', () => {
    fire('pointerdown', 10, 10)
    recognizer.cancel()
    expect(handler.setDragEnabled).toHaveBeenLastCalledWith(true)
    expect(draw.cancel, 'nothing was being drawn yet').not.toHaveBeenCalled()
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(draw.move).not.toHaveBeenCalled()
    expect(draw.end).not.toHaveBeenCalled()
  })

  it('still pans with the middle button, and zooms with the wheel', () => {
    under('a baseplate')
    fire('pointerdown', 10, 10, { button: 1 })
    fire('pointermove', 30, 25, { button: 1 })
    fire('pointerup', 30, 25, { button: 1 })
    expect(handler.applyPan).toHaveBeenCalledWith(20, 15)
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }))
    expect(handler.applyZoom).toHaveBeenCalledTimes(1)
    expect(draw.move).not.toHaveBeenCalled()
    expect(handler.clearSelection).not.toHaveBeenCalled()
  })
})

describe('a press that is taken whole takes the keyboard too', () => {
  // The browser moves the keyboard for a press it is left to deal with, and not for one that
  // is cancelled. A field being typed in enters its value when it loses the keyboard.
  let field: HTMLInputElement
  let entered: Mock<() => void>

  beforeEach(() => {
    field = document.body.appendChild(document.createElement('input'))
    entered = vi.fn()
    field.addEventListener('blur', entered)
    field.focus()
    expect(document.activeElement).toBe(field)
  })

  afterEach(() => {
    field.remove()
    flushPendingCommits()
  })

  const PRESSES: [string, MouseEventInit][] = [
    ['of a drawing tool', {}],
    ['that pans with the middle button', { button: 1 }],
    ['that pans with Alt', { altKey: true }]
  ]

  it.each(PRESSES)('one %s enters what a field has, before it does anything', (_, init) => {
    const order: string[] = []
    field.addEventListener('blur', () => order.push('entered'))
    draw.move.mockImplementation(() => order.push('drawn'))
    vi.mocked(handler.applyPan).mockImplementation(() => order.push('panned'))
    const press = fire('pointerdown', 10, 10, init)
    expect(press.defaultPrevented, 'so the browser moves nothing').toBe(true)
    expect(entered).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(document.body)
    fire('pointermove', 60, 40, init)
    expect(order).toHaveLength(2)
    expect(order[0]).toBe('entered')
  })

  it.each(PRESSES)('one %s records a field’s steps that were still waiting', (_, init) => {
    // A number field stepped with the arrow keys has not recorded its steps yet.
    const recorded = vi.fn()
    addPendingCommit(recorded)
    fire('pointerdown', 10, 10, init)
    expect(recorded).toHaveBeenCalledTimes(1)
  })

  it.each(PRESSES)('one %s takes it from the button last clicked', (_, init) => {
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    fire('pointerdown', 10, 10, init)
    expect(document.activeElement, 'or its keys would go on working the button').toBe(document.body)
    button.remove()
  })

  it('a press that is not taken is left to the browser', () => {
    recognizer.setDrawHandler(null)
    const press = fire('pointerdown', 10, 10)
    expect(press.defaultPrevented).toBe(false)
    expect(entered).not.toHaveBeenCalled()
  })
})

describe('a press that is taken whole is still a press to what is above the canvas', () => {
  // A menu of the menu bar closes on a press outside of it, which it waits for at the document.
  let frame: HTMLDivElement
  let heard: Mock<(e: Event) => void>

  beforeEach(() => {
    frame = document.body.appendChild(document.createElement('div'))
    frame.appendChild(container)
    heard = vi.fn()
    document.addEventListener('pointerdown', heard)
  })

  afterEach(() => {
    document.removeEventListener('pointerdown', heard)
    frame.remove()
  })

  const PRESSES: [string, MouseEventInit][] = [
    ['of a drawing tool', {}],
    ['of a drawing tool with Shift held', { shiftKey: true }],
    ['that pans with the middle button', { button: 1 }],
    ['that pans with Alt', { altKey: true }]
  ]

  it.each(PRESSES)('one %s is heard at the document, once, and not by the engine', (_, init) => {
    fire('pointerdown', 10, 20, init)
    expect(reached, 'the engine tests nothing and starts no drag').not.toHaveBeenCalled()
    expect(heard).toHaveBeenCalledTimes(1)
    const press = heard.mock.calls[0][0] as MouseEvent
    expect(press.target, 'from above the canvas').toBe(frame)
    expect({
      button: press.button,
      x: press.clientX,
      y: press.clientY,
      shift: press.shiftKey,
      alt: press.altKey
    }).toEqual({
      button: init.button ?? 0,
      x: 10,
      y: 20,
      shift: init.shiftKey ?? false,
      alt: init.altKey ?? false
    })
  })

  it('one of a drawing tool starts one drawing, not two', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    fire('pointerup', 60, 40)
    expect(draw.move).toHaveBeenCalledTimes(1)
    expect(draw.end).toHaveBeenCalledTimes(1)
    expect(container.setPointerCapture).toHaveBeenCalledTimes(1)
  })

  it('a press that is not taken goes up by itself, from the canvas', () => {
    recognizer.setDrawHandler(null)
    fire('pointerdown', 10, 10)
    expect(reached).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(heard.mock.calls[0][0].target).toBe(canvas)
  })
})

describe('a press that the system takes away', () => {
  const cancelPress = (): boolean =>
    canvas.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true, cancelable: true }))

  it('lets go of a press that had not drawn yet', () => {
    fire('pointerdown', 10, 10)
    cancelPress()
    expect(container.releasePointerCapture).toHaveBeenCalledTimes(1)
    expect(vi.mocked(handler.setDragEnabled).mock.calls).toEqual([[false], [true]])
    // What comes after is no part of it.
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(draw.move).not.toHaveBeenCalled()
    expect(draw.end).not.toHaveBeenCalled()
    expect(handler.clearSelection).not.toHaveBeenCalled()
  })

  it('calls off what was being drawn', () => {
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    expect(recognizer.isDrawing()).toBe(true)
    cancelPress()
    expect(draw.cancel).toHaveBeenCalledTimes(1)
    expect(recognizer.isDrawing()).toBe(false)
    expect(container.releasePointerCapture).toHaveBeenCalledTimes(1)
    expect(vi.mocked(handler.setDragEnabled).mock.calls).toEqual([[false], [true]])
    fire('pointerup', 100, 110)
    expect(draw.end).not.toHaveBeenCalled()
  })

  it('ends a pan, and a rubber band', () => {
    fire('pointerdown', 10, 10, { button: 1 })
    cancelPress()
    fire('pointermove', 30, 25, { button: 1 })
    expect(handler.applyPan).not.toHaveBeenCalled()

    recognizer.setDrawHandler(null)
    fire('pointerdown', 10, 10)
    fire('pointermove', 60, 40)
    expect(handler.showRubberBand).toHaveBeenCalled()
    cancelPress()
    expect(handler.hideRubberBand).toHaveBeenCalledTimes(1)
    fire('pointerup', 100, 110)
    expect(handler.selectIds).not.toHaveBeenCalled()
  })
})

describe('a press while nothing draws, as with the Select tool', () => {
  beforeEach(() => recognizer.setDrawHandler(null))

  it('on a baseplate reaches the engine, which moves and resizes it', () => {
    hit = 'a'
    const press = fire('pointerdown', 10, 10)
    expect(reached).toHaveBeenCalledTimes(1)
    expect(press.defaultPrevented).toBe(false)
    fire('pointermove', 60, 40)
    fire('pointerup', 100, 110)
    expect(handler.showRubberBand, 'the drag is the engine’s own').not.toHaveBeenCalled()
    expect(handler.setDragEnabled).not.toHaveBeenCalled()
  })

  it('on a baseplate that goes nowhere selects it', () => {
    hit = 'a'
    fire('pointerdown', 10, 10)
    fire('pointerup', 11, 10)
    expect(handler.selectIds).toHaveBeenCalledWith(['a'])
    expect(handler.clearSelection).not.toHaveBeenCalled()
  })
})
