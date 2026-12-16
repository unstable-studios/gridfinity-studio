/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest'
import { GestureRecognizer } from '../gesture-recognizer'
import type { InputActionHandler } from '../input-action-handler'

/** A handler with one item under every point. */
function handlerOver(id: string): InputActionHandler {
  return {
    applyPan: vi.fn(),
    applyZoom: vi.fn(),
    setDragEnabled: vi.fn(),
    objectAt: () => ({ type: 'pattern', id }),
    objectsInRect: () => [],
    selectIds: vi.fn(),
    addToSelection: vi.fn(),
    removeFromSelection: vi.fn(),
    getSelectedIds: () => [],
    clearSelection: vi.fn(),
    stepIn: vi.fn(() => true),
    screenToWorld: (x, y) => ({ x, y }),
    showRubberBand: vi.fn(),
    hideRubberBand: vi.fn(),
    isInteracting: () => false
  }
}

/** A press and release in place at `at` ms. */
function click(container: HTMLDivElement, at: number, shiftKey = false): void {
  for (const type of ['pointerdown', 'pointerup']) {
    const event = new MouseEvent(type, {
      button: 0,
      clientX: 10,
      clientY: 10,
      bubbles: true,
      shiftKey
    })
    Object.defineProperty(event, 'timeStamp', { value: at })
    container.dispatchEvent(event)
  }
}

function setUp(handler: InputActionHandler): HTMLDivElement {
  const container = document.createElement('div')
  const recognizer = new GestureRecognizer()
  recognizer.attach(container)
  recognizer.setActionHandler(handler)
  return container
}

describe('double-click', () => {
  it('steps into the item under two quick clicks', () => {
    const handler = handlerOver('outer')
    const container = setUp(handler)

    click(container, 1000)
    click(container, 1300)

    expect(handler.selectIds).toHaveBeenCalledWith(['outer'])
    expect(handler.stepIn).toHaveBeenCalledTimes(1)
  })

  it('does not step in for two slow clicks', () => {
    const handler = handlerOver('outer')
    const container = setUp(handler)

    click(container, 1000)
    click(container, 1500)

    expect(handler.stepIn).not.toHaveBeenCalled()
  })

  it('takes a third quick click as the start of the next double-click', () => {
    const handler = handlerOver('outer')
    const container = setUp(handler)

    click(container, 1000)
    click(container, 1200)
    click(container, 1400)
    expect(handler.stepIn).toHaveBeenCalledTimes(1)

    click(container, 1600)
    expect(handler.stepIn).toHaveBeenCalledTimes(2)
  })

  it('forgets the last click after a click on empty canvas or a Shift-click', () => {
    let under: string | null = 'outer'
    const handler = {
      ...handlerOver('outer'),
      objectAt: () => under && { type: 'pattern', id: under }
    }
    const container = setUp(handler as InputActionHandler)

    click(container, 1000)
    under = null
    click(container, 1100)
    under = 'outer'
    click(container, 1200)
    expect(handler.stepIn).not.toHaveBeenCalled()

    click(container, 1300, true)
    click(container, 1400)
    expect(handler.stepIn).not.toHaveBeenCalled()
  })
})
