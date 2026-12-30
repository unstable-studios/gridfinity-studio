/**
 * @vitest-environment jsdom
 */
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPendingCommits, hasPendingCommits } from '@/lib/pending-commits'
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

  describe('text typed right after a step', () => {
    /** What was applied when each adjustment was recorded. */
    let recorded: Array<number | undefined>
    const openStepped = async (): Promise<HTMLInputElement> => {
      recorded = []
      const onCommit = (): void => void recorded.push(onChange.mock.lastCall?.[0])
      await act(async () =>
        root.render(
          <NumericInput ariaLabel="Gap" value={5} onChange={onChange} onCommit={onCommit} />
        )
      )
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      await press(input, 'ArrowUp')
      expect(onChange).toHaveBeenLastCalledWith(6, 'typed')
      expect(recorded).toEqual([])
      return input
    }

    it('is recorded with it, as one change, when something else ends the edit', async () => {
      await type(await openStepped(), '42')
      // As a press on the canvas, an undo and a command do, before the field loses the keyboard.
      await act(async () => flushPendingCommits())
      expect(recorded).toEqual([42])
      expect(container.querySelector('input')).toBeNull()
      await act(async () => flushPendingCommits())
      expect(recorded).toEqual([42])
    })

    it('is recorded with it however long the typing takes', async () => {
      vi.useFakeTimers()
      try {
        const input = await openStepped()
        await type(input, '4')
        await act(async () => vi.advanceTimersByTime(5000))
        expect(recorded).toEqual([])
        expect(hasPendingCommits()).toBe(true)
        await type(input, '42')
        await press(input, 'Enter')
        expect(recorded).toEqual([42])
        expect(hasPendingCommits()).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('is left out when Esc gave it up, and the step is recorded', async () => {
      const input = await openStepped()
      await type(input, '42')
      await press(input, 'Escape')
      expect(recorded).toEqual([6])
      expect(hasPendingCommits()).toBe(false)
    })

    it('leaves the step recorded when the field goes away', async () => {
      await type(await openStepped(), '42')
      await act(async () => root.render(null))
      expect(recorded).toEqual([6])
      expect(hasPendingCommits()).toBe(false)
    })

    it('keeps the field open when nothing was typed since the step', async () => {
      const input = await openStepped()
      await act(async () => flushPendingCommits())
      expect(recorded).toEqual([6])
      expect(input.isConnected).toBe(true)
    })

    it('is what the wheel steps from while the field is open, as one change', async () => {
      const input = await openStepped()
      await type(input, '42')
      await act(async () => {
        input.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }))
      })
      expect(input.value).toBe('43.0')
      expect(recorded).toEqual([])
      await press(input, 'Enter')
      expect(onChange).toHaveBeenLastCalledWith(43, 'typed')
      expect(recorded).toEqual([43])
    })

    it('is not what a step starts from once the value has changed, or past its limits', async () => {
      const show = (value: number): Promise<void> =>
        act(async () =>
          root.render(<NumericInput ariaLabel="Gap" value={value} max={8} onChange={onChange} />)
        )
      const wheel = (deltaY: number): Promise<void> =>
        act(async () => {
          input.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true }))
        })
      await show(5)
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      // As another field's change can: the text still shows 5.
      await show(2)
      await wheel(-1)
      expect(onChange).toHaveBeenLastCalledWith(3, 'typed')
      await show(3)
      await press(input, 'ArrowUp')
      expect(onChange).toHaveBeenLastCalledWith(4, 'typed')
      await show(8)
      await wheel(-1)
      await wheel(-1)
      expect(input.value).toBe('8.0')
      await wheel(1)
      expect(onChange).toHaveBeenLastCalledWith(7, 'typed')
      // Leaving the field applies nothing more: a step has been applied, and the value can have
      // changed since or be finer than the text.
      onChange.mockClear()
      await show(2.25)
      await press(input, 'Enter')
      expect(onChange).not.toHaveBeenCalled()
    })

    it('counts every step of the wheel, though two come before the first is drawn', async () => {
      let shown = 0
      function Field(): React.JSX.Element {
        const [value, setValue] = useState(5)
        shown = value
        return <NumericInput ariaLabel="Gap" value={value} onChange={setValue} />
      }
      await act(async () => root.render(<Field />))
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      await type(input, '40')
      await act(async () => {
        for (let i = 0; i < 2; i++) {
          input.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }))
        }
      })
      expect(shown).toBe(42)
      expect(input.value).toBe('42.0')
    })

    it('leaves the wheel to step each of several values, when none is typed', async () => {
      await act(async () =>
        root.render(<NumericInput ariaLabel="Gap" value={5} mixed onChange={onChange} />)
      )
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      await act(async () => {
        input.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }))
      })
      expect(onChange).toHaveBeenCalledExactlyOnceWith(6, 'stepped')
      await press(input, 'Enter')
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('is kept when the wheel then steps a field that writes back both values', async () => {
      const recordedBoth: Array<{ count: number; spacing: number }> = []
      function Both(): React.JSX.Element {
        const [both, setBoth] = useState({ count: 3, spacing: 10 })
        const onCommit = (): void => void recordedBoth.push(shown)
        shown = both
        return (
          <>
            <NumericInput
              ariaLabel="Count"
              value={both.count}
              onChange={(count) => setBoth({ ...both, count })}
              onCommit={onCommit}
            />
            <NumericInput
              ariaLabel="Spacing"
              value={both.spacing}
              onChange={(spacing) => setBoth({ ...both, spacing })}
              onCommit={onCommit}
            />
          </>
        )
      }
      let shown = { count: 0, spacing: 0 }
      await act(async () => root.render(<Both />))
      const [count, spacing] = container.querySelectorAll('button')
      await act(async () => count.click())
      const input = container.querySelector('input')!
      await press(input, 'ArrowUp')
      await type(input, '8')
      await act(async () => {
        spacing.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }))
      })
      expect(shown).toEqual({ count: 8, spacing: 11 })
      await act(async () => flushPendingCommits())
      expect(recordedBoth).toHaveLength(2)
      expect(recordedBoth[1]).toEqual({ count: 8, spacing: 11 })
    })
  })
})
