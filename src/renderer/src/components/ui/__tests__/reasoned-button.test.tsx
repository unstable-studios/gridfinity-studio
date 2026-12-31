/**
 * @vitest-environment jsdom
 */
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReasonedButton } from '../reasoned-button'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NAME = 'Distribute horizontally'
const REASON = 'Select 3 or more pockets.'

/**
 * Whether the focus a test gives is the keyboard's, which a browser tells by `:focus-visible`.
 * jsdom has no pointer or keys to tell it by, so the tests say.
 */
let fromKeyboard = true
const matches = Element.prototype.matches
Object.defineProperty(Element.prototype, 'matches', {
  value: function (this: Element, selectors: string): boolean {
    if (selectors !== ':focus-visible') return matches.call(this, selectors)
    return fromKeyboard && this === document.activeElement
  }
})

describe('ReasonedButton', () => {
  let root: Root
  let container: HTMLElement

  beforeEach(() => {
    fromKeyboard = true
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  })

  const show = async (element: React.JSX.Element): Promise<HTMLButtonElement> => {
    await act(async () => root.render(element))
    return container.querySelector('button')!
  }
  /** The tooltip that shows, or null. */
  const tooltip = (): string | null =>
    document.querySelector('[role="tooltip"]')?.textContent ?? null
  /** What is said about a control: the text its `aria-describedby` names. */
  const described = (control: Element): string | null => {
    const named = control.getAttribute('aria-describedby')
    if (named === null) return null
    return named
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? `(no element ${id})`)
      .join(' ')
  }
  /** Long enough for a tooltip that opens after pointing to have opened. */
  const wait = (): Promise<void> =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250))
    })
  const pointAt = async (button: Element): Promise<void> => {
    await act(async () => {
      button.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    })
    await wait()
  }
  const pointAway = async (button: Element): Promise<void> => {
    await act(async () => {
      // What React makes `pointerleave` from.
      const init = { bubbles: true, relatedTarget: document.body }
      button.dispatchEvent(new MouseEvent('pointerout', init))
    })
    await wait()
  }
  const press = (key: string): Promise<void> =>
    act(async () => {
      const init = { key, bubbles: true, cancelable: true }
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
    })

  describe('dimmed, with its reason on it', () => {
    const onClick = vi.fn()
    const dimmed = (): Promise<HTMLButtonElement> =>
      show(
        <ReasonedButton name={NAME} reason={REASON} iconOnly shortcut="Ctrl+Shift+D" onClick={onClick}>
          <svg />
        </ReasonedButton>
      ) // prettier-ignore

    beforeEach(() => onClick.mockClear())

    it('says it is dimmed, and stays where the keyboard reaches it', async () => {
      const button = await dimmed()
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.disabled).toBe(false)
      expect(button.tabIndex).toBe(0)
      expect(button.hasAttribute('title')).toBe(false)
      expect(button.getAttribute('aria-label')).toBe(NAME)
    })

    it('has the reason as its description while no tooltip shows', async () => {
      const button = await dimmed()
      expect(tooltip()).toBeNull()
      expect(described(button)).toBe(REASON)
    })

    it('shows its name and then the reason when it is pointed at', async () => {
      const button = await dimmed()
      await pointAt(button)
      expect(tooltip()).toBe(`${NAME}${REASON}`)
      await pointAway(button)
      expect(tooltip()).toBeNull()
    })

    it('shows the same when it has the keyboard, until Esc or until it is left', async () => {
      const button = await dimmed()
      await act(async () => button.focus())
      expect(tooltip()).toBe(`${NAME}${REASON}`)
      await press('Escape')
      expect(tooltip()).toBeNull()
      expect(document.activeElement).toBe(button)

      await act(async () => button.blur())
      await act(async () => button.focus())
      expect(tooltip()).toBe(`${NAME}${REASON}`)
      await act(async () => button.blur())
      expect(tooltip()).toBeNull()
    })

    it('says nothing for a focus that is not the keyboard’s', async () => {
      const button = await dimmed()
      // As when its window comes back to the front, or a pointer presses it.
      fromKeyboard = false
      await act(async () => button.focus())
      expect(document.activeElement).toBe(button)
      expect(tooltip()).toBeNull()
      expect(described(button)).toBe(REASON)
    })

    it('shows it on a press, and runs nothing', async () => {
      const button = await dimmed()
      await act(async () => {
        button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
        button.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
        button.click()
      })
      expect(onClick).not.toHaveBeenCalled()
      expect(tooltip()).toBe(`${NAME}${REASON}`)
    })

    it('keeps it showing through a press that comes while it shows', async () => {
      const button = await dimmed()
      await pointAt(button)
      await act(async () => {
        button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      })
      expect(tooltip()).toBe(`${NAME}${REASON}`)
      await act(async () => {
        button.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
        button.click()
      })
      expect(onClick).not.toHaveBeenCalled()
      expect(tooltip()).toBe(`${NAME}${REASON}`)
    })

    it('is described by the reason alone while the tooltip shows', async () => {
      const button = await dimmed()
      await act(async () => button.focus())
      expect(tooltip()).not.toBeNull()
      expect(described(button)).toBe(REASON)
    })

    it('shows one at a time: a press hides the one another button shows', async () => {
      await show(
        <>
          <ReasonedButton name="Align left" reason={REASON} iconOnly>
            <svg />
          </ReasonedButton>
          <ReasonedButton name="Align right" iconOnly>
            <svg />
          </ReasonedButton>
        </>
      )
      const [first, second] = container.querySelectorAll('button')
      const shown = (): Array<string | null> =>
        [...document.querySelectorAll('[role="tooltip"]')].map((element) => element.textContent)

      // The keyboard is on the first, and the pointer rests on the second.
      await act(async () => first.focus())
      expect(shown()).toEqual([`Align left${REASON}`])
      await pointAt(second)
      expect(shown()).toEqual(['Align right'])
      // Space, on the one that has the keyboard.
      await act(async () => first.click())
      expect(shown()).toEqual([`Align left${REASON}`])
    })

    it('does not send a form', async () => {
      const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault())
      const button = await show(
        <form onSubmit={onSubmit}>
          <ReasonedButton type="submit" name="Save" reason={REASON}>
            Save
          </ReasonedButton>
        </form>
      )
      await act(async () => button.click())
      expect(onSubmit).not.toHaveBeenCalled()
    })
  })

  describe('one that can run', () => {
    it('runs on a press, and has no description', async () => {
      const onClick = vi.fn()
      const button = await show(
        <ReasonedButton name={NAME} reason={null} onClick={onClick}>
          {NAME}
        </ReasonedButton>
      )
      expect(button.hasAttribute('aria-disabled')).toBe(false)
      expect(described(button)).toBeNull()
      expect(container.querySelector('.sr-only')).toBeNull()
      await act(async () => button.click())
      expect(onClick).toHaveBeenCalledTimes(1)
    })

    it('says nothing more when its name is on it', async () => {
      const button = await show(
        <ReasonedButton name={NAME} reason={null}>
          {NAME}
        </ReasonedButton>
      )
      await pointAt(button)
      await act(async () => button.focus())
      expect(tooltip()).toBeNull()
    })

    it('shows its name and shortcut when it holds only an icon, and hides them on a press', async () => {
      const onClick = vi.fn()
      const button = await show(
        <ReasonedButton name={NAME} iconOnly shortcut="Ctrl+Shift+D" onClick={onClick}>
          <svg />
        </ReasonedButton>
      )
      expect(button.getAttribute('aria-label')).toBe(NAME)
      await act(async () => button.focus())
      expect(tooltip()).toBe(`${NAME} Ctrl+Shift+D`)
      // The name is the button's own already, so only the keys are read after it.
      expect(described(button)).toBe('Ctrl+Shift+D')
      await act(async () => button.click())
      expect(onClick).toHaveBeenCalledTimes(1)
      expect(tooltip()).toBeNull()
    })

    it('shows its name and keys when it has keys, whatever it reads', async () => {
      const button = await show(
        <ReasonedButton name="Save" shortcut="Ctrl+S">
          Unsaved
        </ReasonedButton>
      )
      // What it reads stays its name. What a press does, and the keys for it, are said after.
      expect(button.hasAttribute('aria-label')).toBe(false)
      expect(button.hasAttribute('title')).toBe(false)
      expect(described(button)).toBe('Save Ctrl+S')
      expect(tooltip()).toBeNull()
      await pointAt(button)
      expect(tooltip()).toBe('Save Ctrl+S')
    })

    it('is described by its keys alone when its name is what it reads', async () => {
      const button = await show(
        <ReasonedButton name="Join bins" shortcut="Ctrl+J">
          Join bins
        </ReasonedButton>
      )
      // Its name is read once, as its name. The tooltip still shows both.
      expect(button.textContent).toBe('Join bins')
      expect(described(button)).toBe('Ctrl+J')
      expect(button.hasAttribute('aria-keyshortcuts')).toBe(false)
      await pointAt(button)
      expect(tooltip()).toBe('Join bins Ctrl+J')
      expect(described(button)).toBe('Ctrl+J')
    })

    it('says nothing unasked once it is dimmed, though it was pointed at and had the keyboard', async () => {
      const one = (reason: string | null): React.JSX.Element => (
        <ReasonedButton name={NAME} reason={reason}>
          {NAME}
        </ReasonedButton>
      )
      // With its name on it and nothing to say, as a tool on the rail that can be picked.
      const button = await show(one(null))
      await pointAt(button)
      await act(async () => button.focus())
      expect(tooltip()).toBeNull()
      await pointAway(button)
      await act(async () => button.blur())

      // Something else dims it. Nobody asked it anything.
      await show(one(REASON))
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(tooltip()).toBeNull()
      await wait()
      expect(tooltip()).toBeNull()

      // Asked, it answers.
      await pointAt(button)
      expect(tooltip()).toBe(`${NAME}${REASON}`)
    })

    it('stops saying its reason once it can run, and says nothing when it is dimmed again', async () => {
      const one = (reason: string | null): React.JSX.Element => (
        <ReasonedButton name={NAME} reason={reason}>
          {NAME}
        </ReasonedButton>
      )
      const button = await show(one(REASON))
      await act(async () => button.focus())
      expect(tooltip()).toBe(`${NAME}${REASON}`)
      await show(one(null))
      expect(tooltip()).toBeNull()
      await show(one(REASON))
      expect(tooltip()).toBeNull()
    })

    it('keeps what else describes it, dimmed or not', async () => {
      const both = (reason: string | null): React.JSX.Element => (
        <>
          <ReasonedButton name={NAME} reason={reason} aria-describedby="more">
            {NAME}
          </ReasonedButton>
          <p id="more">More.</p>
        </>
      )
      expect(described(await show(both(null)))).toBe('More.')
      expect(described(await show(both(REASON)))).toBe(`More. ${REASON}`)
    })
  })

  describe('with its reason on a line beside it', () => {
    const beside = (reasonId: string | null, onClick: () => void): React.JSX.Element => (
      <>
        <ReasonedButton reasonId={reasonId} onClick={onClick}>
          Fill space
        </ReasonedButton>
        <p id="why">{REASON}</p>
      </>
    )

    it('is dimmed and described by that line, runs nothing, and shows no tooltip', async () => {
      const onClick = vi.fn()
      const button = await show(beside('why', onClick))
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.disabled).toBe(false)
      expect(described(button)).toBe(REASON)
      await act(async () => button.focus())
      await act(async () => button.click())
      expect(onClick).not.toHaveBeenCalled()
      expect(tooltip()).toBeNull()
    })

    it('runs when no line is named', async () => {
      const onClick = vi.fn()
      const button = await show(beside(null, onClick))
      expect(button.hasAttribute('aria-disabled')).toBe(false)
      expect(described(button)).toBeNull()
      await act(async () => button.click())
      expect(onClick).toHaveBeenCalledTimes(1)
    })
  })

  describe('with its reason as what it reads', () => {
    const inLabel = (dimmed: boolean, onClick: () => void): React.JSX.Element => (
      <ReasonedButton reasonIsLabel={dimmed} onClick={onClick}>
        {dimmed ? 'Add a cut to split' : 'Split into 2 pieces'}
      </ReasonedButton>
    )

    it('is dimmed, stays where the keyboard reaches it, runs nothing and shows no tooltip', async () => {
      const onClick = vi.fn()
      const button = await show(inLabel(true, onClick))
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.disabled).toBe(false)
      expect(button.tabIndex).toBe(0)
      expect(described(button)).toBeNull()
      await act(async () => button.focus())
      await act(async () => button.click())
      expect(onClick).not.toHaveBeenCalled()
      expect(tooltip()).toBeNull()
    })

    it('runs once it can', async () => {
      const onClick = vi.fn()
      const button = await show(inLabel(false, onClick))
      expect(button.hasAttribute('aria-disabled')).toBe(false)
      await act(async () => button.click())
      expect(onClick).toHaveBeenCalledTimes(1)
    })
  })

  it('draws a plain button with only the classes it is given', async () => {
    const button = await show(
      <ReasonedButton plain name={NAME} reason={REASON} className="mine">
        {NAME}
      </ReasonedButton>
    )
    expect(button.className).toBe('mine')
    expect(button.type).toBe('button')
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })
})
