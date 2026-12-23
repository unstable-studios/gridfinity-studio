/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

// React's act() needs to be told it runs in a test, and jsdom doesn't scroll.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
Element.prototype.scrollIntoView = (): void => {}

describe('SelectContent', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('takes Enter on an option, so a shortcut behind the list leaves it alone', async () => {
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    let picked = ''
    await act(async () => {
      root.render(
        <Select open value="a" onValueChange={(value) => (picked = value)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
            <SelectItem value="b">B</SelectItem>
          </SelectContent>
        </Select>
      )
    })
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (el) => el.textContent === 'B'
    )
    expect(option).toBeDefined()
    let seen: boolean | undefined
    const listener = (e: KeyboardEvent): void => {
      seen = e.defaultPrevented
    }
    window.addEventListener('keydown', listener)
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    await act(async () => {
      option!.dispatchEvent(enter)
    })
    window.removeEventListener('keydown', listener)
    expect(seen, 'Enter reached the window as taken').toBe(true)
    expect(picked, 'and still picked the option').toBe('b')
    await act(async () => root.unmount())
  })

  it('moves through the options with the arrow keys and by typing', async () => {
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    await act(async () => {
      root.render(
        <Select open value="a">
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Apple</SelectItem>
            <SelectItem value="b">Banana</SelectItem>
            <SelectItem value="c">Cherry</SelectItem>
          </SelectContent>
        </Select>
      )
    })
    const press = (key: string): Promise<void> =>
      act(async () => {
        const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        document.activeElement!.dispatchEvent(down)
        // The list moves the focus in a timeout of its own.
        await new Promise((resolve) => setTimeout(resolve))
      })
    await act(async () => document.querySelector<HTMLElement>('[role="option"]')!.focus())
    await press('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Banana')
    await press('c')
    expect(document.activeElement?.textContent).toBe('Cherry')
    await act(async () => root.unmount())
  })
})
