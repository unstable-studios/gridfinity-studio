/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  layoutKey,
  menuIsOpen,
  reachesCanvas,
  setKeyboardLayout,
  watchKeyboardLayout
} from '../canvas-keys'
import type { KeyboardLayoutSource } from '../canvas-keys'

const press = (target: HTMLElement): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: 'Delete' })
  Object.defineProperty(event, 'target', { value: target })
  return event
}

describe('reachesCanvas', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('lets a key on the page through', () => {
    const button = document.body.appendChild(document.createElement('button'))
    expect(reachesCanvas(press(button))).toBe(true)
  })

  it('leaves a key to a text field', () => {
    for (const tag of ['input', 'textarea']) {
      expect(reachesCanvas(press(document.body.appendChild(document.createElement(tag))))).toBe(
        false
      )
    }
  })

  it('keeps a key from the canvas while a dialog is open', () => {
    const dialog = document.body.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    dialog.dataset.state = 'open'
    const button = dialog.appendChild(document.createElement('button'))
    expect(reachesCanvas(press(button))).toBe(false)
    // Fading out after it closed, it no longer keeps keys from the canvas.
    dialog.dataset.state = 'closed'
    expect(reachesCanvas(press(document.body))).toBe(true)
  })

  it('keeps a key from the canvas while an alert is open', () => {
    const alert = document.body.appendChild(document.createElement('div'))
    alert.setAttribute('role', 'alertdialog')
    alert.dataset.state = 'open'
    expect(reachesCanvas(press(alert.appendChild(document.createElement('button'))))).toBe(false)
  })

  /** An element with `role` in `state`, on the page. */
  const layer = (role: string | null, state: string): HTMLElement => {
    const element = document.body.appendChild(document.createElement('div'))
    if (role) element.setAttribute('role', role)
    element.dataset.state = state
    return element
  }

  // Dropdown, context and menubar menus, and their submenus, are all a menu.
  it('keeps a key from the canvas while a menu is open, and not once it closes', () => {
    const menu = layer('menu', 'open')
    expect(reachesCanvas(press(menu.appendChild(document.createElement('div'))))).toBe(false)
    expect(reachesCanvas(press(document.body))).toBe(false)
    menu.dataset.state = 'closed'
    expect(reachesCanvas(press(document.body))).toBe(true)
  })

  it('keeps a key from the canvas while a select list is open, and not once it closes', () => {
    const list = layer('listbox', 'open')
    expect(reachesCanvas(press(list.appendChild(document.createElement('div'))))).toBe(false)
    list.dataset.state = 'closed'
    expect(reachesCanvas(press(document.body))).toBe(true)
  })

  it('tells an open menu or select list from a dialog', () => {
    const dialog = layer('dialog', 'open')
    expect(menuIsOpen()).toBe(false)
    dialog.remove()
    for (const role of ['menu', 'listbox']) {
      const element = layer(role, 'open')
      expect(menuIsOpen(), role).toBe(true)
      element.dataset.state = 'closed'
      expect(menuIsOpen(), `${role} closed`).toBe(false)
    }
  })

  it('lets a key through while a tooltip shows', () => {
    for (const state of ['delayed-open', 'instant-open', 'open']) {
      layer('tooltip', state)
      expect(reachesCanvas(press(document.body)), state).toBe(true)
    }
  })

  it('lets a key through with a tab active', () => {
    layer('tablist', 'active')
    layer('tab', 'active')
    layer('tabpanel', 'active')
    expect(reachesCanvas(press(document.body))).toBe(true)
  })

  it('lets a key through with a collapsible open', () => {
    const trigger = document.body.appendChild(document.createElement('button'))
    trigger.dataset.state = 'open'
    layer(null, 'open')
    layer('region', 'open')
    expect(reachesCanvas(press(trigger))).toBe(true)
  })
})

