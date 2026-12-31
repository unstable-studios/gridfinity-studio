/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Input } from '../input'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Input', () => {
  let root: Root
  let container: HTMLElement

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  })

  /**
   * An input in a box, in a page that scrolls up and down. jsdom lays nothing out, so the sizes
   * that make an element one that scrolls are given: the box has more than it shows `boxHides`.
   */
  const show = async (
    type: string,
    boxHides: 'y' | 'x' | 'nothing' = 'y'
  ): Promise<HTMLInputElement> => {
    await act(async () =>
      root.render(
        <div id="page" style={{ overflowY: 'auto' }}>
          <div id="box" style={{ overflow: 'auto' }}>
            <label>
              <Input type={type} defaultValue="7" />
            </label>
          </div>
        </div>
      )
    )
    const sizes = (id: string, hides: 'y' | 'x' | 'nothing'): void => {
      const el = container.querySelector(`#${id}`)!
      Object.defineProperty(el, 'clientHeight', { value: 300 })
      Object.defineProperty(el, 'scrollHeight', { value: hides === 'y' ? 900 : 300 })
      Object.defineProperty(el, 'clientWidth', { value: 300 })
      Object.defineProperty(el, 'scrollWidth', { value: hides === 'x' ? 900 : 300 })
    }
    sizes('page', 'y')
    sizes('box', boxHides)
    return container.querySelector('input')!
  }
  const box = (): Element => container.querySelector('#box')!
  const page = (): Element => container.querySelector('#page')!
  const wheel = (over: Element, init: WheelEventInit): WheelEvent => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
    over.dispatchEvent(event)
    return event
  }

  it('keeps the wheel from stepping a number that has the keyboard, and scrolls instead', async () => {
    const input = await show('number')
    input.focus()
    expect(wheel(input, { deltaY: 120 }).defaultPrevented, 'the browser steps nothing').toBe(true)
    expect(box().scrollTop, 'the box it is in scrolls by as much').toBe(120)
    expect(wheel(input, { deltaY: -50 }).defaultPrevented).toBe(true)
    expect(box().scrollTop).toBe(70)
    // A wheel that turns by lines, as some mice do.
    wheel(input, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE })
    expect(box().scrollTop).toBe(118)
    expect(page().scrollTop, 'and nothing further out').toBe(0)
    expect(input.value).toBe('7')
  })

  it('leaves the wheel to the browser over a number without the keyboard', async () => {
    const input = await show('number')
    expect(wheel(input, { deltaY: 120 }).defaultPrevented).toBe(false)
    expect(box().scrollTop, 'which scrolls the box itself').toBe(0)
  })

  it('leaves a wheel it cannot prevent to the browser, which scrolls already', async () => {
    const input = await show('number')
    input.focus()
    wheel(input, { deltaY: 120, cancelable: false })
    expect(box().scrollTop, 'nothing is scrolled a second time').toBe(0)
  })

  it('passes by a box that does not scroll, and scrolls the one around it', async () => {
    const input = await show('number', 'nothing')
    input.focus()
    expect(wheel(input, { deltaY: 120 }).defaultPrevented).toBe(true)
    expect(box().scrollTop).toBe(0)
    expect(page().scrollTop).toBe(120)
  })

  it('scrolls what scrolls the way the wheel turns', async () => {
    // The box scrolls sideways only, and the page around it up and down.
    const input = await show('number', 'x')
    input.focus()
    wheel(input, { deltaY: 120 })
    expect([box().scrollTop, page().scrollTop], 'up and down is the page’s').toEqual([0, 120])
    wheel(input, { deltaX: 40 })
    expect([box().scrollLeft, page().scrollLeft], 'sideways is the box’s').toEqual([40, 0])
    expect(page().scrollTop).toBe(120)
  })

  it('leaves the wheel alone over any other input', async () => {
    const input = await show('text')
    input.focus()
    expect(wheel(input, { deltaY: 120 }).defaultPrevented).toBe(false)
    expect(box().scrollTop).toBe(0)
  })

  it('stops listening when the input goes away, and hands on its ref', async () => {
    let given: HTMLInputElement | null = null
    await act(async () => root.render(<Input type="number" ref={(node) => void (given = node)} />))
    const input = container.querySelector('input')!
    expect(given).toBe(input)
    await act(async () => root.render(null))
    expect(given).toBeNull()
    document.body.appendChild(input)
    input.focus()
    expect(wheel(input, { deltaY: 120 }).defaultPrevented).toBe(false)
  })
})
