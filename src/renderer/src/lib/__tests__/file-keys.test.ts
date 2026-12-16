/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { holdFileKeys } from '../file-keys'

describe('holdFileKeys', () => {
  let reached: string[]
  let release: () => void
  const menus = (e: KeyboardEvent): void => {
    reached.push(`${e.key}@${e.code}`)
  }
  /** A press with Cmd, from the page, as it reaches the app's menus on the window. */
  const press = (key: string, code: string, shiftKey = false): void => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key, code, metaKey: true, shiftKey, bubbles: true })
    )
  }

  beforeEach(() => {
    reached = []
    window.addEventListener('keydown', menus)
    release = holdFileKeys()
  })

  afterEach(() => {
    release()
    window.removeEventListener('keydown', menus)
  })

  it('holds the file shortcuts by the letter typed, on any layout', () => {
    // Dvorak types N on the key where US has L; AZERTY types a comma where US has M.
    press('n', 'KeyL')
    press(',', 'KeyM')
    press('S', 'KeyS', true)

    expect(reached).toEqual([])
  })

  it('lets other shortcuts through, even on the keys US has the file shortcuts on', () => {
    // Dvorak types B where US has N, and W where US has Comma.
    press('b', 'KeyN')
    press('w', 'Comma')

    expect(reached).toEqual(['b@KeyN', 'w@Comma'])
  })

  it('lets every key through once released', () => {
    release()
    press('n', 'KeyL')

    expect(reached).toEqual(['n@KeyL'])
  })
})
