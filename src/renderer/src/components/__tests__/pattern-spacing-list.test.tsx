/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AxisSettings } from '@/lib/pattern-settings'
import PatternSpacingList from '../PatternSpacingList'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('PatternSpacingList', () => {
  let root: Root
  let container: HTMLElement
  let changed: AxisSettings | null

  const show = async (values: number[]): Promise<void> => {
    const list = { values, measure: 'offset' as const }
    await act(async () =>
      root.render(
        <PatternSpacingList
          name="X"
          axis={{ count: values.length, spacing: 15, measure: 'center', list }}
          list={list}
          length={10}
          onChange={(axis) => (changed = axis)}
        />
      )
    )
  }
  const button = (label: string): HTMLButtonElement | null =>
    container.querySelector(`button[aria-label="${label}"]`)

  beforeEach(() => {
    changed = null
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  })

  it('has a row for each copy, the first fixed at 0 and not removable', async () => {
    await show([0, 12, 40])

    expect(container.querySelectorAll('[role="listitem"]')).toHaveLength(3)
    expect(button('Offset X 1, 0.0mm')?.disabled).toBe(true)
    expect(button('Remove copy 1 X')).toBeNull()
    await act(async () => button('Remove copy 2 X')?.click())
    expect(changed).toMatchObject({ count: 2, list: { values: [0, 40] } })
  })

  it('puts only the rows in view on the page for a list at the 10,000-copy limit', async () => {
    await show(Array.from({ length: 10_000 }, (_, i) => i * 12))

    const rows = (): Element[] => [...container.querySelectorAll('[role="listitem"]')]
    expect(rows().length).toBeLessThan(40)
    expect(rows()[0].getAttribute('aria-setsize')).toBe('10000')

    const scroller = container.querySelector<HTMLElement>('[role="list"]')!
    await act(async () => {
      scroller.scrollTop = 26 * 9_994
      scroller.dispatchEvent(new Event('scroll'))
    })
    expect(button('Offset X 10000, 119988.0mm')).not.toBeNull()
    expect(rows().length).toBeLessThan(40)
  })

  it('leaves the wheel to the list, and a value alone when it is only opened', async () => {
    await show([0, 12.339746, 40])

    const wheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })
    await act(async () => button('Offset X 2, 12.3mm')?.dispatchEvent(wheel))
    expect(wheel.defaultPrevented).toBe(false)

    await act(async () => button('Offset X 2, 12.3mm')?.click())
    await act(async () => container.querySelector('input')?.blur())
    expect(container.querySelector('input')).toBeNull()
    expect(changed).toBeNull()
  })

  it('scrolls to an added copy, but not after an add that was refused', async () => {
    const scrollTo = vi.fn()
    await show([0, 12, 40])
    container.querySelector('[role="list"]')!.scrollTo = scrollTo

    await act(async () => button('Add copy X')?.click())
    await show([0, 12, 40, 68])
    expect(scrollTo).toHaveBeenCalledTimes(1)

    // Refused: the rows stay as they were. Then a row is removed.
    await act(async () => button('Add copy X')?.click())
    await show([0, 12, 40, 68])
    await act(async () => button('Remove copy 3 X')?.click())
    await show([0, 12, 68])
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  it('keeps the keyboard in the list when the last row is removed', async () => {
    const remove = async (label: string, left: number[]): Promise<void> => {
      button(label)?.focus()
      await act(async () => button(label)?.click())
      await show(left)
    }
    await show([0, 12, 40])

    await remove('Remove copy 3 X', [0, 12])
    expect(document.activeElement).toBe(button('Remove copy 2 X'))
    await remove('Remove copy 2 X', [0])
    expect(document.activeElement).toBe(button('Add copy X'))
  })
})
