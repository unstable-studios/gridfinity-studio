/**
 * @vitest-environment jsdom
 *
 * The outline of the project in the left panel, on a real engine: its sections and their order,
 * Add at Bins and at Baseplates, each bin's pockets under it, rows that open and close, the two
 * sides of the project in the one panel, and the selected row brought into view. Opening and
 * closing are the tree view pattern's: https://www.w3.org/WAI/ARIA/apg/patterns/treeview/
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}
// jsdom has no layout, and so no scrolling: a selected row is scrolled into view.
Element.prototype.scrollIntoView = (): void => {}

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { useEngineUndoRedo } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { ActiveTool, AppModeContext } from '@/hooks/useAppMode'
import { useAddRows } from '@/hooks/useAddRows'
import { useEditCommands, useEditShortcuts, useRenaming } from '@/hooks/useEditCommands'
import type { EditCommands } from '@/hooks/useEditCommands'
import { useLeftTab } from '@/hooks/useLeftTab'
import { openPocketLibrary } from '@/hooks/usePocketLibrary'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { useProject } from '@/hooks/useProject'
import { focusRow } from '@/lib/focus-row'
import { HOLDS_SELECTION_TEXT } from '@/lib/list-row'
import { BASEPLATE_OVERLAP_TEXT } from '@/lib/baseplates'
import { DRAWER_ID, NO_PADDING } from '../../../../shared/baseplates'
import { COMMAND_NAMES, LEFT_TABS, LEFT_TAB_NAMES, TOOLS } from '../../../../shared/names'
import type { LeftTabId } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
/** The tool that is active when the window's parts are next drawn (`show`). */
let tool: ActiveTool = 'select'
/** The tools picked by what is under test. */
const picked = vi.fn<(tool: ActiveTool) => void>()
const appMode = (): AppModeContext => ({
  mode: 'layout',
  setMode: () => undefined,
  activeTool: tool,
  setActiveTool: picked
})

let engine: LayoutEngine
let panel: HTMLElement
let root: Root
let history: ReturnType<typeof useEngineUndoRedo>
/** The commands of the Edit and right-click menus, as the window has them. */
let edit: EditCommands
/** A control outside the panel, for the keyboard to be on. */
let elsewhere: HTMLButtonElement

function addBin(id: string, x: number): void {
  engine.createGroup({
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style,
    metadata: {
      type: 'bin',
      name: `Bin ${id}`,
      widthUnits: 2,
      depthUnits: 2,
      heightUnits: 3,
      hasLip: true,
      hollow: false
    }
  })
}
/** A square pocket named by its id, in the bin `binId`, or with none in no bin. */
function addPocket(id: string, x: number, binId: string | null): void {
  engine.addShape({ ...style, id, type: 'rect', x, y: 42, width: 10, height: 10, groupId: null, metadata: { name: id } }) // prettier-ignore
  if (binId !== null) engine.addToGroup(id, binId)
}

/** What the window mounts once beside the panel: the reset for a project put in place, and undo. */
function Commands(): null {
  useEditShortcuts()
  const undoRedo = useEngineUndoRedo(engine)
  const commands = useEditCommands()
  useEffect(() => {
    history = undoRedo
    edit = commands
  })
  return null
}

/** Draw the window's parts: the panel, unless it is left out as while Preview has its own. */
const show = async (withPanel = true): Promise<void> => {
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={appMode()}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <Commands />
          {withPanel && <Sidebar />}
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
}

beforeEach(() => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  panel = document.body.appendChild(document.createElement('div'))
  elsewhere = document.body.appendChild(document.createElement('button'))
  useProject.setState({ project: createEmptyProject('Outline') })
  root = createRoot(panel)
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useRenaming.setState({ id: null })
  useOutlineOpen.getState().reset()
  useOutlineHidden.setState({ hidden: false, said: '' })
  useLeftTab.setState({ tab: 'outline' })
  localStorage.clear()
  // The Add rows as they are when the app starts, with nothing in storage.
  useAddRows.setState(useAddRows.getInitialState(), true)
  vi.restoreAllMocks()
  tool = 'select'
  picked.mockClear()
})

/** Bin one with a, a group of b and c, and d; bin two with e; and f in no bin. */
const showTray = async (): Promise<void> => {
  addBin('one', 0)
  addBin('two', 126)
  addPocket('a', 15, 'one')
  addPocket('b', 35, 'one')
  addPocket('c', 55, 'one')
  addPocket('d', 75, 'one')
  addPocket('e', 150, 'two')
  addPocket('f', 300, null)
  engine.groupItems(['b', 'c'])
  engine.select([])
  await show()
}

const trees = (): HTMLElement[] => [...panel.querySelectorAll<HTMLElement>('[role="tree"]')]
const titleOf = (of: HTMLElement): string =>
  document.getElementById(of.getAttribute('aria-labelledby')!)!.textContent
/** A list by its title, without the count: "Bins" or "Not in a bin". */
const tree = (title: string): HTMLElement => trees().find((one) => titleOf(one).startsWith(title))!
/** The sections of the panel, by the title each is named by. */
const sections = (): string[] =>
  [...panel.querySelectorAll<HTMLElement>('[role="group"][aria-labelledby]')].map(titleOf)
const rowsOf = (of: HTMLElement): HTMLElement[] => [
  ...of.querySelectorAll<HTMLElement>('[role="treeitem"]')
]
const nameOf = (row: Element | null): string | null | undefined =>
  row?.querySelector('[data-row-name]')?.textContent
const row = (name: string): HTMLElement =>
  rowsOf(panel).find((one) => nameOf(one) === name) as HTMLElement
/** The rows that show, each after one "> " for every row it is under. */
const shown = (of: HTMLElement = panel): string[] =>
  rowsOf(of).map(
    (one) => `${'> '.repeat(Number(one.getAttribute('aria-level')) - 1)}${nameOf(one)}`
  )
const toggleOf = (name: string): HTMLElement =>
  row(name).querySelector<HTMLElement>('[data-row-toggle]')!
const expanded = (name: string): string | null => row(name).getAttribute('aria-expanded')
const focused = (): string | null | undefined => nameOf(document.activeElement)
const focus = async (target: HTMLElement): Promise<void> => act(async () => target.focus())
const click = async (target: HTMLElement, init: MouseEventInit = {}): Promise<void> =>
  act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  })
const selected = (): string[] => engine.getSelectedIds().sort()
const select = async (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
/** Press a key with the keyboard where it is. False when the key was taken (`preventDefault`). */
const press = async (key: string, init: KeyboardEventInit = {}): Promise<boolean> => {
  let passedOn = true
  await act(async () => {
    passedOn = document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
  })
  return passedOn
}
const nextFrame = async (): Promise<void> =>
  act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve())))
/** Add at a section's title, by the title without its count. It reads "Add". */
const addLink = (title: string): HTMLButtonElement =>
  section(title).querySelector<HTMLButtonElement>('button[aria-expanded]')!
/** A section of the panel, whole, by its title without the count: "Space" or "Baseplates". */
const section = (title: string): HTMLElement =>
  [...panel.querySelectorAll<HTMLElement>('[role="group"][aria-labelledby]')].find((one) =>
    titleOf(one).startsWith(title)
  )!
/** The buttons of the panel that read as `name`: "Add bin" is the one in the row Add opens. */
const buttonsNamed = (name: string, within: HTMLElement = panel): HTMLElement[] =>
  [...within.querySelectorAll<HTMLElement>('button')].filter((one) => one.textContent === name)
