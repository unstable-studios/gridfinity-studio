/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
})
