/**
 * @vitest-environment jsdom
 *
 * The left panel hidden and shown: what its button says, where the keyboard goes, what a screen
 * reader is told, and what the rest of the window does while the outline is hidden.
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startRenaming, useRenaming } from '@/hooks/useEditCommands'
import { useLeftTab } from '@/hooks/useLeftTab'
import { OUTLINE_HIDDEN_TEXT, OUTLINE_SHOWN_TEXT, useOutlineHidden } from '@/hooks/useOutlineHidden'
import { openPocketLibrary, usePocketLibrary } from '@/hooks/usePocketLibrary'
import { useProject } from '@/hooks/useProject'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { focusRow } from '@/lib/focus-row'
import { coveredByLeftPanel, focusLeftPanel } from '@/lib/outline-panel'
import { EDGE_GAP, FOLDED_CARD_HEIGHT, SIDE_PANEL_WIDTH } from '@/lib/window-layout'
import { COMMAND_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import LeftPanel from '../left-panel/LeftPanel'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
/** The panel's element, as the rest of the window gets it. */
const sidebar: { current: HTMLDivElement | null } = { current: null }
const refs = { containerRef: { current: null }, gestureRef: { current: null } }

function Panel(): React.JSX.Element {
  return (
    <LayoutEngineCtx.Provider value={{ engine: null, sidebarRef: sidebar, ...refs }}>
      <LeftPanel>
        <button type="button">Set size</button>
        <div role="treeitem" tabIndex={0} data-row="bin-1">
          Bin 1
        </div>
      </LeftPanel>
    </LayoutEngineCtx.Provider>
  )
}

beforeEach(async () => {
  localStorage.clear()
  useOutlineHidden.setState({ hidden: false, said: '' })
  useProject.setState({ project: createEmptyProject('Tool tray') })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root.render(<Panel />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  useProject.setState({ project: null })
  useOutlineHidden.setState({ hidden: false, said: '' })
  useLeftTab.setState({ tab: 'outline' })
  useRenaming.setState({ id: null })
  document.body.replaceChildren()
})

const aside = (): HTMLElement => host.querySelector('aside')!
const toggle = (): HTMLButtonElement => aside().querySelector('button[data-outline-toggle]')!
const body = (): HTMLElement => aside().querySelector('[data-outline-body]')!
const status = (): HTMLElement => aside().querySelector('[role="status"]')!
const row = (): HTMLElement => aside().querySelector('[data-row="bin-1"]')!
const press = (): Promise<void> => act(async () => toggle().click())
const byCommand = (hidden: boolean): Promise<void> =>
  act(async () => useOutlineHidden.getState().setHidden(hidden))
/** Long enough for what waits a frame, and one more, to have run. */
const twoFrames = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })

describe('the button in the title’s line', () => {
  it('hides the outline, and says so in its name', async () => {
    expect(aside().textContent).toContain('Tool tray')
    expect(toggle().getAttribute('aria-label')).toBe(COMMAND_NAMES.hideOutline)
    expect(toggle().getAttribute('aria-controls')).toBe(body().id)
    // The name changes, and the status region says it. A state beside those would say it again.
    expect(toggle().hasAttribute('aria-expanded')).toBe(false)
    expect(toggle().hasAttribute('title'), 'its name shows in a tooltip, not a title').toBe(false)
    expect(body().hidden).toBe(false)
    expect(aside().hasAttribute('data-folded')).toBe(false)

    const before = toggle()
    before.focus()
    await press()
    expect(useOutlineHidden.getState().hidden).toBe(true)
    expect(aside().hasAttribute('data-folded')).toBe(true)
    expect(body().hidden, 'what it lists is not drawn').toBe(true)
    expect(aside().textContent, 'the name stays').toContain('Tool tray')
    expect(toggle().getAttribute('aria-label')).toBe(COMMAND_NAMES.showOutline)
    expect(toggle().getAttribute('aria-controls')).toBe(body().id)
    expect(toggle(), 'the same button, so the keyboard stays on it').toBe(before)
    expect(document.activeElement).toBe(toggle())

    await press()
    expect(useOutlineHidden.getState().hidden).toBe(false)
    expect(body().hidden).toBe(false)
    expect(toggle().getAttribute('aria-label')).toBe(COMMAND_NAMES.hideOutline)
    expect(document.activeElement).toBe(toggle())
  })

  it('keeps what is listed mounted while it is hidden', async () => {
    const listed = row()
    await press()
    expect(row(), 'the same row, not drawn').toBe(listed)
    await press()
    expect(row()).toBe(listed)
  })

  it('says each press in the status region too, which was on the page before', async () => {
    const region = status()
    expect(region.textContent, 'nothing is said of how it opened').toBe('')
    await press()
    expect(status(), 'the same element').toBe(region)
    expect(region.textContent).toBe(OUTLINE_HIDDEN_TEXT)
    await press()
    expect(region.textContent).toBe(OUTLINE_SHOWN_TEXT)
  })

  it('is the height of the folded card while hidden, at the panel’s place, and no wider', async () => {
    const { top, left, bottom, width } = aside().style
    expect([top, left, bottom, width]).toEqual(
      [EDGE_GAP, EDGE_GAP, EDGE_GAP, SIDE_PANEL_WIDTH].map((px) => `${px}px`)
    )
    await press()
    const folded = aside().style
    expect([folded.top, folded.left, folded.bottom]).toEqual([`${EDGE_GAP}px`, `${EDGE_GAP}px`, ''])
    expect(folded.height).toBe(`${FOLDED_CARD_HEIGHT}px`)
    expect([folded.width, folded.maxWidth]).toEqual(['', `${SIDE_PANEL_WIDTH}px`])
  })
})