/** The W and D fields of the row a section's Add shows, while it shows it. */
const sizeFields = (title: string): HTMLElement[] => [
  ...section(title).querySelectorAll<HTMLElement>('[data-numeric-field], [data-numeric-edit]')
]
/** Type a number in the Width or Depth field of a section's Add row, and leave the field open. */
const typeSize = async (title: string, name: 'Width' | 'Depth', text: string): Promise<void> => {
  await click(section(title).querySelector<HTMLElement>(`button[aria-label^="${name}, "]`)!)
  const input = section(title).querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const marked = (name: string): boolean => row(name).textContent.includes(HOLDS_SELECTION_TEXT)
/** Whether a row is shown as selected. */
const isSelected = (name: string): boolean => row(name).getAttribute('aria-selected') === 'true'
/** The field a row's name is being typed in, by the id of its item. */
const nameField = (id: string): HTMLInputElement | null =>
  panel.querySelector<HTMLInputElement>(`[data-row="${id}"] input`)

describe('the sections of the left panel in Design', () => {
  it('are Space, Baseplates, Bins and Not in a bin, in that order, under the two tabs', async () => {
    await showTray()
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (2)', 'Not in a bin (1)'])
    const text = panel.textContent
    const at = ['Space', 'Baseplates (0)', 'Bins (2)', 'Not in a bin (1)'].map((title) =>
      text.indexOf(title)
    )
    expect(at.every((place) => place !== -1)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // The pocket library is the Library tab now, and no section of the outline.
    expect(text).not.toContain('Pocket library')
    const tabs = [...panel.querySelectorAll<HTMLElement>('[role="tab"]')]
    expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual(
      LEFT_TABS.map(({ name, id }) => [name, String(id === 'outline')])
    )
    expect(text.indexOf('Space')).toBeGreaterThan(text.indexOf(LEFT_TAB_NAMES.library))
    // The sections that were: a list of every shape, and a section to add a bin from.
    expect(text).not.toContain('Shapes')
    expect(panel.querySelector('button[aria-expanded]')?.textContent).toBe('Add')
    expect([...panel.querySelectorAll('button')].map((one) => one.textContent)).not.toContain('Add bin') // prettier-ignore
  })

  it('list each bin’s pockets under it, and what is in no bin apart', async () => {
    await showTray()
    expect(shown(tree('Bins'))).toEqual(['Bin one', '> a', '> Group 1', '> > b', '> > c', '> d', 'Bin two', '> e']) // prettier-ignore
    expect(shown(tree('Not in a bin'))).toEqual(['f'])
    // Every row is a row of its tree, side by side whatever its depth.
    for (const one of trees()) {
      expect([...one.children].every((child) => child.getAttribute('role') === 'treeitem')).toBe(
        true
      )
    }
    // Each step in is 14 px, after 8 px.
    expect(['Bin one', 'a', 'b', 'f'].map((name) => row(name).style.paddingLeft)).toEqual(['0.5rem', '1.375rem', '2.25rem', '0.5rem']) // prettier-ignore
  })

  it('have no Not in a bin while every pocket is in a bin', async () => {
    addBin('one', 0)
    addPocket('a', 15, 'one')
    await show()
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (1)'])
    expect(panel.textContent).not.toContain('Not in a bin')
    // A pocket taken out of its bin is listed there, and the bin has nothing under it.
    await act(async () => engine.removeFromGroup('a'))
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (1)', 'Not in a bin (1)'])
    expect(shown()).toEqual(['Bin one', 'a'])
    expect(row('Bin one').hasAttribute('aria-expanded')).toBe(false)
  })

  it('list a group with a pocket outside its bin once, under Not in a bin, and count only that pocket', async () => {
    addBin('one', 0)
    addPocket('a', 15, 'one')
    addPocket('b', 35, 'one')
    addPocket('out', 300, null)
    engine.groupItems(['b', 'out'])
    engine.select([])
    await show()
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (1)', 'Not in a bin (1)'])
    expect(shown(tree('Bins'))).toEqual(['Bin one', '> a'])
    expect(shown(tree('Not in a bin'))).toEqual(['Group 1', '> b', '> out'])
    expect(row('out').textContent).toContain('Not in its group’s bin, so it isn’t cut.')
  })

  // What a test leaves of Add (`hooks/useAddRows.ts`) is kept for as long as the app runs, so
  // it is put back after each test.
  it('keep the Bins title with no bins, and show and hide the row to add one from with Add', async () => {
    await show()
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (0)'])
    expect(trees()).toEqual([])
    // It reads "Add", and its title says what it adds to: the button in the row is the one named
    // "Add bin". With no bins the row is open already.
    const add = addLink('Bins')
    expect(add.textContent).toBe('Add')
    expect(add.hasAttribute('aria-label')).toBe(false)
    expect(document.getElementById(add.getAttribute('aria-describedby')!)!.textContent).toBe('Bins (0)') // prettier-ignore
    expect(add.getAttribute('aria-expanded')).toBe('true')
    expect(buttonsNamed('Add bin')).toHaveLength(1)
    expect(add.getAttribute('aria-controls')).toBe(buttonsNamed('Add bin')[0].closest('[id]')!.id)
    // The row is a width, a depth and the button, in that order, starting at 2 × 2.
    expect(document.getElementById(add.getAttribute('aria-controls')!)!.textContent).toBe('W2uD2uAdd bin') // prettier-ignore
    expect(sizeFields('Bins').map((one) => one.getAttribute('aria-label'))).toEqual(['Width, 2u', 'Depth, 2u']) // prettier-ignore
    // Add is in the title's line, inside the section it adds to.
    expect(add.parentElement!.textContent).toBe('Bins (0)Add')
    expect(add.closest('[role="group"]')!.getAttribute('aria-labelledby')).toBe(add.previousElementSibling!.id) // prettier-ignore

    // A bin drawn on the canvas: the row gets out of the way.
    await act(async () => addBin('one', 0))
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (1)'])
    expect(add.getAttribute('aria-expanded')).toBe('false')
    expect(add.hasAttribute('aria-controls')).toBe(false)
    expect(buttonsNamed('Add bin')).toHaveLength(0)

    // Add shows it and hides it.
    await click(add)
    expect(add.getAttribute('aria-expanded')).toBe('true')
    expect(buttonsNamed('Add bin')).toHaveLength(1)
    await click(add)
    expect(add.getAttribute('aria-expanded')).toBe('false')
    expect(buttonsNamed('Add bin')).toHaveLength(0)
    expect(selected(), 'Add selects nothing').toEqual([])

    // Add bin adds a bin, and the row stays for the next one, between the title and the rows.
    await click(add)
    await click(buttonsNamed('Add bin')[0])
    expect(engine.getAllGroups()).toHaveLength(2)
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (2)'])
    expect(add.getAttribute('aria-expanded')).toBe('true')
    const size = buttonsNamed('Add bin')[0]
    const follows = (a: Node, b: Node): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(follows(add, size)).toBe(true)
    expect(follows(size, tree('Bins'))).toBe(true)
  })
})

describe('rows that open and close', () => {
  beforeEach(showTray)

  it('say they are open only when rows are under them, and show a triangle only then', () => {
    const says = Object.fromEntries(
      rowsOf(panel).map((one) => [nameOf(one), one.getAttribute('aria-expanded')])
    )
    expect(says).toEqual({
      'Bin one': 'true',
      a: null,
      'Group 1': 'true',
      b: null,
      c: null,
      d: null,
      'Bin two': 'true',
      e: null,
      f: null
    })
    for (const one of rowsOf(panel)) {
      const cell = one.querySelector<HTMLElement>('[data-row-toggle]')!
      // The cell is there on every row, so that names line up, and is no control of its own.
      expect(cell, nameOf(one)!).toBe(one.firstElementChild)
      expect(cell.getAttribute('aria-hidden')).toBe('true')
      expect(cell.hasAttribute('tabindex')).toBe(false)
      expect(cell.querySelector('svg') !== null, nameOf(one)!).toBe(
        one.hasAttribute('aria-expanded')
      )
    }
    expect(panel.querySelector('[role="treeitem"] button')).toBeNull()
  })

  it('close and open by the triangle, which selects nothing', async () => {
    await select('f')
    await click(toggleOf('Bin one'))
    expect(expanded('Bin one')).toBe('false')
    expect(shown(tree('Bins'))).toEqual(['Bin one', 'Bin two', '> e'])
    expect(selected(), 'the selection is as it was').toEqual(['f'])
    // The rows under it are not on the page at all.
    expect(panel.querySelector('[data-row="a"]')).toBeNull()
    await click(toggleOf('Bin one'))
    expect(expanded('Bin one')).toBe('true')
    expect(shown(tree('Bins'))).toEqual(['Bin one', '> a', '> Group 1', '> > b', '> > c', '> d', 'Bin two', '> e']) // prettier-ignore
    expect(selected()).toEqual(['f'])
    // Shift or Cmd on the triangle is still only the triangle's.
    await click(toggleOf('Bin one'), { shiftKey: true })
    await click(toggleOf('Bin two'), { ctrlKey: true })
    expect(shown(tree('Bins'))).toEqual(['Bin one', 'Bin two'])
    expect(selected()).toEqual(['f'])
  })

  it('open and close the same way at every depth, and in Not in a bin', async () => {
    await click(toggleOf('Group 1'))
    expect(expanded('Group 1')).toBe('false')
    expect(shown(tree('Bins'))).toEqual(['Bin one', '> a', '> Group 1', '> d', 'Bin two', '> e'])
    // A row closed under a closed row is still closed when that one opens.
    await click(toggleOf('Bin one'))
    await click(toggleOf('Bin one'))
    expect(expanded('Group 1')).toBe('false')
    await click(toggleOf('Group 1'))
    expect(shown(tree('Bins'))).toEqual(['Bin one', '> a', '> Group 1', '> > b', '> > c', '> d', 'Bin two', '> e']) // prettier-ignore

    await act(async () => {
      addPocket('g', 320, null)
      engine.groupItems(['f', 'g'])
    })
    expect(shown(tree('Not in a bin'))).toEqual(['Group 2', '> f', '> g'])
    await click(toggleOf('Group 2'))
    expect(shown(tree('Not in a bin'))).toEqual(['Group 2'])
    expect(expanded('Group 2')).toBe('false')
    // The count is of the pockets in no bin, shown or not.
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (2)', 'Not in a bin (2)'])
  })

  it('are not opened or closed by a click on the rest of the row, or by Enter, which select', async () => {
    await click(row('Bin one'))
    expect(selected()).toEqual(['one'])
    expect(expanded('Bin one')).toBe('true')
    await click(toggleOf('Bin one'))
    await click(row('Bin two'))
    await click(row('Bin one'))
    expect(selected()).toEqual(['one'])
    expect(expanded('Bin one'), 'a click on a closed row leaves it closed').toBe('false')
    await focus(row('Bin one'))
    await press('Enter')
    await press(' ')
    expect(expanded('Bin one')).toBe('false')
    // A double-click on the triangle is two clicks on it, and starts no name.
    await act(async () => {
      toggleOf('Bin one').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(useRenaming.getState().id).toBeNull()
  })

  it('open with Right and close with Left, with the keyboard staying on the row', async () => {
    await focus(row('Bin one'))
    expect(await press('ArrowLeft'), 'the key is taken').toBe(false)
    expect(expanded('Bin one')).toBe('false')
    expect(focused()).toBe('Bin one')
    // Left on a closed row under nothing goes nowhere, and closes nothing more.
    await press('ArrowLeft')
    expect(focused()).toBe('Bin one')
    expect(expanded('Bin one')).toBe('false')
    // Right opens it, and only then goes to the first row under it.
    expect(await press('ArrowRight')).toBe(false)
    expect(expanded('Bin one')).toBe('true')
    expect(focused()).toBe('Bin one')
    await press('ArrowRight')
    expect(focused()).toBe('a')
    expect(selected(), 'opening, closing and moving select nothing').toEqual([])
  })

  it('go with Left from a closed row, or one with nothing under it, to the row it is under', async () => {
    await focus(row('b'))
    await press('ArrowLeft')
    expect(focused()).toBe('Group 1')
    // The group is open: Left closes it first, and then goes to the bin.
    await press('ArrowLeft')
    expect(focused()).toBe('Group 1')
    expect(expanded('Group 1')).toBe('false')
    await press('ArrowLeft')
    expect(focused()).toBe('Bin one')
    expect(expanded('Bin one')).toBe('true')
    // Right on a closed row opens it and goes nowhere.
    await press('ArrowRight')
    await press('ArrowRight')
    await press('ArrowDown')
    expect(focused()).toBe('Group 1')
    await press('ArrowRight')
    expect(expanded('Group 1')).toBe('true')
    expect(focused()).toBe('Group 1')
  })

  it('open or close once for a key held down', async () => {
    await focus(row('Bin one'))
    await press('ArrowLeft')
    await press('ArrowLeft', { repeat: true })
    await press('ArrowRight', { repeat: true })
    expect(expanded('Bin one')).toBe('false')
  })

  it('are passed over by Up, Down, Home and End while they do not show', async () => {
    await click(toggleOf('Bin one'))
    await focus(row('Bin one'))
    await press('ArrowDown')
    expect(focused()).toBe('Bin two')
    await press('ArrowUp')
    expect(focused()).toBe('Bin one')
    await press('End')
    expect(focused()).toBe('e')
    await press('Home')
    expect(focused()).toBe('Bin one')
    expect(expanded('Bin one'), 'moving opens nothing').toBe('false')
    // Each row still says its place among the rows beside it.
    expect(row('Bin two').getAttribute('aria-posinset')).toBe('2')
    expect(row('Bin two').getAttribute('aria-setsize')).toBe('2')
  })

  it('leave Delete and the other keys to the window from a closed row too', async () => {
    await click(toggleOf('Bin one'))
    await focus(row('Bin one'))
    for (const key of ['Delete', 'Backspace', 'Escape']) expect(await press(key), key).toBe(true)
    expect(await press('ArrowLeft', { metaKey: true, shiftKey: true })).toBe(true)
    expect(expanded('Bin one')).toBe('false')
  })

  it('are the one Tab stop of their list when the row that was is hidden', async () => {
    await select('c')
    expect(
      rowsOf(tree('Bins'))
        .filter((one) => one.tabIndex === 0)
        .map(nameOf)
    ).toEqual(['c'])
    await click(toggleOf('Bin one'))
    expect(rowsOf(tree('Bins')).filter((one) => one.tabIndex === 0).map(nameOf)).toEqual(['Bin one']) // prettier-ignore
  })
})

describe('what is closed, as the person left it', () => {
  beforeEach(showTray)

  it('stays closed while a pocket under it is selected, and is marked as holding the selection', async () => {
    await click(toggleOf('Bin one'))
    expect(marked('Bin one')).toBe(false)
    // As a click on the pocket on the canvas selects it.
    await select('a')
    expect(expanded('Bin one')).toBe('false')
    expect(panel.querySelector('[data-row="a"]')).toBeNull()
    expect(marked('Bin one')).toBe(true)
    expect(row('Bin one').getAttribute('aria-selected'), 'it is not selected itself').toBe('false')
    expect(row('Bin one').textContent).toBe('Bin one 2×2 (3u), selection inside')
    // A lighter mark than a selected row's: the same blue, at low strength.
    expect([...row('Bin one').classList]).toEqual(expect.arrayContaining(['bg-blue-600/15', 'dark:bg-blue-600/30'])) // prettier-ignore
    expect([...row('Bin one').classList]).not.toContain('bg-blue-600')
    expect(marked('Bin two')).toBe(false)

    // Selected itself, it is a selected row and says nothing more.
    await select('one')
    expect(marked('Bin one')).toBe(false)
    expect([...row('Bin one').classList]).toContain('bg-blue-600')
    // Something that shows is selected, or nothing is.
    await select('e')
    expect(marked('Bin one')).toBe(false)
    await select('d')
    expect(marked('Bin one')).toBe(true)
    await select()
    expect(marked('Bin one')).toBe(false)
    expect(expanded('Bin one')).toBe('false')
  })

  it('marks the closed row that shows, at any depth', async () => {
    await click(toggleOf('Group 1'))
    await select('b')
    expect(marked('Group 1')).toBe(true)
    expect(marked('Bin one'), 'the bin is open, and what is selected is under the group').toBe(
      false
    )
    // All of the group selected: its row is a selected row.
    await select('b', 'c')
    expect(row('Group 1').getAttribute('aria-selected')).toBe('true')
    expect(marked('Group 1')).toBe(false)
    await click(toggleOf('Bin one'))
    expect(marked('Bin one')).toBe(true)
  })

  it('stays closed through undo and redo', async () => {
    await click(toggleOf('Bin one'))
    await act(async () => engine.updateShape('a', { x: 20 }))
    await act(async () => history.undo())
    expect(expanded('Bin one')).toBe('false')
    await act(async () => history.redo())
    expect(expanded('Bin one')).toBe('false')
    // A closed bin that is deleted and brought back by undo comes back closed.
    await act(async () => engine.removeGroup('one'))
    expect(row('Bin one')).toBeUndefined()
    await act(async () => history.undo())
    expect(expanded('Bin one')).toBe('false')
    expect(shown(tree('Bins')).slice(0, 2)).toEqual(['Bin one', 'Bin two'])
    expect(expanded('Bin two')).toBe('true')
  })

  it('stays closed when the panel is drawn anew, as on the way back from Preview', async () => {
    await click(toggleOf('Bin one'))
    await show(false)
    expect(trees()).toEqual([])
    await show()
    expect(expanded('Bin one')).toBe('false')
    expect(expanded('Bin two')).toBe('true')
  })

  it('is kept through Save and Save as, and forgotten for every project put in place', async () => {
    await click(toggleOf('Bin one'))
    await click(toggleOf('Bin two'))
    expect(shown(tree('Bins'))).toEqual(['Bin one', 'Bin two'])
    // The same project, changed, saved, or saved under another name: nothing opens.
    await act(async () => {
      const { project } = useProject.getState()
      useProject.setState({ project: { ...project!, settings: { ...project!.settings, name: 'Renamed' } } }) // prettier-ignore
    })
    await act(async () => useProject.setState({ filePath: '/a/copy.gfstudio', isModified: false }))
    expect(shown(tree('Bins'))).toEqual(['Bin one', 'Bin two'])
    // A project put in place, as New, Open and an example do. The same file opened again too:
    // nothing of the project differs, and the rows are open.
    await act(async () => useProject.setState({ loadId: useProject.getState().loadId + 1 }))
    expect(expanded('Bin one')).toBe('true')
    expect(expanded('Bin two')).toBe('true')
  })

  it('is kept while nothing is under it: the next pocket put in it is under a closed row', async () => {
    await click(toggleOf('Bin two'))
    expect(expanded('Bin two')).toBe('false')
    await act(async () => engine.removeShape('e'))
    // With nothing under it the row says nothing of being open, and is closed as it was left.
    expect(expanded('Bin two')).toBeNull()
    expect(useOutlineOpen.getState().closed.has('two')).toBe(true)
    await act(async () => addPocket('g', 160, 'two'))
    expect(expanded('Bin two')).toBe('false')
    expect(panel.querySelector('[data-row="g"]')).toBeNull()
    await select('g')
    expect(marked('Bin two')).toBe(true)
    // And undone to the pocket it had, as any closed bin.
    await act(async () => engine.removeShape('g'))
    await act(async () => addPocket('e', 150, 'two'))
    expect(expanded('Bin two')).toBe('false')
  })

  it('opens for Rename of something under it, at any depth, and the name is typed in its row', async () => {
    await click(toggleOf('Group 1'))
    await click(toggleOf('Bin one'))
    // As a click on the pocket on the canvas, and Rename in its right-click menu there.
    await select('c')
    expect(nameField('c')).toBeNull()
    await act(async () => edit.rename())
    expect(expanded('Bin one')).toBe('true')
    expect(expanded('Group 1')).toBe('true')
    expect(nameField('c')).not.toBeNull()
    expect(nameField('c')!.value).toBe('c')
    await nextFrame()
    expect(useRenaming.getState().id, 'still being typed a frame later').toBe('c')
    expect(document.activeElement).toBe(nameField('c'))
    // The other bin was not opened for it.
    await press('Escape')
    await click(toggleOf('Bin two'))
    await select('d')
    await act(async () => edit.rename())
    expect(nameField('d')).not.toBeNull()
    expect(expanded('Bin two')).toBe('false')
  })

  it('never leaves a rename waiting for a row that is not drawn', async () => {
    // The panel is listing something else, as while baseplates are worked on.
    await show(false)
    await select('c')
    await act(async () => edit.rename())
    await nextFrame()
    expect(useRenaming.getState().id).toBeNull()
    // So no field shows up when the rows next do.
    await show()
    expect(panel.querySelector('[role="treeitem"] input')).toBeNull()
    // With the rows drawn, the same command starts one.
    await act(async () => edit.rename())
    await nextFrame()
    expect(nameField('c')).not.toBeNull()
  })

  it('opens for a command that puts the keyboard on a row under it', async () => {
    await click(toggleOf('Group 1'))
    await click(toggleOf('Bin one'))
    await act(async () => focusRow('c'))
    await nextFrame()
    await nextFrame()
    expect(expanded('Bin one')).toBe('true')
    expect(expanded('Group 1')).toBe('true')
    expect(focused()).toBe('c')
    // Only the rows it is under: the other bin is as it was.
    await click(toggleOf('Bin two'))
    await click(toggleOf('Bin one'))
    await act(async () => focusRow('d'))
    await nextFrame()
    await nextFrame()
    expect(focused()).toBe('d')
    expect(expanded('Bin two')).toBe('false')
  })

  it('does not open for a command that leaves the keyboard where it is', async () => {
    await click(toggleOf('Bin one'))
    await focus(elsewhere)
    await act(async () => focusRow('a', { ifLost: true }))
    await nextFrame()
    await nextFrame()
    expect(expanded('Bin one')).toBe('false')
    expect(document.activeElement).toBe(elsewhere)
    // Nor for a row that is in no list.
    await act(async () => (document.activeElement as HTMLElement).blur())
    await act(async () => focusRow('gone'))
    await nextFrame()
    await nextFrame()
    expect(expanded('Bin one')).toBe('false')
    expect(document.activeElement).toBe(document.body)
  })
})

describe('selecting by the rows as they are shown', () => {
  beforeEach(showTray)

  it('reaches with Shift along the rows of a bin', async () => {
    await click(row('a'))
    await click(row('d'), { shiftKey: true })
    // The group's row between them stands for its pockets.
    expect(selected()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('reaches with Shift over a closed row without the rows under it', async () => {
    await click(toggleOf('Group 1'))
    await click(row('a'))
    await click(row('d'), { shiftKey: true })
    // The closed group's row is in the range, and it stands for its pockets whole.
    expect(selected()).toEqual(['a', 'b', 'c', 'd'])
    expect(row('Group 1').getAttribute('aria-selected')).toBe('true')

    // A closed bin's row is in the range, and its pockets come with the bin: none is listed.
    await click(toggleOf('Bin two'))
    await click(row('d'))
    await click(row('f'), { shiftKey: true })
    expect(selected()).toEqual(['d', 'f', 'two'])
  })

  it('reaches with Shift from Bins on into Not in a bin, as one list', async () => {
    await click(row('e'))
    await click(row('f'), { shiftKey: true })
    expect(selected()).toEqual(['e', 'f'])
    // And back up from Not in a bin, to the same row it started from.
    await click(row('f'))
    await click(row('e'), { shiftKey: true })
    expect(selected()).toEqual(['e', 'f'])
  })

  it('reaches with Shift between two pockets in two bins, and leaves the second one’s bin out', async () => {
    await click(row('d'))
    await click(row('e'), { shiftKey: true })
    // With Bin two taken, e would go with its bin and its row would not be marked.
    expect(selected()).toEqual(['d', 'e'])
    expect(['d', 'e', 'Bin two'].map(isSelected)).toEqual([true, true, false])
    // The other way around, and from a row under two others.
    await click(row('e'))
    await click(row('c'), { shiftKey: true })
    expect(selected()).toEqual(['c', 'd', 'e'])
    expect(['c', 'd', 'e', 'Group 1', 'Bin two'].map(isSelected)).toEqual([true, true, true, false, false]) // prettier-ignore
  })

  it('takes a bin lying whole between the two as a bin, open or closed', async () => {
    await act(async () => {
      addBin('three', 252)
      addPocket('g', 270, 'three')
    })
    await click(row('d'))
    await click(row('g'), { shiftKey: true })
    // e goes with its bin, and is not listed as selected.
    expect(selected()).toEqual(['d', 'g', 'two'])
    expect(['d', 'Bin two', 'g', 'Bin three', 'e'].map(isSelected)).toEqual([true, true, true, false, false]) // prettier-ignore
    await click(toggleOf('Bin two'))
    await click(row('d'))
    await click(row('g'), { shiftKey: true })
    expect(selected()).toEqual(['d', 'g', 'two'])
  })

  it('reaches back from the closed row over the row last picked, which stands for it', async () => {
    await click(row('a'))
    await click(toggleOf('Bin one'))
    expect(marked('Bin one')).toBe(true)
    await click(row('Bin two'), { shiftKey: true })
    expect(selected()).toEqual(['one', 'two'])
    expect(['Bin one', 'Bin two'].map(isSelected)).toEqual([true, true])
    // The same when the pocket was picked on the canvas, with its bin closed already.
    await select('c')
    await click(row('f'), { shiftKey: true })
    expect(selected()).toEqual(['f', 'one', 'two'])
    expect(['Bin one', 'Bin two', 'f'].map(isSelected)).toEqual([true, true, true])
    // One level in: the closed group stands for its pocket.
    await click(toggleOf('Bin one'))
    await click(row('b'))
    await click(toggleOf('Group 1'))
    await click(row('a'), { shiftKey: true })
    expect(selected()).toEqual(['a', 'b', 'c'])
    expect(['a', 'Group 1'].map(isSelected)).toEqual([true, true])
  })

  it('leaves the clicked row marked after every Shift-click, and the row it reached back from', async () => {
    const names = ['Bin one', 'a', 'Group 1', 'b', 'c', 'd', 'Bin two', 'e', 'f']
    /** The rows a row is under. */
    const over: Record<string, string[]> = {
      a: ['Bin one'],
      'Group 1': ['Bin one'],
      b: ['Bin one', 'Group 1'],
      c: ['Bin one', 'Group 1'],
      d: ['Bin one'],
      e: ['Bin two']
    }
    for (const from of names) {
      for (const to of names) {
        await click(row(from))
        await click(row(to), { shiftKey: true })
        expect(isSelected(to), `${from} to ${to}: the clicked row`).toBe(true)
        // A pocket goes with its bin when the bin is clicked, and a bin is left for the pocket
        // in it that is clicked: of two rows where one is over the other, the clicked one wins.
        const apart = !over[from]?.includes(to) && !over[to]?.includes(from)
        if (apart) expect(isSelected(from), `${from} to ${to}: where it reached from`).toBe(true)
        // No row that either is under is taken with them.
        for (const above of [...(over[from] ?? []), ...(over[to] ?? [])]) {
          if (above !== to && above !== 'Group 1') {
            expect(isSelected(above), `${from} to ${to}: ${above}`).toBe(false)
          }
        }
      }
    }
  })

  it('adds and removes a row with Cmd or Ctrl, in either list', async () => {
    await click(row('a'))
    await click(row('f'), { ctrlKey: true })
    expect(selected()).toEqual(['a', 'f'])
    await click(row('a'), { metaKey: true })
    expect(selected()).toEqual(['f'])
  })

  it('takes what a click on the item takes: a member alone, the group by its row', async () => {
    await click(row('b'))
    expect(selected()).toEqual(['b'])
    await click(row('Group 1'))
    expect(selected()).toEqual(['b', 'c'])
    await click(row('Bin two'))
    expect(selected()).toEqual(['two'])
  })
})

describe('a row far in', () => {
  it('lets its size or type give way before its name, and stays one line', async () => {
    await showTray()
    const axis = {
      direction: { x: 0, y: 1 },
      count: 2,
      spacing: { mode: 'pitch', value: 15, measure: 'center' }
    } as const
    // A pattern four deep, the most there can be, in a group in a bin.
    for (const [id, sourceId] of [
      ['p1', 'b'],
      ['p2', 'p1'],
      ['p3', 'p2'],
      ['p4', 'p3']
    ]) {
      await act(async () => engine.addPattern({ id, sourceId, groupId: 'one', axes: [axis] }))
    }
    const deep = rowsOf(tree('Bins')).slice(2, 8)
    expect(deep.map((one) => one.getAttribute('aria-level'))).toEqual([
      '2',
      '3',
      '4',
      '5',
      '6',
      '7'
    ])
    expect(nameOf(deep[5])).toBe('b')
    const kind = (one: HTMLElement): string[] => [
      ...one.querySelector('[data-row-kind]')!.classList
    ]
    const name = (one: HTMLElement): string[] => [
      ...one.querySelector('[data-row-name]')!.classList
    ]
    for (const one of deep) {
      const depth = Number(one.getAttribute('aria-level')) - 1
      // Up to three steps in, as on every row before: the kind is whole and the name gives way.
      expect(kind(one).includes('shrink-0'), `depth ${depth}`).toBe(depth < 4)
      // Further in, the kind gives way first, down to nothing, and is cut with "…" too.
      expect(
        ['shrink-[1000]', 'min-w-0', 'truncate'].every((cls) => kind(one).includes(cls)),
        `depth ${depth}`
      ).toBe(depth >= 4)
      // The name can be cut at any depth, and no row wraps or reaches out of the panel.
      expect(name(one)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
      expect([...one.classList]).toEqual(expect.arrayContaining(['whitespace-nowrap', 'overflow-hidden', 'w-full'])) // prettier-ignore
    }
    expect(deep[5].style.paddingLeft).toBe('5.75rem')
  })
})

describe('a row that moves between the lists', () => {
  it('keeps the keyboard when its pocket is taken out of its bin', async () => {
    await showTray()
    await focus(row('a'))
    await act(async () => engine.removeFromGroup('a'))
    await nextFrame()
    expect(shown(tree('Not in a bin'))).toEqual(['a', 'f'])
    expect(focused()).toBe('a')
    // And when it is put back.
    await act(async () => engine.addToGroup('a', 'one'))
    await nextFrame()
    expect(shown(tree('Bins')).slice(0, 2)).toEqual(['Bin one', '> a'])
    expect(focused()).toBe('a')
  })

  it('does not take the keyboard when it is elsewhere', async () => {
    await showTray()
    await focus(elsewhere)
    await act(async () => engine.removeFromGroup('a'))
    await nextFrame()
    expect(document.activeElement).toBe(elsewhere)
  })
})

const PLATE = { x: 0, y: 300, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }
/** The tray, with a drawer and three baseplates side by side. Bins are what is worked on. */
const showBoth = async (): Promise<void> => {
  engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  engine.addBaseplate({ ...PLATE, id: 'p1', name: 'First' })
  engine.addBaseplate({ ...PLATE, id: 'p2', name: 'Second', x: 126 })
  engine.addBaseplate({ ...PLATE, id: 'p3', name: 'Third', x: 252 })
  await showTray()
}
/** Whether baseplates are what is worked on. */
const onBaseplates = (): boolean => engine.getBaseplateMode()
/** Right-click a row, and give the names of the items its menu offers. */
const menuOf = async (name: string): Promise<Array<string | null>> => {
  await act(async () => {
    row(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  })
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
    (one) => one.textContent
  )
}

describe('the drawer and the baseplates, listed with the bins', () => {
  it('are there whatever tool is active, and whichever side is worked on', async () => {
    await showBoth()
    /** What the panel reads as: its sections, its rows, and every word in it. */
    const read = (): unknown => ({ sections: sections(), rows: shown(), text: panel.textContent })
    const before = read()
    expect(sections()).toEqual(['Space', 'Baseplates (3)', 'Bins (2)', 'Not in a bin (1)'])
    expect(shown()).toEqual(['Size', 'First', 'Second', 'Third', 'Bin one', '> a', '> Group 1', '> > b', '> > c', '> d', 'Bin two', '> e', 'f']) // prettier-ignore
    expect(panel.textContent).not.toContain('Pocket library')

    for (const next of [...TOOLS.map(({ id }) => id), null]) {
      tool = next
      await show()
      expect(read(), `with the tool ${next}`).toEqual(before)
    }
    tool = 'select'
    await show()
    // No row of either side is dimmed or kept from a click, whichever is worked on: each looks
    // the same among the baseplates as among the bins.
    const looks = (): string[] => rowsOf(panel).map((one) => `${nameOf(one)}: ${one.className}`)
    const amongBins = looks()
    await act(async () => engine.setBaseplateMode(true))
    expect(onBaseplates()).toBe(true)
    expect(read(), 'while baseplates are worked on').toEqual(before)
    expect(looks()).toEqual(amongBins)
    for (const one of rowsOf(panel)) {
      expect(one.getAttribute('aria-disabled'), nameOf(one)!).toBeNull()
    }
    await act(async () => engine.setBaseplateMode(false))
    expect(read(), 'back at the bins').toEqual(before)
  })

  it('read as the drawing has them: the drawer with its size in mm, a baseplate with its cells', async () => {
    await showBoth()
    expect(rowsOf(tree('Space')).map((one) => one.textContent)).toEqual(['Size 300 × 200 mm'])
    expect(rowsOf(tree('Baseplates')).map((one) => one.textContent)).toEqual(['First 2×1', 'Second 2×1', 'Third 2×1']) // prettier-ignore
    expect(tree('Space').getAttribute('aria-multiselectable'), 'one row').toBeNull()
    expect(tree('Baseplates').getAttribute('aria-multiselectable')).toBe('true')
    // Each is a row of the first level, with nothing under it to open.
    for (const one of [...rowsOf(tree('Space')), ...rowsOf(tree('Baseplates'))]) {
      expect(one.getAttribute('aria-level')).toBe('1')
      expect(one.hasAttribute('aria-expanded')).toBe(false)
    }
    // The section's title counts the baseplates, and the drawer's has no number.
    await act(async () => engine.removeBaseplate('p2'))
    expect(sections().slice(0, 2)).toEqual(['Space', 'Baseplates (2)'])
  })

  it('say Baseplates (0) and No size set for a project with neither, and nothing of what is in no bin', async () => {
    await show()
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (0)'])
    expect(trees()).toEqual([])
    expect(section('Space').textContent).toBe('SpaceNo size setSet size')
    expect(panel.textContent).not.toContain('Not in a bin')
    // Add at Baseplates reads "Add", its title says what it adds to, and it is closed until
    // clicked: the button named for what it adds is in the row.
    const add = section('Baseplates').querySelector<HTMLButtonElement>('button')!
    expect(add.textContent).toBe('Add')
    expect(add.hasAttribute('aria-label')).toBe(false)
    expect(document.getElementById(add.getAttribute('aria-describedby')!)!.textContent).toBe('Baseplates (0)') // prettier-ignore
    expect(add.getAttribute('aria-expanded')).toBe('false')
    expect(add.parentElement!.textContent).toBe('Baseplates (0)Add')
    expect(sizeFields('Baseplates')).toEqual([])
    expect(buttonsNamed(COMMAND_NAMES.addBaseplate)).toEqual([])
    expect(section('Baseplates').textContent).toBe('Baseplates (0)Add')
  })

  it('add a drawer from under Space, selected, which starts work on baseplates', async () => {
    await showTray()
    await select('one')
    const add = [...section('Space').querySelectorAll('button')].find(
      (one) => one.textContent === COMMAND_NAMES.addDrawer
    )!
    await click(add)
    expect(engine.getDrawer()).toMatchObject({ width: 400, depth: 300 })
    expect(selected()).toEqual([DRAWER_ID])
    expect(onBaseplates()).toBe(true)
    expect(section('Space').textContent).toBe('SpaceSize 400 × 300 mm')
    expect(isSelected('Size')).toBe(true)
    expect(isSelected('Bin one')).toBe(false)
    // The bins are all still listed.
    expect(sections()).toEqual(['Space', 'Baseplates (0)', 'Bins (2)', 'Not in a bin (1)'])
  })

  it('add a baseplate from the row Add at Baseplates shows, selected, with Select to move it', async () => {
    await showTray()
    await select('one')
    const add = section('Baseplates').querySelector<HTMLButtonElement>('button')!
    await click(add)
    expect(add.getAttribute('aria-expanded')).toBe('true')
    expect(sizeFields('Baseplates').length).toBeGreaterThan(0)
    const addBaseplate = (): HTMLElement =>
      buttonsNamed(COMMAND_NAMES.addBaseplate, section('Baseplates'))[0]
    expect(add.getAttribute('aria-controls')).toBe(addBaseplate().closest('[id]')!.id)
    expect(document.getElementById(add.getAttribute('aria-controls')!)!.textContent).toBe('W2uD2uAdd baseplate') // prettier-ignore
    // Opening the row selects nothing and starts nothing.
    expect(selected()).toEqual(['one'])
    expect(onBaseplates()).toBe(false)
    expect(picked).not.toHaveBeenCalled()

    // Two wide by one deep: Enter in the field adds it, as the button does.
    await typeSize('Baseplates', 'Depth', '1')
    await press('Enter')
    const [plate] = engine.getAllBaseplates()
    expect(plate).toMatchObject({ widthUnits: 2, depthUnits: 1 })
    expect(selected()).toEqual([plate.id])
    expect(onBaseplates()).toBe(true)
    expect(picked.mock.calls).toEqual([['select']])
    expect(sections()).toEqual(['Space', 'Baseplates (1)', 'Bins (2)', 'Not in a bin (1)'])
    expect(rowsOf(tree('Baseplates')).map((one) => one.textContent)).toEqual(['Baseplate 1 2×1'])
    expect(isSelected('Baseplate 1')).toBe(true)
    // The row stays for the next one, between the title and the rows, until Add hides it.
    expect(add.getAttribute('aria-expanded')).toBe('true')
    const follows = (a: Node, b: Node): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(follows(add, addBaseplate())).toBe(true)
    expect(follows(addBaseplate(), tree('Baseplates'))).toBe(true)
    await click(addBaseplate())
    expect(engine.getAllBaseplates()).toHaveLength(2)
    await click(add)
    expect(add.getAttribute('aria-expanded')).toBe('false')
    expect(sizeFields('Baseplates')).toEqual([])
    expect(engine.getAllBaseplates()).toHaveLength(2)
  })

  it('warn on the row of a baseplate that lies on another', async () => {
    engine.addBaseplate({ ...PLATE, id: 'p4', name: 'Fourth', x: 42 })
    await showBoth()
    const warned = (name: string): boolean => row(name).textContent.includes(BASEPLATE_OVERLAP_TEXT)
    // Edges that touch are no overlap: the second begins where the fourth ends.
    expect(['Fourth', 'First', 'Second', 'Third'].map(warned)).toEqual([true, true, false, false])
    await act(async () => engine.removeBaseplate('p4'))
    expect(['First', 'Second', 'Third'].map(warned)).toEqual([false, false, false])
  })

  it('take a baseplate’s name typed in its row', async () => {
    await showBoth()
    await act(async () => useRenaming.setState({ id: 'p2' }))
    const field = nameField('p2')!
    expect(field.getAttribute('aria-label')).toBe('Baseplate name')
    expect(field.value).toBe('Second')
    expect(field.closest('[role="treeitem"]')!.getAttribute('data-row')).toBe('p2')
    const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setText.call(field, 'Tray')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(engine.getBaseplate('p2')!.name).toBe('Tray')
    expect(rowsOf(tree('Baseplates')).map((one) => one.textContent)).toEqual(['First 2×1', 'Tray 2×1', 'Third 2×1']) // prettier-ignore
    // The drawer has no name to type.
    await act(async () => useRenaming.setState({ id: DRAWER_ID }))
    expect(nameField(DRAWER_ID)).toBeNull()
  })
})

describe('a row of the side that is not worked on', () => {
  beforeEach(showBoth)

  it('starts work on baseplates when it is a baseplate’s or the drawer’s, and ends it when it is a bin’s or a pocket’s', async () => {
    expect(onBaseplates()).toBe(false)
    await click(row('Second'))
    expect(selected()).toEqual(['p2'])
    expect(onBaseplates()).toBe(true)
    expect(isSelected('Second')).toBe(true)

    await click(row('Bin one'))
    expect(selected()).toEqual(['one'])
    expect(onBaseplates()).toBe(false)
    expect(isSelected('Second')).toBe(false)

    await click(row('Size'))
    expect(selected()).toEqual([DRAWER_ID])
    expect(onBaseplates()).toBe(true)

    await click(row('f'))
    expect(selected()).toEqual(['f'])
    expect(onBaseplates()).toBe(false)

    // A group's row and a pattern's member end it too, and the keyboard starts it as a click does.
    await click(row('First'))
    await click(row('Group 1'))
    expect(selected()).toEqual(['b', 'c'])
    expect(onBaseplates()).toBe(false)
    await focus(row('Third'))
    await press('Enter')
    expect(selected()).toEqual(['p3'])
    expect(onBaseplates()).toBe(true)
    // No tool is picked by any of it: Select, which was active, stays.
    expect(picked).not.toHaveBeenCalled()
  })

  it('is selected alone by a click with Cmd, Ctrl or Shift, as by a plain click', async () => {
    await click(row('a'))
    await click(row('d'), { ctrlKey: true })
    expect(selected()).toEqual(['a', 'd'])

    // From the bins to a baseplate: nothing of the bins is kept, and none is added to.
    await click(row('Second'), { metaKey: true })
    expect(selected()).toEqual(['p2'])
    expect(onBaseplates()).toBe(true)
    // And back, to a pocket.
    await click(row('e'), { ctrlKey: true })
    expect(selected()).toEqual(['e'])
    expect(onBaseplates()).toBe(false)

    // Shift reaches back to nothing on the other side: the clicked row alone.
    await click(row('Third'), { shiftKey: true })
    expect(selected()).toEqual(['p3'])
    expect(onBaseplates()).toBe(true)
    await click(row('Bin two'), { shiftKey: true })
    expect(selected()).toEqual(['two'])
    expect(onBaseplates()).toBe(false)
    await click(row('First'), { shiftKey: true, ctrlKey: true })
    expect(selected()).toEqual(['p1'])

    // A group's row with Cmd takes the group, whole and alone.
    await click(row('Group 1'), { metaKey: true })
    expect(selected()).toEqual(['b', 'c'])
    expect(onBaseplates()).toBe(false)
    // Space on a row is Cmd or Ctrl with a click.
    await focus(row('Second'))
    await press(' ')
    expect(selected()).toEqual(['p2'])
    expect(onBaseplates()).toBe(true)
  })

  it('is where the next Shift-click reaches back to, along its own side', async () => {
    await click(row('a'))
    await click(row('First'), { metaKey: true })
    await click(row('Third'), { shiftKey: true })
    expect(selected()).toEqual(['p1', 'p2', 'p3'])
    // Not from the pocket picked before it, which is of the other side.
    await click(row('d'), { shiftKey: true })
    expect(selected()).toEqual(['d'])
    await click(row('f'), { shiftKey: true })
    // e goes with its bin, and is not listed as selected.
    expect(selected()).toEqual(['d', 'f', 'two'])
  })

  it('leaves the clicked row marked after every Shift-click from one side to the other', async () => {
    const baseplateSide = ['Size', 'First', 'Second', 'Third']
    const binSide = ['Bin one', 'a', 'Group 1', 'b', 'd', 'Bin two', 'e', 'f']
    for (const [from, to] of [
      ...baseplateSide.flatMap((a) => binSide.map((b) => [a, b])),
      ...binSide.flatMap((a) => baseplateSide.map((b) => [a, b]))
    ]) {
      await click(row(from))
      await click(row(to), { shiftKey: true })
      expect(isSelected(to), `${from} to ${to}: the clicked row`).toBe(true)
      expect(isSelected(from), `${from} to ${to}: the row of the other side`).toBe(false)
      expect(onBaseplates(), `${from} to ${to}`).toBe(baseplateSide.includes(to))
    }
    // 64 pairs of clicks: under a second on a desktop, and 2 to 5 s on a CI runner, which is the
    // time any test gets unless it says otherwise.
  }, 30_000)
})

describe('the baseplates’ rows and the drawer’s', () => {
  beforeEach(showBoth)

  it('select as the rows of a list: Cmd or Ctrl adds and removes, Shift reaches', async () => {
    await click(row('First'))
    await click(row('Third'), { shiftKey: true })
    expect(selected()).toEqual(['p1', 'p2', 'p3'])
    await click(row('Second'), { ctrlKey: true })
    expect(selected()).toEqual(['p1', 'p3'])
    await click(row('Second'), { metaKey: true })
    expect(selected()).toEqual(['p1', 'p2', 'p3'])
    await click(row('Second'))
    expect(selected()).toEqual(['p2'])
    // Selected on the canvas since, a baseplate is where Shift reaches back to.
    await select('p3')
    await click(row('First'), { shiftKey: true })
    expect(selected()).toEqual(['p1', 'p2', 'p3'])
  })

  it('never select the drawer with a baseplate, and never reach to it or from it', async () => {
    await click(row('First'))
    await click(row('Size'), { metaKey: true })
    expect(selected()).toEqual([DRAWER_ID])
    // Shift from the drawer reaches along no baseplates.
    await click(row('Third'), { shiftKey: true })
    expect(selected()).toEqual(['p3'])
    await click(row('Size'), { shiftKey: true })
    expect(selected()).toEqual([DRAWER_ID])
    // Cmd or Ctrl on a baseplate does not keep the drawer.
    await click(row('Second'), { ctrlKey: true })
    expect(selected()).toEqual(['p2'])
    await click(row('Third'), { ctrlKey: true })
    expect(selected()).toEqual(['p2', 'p3'])
    // The drawer's row with Cmd or Ctrl again takes the drawer alone.
    await click(row('Size'), { ctrlKey: true })
    expect(selected()).toEqual([DRAWER_ID])
    expect(isSelected('Second')).toBe(false)
  })
})

describe('a right-click on a row of the side that is not worked on', () => {
  beforeEach(showBoth)

  it('on a baseplate’s row, with a bin selected, opens the baseplate’s menu', async () => {
    await select('one')
    const names = await menuOf('Second')
    expect(selected()).toEqual(['p2'])
    expect(onBaseplates()).toBe(true)
    expect(names).toEqual(
      (['rename', 'cut', 'copy', 'paste', 'duplicate', 'selectAll', 'delete'] as const).map(
        (id) => COMMAND_NAMES[id]
      )
    )
  })

  it('on the drawer’s row, with a pocket selected, opens the drawer’s menu', async () => {
    await select('a')
    const names = await menuOf('Size')
    expect(selected()).toEqual([DRAWER_ID])
    expect(onBaseplates()).toBe(true)
    expect(names).toEqual((['paste', 'selectAll', 'delete'] as const).map((id) => COMMAND_NAMES[id])) // prettier-ignore
  })

  it('on a bin’s row, with a baseplate selected, opens the bin’s menu', async () => {
    await select('p2')
    expect(onBaseplates()).toBe(true)
    const names = await menuOf('Bin one')
    expect(selected()).toEqual(['one'])
    expect(onBaseplates()).toBe(false)
    expect(names).toContain(COMMAND_NAMES.exportThisBin)
    expect(names).toContain(COMMAND_NAMES.addBinBeside)
  })

  it('on a pocket’s row, with the drawer selected, opens the pocket’s menu', async () => {
    await select(DRAWER_ID)
    expect(onBaseplates()).toBe(true)
    const names = await menuOf('a')
    expect(selected()).toEqual(['a'])
    expect(onBaseplates()).toBe(false)
    expect(names).toContain(COMMAND_NAMES.takeOutOfBin)
    expect(names).not.toContain(COMMAND_NAMES.exportThisBin)
  })
})

describe('the first selected row, when the selection changes outside the panel', () => {
  /** Each row that was scrolled into view, by its name, with how. */
  let scrolled: Array<[name: string | null | undefined, how: unknown]>

  beforeEach(async () => {
    scrolled = []
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
      how?: boolean | ScrollIntoViewOptions
    ) {
      scrolled.push([nameOf(this), how])
    })
    await showBoth()
  })

  /** A press of the pointer outside the panel, as on the canvas or on a menu. */
  const pressOutside = async (): Promise<void> =>
    act(async () => {
      elsewhere.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
  /** Select as a click on the canvas does: a press outside the panel, and then the selection. */
  const selectOutside = async (...ids: string[]): Promise<void> => {
    await pressOutside()
    await select(...ids)
  }
  const NEAREST = { block: 'nearest' }

  it('is scrolled into view, no further than it takes, and the keyboard stays where it is', async () => {
    await focus(elsewhere)
    await selectOutside('e')
    expect(scrolled).toEqual([['e', NEAREST]])
    expect(document.activeElement).toBe(elsewhere)

    // With the keyboard on a row, that row keeps it.
    await focus(row('f'))
    await selectOutside('a')
    expect(scrolled).toEqual([['e', NEAREST], ['a', NEAREST]]) // prettier-ignore
    expect(focused()).toBe('f')
    expect(document.activeElement).toBe(row('f'))
  })

  it('is the topmost of several, whatever order they were selected in', async () => {
    await selectOutside('f', 'd', 'e')
    expect(scrolled).toEqual([['d', NEAREST]])
    // A group whose pockets are all selected is selected by its row, which is above them.
    await selectOutside('c', 'b')
    expect(scrolled.at(-1)).toEqual(['Group 1', NEAREST])
    // A baseplate's row and the drawer's are rows as any other.
    await selectOutside('p3', 'p2')
    expect(scrolled.at(-1)).toEqual(['Second', NEAREST])
    await selectOutside(DRAWER_ID)
    expect(scrolled.at(-1)).toEqual(['Size', NEAREST])
    expect(scrolled).toHaveLength(4)
  })

  it('is the closed row over it, when its own row does not show', async () => {
    await click(toggleOf('Bin two'))
    await click(toggleOf('Group 1'))
    expect(scrolled, 'closing a row scrolls nothing').toEqual([])
    await selectOutside('e')
    expect(scrolled).toEqual([['Bin two', NEAREST]])
    expect(expanded('Bin two'), 'and it stays closed').toBe('false')
    await selectOutside('c')
    expect(scrolled.at(-1)).toEqual(['Group 1', NEAREST])
    await click(toggleOf('Bin one'))
    await selectOutside('b', 'c')
    expect(scrolled.at(-1)).toEqual(['Bin one', NEAREST])
  })

  it('is scrolled to for a command run by a key, also with the keyboard on a row', async () => {
    await click(row('f'))
    await focus(row('f'))
    expect(scrolled).toEqual([])
    // Cmd or Ctrl+A is the window's command, from wherever the keyboard is.
    await press('a', { ctrlKey: true })
    await act(async () => edit.selectAll())
    expect(scrolled).toEqual([['Bin one', NEAREST]])
    expect(focused()).toBe('f')
  })

  it('moves nothing when the panel made the change: a click, Enter or Space on a row, or a right-click', async () => {
    await click(row('f'))
    await click(row('a'), { shiftKey: true })
    await click(row('e'), { ctrlKey: true })
    await click(row('Second'))
    await click(row('Size'))
    await focus(row('Bin two'))
    await press('Enter')
    await focus(row('f'))
    await press(' ')
    expect(selected()).toEqual(['f', 'two'])
    await menuOf('d')
    expect(selected()).toEqual(['d'])
    expect(scrolled).toEqual([])
  })

  it('waits for the outline to show when the selection changes while it is hidden', async () => {
    const setHidden = (hidden: boolean): Promise<void> =>
      act(async () => useOutlineHidden.getState().setHidden(hidden))
    await setHidden(true)
    await selectOutside('e')
    expect(scrolled, 'no row is drawn to scroll to').toEqual([])
    await selectOutside('a')
    expect(scrolled).toEqual([])
    await setHidden(false)
    expect(scrolled, 'the row that is first now, once').toEqual([['a', NEAREST]])

    // Hidden and shown with nothing selected meanwhile: the panel is as it was left.
    await setHidden(true)
    await setHidden(false)
    expect(scrolled).toHaveLength(1)
    // Nor after a change the layout made with the same selection.
    await setHidden(true)
    await pressOutside()
    await act(async () => engine.updateShape('a', { x: 20 }))
    await setHidden(false)
    expect(scrolled).toHaveLength(1)
  })

  it('waits for the Outline tab when the selection changes while the Library tab is chosen', async () => {
    const choose = (tab: LeftTabId): Promise<void> => act(async () => useLeftTab.setState({ tab }))
    /** Each time a row of the outline with this name was scrolled into view. */
    const scrolledTo = (name: string): unknown[] => scrolled.filter(([to]) => to === name)
    await choose('library')
    await selectOutside('e')
    expect(scrolledTo('e'), 'no row of the outline is drawn to scroll to').toEqual([])
    await choose('outline')
    expect(scrolledTo('e')).toEqual([['e', NEAREST]])
    // Left and chosen again with nothing selected meanwhile: the outline is as it was left.
    await choose('library')
    await choose('outline')
    expect(scrolledTo('e')).toHaveLength(1)

    // A press in the Library tab selects from outside the outline's list, as its Add does with
    // what it adds: that row is in view when Outline is chosen again.
    await choose('library')
    const library = panel.querySelector<HTMLElement>('[role="listbox"]')!
    expect(library.closest('[data-panel-list]'), 'not in the list of sections').toBeNull()
    await act(async () => {
      library.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    await select('a')
    expect(scrolledTo('a')).toEqual([])
    await choose('outline')
    expect(scrolledTo('a')).toEqual([['a', NEAREST]])
  })

  it('moves nothing when nothing is selected any more, or the same is selected still', async () => {
    await selectOutside('e')
    expect(scrolled).toHaveLength(1)
    // The layout changes and the selection does not.
    await pressOutside()
    await act(async () => engine.updateShape('a', { x: 20 }))
    await act(async () => engine.select(['e']))
    expect(scrolled).toHaveLength(1)
    // Closing the row over it marks that row, and scrolls nothing: the selection is the same.
    await click(toggleOf('Bin two'))
    await pressOutside()
    await act(async () => engine.updateShape('a', { x: 22 }))
    expect(scrolled).toHaveLength(1)
    await selectOutside()
    expect(selected()).toEqual([])
    expect(scrolled).toHaveLength(1)
  })
})

describe('the Outline and Library tabs', () => {
  beforeEach(showTray)

  const tabList = (): HTMLElement => panel.querySelector<HTMLElement>('[role="tablist"]')!
  const tabs = (): HTMLElement[] => [...tabList().querySelectorAll<HTMLElement>('[role="tab"]')]
  const tab = (id: LeftTabId): HTMLElement =>
    tabs().find((one) => one.textContent === LEFT_TAB_NAMES[id])!
  /** The tab that says it is chosen, by its name. */
  const chosen = (): Array<string | null> =>
    tabs()
      .filter((one) => one.getAttribute('aria-selected') === 'true')
      .map((one) => one.textContent)
  const parts = (): HTMLElement[] => [...panel.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
  /** The part of the panel that is marked as what it lists now. */
  const listed = (): HTMLElement => panel.querySelector<HTMLElement>('[data-panel-listed]')!
  /** The tabs move the keyboard a moment after the key. */
  const moved = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve)))
  const pressOn = (target: HTMLElement): Promise<void> =>
    act(async () => {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    })

  it('are a tab list of two, Outline first and chosen, with the outline as its part', async () => {
    expect(tabList().getAttribute('aria-orientation')).toBe('horizontal')
    expect(tabs().map((one) => one.textContent)).toEqual(LEFT_TABS.map(({ name }) => name))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    // The part is named by its tab, and the tab says which part is its own. The Library's part
    // is on the page for its tab to name, with nothing in it and not drawn.
    expect(parts()).toHaveLength(2)
    const [part, library] = parts()
    expect(tab('library').getAttribute('aria-controls')).toBe(library.id)
    expect([library.hidden, library.childElementCount]).toEqual([true, 0])
    expect([part.hidden, part.getAttribute('data-state')]).toEqual([false, 'active'])
    expect(part.getAttribute('aria-labelledby')).toBe(tab('outline').id)
    expect(tab('outline').getAttribute('aria-controls')).toBe(part.id)
    expect(part.contains(row('Bin one'))).toBe(true)
    expect(listed()).toBe(part)
    // It holds rows and buttons that take the keyboard, so it is no Tab stop itself.
    expect(part.tabIndex).toBe(-1)
    expect(panel.querySelector('[role="listbox"]'), 'the Library is not drawn').toBeNull()

    // One Tab stop: the keyboard comes to the chosen tab, and the other is passed by.
    await focus(tabList())
    expect(document.activeElement).toBe(tab('outline'))
    expect(tabs().map((one) => one.tabIndex)).toEqual([0, -1])
  })

  it('are moved between with Right and Left, which choose as they go', async () => {
    const binRow = row('Bin one')
    await focus(tab('outline'))
    expect(await press('ArrowRight'), 'the key is taken').toBe(false)
    await moved()
    expect(document.activeElement).toBe(tab('library'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    expect(useLeftTab.getState().tab).toBe('library')
    // The Library's part is what the panel lists now: its list, named by its tab.
    expect(listed().getAttribute('role')).toBe('tabpanel')
    expect(listed().getAttribute('aria-labelledby')).toBe(tab('library').id)
    expect(listed().tabIndex).toBe(-1)
    expect(listed().querySelector('[role="listbox"]')).not.toBeNull()
    // The outline stays on the page, not drawn, so it comes back as it was left.
    expect(row('Bin one')).toBe(binRow)
    const outline = binRow.closest<HTMLElement>('[role="tabpanel"]')!
    expect(outline).not.toBe(listed())
    expect(outline.getAttribute('data-state')).toBe('inactive')
    expect(outline.className).toContain('data-[state=inactive]:hidden')

    expect(await press('ArrowLeft')).toBe(false)
    await moved()
    expect(document.activeElement).toBe(tab('outline'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(listed()).toBe(outline)
    expect(panel.querySelector('[role="listbox"]')).toBeNull()
    // End and Home go to the last and the first. Up and Down are not the tabs' keys.
    await press('End')
    await moved()
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    await press('Home')
    await moved()
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(await press('ArrowDown'), 'left to the page').toBe(true)
    await moved()
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
  })

  it('are chosen by a press', async () => {
    await pressOn(tab('library'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    expect(useLeftTab.getState().tab).toBe('library')
    await pressOn(tab('outline'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(useLeftTab.getState().tab).toBe('outline')
  })

  it('start on Outline for every project put in place', async () => {
    await pressOn(tab('library'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    // The panel taken away and drawn again, as for Preview: the tab is the one that was left.
    await show(false)
    expect(panel.querySelector('[role="tab"]')).toBeNull()
    await show()
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    await act(async () => useProject.setState((state) => ({ loadId: state.loadId + 1 })))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(useLeftTab.getState().tab).toBe('outline')
  })

  it('Rename chooses Outline, where the name is typed', async () => {
    await select('one')
    await pressOn(tab('library'))
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    await act(async () => edit.rename())
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(nameField('one')).not.toBeNull()
  })

  it('keep the chosen tab as the Tab stop when a command chose it, not the tab last pressed', async () => {
    // The keyboard was on Library last, by a press and by the keys.
    await focus(tab('outline'))
    await press('ArrowRight')
    await moved()
    expect(document.activeElement).toBe(tab('library'))
    expect(tabs().map((one) => one.tabIndex)).toEqual([-1, 0])
    // A command chooses Outline. Shift+Tab from under the tabs comes to the tab with the stop,
    // and a tab chooses itself when the keyboard comes to it.
    await select('one')
    await act(async () => edit.rename())
    expect(chosen()).toEqual([LEFT_TAB_NAMES.outline])
    expect(tabs().map((one) => one.tabIndex)).toEqual([0, -1])
    // And the other way: the rail's Library tool, after a press on Outline.
    await act(async () => openPocketLibrary())
    expect(chosen()).toEqual([LEFT_TAB_NAMES.library])
    expect(tabs().map((one) => one.tabIndex)).toEqual([-1, 0])
  })
})