describe('layoutKey', () => {
  it('names a letter by what the layout types, not where the key is', () => {
    // On Dvorak, J is typed by the key where QWERTY has C.
    expect(layoutKey({ key: 'j', code: 'KeyC' })).toBe('j')
    expect(layoutKey({ key: 'c', code: 'KeyI' })).toBe('c')
    expect(layoutKey({ key: 'J', code: 'KeyJ' })).toBe('j')
  })

  it('uses the key’s place on a layout without Latin letters', () => {
    expect(layoutKey({ key: 'о', code: 'KeyJ' })).toBe('j')
    expect(layoutKey({ key: 'б', code: 'Comma' })).toBe(',')
    expect(layoutKey({ key: 'ю', code: 'Period' })).toBe('.')
    expect(layoutKey({ key: 'ж', code: 'Semicolon' })).toBe(';')
  })

  it('uses the key’s place for any script without Latin letters, such as Hebrew', () => {
    expect(layoutKey({ key: 'ס', code: 'KeyX' })).toBe('x')
    expect(layoutKey({ key: 'ת', code: 'Comma' })).toBe(',')
  })

  it('keeps a Latin letter outside a–z as it is, with the layout unknown', () => {
    // Turkish F types ö where QWERTY has X; Turkish Q types it where QWERTY has the comma.
    expect(layoutKey({ key: 'ö', code: 'KeyX' })).toBe('ö')
    expect(layoutKey({ key: 'ö', code: 'Comma' })).toBe('ö')
    // German types ü where QWERTY has [, and ß where it has the minus.
    expect(layoutKey({ key: 'ü', code: 'BracketLeft' })).toBe('ü')
    expect(layoutKey({ key: 'ß', code: 'Minus' })).toBe('ß')
    // French AZERTY types é on the 2 key.
    expect(layoutKey({ key: 'é', code: 'Digit2' })).toBe('é')
    expect(layoutKey({ key: 'Ö', code: 'KeyX' })).toBe('ö')
  })

  it('leaves punctuation a layout types as it is', () => {
    // On Dvorak, the comma is where QWERTY has W, and the key where QWERTY has the comma types W.
    expect(layoutKey({ key: ',', code: 'KeyW' })).toBe(',')
    expect(layoutKey({ key: 'w', code: 'Comma' })).toBe('w')
  })

  it('leaves keys that are not letters alone', () => {
    expect(layoutKey({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBe('ArrowLeft')
    expect(layoutKey({ key: '1', code: 'Digit1' })).toBe('1')
  })
})

describe('watchKeyboardLayout', () => {
  afterEach(() => setKeyboardLayout(null))
  /** Turkmen: x needs AltGr, so ü on the X key cuts once the layout is known. */
  const turkmen = new Map([['KeyX', 'ü']])
  const turkmenX = { key: 'ü', code: 'KeyX' }

  it('reads the layout, and again each time the window gets the keyboard back', async () => {
    const source: KeyboardLayoutSource = { getLayoutMap: vi.fn(async () => turkmen) }
    const stop = watchKeyboardLayout(source)
    expect(layoutKey(turkmenX), 'unknown until it answers').toBe('ü')
    await vi.waitFor(() => expect(layoutKey(turkmenX)).toBe('x'))
    window.dispatchEvent(new Event('focus'))
    expect(source.getLayoutMap).toHaveBeenCalledTimes(2)
    stop()
    window.dispatchEvent(new Event('focus'))
    expect(source.getLayoutMap).toHaveBeenCalledTimes(2)
  })

  it('reads it again when the layout changes, where the browser says so', () => {
    let changed: (() => void) | undefined
    const source: KeyboardLayoutSource = {
      getLayoutMap: vi.fn(async () => turkmen),
      addEventListener: (_type, listener) => (changed = listener),
      removeEventListener: () => (changed = undefined)
    }
    const stop = watchKeyboardLayout(source)
    changed?.()
    expect(source.getLayoutMap).toHaveBeenCalledTimes(2)
    stop()
    expect(changed).toBeUndefined()
  })

  it('keeps the last layout when a read is refused, and does nothing without the API', async () => {
    setKeyboardLayout(turkmen)
    const stop = watchKeyboardLayout({ getLayoutMap: () => Promise.reject(new Error('refused')) })
    await Promise.resolve()
    expect(layoutKey(turkmenX)).toBe('x')
    stop()
    setKeyboardLayout(null)
    watchKeyboardLayout(undefined)()
    expect(layoutKey(turkmenX)).toBe('ü')
  })

  it('stops a read that answers after the watch has ended from setting the layout', async () => {
    let answer: (layout: ReadonlyMap<string, string>) => void = () => {}
    const stop = watchKeyboardLayout({ getLayoutMap: () => new Promise((r) => (answer = r)) })
    stop()
    answer(turkmen)
    await Promise.resolve()
    expect(layoutKey(turkmenX)).toBe('ü')
  })
})