describe('hidden and shown by a command', () => {
  it('is said in a status region that was on the page before', async () => {
    const region = status()
    expect(region.className).toContain('sr-only')
    await byCommand(true)
    expect(status(), 'the same element').toBe(region)
    expect(region.textContent).toBe(OUTLINE_HIDDEN_TEXT)
    await byCommand(false)
    expect(region.textContent).toBe(OUTLINE_SHOWN_TEXT)
    // The button and a command are the one setting, and each says its change.
    await press()
    expect(region.textContent).toBe(OUTLINE_HIDDEN_TEXT)
    await byCommand(false)
    expect(region.textContent).toBe(OUTLINE_SHOWN_TEXT)
  })

  it('hands the keyboard to the button when it was on a row', async () => {
    row().focus()
    expect(document.activeElement).toBe(row())
    await byCommand(true)
    expect(document.activeElement).toBe(toggle())
  })

  it('leaves the keyboard where it is when that is outside the outline', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'))
    elsewhere.focus()
    await byCommand(true)
    expect(document.activeElement).toBe(elsewhere)
    await byCommand(false)
    expect(document.activeElement).toBe(elsewhere)
  })
})

describe('while the outline is hidden', () => {
  beforeEach(() => press())

  it('covers none of the canvas, for what measures the panel', () => {
    aside().getBoundingClientRect = () => new DOMRect(12, 12, 160, 42)
    expect(coveredByLeftPanel(sidebar.current, 0)).toBe(0)
  })

  it('a row that is asked to take the keyboard gives it to the button, and stays hidden', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'))
    elsewhere.focus()
    focusRow('bin-1')
    await twoFrames()
    expect(document.activeElement).toBe(toggle())
    expect(useOutlineHidden.getState().hidden).toBe(true)

    // Only if the keyboard is nowhere, when asked so.
    elsewhere.focus()
    focusRow('bin-1', { ifLost: true })
    await twoFrames()
    expect(document.activeElement).toBe(elsewhere)
    elsewhere.blur()
    focusRow('bin-1', { ifLost: true })
    await twoFrames()
    expect(document.activeElement).toBe(toggle())
  })

  it('what closes with the keyboard gives it to the button', () => {
    focusLeftPanel(sidebar.current)
    expect(document.activeElement).toBe(toggle())
  })

  it('Rename shows it, since the name is typed in the row', async () => {
    // From the Library tab too: the row is under the Outline tab.
    useLeftTab.setState({ tab: 'library' })
    await act(async () => startRenaming('bin-1'))
    expect(useOutlineHidden.getState()).toMatchObject({ hidden: false, said: OUTLINE_SHOWN_TEXT })
    expect(useLeftTab.getState().tab).toBe('outline')
    expect(body().hidden).toBe(false)
    expect(status().textContent).toBe(OUTLINE_SHOWN_TEXT)
    expect(useRenaming.getState().id).toBe('bin-1')
  })

  it('Add pocket from library shows it, since the library is in it', async () => {
    const before = usePocketLibrary.getState()
    try {
      await act(async () => openPocketLibrary())
      expect(useOutlineHidden.getState().hidden).toBe(false)
      expect(useLeftTab.getState().tab).toBe('library')
      expect(usePocketLibrary.getState()).toMatchObject({ focus: true })
      expect(status().textContent).toBe(OUTLINE_SHOWN_TEXT)
    } finally {
      usePocketLibrary.setState(before)
    }
  })
})

describe('while the outline shows', () => {
  it('a row takes the keyboard when asked, and what closes gives it to the first control listed', async () => {
    focusRow('bin-1')
    await twoFrames()
    expect(document.activeElement).toBe(row())
    focusLeftPanel(sidebar.current)
    expect(document.activeElement?.textContent).toBe('Set size')
  })

  it('a command that needs it in view changes and says nothing', async () => {
    const said = vi.fn()
    const stop = useOutlineHidden.subscribe(said)
    await act(async () => openPocketLibrary())
    stop()
    usePocketLibrary.setState({ focus: false })
    expect(said).not.toHaveBeenCalled()
    expect(status().textContent).toBe('')
    expect(useLeftTab.getState().tab, 'and the Library tab is the one chosen').toBe('library')
  })

  it('a row asked to take the keyboard while the Library tab is chosen gives it to that tab', async () => {
    // The tabs as `LeftPanelTabs` marks them up: the chosen one says so.
    const tab = document.body.appendChild(document.createElement('button'))
    tab.setAttribute('data-left-tab', 'library')
    tab.setAttribute('aria-selected', 'true')
    useLeftTab.setState({ tab: 'library' })
    focusRow('bin-1')
    await twoFrames()
    expect(document.activeElement).toBe(tab)
    expect(useLeftTab.getState().tab, 'the tab stays chosen').toBe('library')

    useLeftTab.setState({ tab: 'outline' })
    focusRow('bin-1')
    await twoFrames()
    expect(document.activeElement).toBe(row())
  })
})
