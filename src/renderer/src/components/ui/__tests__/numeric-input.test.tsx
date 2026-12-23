/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NumericInput } from '../numeric-input'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('NumericInput', () => {
  let root: Root
  let container: HTMLElement
  const onChange = vi.fn()

  /** Open the field, holding a value with more digits than it shows. */
  const open = async (): Promise<HTMLInputElement> => {
    await act(async () =>
      root.render(<NumericInput ariaLabel="Gap" value={2.339746} onChange={onChange} />)
    )
    await act(async () => container.querySelector('button')?.click())
    return container.querySelector('input')!
  }
  const type = (input: HTMLInputElement, text: string): Promise<void> =>
    act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(input, text)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const press = (input: HTMLInputElement, key: string): Promise<void> =>
    act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })

  beforeEach(() => {
    onChange.mockClear()
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  })

  it('keeps the exact value when it is opened and left, or entered, unedited', async () => {
    const left = await open()
    await act(async () => left.blur())
    await press(await open(), 'Enter')

    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes a typed value, even the rounded one it showed', async () => {
    const input = await open()
    expect(input.value).toBe('2.3')
    await type(input, '2.')
    await type(input, '2.3')
    await press(input, 'Enter')

    expect(onChange).toHaveBeenCalledExactlyOnceWith(2.3, 'typed')
  })
})
