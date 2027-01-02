/**
 * @vitest-environment jsdom
 */
import { act, useRef, useState } from 'react'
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
  /** A pointer event on the label or the value, as a mouse with its main button makes it. */
  const point = (target: Element, type: string, clientX: number, init = {}): Promise<void> =>
    act(async () => {
      // jsdom has no pointer capture.
      target.setPointerCapture = () => undefined
      target.hasPointerCapture = () => false
      target.dispatchEvent(
        new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true, ...init })
      )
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

    it('is what an arrow key steps from while the field is open, as one change', async () => {
      const input = await openStepped()
      await type(input, '42')
      await press(input, 'ArrowUp')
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
      await show(5)
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      // As another field's change can: the text still shows 5.
      await show(2)
      await press(input, 'ArrowUp')
      expect(onChange).toHaveBeenLastCalledWith(3, 'typed')
      await show(3)
      await press(input, 'ArrowUp')
      expect(onChange).toHaveBeenLastCalledWith(4, 'typed')
      await show(8)
      await press(input, 'ArrowUp')
      await press(input, 'ArrowUp')
      expect(input.value).toBe('8.0')
      await press(input, 'ArrowDown')
      expect(onChange).toHaveBeenLastCalledWith(7, 'typed')
      // Leaving the field applies nothing more: a step has been applied, and the value can have
      // changed since or be finer than the text.
      onChange.mockClear()
      await show(2.25)
      await press(input, 'Enter')
      expect(onChange).not.toHaveBeenCalled()
    })

    it('is left as it is by the wheel, however often it turns, and so is the value', async () => {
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
      const wheels = [-1, -1, 1].map(
        (deltaY) => new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
      )
      await act(async () => {
        for (const wheel of wheels) input.dispatchEvent(wheel)
      })
      expect(shown).toBe(5)
      expect(input.value).toBe('40')
      expect(wheels.map((wheel) => wheel.defaultPrevented)).toEqual([false, false, false])
    })

    it('leaves each of several values alone when the wheel turns, with none typed', async () => {
      await act(async () =>
        root.render(<NumericInput ariaLabel="Gap" value={5} mixed onChange={onChange} />)
      )
      await act(async () => container.querySelector('button')?.click())
      const input = container.querySelector('input')!
      await act(async () => {
        input.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true }))
      })
      expect(onChange).not.toHaveBeenCalled()
      await press(input, 'Enter')
      expect(onChange).not.toHaveBeenCalled()
    })

    it('is kept when a drag then steps a field that writes back both values', async () => {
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
      // The press ends the typing in Count, and the drag starts from what that left.
      await point(spacing, 'pointerdown', 0)
      await point(spacing, 'pointermove', 4)
      expect(shown).toEqual({ count: 8, spacing: 11 })
      await point(spacing, 'pointerup', 4)
      expect(recordedBoth).toHaveLength(2)
      expect(recordedBoth[1]).toEqual({ count: 8, spacing: 11 })
    })
  })

  describe('dragged', () => {
    /** What the field held each time an adjustment ended. */
    let ended: number[]
    let shown: number

    function Field(props: {
      start?: number
      label?: string
      disabled?: boolean
      /** The most it takes: a larger value asked for leaves it here. */
      holdsAt?: number
    }): React.JSX.Element {
      const [value, setValue] = useState(props.start ?? 5)
      const now = useRef(value)
      shown = value
      return (
        <NumericInput
          ariaLabel="Gap"
          label={props.label}
          disabled={props.disabled}
          value={value}
          min={0}
          max={100}
          onChange={(next, how) => {
            now.current = Math.min(next, props.holdsAt ?? next)
            onChange(next, how)
            setValue(now.current)
          }}
          onCommit={() => void ended.push(now.current)}
        />
      )
    }
    const show = (props: Parameters<typeof Field>[0] = {}): Promise<void> =>
      act(async () => root.render(<Field {...props} />))
    const value = (): HTMLButtonElement => container.querySelector('button')!
    const label = (): HTMLElement => container.querySelector('span')!
    /** Press, go to each place in turn, and let go at the last. The click a mouse then makes. */
    const drag = async (target: Element, to: number[], init = {}): Promise<void> => {
      await point(target, 'pointerdown', 100, init)
      for (const x of to) await point(target, 'pointermove', 100 + x, init)
      await point(target, 'pointerup', 100 + to.at(-1)!, init)
      await point(target, 'click', 100 + to.at(-1)!, { detail: 1 })
    }
    const esc = async (): Promise<KeyboardEvent> => {
      const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      await act(async () => void document.body.dispatchEvent(key))
      return key
    }

    beforeEach(() => {
      ended = []
      shown = NaN
    })

    it.each([
      ['closed', false],
      ['open', true]
    ])(
      'is not stepped by the wheel while it is %s, which is left to the panel',
      async (_, isOpen) => {
        await show({ label: 'G' })
        if (isOpen) await act(async () => value().click())
        const over = isOpen ? container.querySelector('input')! : value()
        for (const target of [over, label()]) {
          for (const deltaY of [-100, 100]) {
            const wheel = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
            await act(async () => void target.dispatchEvent(wheel))
            expect(wheel.defaultPrevented, 'the panel behind scrolls').toBe(false)
          }
        }
        expect(hasPendingCommits()).toBe(false)
        expect(onChange).not.toHaveBeenCalled()
        expect(shown).toBe(5)
        expect(ended).toEqual([])
      }
    )

    it.each([
      ['a step', {}, 12, 8],
      ['a step, to the left', {}, -8, 3],
      ['a fine step with Shift', { shiftKey: true }, 12, 5.3],
      ['a coarse step with Cmd', { metaKey: true }, 12, 35],
      ['a coarse step with Ctrl', { ctrlKey: true }, 8, 25]
    ])('changes by %s for every 4 px, on the value', async (_, keys, by, to) => {
      await show()
      await point(value(), 'pointerdown', 100, keys)
      await point(value(), 'pointermove', 100 + by, keys)
      expect(shown).toBeCloseTo(to, 6)
      expect(onChange).toHaveBeenLastCalledWith(shown, 'stepped')
      expect(ended, 'nothing ends while it is held').toEqual([])
      expect(hasPendingCommits()).toBe(true)
      await point(value(), 'pointerup', 100 + by, keys)
      expect(ended).toEqual([shown])
      expect(hasPendingCommits()).toBe(false)
    })

    it('follows the pointer from where the drag began, and stays within the limits', async () => {
      await show()
      await point(value(), 'pointerdown', 100)
      const seen: number[] = []
      for (const x of [3, 4, 9, 10, 40, -4, -400, 0, 2000]) {
        await point(value(), 'pointermove', 100 + x)
        seen.push(shown)
      }
      expect(seen).toEqual([6, 6, 7, 8, 15, 4, 0, 5, 100])
      await point(value(), 'pointerup', 2100)
      expect(ended).toEqual([100])
    })

    it('is a click under 3 px, which opens the field and changes nothing', async () => {
      await show()
      await drag(value(), [1, -2, 2])
      expect(container.querySelector('input')).not.toBeNull()
      expect(document.activeElement).toBe(container.querySelector('input'))
      expect(onChange).not.toHaveBeenCalled()
      expect(ended).toEqual([])
      expect(hasPendingCommits()).toBe(false)
    })

    it('does not open the field, and ends once when it is let go', async () => {
      await show()
      await drag(value(), [3, 12])
      expect(container.querySelector('input')).toBeNull()
      expect(shown).toBe(8)
      expect(ended).toEqual([8])
      // What takes the pointer away ends it no second time.
      await point(value(), 'lostpointercapture', 112)
      expect(ended).toEqual([8])
      // The next click is one, and Enter or Space on it always was: a click with no press.
      await drag(value(), [0])
      expect(container.querySelector('input')).not.toBeNull()
      await press(container.querySelector('input')!, 'Escape')
      await drag(value(), [12])
      expect(container.querySelector('input')).toBeNull()
      await act(async () => value().click())
      expect(container.querySelector('input')).not.toBeNull()
    })

    it('stays closed under a press, whatever key clicks it', async () => {
      await show()
      await point(value(), 'pointerdown', 100)
      await act(async () => value().click())
      expect(container.querySelector('input')).toBeNull()
      await point(value(), 'pointerup', 100)
    })

    it.each([
      ['the value', value],
      ['the label', label]
    ])('ends once, where it began, when %s is dragged out and back', async (_, target) => {
      await show({ label: 'G', start: 2.339746 })
      await drag(target(), [40, 0])
      // The value itself, which is finer than a step would leave it: nothing differs.
      expect(onChange.mock.calls).toEqual([
        [12.3, 'stepped'],
        [2.339746, 'stepped']
      ])
      expect(ended).toEqual([2.339746])
    })

    it('starts at once from the label, which has nothing to click', async () => {
      await show({ label: 'G' })
      await point(label(), 'pointerdown', 100)
      await point(label(), 'pointermove', 102)
      expect(shown).toBe(6)
      await point(label(), 'pointerup', 102)
      expect(ended).toEqual([6])
      // The keyboard stays where it was, and nothing is selected.
      const down = new MouseEvent('pointerdown', { clientX: 0, bubbles: true, cancelable: true })
      await act(async () => void label().dispatchEvent(down))
      expect(down.defaultPrevented).toBe(true)
      await point(label(), 'pointerup', 0)
      expect(ended, 'a press that never moves ends nothing').toEqual([6])
    })

    it.each([
      ['the value', value],
      ['the label', label]
    ])('goes back to where it began on Esc, from %s, and nothing more', async (_, target) => {
      await show({ label: 'G', start: 2.339746 })
      await point(target(), 'pointerdown', 100)
      await point(target(), 'pointermove', 140)
      expect(shown).toBe(12.3)
      const key = await esc()
      // The value itself, which is finer than a step leaves it.
      expect(shown).toBe(2.339746)
      expect(onChange).toHaveBeenLastCalledWith(2.339746, 'stepped')
      // The adjustment has ended, holding what it began with: there is nothing to record.
      expect(ended).toEqual([2.339746])
      expect(hasPendingCommits()).toBe(false)
      expect(key.defaultPrevented, 'Esc does nothing else').toBe(true)
      // Held down, Esc still does nothing else, and the pointer changes nothing more.
      expect((await esc()).defaultPrevented).toBe(true)
      onChange.mockClear()
      await point(target(), 'pointermove', 180)
      await point(target(), 'pointerup', 180)
      await point(target(), 'click', 180, { detail: 1 })
      expect(onChange).not.toHaveBeenCalled()
      expect(ended).toEqual([2.339746])
      expect(container.querySelector('input')).toBeNull()
      // Let go, Esc is the window's again.
      expect((await esc()).defaultPrevented).toBe(false)
    })

    it('leaves Esc alone during a press that is not a drag yet', async () => {
      const heard = vi.fn()
      window.addEventListener('keydown', heard)
      await show()
      await point(value(), 'pointerdown', 100)
      await point(value(), 'pointermove', 102)
      expect((await esc()).defaultPrevented).toBe(false)
      expect(heard).toHaveBeenCalledTimes(1)
      await point(value(), 'pointermove', 112)
      await esc()
      expect(heard, 'during the drag nothing else hears it').toHaveBeenCalledTimes(1)
      await point(value(), 'pointerup', 112)
      window.removeEventListener('keydown', heard)
    })

    it('does not drag, from the value or the label, while it is turned off', async () => {
      await show({ label: 'G', disabled: true })
      for (const target of [value(), label()]) {
        const down = new MouseEvent('pointerdown', { clientX: 0, bubbles: true, cancelable: true })
        // jsdom has no pointer capture, which a field that drags takes.
        target.setPointerCapture = () => undefined
        target.hasPointerCapture = () => false
        await act(async () => void target.dispatchEvent(down))
        expect(down.defaultPrevented).toBe(false)
        await point(target, 'pointermove', 40)
        await point(target, 'pointerup', 40)
      }
      expect(onChange).not.toHaveBeenCalled()
      expect(ended).toEqual([])
      expect(value().disabled).toBe(true)
      // The pointer is the left-right arrow only over a field that drags.
      expect(label().className).not.toContain('cursor-ew-resize')
      expect(value().className).toContain('disabled:cursor-default')
      expect(container.querySelector('[data-numeric-drag]')).toBeNull()
      await show({ label: 'G' })
      expect(label().className).toContain('cursor-ew-resize')
      expect(value().className).toContain('cursor-ew-resize')
      expect(container.querySelector('[data-numeric-drag]')).not.toBeNull()
      // Open, it is typed in: the pointer there is the text one.
      await act(async () => value().click())
      expect(container.querySelector('input')!.className).not.toContain('cursor-ew-resize')
    })

    it('is not started by another button of the mouse', async () => {
      await show({ label: 'G' })
      for (const target of [value(), label()]) {
        await point(target, 'pointerdown', 100, { button: 2 })
        await point(target, 'pointermove', 140, { button: 2 })
        await point(target, 'pointerup', 140, { button: 2 })
      }
      expect(onChange).not.toHaveBeenCalled()
    })

    it('ends when the field goes away under it', async () => {
      await show()
      await point(value(), 'pointerdown', 100)
      await point(value(), 'pointermove', 112)
      await act(async () => root.render(null))
      expect(ended).toEqual([8])
      expect(hasPendingCommits()).toBe(false)
      // And listens for Esc no longer.
      expect((await esc()).defaultPrevented).toBe(false)
    })

    describe('whose value is held short of the one asked for', () => {
      const asked = (): number[] => onChange.mock.calls.map(([next]) => next as number)

      it('does not ask again for a value that was not taken, and asks for the one shown', async () => {
        await show({ holdsAt: 6 })
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 104)
        await point(value(), 'pointermove', 108)
        expect([asked(), shown]).toEqual([[6, 7], 6])
        // More moves within the same step ask for nothing.
        await point(value(), 'pointermove', 109)
        await point(value(), 'pointermove', 107)
        expect(asked()).toEqual([6, 7])
        // Back at the value shown: it is asked for, so what the field is for knows.
        await point(value(), 'pointermove', 104)
        expect([asked(), shown]).toEqual([[6, 7, 6], 6])
        await point(value(), 'pointerup', 104)
        expect(ended).toEqual([6])
      })

      it('asks for the value it began with when it comes back or Esc gives it up', async () => {
        await show({ holdsAt: 5 })
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 104)
        expect([asked(), shown]).toEqual([[6], 5])
        await point(value(), 'pointermove', 100)
        expect(asked()).toEqual([6, 5])
        await point(value(), 'pointermove', 108)
        await esc()
        expect(asked()).toEqual([6, 5, 7, 5])
        expect(onChange).toHaveBeenLastCalledWith(5, 'stepped')
        await point(value(), 'pointerup', 108)
        expect(ended).toEqual([5])
      })
    })

    describe('that never hears the pointer come up', () => {
      /** Press the value and drag it three steps, to 8. */
      const hold = async (): Promise<void> => {
        await show()
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 112)
        expect(shown).toBe(8)
        expect(ended).toEqual([])
      }
      /** The drag ended as if it had been let go, and the field listens to nothing more. */
      const isOver = async (): Promise<void> => {
        expect(ended, 'what it showed is recorded, once').toEqual([8])
        expect(hasPendingCommits()).toBe(false)
        expect((await esc()).defaultPrevented, 'Esc is no longer taken').toBe(false)
        await point(value(), 'pointermove', 140)
        expect(shown, 'and the pointer changes nothing more').toBe(8)
        expect(ended).toEqual([8])
      }

      it('ends when the pointer moves with no button down', async () => {
        await hold()
        await point(value(), 'pointermove', 140, { buttons: 0 })
        expect(shown, 'that move is no step').toBe(8)
        await isOver()
      })

      it('ends when the window loses the keyboard', async () => {
        await hold()
        await act(async () => void window.dispatchEvent(new Event('blur')))
        await isOver()
      })

      it('ends when the page is hidden, and not when it is shown', async () => {
        await hold()
        const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
        await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
        expect(ended, 'shown: the drag goes on').toEqual([])
        state.mockReturnValue('hidden')
        await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
        state.mockRestore()
        await isOver()
      })

      it('lets go of the pointer it captured', async () => {
        await hold()
        const target = value()
        const released = vi.fn()
        target.hasPointerCapture = () => true
        target.releasePointerCapture = released
        await act(async () => void window.dispatchEvent(new Event('blur')))
        expect(released).toHaveBeenCalledTimes(1)
      })

      it('leaves a press that is no drag yet with nothing to record', async () => {
        await show()
        await point(value(), 'pointerdown', 100)
        await act(async () => void window.dispatchEvent(new Event('blur')))
        expect(ended).toEqual([])
        expect(onChange).not.toHaveBeenCalled()
      })
    })

    describe('when a key gives a command', () => {
      const key = async (name: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> => {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }) // prettier-ignore
        await act(async () => void document.body.dispatchEvent(event))
        return event
      }

      it('ends as if it were let go, before the command, and the rest of the press does nothing', async () => {
        await show()
        const order: string[] = []
        const command = (): void => void order.push(`command at ${ended.join()}`)
        window.addEventListener('keydown', command)
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 112)
        const pressed = await key('d', { ctrlKey: true })
        window.removeEventListener('keydown', command)
        expect(order, 'the command finds the adjustment finished').toEqual(['command at 8'])
        expect(pressed.defaultPrevented, 'the key is left to the command').toBe(false)
        expect(hasPendingCommits()).toBe(false)
        await point(value(), 'pointermove', 140)
        await point(value(), 'pointerup', 140)
        await point(value(), 'click', 140, { detail: 1 })
        expect(shown).toBe(8)
        expect(ended).toEqual([8])
        expect(container.querySelector('input'), 'and the field stays closed').toBeNull()
      })

      it.each(['Shift', 'Control', 'Meta', 'Alt'])(
        'goes on for %s, which gives none',
        async (name) => {
          await show()
          await point(value(), 'pointerdown', 100)
          await point(value(), 'pointermove', 112)
          await key(name)
          expect(ended).toEqual([])
          await point(value(), 'pointermove', 116)
          expect(shown).toBe(9)
          await point(value(), 'pointerup', 116)
          expect(ended).toEqual([9])
        }
      )

      it('leaves a press that is no drag yet as it is', async () => {
        await show()
        await point(value(), 'pointerdown', 100)
        await key('d', { ctrlKey: true })
        await point(value(), 'pointermove', 112)
        expect(shown).toBe(8)
        await point(value(), 'pointerup', 112)
      })
    })

    it('is one pointer’s: another finger neither moves it, ends it nor takes it over', async () => {
      await show({ label: 'G' })
      const finger = (
        target: Element,
        type: string,
        pointerId: number,
        clientX: number
      ): Promise<void> =>
        // prettier-ignore
        act(async () => {
          target.setPointerCapture = () => undefined
          target.hasPointerCapture = () => false
          target.dispatchEvent(
            new PointerEvent(type, { pointerId, clientX, buttons: 1, bubbles: true, cancelable: true }) // prettier-ignore
          )
        })
      await finger(value(), 'pointerdown', 1, 100)
      await finger(value(), 'pointermove', 1, 112)
      expect(shown).toBe(8)
      await finger(value(), 'pointermove', 2, 140)
      expect(shown, 'a second finger moves nothing').toBe(8)
      await finger(label(), 'pointerdown', 2, 300)
      await finger(label(), 'pointermove', 2, 340)
      expect(shown, 'and starts no drag of its own').toBe(8)
      await finger(value(), 'pointerup', 2, 140)
      await finger(value(), 'pointercancel', 2, 140)
      expect(ended, 'nor ends the first one’s').toEqual([])
      await finger(value(), 'pointermove', 1, 116)
      expect(shown).toBe(9)
      await finger(value(), 'pointerup', 1, 116)
      expect(ended).toEqual([9])
    })

    it('changes nothing more once it is turned off under the pointer', async () => {
      await show()
      await point(value(), 'pointerdown', 100)
      await point(value(), 'pointermove', 112)
      await show({ disabled: true })
      await point(value(), 'pointermove', 140)
      expect(shown).toBe(8)
      await point(value(), 'pointerup', 140)
      expect(ended, 'what it had come to is recorded').toEqual([8])
    })

    it.each([
      ['down', 2, 30],
      ['up', -1, -3],
      ['up and a little sideways', 2, -40]
    ])('is no click when the press went %s, and no drag either', async (_, dx, dy) => {
      await show()
      await point(value(), 'pointerdown', 100, { clientY: 50 })
      await point(value(), 'pointermove', 100 + dx, { clientY: 50 + dy })
      await point(value(), 'pointerup', 100 + dx, { clientY: 50 + dy })
      await point(value(), 'click', 100 + dx, { clientY: 50 + dy, detail: 1 })
      expect(container.querySelector('input'), 'the field stays closed').toBeNull()
      expect(onChange).not.toHaveBeenCalled()
      expect(ended).toEqual([])
      // Within 3 px either way it is a click, and the next press is judged afresh.
      await point(value(), 'pointerdown', 100, { clientY: 50 })
      await point(value(), 'pointermove', 102, { clientY: 52 })
      await point(value(), 'pointerup', 102, { clientY: 52 })
      await point(value(), 'click', 102, { clientY: 52, detail: 1 })
      expect(container.querySelector('input')).not.toBeNull()
    })

    it('has the class that turns touch scrolling off on its value and label, unless it is turned off', async () => {
      await show({ label: 'G' })
      expect(label().className.split(' ')).toContain('touch-none')
      expect(value().className.split(' ')).toContain('touch-none')
      expect(value().className.split(' ')).toContain('disabled:touch-auto')
      await show({ label: 'G', disabled: true })
      expect(label().className.split(' ')).not.toContain('touch-none')
    })

    describe('for several values that differ', () => {
      const showMixed = (shownValue: number): Promise<void> =>
        act(async () =>
          root.render(
            <NumericInput
              ariaLabel="Gap"
              value={shownValue}
              mixed
              min={0}
              max={6}
              onChange={onChange}
              onCommit={() => void ended.push(onChange.mock.lastCall?.[0])}
            />
          )
        )

      it('moves each by the same amount, past the limit the first is held at', async () => {
        await showMixed(5)
        expect(value().textContent).toBe('Mixed')
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 104)
        expect(onChange).toHaveBeenLastCalledWith(6, 'stepped')
        // The first is at its limit. The others go on, each from its own value.
        await showMixed(6)
        await point(value(), 'pointermove', 112)
        expect(onChange).toHaveBeenLastCalledWith(8, 'stepped')
        await point(value(), 'pointerup', 112)
        expect(ended).toEqual([8])
      })

      it('puts each back on Esc, though the first never moved', async () => {
        await showMixed(6)
        await point(value(), 'pointerdown', 100)
        await point(value(), 'pointermove', 112)
        expect(onChange).toHaveBeenLastCalledWith(9, 'stepped')
        await esc()
        expect(onChange).toHaveBeenLastCalledWith(6, 'stepped')
        expect(ended).toEqual([6])
      })
    })
  })

  describe('in a row that Enter sends', () => {
    const onEnter = vi.fn()
    const onTyped = vi.fn()
    /** What the field held each time the row was sent. */
    let sent: number[]

    function Units(): React.JSX.Element {
      const [units, setUnits] = useState(2)
      const now = useRef(units)
      return (
        <NumericInput
          ariaLabel="Width"
          value={units}
          min={1}
          max={100}
          precision={0}
          onChange={(next) => {
            now.current = next
            onChange(next)
            setUnits(next)
          }}
          onTyped={onTyped}
          onEnter={() => {
            sent.push(now.current)
            onEnter()
          }}
        />
      )
    }
    const closed = (): HTMLButtonElement => container.querySelector('button')!
    const key = async (target: HTMLElement, name: string, init = {}): Promise<boolean> => {
      let passedOn = true
      await act(async () => {
        passedOn = target.dispatchEvent(
          new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })
        )
      })
      return passedOn
    }

    beforeEach(async () => {
      onEnter.mockClear()
      onTyped.mockClear()
      sent = []
      await act(async () => root.render(<Units />))
    })

    it('sends the row on Enter, once the field holds what was typed and has closed', async () => {
      await act(async () => closed().click())
      await type(container.querySelector('input')!, '7')
      expect(await key(container.querySelector('input')!, 'Enter')).toBe(false)

      expect(sent).toEqual([7])
      expect(container.querySelector('input')).toBeNull()
      expect(closed().getAttribute('aria-label')).toBe('Width, 7')
      expect(document.activeElement).toBe(closed())
    })

    it('sends it on Enter on the closed field, which stays closed, once for a held key', async () => {
      expect(await key(closed(), 'Enter')).toBe(false)
      expect(container.querySelector('input')).toBeNull()
      expect(sent).toEqual([2])
      await key(closed(), 'Enter', { repeat: true })
      expect(onEnter).toHaveBeenCalledOnce()
    })

    it('does not send it when the field is left, or on Esc', async () => {
      await act(async () => closed().click())
      await type(container.querySelector('input')!, '7')
      await act(async () => container.querySelector('input')!.blur())
      await act(async () => closed().click())
      await type(container.querySelector('input')!, '9')
      await key(container.querySelector('input')!, 'Escape')

      expect(onEnter).not.toHaveBeenCalled()
      expect(closed().getAttribute('aria-label')).toBe('Width, 7')
    })

    it.each([
      ['250', 100],
      ['0', 1],
      ['4.4', 4],
      ['7 units', 7],
      ['2.0', 2]
    ])('says that %s was typed, after taking what it can of it', async (text, took) => {
      await act(async () => closed().click())
      await type(container.querySelector('input')!, text)
      await key(container.querySelector('input')!, 'Enter')

      expect(onTyped).toHaveBeenCalledExactlyOnceWith(text)
      expect(closed().getAttribute('aria-label')).toBe(`Width, ${took}`)
      // The value is in place before the row hears of it, and the row is sent after both.
      expect(sent).toEqual([took])
      if (took !== 2) {
        expect(onChange.mock.invocationCallOrder[0]).toBeLessThan(
          onTyped.mock.invocationCallOrder[0]
        )
      }
      expect(onTyped.mock.invocationCallOrder[0]).toBeLessThan(onEnter.mock.invocationCallOrder[0])
    })

    it.each([['wide'], ['']])(
      'says that "%s" was typed, which is no number, and keeps its value',
      async (text) => {
        await act(async () => closed().click())
        await type(container.querySelector('input')!, text)
        await act(async () => container.querySelector('input')!.blur())

        expect(onTyped).toHaveBeenCalledExactlyOnceWith(text)
        expect(onChange).not.toHaveBeenCalled()
        expect(closed().getAttribute('aria-label')).toBe('Width, 2')
      }
    )

    it('sends the row once for Enter held down in the open field', async () => {
      await act(async () => closed().click())
      await key(container.querySelector('input')!, 'Enter', { repeat: true })
      expect(onEnter).not.toHaveBeenCalled()
      expect(container.querySelector('input')).toBeNull()
    })

    it('says nothing was typed when the field is opened and entered as it is', async () => {
      await act(async () => closed().click())
      await key(container.querySelector('input')!, 'Enter')
      expect(onTyped).not.toHaveBeenCalled()
      expect(sent).toEqual([2])
    })

    it('opens on a digit typed on the closed field, with that digit and the caret after it', async () => {
      expect(await key(closed(), '4')).toBe(false)
      const input = container.querySelector('input')!
      expect(document.activeElement).toBe(input)
      expect(input.value).toBe('4')
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 1])
      await type(input, '45')
      await key(input, 'Enter')
      expect(sent).toEqual([45])
      // Opened with a click, the number is selected, for the next key to replace.
      await act(async () => closed().click())
      const again = container.querySelector('input')!
      expect([again.selectionStart, again.selectionEnd]).toEqual([0, 2])
    })

    it.each([
      ['a letter', 'a', {}],
      ['a digit with Ctrl', '1', { ctrlKey: true }],
      ['a digit with Cmd', '1', { metaKey: true }]
    ])('leaves %s on the closed field alone', async (_, name, init) => {
      expect(await key(closed(), name, init)).toBe(true)
      expect(container.querySelector('input')).toBeNull()
    })

    it('opens on no key of a field outside such a row', async () => {
      await act(async () => root.render(<NumericInput ariaLabel="Gap" value={5} onChange={onChange} />)) // prettier-ignore
      expect(await key(closed(), '4')).toBe(true)
      expect(await key(closed(), 'Enter')).toBe(true)
      expect(container.querySelector('input')).toBeNull()
    })
  })

  describe('that may be left empty', () => {
    const onClear = vi.fn()

    /** A side of a space, in mm, which has no size until one is typed. */
    function Side(): React.JSX.Element {
      const [mm, setMm] = useState<number | null>(null)
      return (
        <NumericInput
          ariaLabel="Space width"
          value={mm ?? 0}
          empty={mm === null}
          suffix="mm"
          min={1}
          max={1000}
          onChange={(next, how) => {
            onChange(next, how)
            setMm(next)
          }}
          onClear={() => {
            onClear()
            setMm(null)
          }}
        />
      )
    }
    const closed = (): HTMLButtonElement => container.querySelector('button')!
    const openField = async (): Promise<HTMLInputElement> => {
      await act(async () => closed().click())
      return container.querySelector('input')!
    }

    beforeEach(async () => {
      onClear.mockClear()
      await act(async () => root.render(<Side />))
    })

    it('shows no value and says it is empty, with its unit still there', () => {
      expect(closed().textContent).toBe('mm')
      expect(closed().getAttribute('aria-label')).toBe('Space width, empty')
    })

    it('opens with no text, and stays empty when it is left or entered as it is', async () => {
      const input = await openField()
      expect(input.value).toBe('')
      await press(input, 'Enter')
      await act(async () => (await openField()).blur())

      expect(onChange).not.toHaveBeenCalled()
      expect(onClear).not.toHaveBeenCalled()
      expect(closed().getAttribute('aria-label')).toBe('Space width, empty')
    })

    it('takes what is typed, within its limits, and then reads as any field', async () => {
      const input = await openField()
      await type(input, '400')
      await press(input, 'Enter')

      expect(onChange).toHaveBeenCalledExactlyOnceWith(400, 'typed')
      expect(closed().textContent).toBe('400.0mm')
      expect(closed().getAttribute('aria-label')).toBe('Space width, 400.0mm')

      // Past the most, as in a field that holds a value.
      await type(await openField(), '5000')
      await press(container.querySelector('input')!, 'Enter')
      expect(onChange).toHaveBeenLastCalledWith(1000, 'typed')
    })

    it('takes a typed value that is the one it stood at while empty', async () => {
      // 0 is only where a drag or an arrow key starts from: typed, it is the field's first value.
      await act(async () =>
        root.render(<NumericInput ariaLabel="Gap" value={0} empty min={0} onChange={onChange} />)
      )
      const input = await openField()
      await type(input, '0')
      await press(input, 'Enter')

      expect(onChange).toHaveBeenCalledExactlyOnceWith(0, 'typed')
    })

    it('brings what is typed within its limits', async () => {
      const input = await openField()
      await type(input, '0')
      await press(input, 'Enter')

      expect(onChange).toHaveBeenCalledExactlyOnceWith(1, 'typed')
    })

    it('is empty again when it is entered with its text deleted', async () => {
      await type(await openField(), '400')
      await press(container.querySelector('input')!, 'Enter')
      onChange.mockClear()

      const input = await openField()
      expect(input.value).toBe('400.0')
      await type(input, '')
      await press(input, 'Enter')

      expect(onClear).toHaveBeenCalledOnce()
      expect(onChange).not.toHaveBeenCalled()
      expect(closed().getAttribute('aria-label')).toBe('Space width, empty')
    })

    it('keeps its value when Esc gives up the deleted text', async () => {
      await type(await openField(), '400')
      await press(container.querySelector('input')!, 'Enter')

      const input = await openField()
      await type(input, '')
      await press(input, 'Escape')

      expect(onClear).not.toHaveBeenCalled()
      expect(closed().getAttribute('aria-label')).toBe('Space width, 400.0mm')
    })

    it('is empty again when a drag comes back to where it began', async () => {
      // 4 px is one step: the drag starts from 0, which the field only stands at while empty.
      await point(closed(), 'pointerdown', 100)
      await point(closed(), 'pointermove', 104)
      expect(onChange).toHaveBeenLastCalledWith(1, 'stepped')
      expect(closed().getAttribute('aria-label')).toBe('Space width, 1.0mm')
      onChange.mockClear()

      await point(closed(), 'pointermove', 100)
      await point(closed(), 'pointerup', 100)

      // Not 0, which is under the least it takes and was never its value.
      expect(onChange).not.toHaveBeenCalled()
      expect(onClear).toHaveBeenCalledOnce()
      expect(closed().getAttribute('aria-label')).toBe('Space width, empty')
    })

    it('is empty again when Esc gives up a drag', async () => {
      await point(closed(), 'pointerdown', 100)
      await point(closed(), 'pointermove', 140)
      expect(closed().getAttribute('aria-label')).toBe('Space width, 10.0mm')
      onChange.mockClear()

      const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      await act(async () => void document.body.dispatchEvent(key))
      // The rest of the press changes nothing.
      await point(closed(), 'pointermove', 160)
      await point(closed(), 'pointerup', 160)

      expect(onChange).not.toHaveBeenCalled()
      expect(onClear).toHaveBeenCalledOnce()
      expect(closed().getAttribute('aria-label')).toBe('Space width, empty')
    })

    it('keeps the value a drag began with when it held one', async () => {
      await type(await openField(), '400')
      await press(container.querySelector('input')!, 'Enter')
      onChange.mockClear()

      await point(closed(), 'pointerdown', 100)
      await point(closed(), 'pointermove', 140)
      await point(closed(), 'pointermove', 100)
      await point(closed(), 'pointerup', 100)

      expect(onClear).not.toHaveBeenCalled()
      expect(onChange).toHaveBeenLastCalledWith(400, 'stepped')
      expect(closed().getAttribute('aria-label')).toBe('Space width, 400.0mm')
    })

    it('keeps its value when its text is deleted and it has nothing to call', async () => {
      await act(async () =>
        root.render(<NumericInput ariaLabel="Gap" value={5} onChange={onChange} />)
      )
      const input = await openField()
      await type(input, '')
      await press(input, 'Enter')

      expect(onChange).not.toHaveBeenCalled()
      expect(closed().getAttribute('aria-label')).toBe('Gap, 5.0')
    })
  })
})
