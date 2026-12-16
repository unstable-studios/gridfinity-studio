/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { reachesCanvas } from '../canvas-keys'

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
