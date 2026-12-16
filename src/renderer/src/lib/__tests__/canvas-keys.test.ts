/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { layoutKey, reachesCanvas } from '../canvas-keys'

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
  })

  it('leaves keys that are not letters alone', () => {
    expect(layoutKey({ key: 'ArrowLeft', code: 'ArrowLeft' })).toBe('ArrowLeft')
    expect(layoutKey({ key: '1', code: 'Digit1' })).toBe('1')
  })
})
