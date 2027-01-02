// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { chosenLeftTab, coveredByLeftPanel, focusLeftPanel, outlineToggle } from '../outline-panel'

afterEach(() => document.body.replaceChildren())

/** The left panel as `LeftPanel.tsx` marks it up, with its right edge at `right` in the window. */
function panel({ folded = false, right = 268, body = true } = {}): HTMLElement {
  const aside = document.body.appendChild(document.createElement('aside'))
  if (folded) aside.setAttribute('data-folded', '')
  aside.innerHTML = `
    <div><p>Tool tray</p><button data-outline-toggle="">toggle</button></div>
    ${
      body
        ? `<div data-outline-body="" ${folded ? 'hidden' : ''}>
             <button disabled>off</button>
             <span tabindex="-1">no stop</span>
             <button id="first">Set size</button>
             <input id="second" />
           </div>`
        : ''
    }`
  aside.getBoundingClientRect = () => new DOMRect(12, 12, right - 12, 500)
  return aside
}

describe('how much of the canvas the left panel covers', () => {
  it('is up to its right edge, from the canvas’s left edge', () => {
    expect(coveredByLeftPanel(panel(), 0)).toBe(268)
    expect(coveredByLeftPanel(panel(), 20)).toBe(248)
  })

  it('is nothing while the outline is hidden, whatever the card it folds to measures', () => {
    expect(coveredByLeftPanel(panel({ folded: true, right: 170 }), 0)).toBe(0)
  })

  it('is nothing with no panel, and never less than nothing', () => {
    expect(coveredByLeftPanel(null, 0)).toBe(0)
    expect(coveredByLeftPanel(panel(), 400)).toBe(0)
  })
})

describe('putting the keyboard in the left panel', () => {
  it('goes to the first control Tab reaches in what the panel lists, not to the button', () => {
    const aside = panel()
    focusLeftPanel(aside)
    expect(document.activeElement).toBe(aside.querySelector('#first'))
  })

  it('goes to the button that shows the outline while it is hidden', () => {
    const aside = panel({ folded: true })
    focusLeftPanel(aside)
    expect(document.activeElement).toBe(outlineToggle())
    expect(outlineToggle()).toBe(aside.querySelector('[data-outline-toggle]'))
  })

  it('goes to the button when nothing is listed', () => {
    const aside = panel({ body: false })
    focusLeftPanel(aside)
    expect(document.activeElement).toBe(outlineToggle())
  })

  it('does nothing with no panel', () => {
    expect(() => focusLeftPanel(null)).not.toThrow()
    expect(outlineToggle()).toBeNull()
  })
})

/**
 * The left panel as `LeftPanelTabs.tsx` marks it up in Design: the two tabs, and a part for each
 * under them, both on the page, with the chosen one marked as what the panel lists.
 */
function tabbedPanel(chosen: 'outline' | 'library'): HTMLElement {
  const aside = document.body.appendChild(document.createElement('aside'))
  const part = (id: string, control: string): string =>
    `<div role="tabpanel" tabindex="-1" ${id === chosen ? 'data-panel-listed=""' : ''}>${control}</div>`
  aside.innerHTML = `
    <div><p>Tool tray</p><button data-outline-toggle="">toggle</button></div>
    <div data-outline-body="">
      <div role="tablist">
        ${['outline', 'library']
          .map(
            (id) =>
              `<button role="tab" data-left-tab="${id}" aria-selected="${id === chosen}"
                 tabindex="${id === chosen ? 0 : -1}">${id}</button>`
          )
          .join('')}
      </div>
      ${part('outline', '<button id="set-size">Set size</button>')}
      ${part('library', '<div role="option" id="picked" tabindex="0">AA</div>')}
    </div>`
  return aside
}

describe('putting the keyboard in a left panel with tabs', () => {
  it('goes to the first control under the tabs, in the chosen tab’s part', () => {
    const outline = tabbedPanel('outline')
    focusLeftPanel(outline)
    expect(document.activeElement).toBe(outline.querySelector('#set-size'))
    outline.remove()

    const library = tabbedPanel('library')
    focusLeftPanel(library)
    expect(document.activeElement).toBe(library.querySelector('#picked'))
  })

  it('finds the chosen tab, and none where the panel has no tabs', () => {
    expect(chosenLeftTab()).toBeNull()
    const aside = tabbedPanel('library')
    expect(chosenLeftTab()).toBe(aside.querySelector('[data-left-tab="library"]'))
  })
})
