/**
 * @vitest-environment jsdom
 *
 * The lists of the left panel as tree views, on a real engine: their roles, the one Tab stop of
 * each, the keys that move between rows and the ones that select, and where the keyboard goes
 * when its row is removed. The keys are the tree view pattern's:
 * https://www.w3.org/WAI/ARIA/apg/patterns/treeview/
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

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { AppModeContext } from '@/hooks/useAppMode'
import { useRenaming } from '@/hooks/useEditCommands'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { useProject } from '@/hooks/useProject'
import { DRAWER_ID, NO_PADDING } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
const APP_MODE: AppModeContext = {
  mode: 'layout',
  setMode: () => undefined,
  activeTool: 'select',
  setActiveTool: () => undefined
}

let engine: LayoutEngine
let panel: HTMLElement
let root: Root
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

const show = async (): Promise<void> => {
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={APP_MODE}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <Sidebar />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
}

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  panel = document.body.appendChild(document.createElement('div'))
  elsewhere = document.body.appendChild(document.createElement('button'))
  useProject.setState({ project: createEmptyProject('Rows') })
  // Two lists. Bins: an empty bin, then one with four pockets under it. Not in a bin: one pocket.
  addBin('one', 0)
  addBin('two', 126)
  addPocket('a', 135, 'two')
  addPocket('b', 150, 'two')
  addPocket('c', 165, 'two')
  addPocket('d', 180, 'two')
  addPocket('e', 300, null)
  root = createRoot(panel)
  await show()
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useRenaming.setState({ id: null })
  useOutlineOpen.getState().reset()
  vi.restoreAllMocks()
})

const trees = (): HTMLElement[] => [...panel.querySelectorAll<HTMLElement>('[role="tree"]')]
/** A list by its title, without the count: "Bins" or "Not in a bin". */
const tree = (title: string): HTMLElement =>
  trees().find((one) =>
    document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent.startsWith(title)
  )!
const rowsOf = (of: HTMLElement): HTMLElement[] => [
  ...of.querySelectorAll<HTMLElement>('[role="treeitem"]')
]
const nameOf = (row: Element | null): string | null | undefined =>
  row?.querySelector('[data-row-name]')?.textContent
const row = (name: string): HTMLElement =>
  rowsOf(panel).find((one) => nameOf(one) === name) as HTMLElement
/** The rows Tab stops at, by name. */
const tabStops = (of: HTMLElement): Array<string | null | undefined> =>
  rowsOf(of)
    .filter((one) => one.tabIndex === 0)
    .map(nameOf)
const focused = (): string | null | undefined => nameOf(document.activeElement)
const focus = async (target: HTMLElement): Promise<void> => act(async () => target.focus())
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
const makeGroup = async (...ids: string[]): Promise<void> =>
  act(async () => void engine.groupItems(ids))
/** Until what was set to happen at once has happened, as what a closed menu does next. */
const nextTask = async (): Promise<void> =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
const rowById = (id: string): HTMLElement =>
  panel.querySelector<HTMLElement>(`[role="treeitem"][data-row="${id}"]`)!
const nameField = (): HTMLInputElement | null =>
  panel.querySelector<HTMLInputElement>('input[aria-label="Shape name"]')
/** Start typing a shape's name in its row, and give the field. */
const rename = async (id: string): Promise<HTMLInputElement> => {
  await act(async () => useRenaming.setState({ id }))
  return nameField()!
}
const menuItem = (name: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((one) =>
    one.textContent.startsWith(name)
  )!
/** Right-click a row. */
const openMenu = async (name: string): Promise<void> =>
  act(async () => {
    row(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  })
/** Choose an item of the open menu, and wait for the menu to give the keyboard back. */
const choose = async (item: string): Promise<void> => {
  await act(async () => menuItem(item).click())
  await nextTask()
  await nextFrame()
}
/** Move the pointer over an element. */
const hover = async (over: Element): Promise<void> =>
  act(async () => {
    over.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
  })
/** How wide an element's text is and how much of it shows, which jsdom does not work out. */
const setWidths = (of: Element, scrollWidth: number, clientWidth: number): void => {
  Object.defineProperty(of, 'scrollWidth', { configurable: true, value: scrollWidth })
  Object.defineProperty(of, 'clientWidth', { configurable: true, value: clientWidth })
}

describe('the lists of the left panel', () => {
  it('are trees named by their titles, and every row says where it is', async () => {
    expect(trees().map((one) => one.getAttribute('aria-labelledby'))).not.toContain(null)
    const titles = trees().map(
      (one) => document.getElementById(one.getAttribute('aria-labelledby')!)!.textContent
    )
    expect(titles).toEqual(['Bins (2)', 'Not in a bin (1)'])
    for (const one of trees()) expect(one.getAttribute('aria-multiselectable')).toBe('true')
    // Nothing in the panel is a row of the old kind.
    expect(panel.querySelector('[aria-pressed]')).toBeNull()

    await makeGroup('b', 'c')
    await select('d')
    const says = (name: string): string => {
      const one = row(name)
      const read = (attribute: string): string | null => one.getAttribute(`aria-${attribute}`)
      return `level ${read('level')}, ${read('posinset')} of ${read('setsize')}, selected ${read('selected')}`
    }
    expect(rowsOf(tree('Bins')).map(nameOf)).toEqual(['Bin one', 'Bin two', 'a', 'Group 1', 'b', 'c', 'd']) // prettier-ignore
    expect(says('a')).toBe('level 2, 1 of 3, selected false')
    expect(says('Group 1')).toBe('level 2, 2 of 3, selected false')
    expect(says('b')).toBe('level 3, 1 of 2, selected false')
    expect(says('c')).toBe('level 3, 2 of 2, selected false')
    expect(says('d')).toBe('level 2, 3 of 3, selected true')
    expect(says('Bin two')).toBe('level 1, 2 of 2, selected false')
    expect(says('e')).toBe('level 1, 1 of 1, selected false')
    // A row with rows under it says that it is open. No other row says anything of it, which
    // is how a row with nothing under it is told from one that has.
    const open = (): HTMLElement[] => rowsOf(panel).filter((one) => one.hasAttribute('aria-expanded')) // prettier-ignore
    expect(open().map(nameOf)).toEqual(['Bin two', 'Group 1'])
    expect(row('Group 1').getAttribute('aria-expanded')).toBe('true')
    expect(row('Bin two').getAttribute('aria-expanded')).toBe('true')
    // Taken apart, nothing is under it any more.
    await act(async () => void engine.ungroupItems(['b']))
    expect(open().map(nameOf)).toEqual(['Bin two'])
    expect(panel.querySelector('[role="treeitem"][aria-level="2"][aria-expanded]')).toBeNull()
  })

  it('have one Tab stop each: the row with the keyboard, or the first selected, or the first', async () => {
    expect(tabStops(tree('Not in a bin'))).toEqual(['e'])
    expect(tabStops(tree('Bins'))).toEqual(['Bin one'])

    await select('c', 'd')
    expect(tabStops(tree('Bins'))).toEqual(['c'])
    expect(tabStops(tree('Not in a bin'))).toEqual(['e'])

    // The keyboard on a row: Tab leaves the list from there, so that row is the stop.
    await focus(row('b'))
    expect(tabStops(tree('Bins'))).toEqual(['b'])
    await press('ArrowDown')
    expect(tabStops(tree('Bins'))).toEqual(['c'])
    await press('ArrowDown')
    expect(tabStops(tree('Bins'))).toEqual(['d'])
    expect(tabStops(tree('Not in a bin'))).toEqual(['e'])

    // Back from outside, it is the first selected row again.
    await focus(elsewhere)
    expect(tabStops(tree('Bins'))).toEqual(['c'])
    await select()
    expect(tabStops(tree('Bins'))).toEqual(['Bin one'])
  })

  it('move the keyboard with the arrow keys, Home and End, and select nothing by it', async () => {
    await focus(row('a'))
    expect(await press('ArrowDown'), 'the key is taken, so the panel does not scroll').toBe(false)
    expect(focused()).toBe('b')
    await press('End')
    expect(focused()).toBe('d')
    // The last row of a list is its end: the keys stay in the list they are in.
    expect(await press('ArrowDown')).toBe(false)
    expect(focused()).toBe('d')
    await press('ArrowUp')
    expect(focused()).toBe('c')
    await press('Home')
    expect(focused()).toBe('Bin one')
    await press('ArrowUp')
    expect(focused()).toBe('Bin one')
    // Down goes on from a row into the rows under it.
    await press('ArrowDown')
    await press('ArrowDown')
    expect(focused()).toBe('a')
    // The other list, of one row.
    await focus(row('e'))
    await press('ArrowDown')
    expect(focused()).toBe('e')
    await press('Home')
    expect(focused()).toBe('e')
    await press('ArrowUp')
    expect(focused()).toBe('e')
    expect(selected(), 'moving selects nothing').toEqual([])
  })

  it('go to the row a row is under with Left, and to the first row under it with Right', async () => {
    await makeGroup('b', 'c')
    await focus(row('c'))
    await press('ArrowLeft')
    expect(focused()).toBe('Group 1')
    await press('ArrowRight')
    expect(focused()).toBe('b')
    // A row with nothing under it, and one under nothing.
    await press('ArrowRight')
    expect(focused()).toBe('b')
    await focus(row('e'))
    expect(await press('ArrowLeft')).toBe(false)
    expect(focused()).toBe('e')
    await press('ArrowRight')
    expect(focused()).toBe('e')
    // A pocket is under its bin.
    await focus(row('a'))
    await press('ArrowLeft')
    expect(focused()).toBe('Bin two')
  })

  it('leave every other key to the window', async () => {
    const heard: Array<{ key: string; taken: boolean }> = []
    const listen = (e: KeyboardEvent): void => void heard.push({ key: e.key, taken: e.defaultPrevented }) // prettier-ignore
    window.addEventListener('keydown', listen)
    await focus(row('b'))
    for (const key of ['Delete', 'Backspace', 'Escape', 'a']) {
      expect(await press(key), key).toBe(true)
    }
    // With Cmd or Ctrl, Shift or Alt an arrow is not the list's: Cmd+Shift+arrows arrange.
    expect(await press('ArrowDown', { ctrlKey: true, shiftKey: true })).toBe(true)
    expect(await press('ArrowDown', { metaKey: true })).toBe(true)
    expect(await press('ArrowDown', { altKey: true })).toBe(true)
    window.removeEventListener('keydown', listen)
    expect(focused()).toBe('b')
    expect(heard.map((one) => one.key)).toEqual(['Delete', 'Backspace', 'Escape', 'a', 'ArrowDown', 'ArrowDown', 'ArrowDown']) // prettier-ignore
    expect(heard.some((one) => one.taken)).toBe(false)
  })

  it('select with Enter as a click does, and add or remove a row with Space', async () => {
    await focus(row('b'))
    // Enter goes on to the window as well, where it ends a polygon being drawn.
    expect(await press('Enter'), 'Enter is passed on').toBe(true)
    expect(selected()).toEqual(['b'])
    expect(row('b').getAttribute('aria-selected')).toBe('true')

    // Space adds the row to what is selected, and takes it out again.
    await press('ArrowDown')
    expect(await press(' '), 'Space is taken, so the panel does not scroll').toBe(false)
    expect(selected()).toEqual(['b', 'c'])
    await press(' ')
    expect(selected()).toEqual(['b'])
    // A key held down is one press.
    await press(' ', { repeat: true })
    expect(selected()).toEqual(['b'])

    // Shift+Space reaches from the last row selected to this one.
    await press('End')
    await press(' ', { shiftKey: true })
    expect(selected()).toEqual(['b', 'c', 'd'])

    // Enter picks one row alone; with Cmd or Ctrl it adds, and with Shift it reaches.
    await focus(row('a'))
    await press('Enter')
    expect(selected()).toEqual(['a'])
    await press('End')
    await press('Enter', { ctrlKey: true })
    expect(selected()).toEqual(['a', 'd'])
    await press('ArrowUp')
    await press('ArrowUp')
    await press('Enter', { shiftKey: true })
    expect(selected()).toEqual(['b', 'c', 'd'])
    expect(['a', 'b', 'c', 'd'].map((name) => row(name).getAttribute('aria-selected'))).toEqual(['false', 'true', 'true', 'true']) // prettier-ignore

    // A group's row stands for its members, from the keyboard as from the pointer.
    await makeGroup('b', 'c')
    await focus(row('Group 1'))
    await press('Enter')
    expect(selected()).toEqual(['b', 'c'])
    await press(' ')
    expect(selected()).toEqual([])
  })

  it('put the keyboard on the row that takes a removed row’s place', async () => {
    await focus(row('b'))
    await act(async () => engine.removeShape('b'))
    await nextFrame()
    expect(focused(), 'the row after it').toBe('c')
    expect(tabStops(tree('Bins'))).toEqual(['c'])

    await focus(row('d'))
    await act(async () => engine.removeShape('d'))
    await nextFrame()
    expect(focused(), 'the last row has none after it').toBe('c')

    // Every row under the bin goes: the bin's row is the one in their place.
    await act(async () => {
      engine.removeShape('a')
      engine.removeShape('c')
    })
    await nextFrame()
    expect(focused()).toBe('Bin two')

    // The whole list goes: the keyboard is nowhere, and nothing takes it.
    await focus(row('e'))
    await act(async () => engine.removeShape('e'))
    await nextFrame()
    expect(tree('Not in a bin')).toBeUndefined()
    expect(document.activeElement).toBe(document.body)
  })

  it('leave the keyboard where it is when a row it is not on is removed', async () => {
    // It was on the row, and has left for another control since.
    await focus(row('b'))
    await focus(elsewhere)
    await act(async () => engine.removeShape('b'))
    await nextFrame()
    expect(document.activeElement).toBe(elsewhere)

    // It was on the row, and is nowhere now, as after a click on the canvas.
    await focus(row('c'))
    await act(async () => row('c').blur())
    await act(async () => engine.removeShape('c'))
    await nextFrame()
    expect(document.activeElement).toBe(document.body)

    // It is on another row of the list.
    await focus(row('d'))
    await act(async () => engine.removeShape('a'))
    await nextFrame()
    expect(focused()).toBe('d')
  })

  it('keep a long name on one line, cut short, and whole for a screen reader', async () => {
    const long = 'A drawer of sockets, bits and blades '.repeat(3).trim()
    await act(async () => {
      const bin = engine.getGroup('one')!
      engine.updateGroup('one', { metadata: { ...bin.metadata, name: long } })
    })
    const one = row(long)
    const [, name, kind] = one.children
    // The row is one line and hides what does not fit.
    expect([...one.classList]).toEqual(expect.arrayContaining(['flex', 'whitespace-nowrap', 'overflow-hidden'])) // prettier-ignore
    // The name is what gives way, with "…"; the size after it keeps its width.
    expect([...name.classList]).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
    expect([...kind.classList]).toContain('shrink-0')
    expect(one.textContent).toBe(`${long} 2×2 (3u)`)
  })

  it('show a name in a tooltip only when it is cut', async () => {
    const name = row('a').querySelector('[data-row-name]')!
    // It fits: all of it is there to read, and the pointer over it shows nothing more.
    setWidths(name, 40, 120)
    await hover(name)
    expect(name.hasAttribute('title')).toBe(false)
    // It is cut, as after the panel is made narrower, with the pointer still over it.
    setWidths(name, 300, 120)
    await hover(name)
    expect(name.getAttribute('title')).toBe('a')
    // And fits again.
    setWidths(name, 40, 120)
    await hover(name)
    expect(name.hasAttribute('title')).toBe(false)
  })

  it('keep a row a row of the tree while its name is typed, with the field in it', async () => {
    await select('a', 'b')
    const field = await rename('b')
    expect(document.activeElement).toBe(field)
    // The tree holds rows and nothing else: the field is in its row, which says what it did.
    const shapes = tree('Bins')
    expect([...shapes.children].map((one) => one.getAttribute('role'))).toEqual(['treeitem', 'treeitem', 'treeitem', 'treeitem', 'treeitem', 'treeitem']) // prettier-ignore
    const typed = rowById('b')
    expect(field.parentElement).toBe(typed)
    const read = (attribute: string): string | null => typed.getAttribute(`aria-${attribute}`)
    expect(`level ${read('level')}, ${read('posinset')} of ${read('setsize')}, selected ${read('selected')}`).toBe('level 2, 2 of 4, selected true') // prettier-ignore
    // Tab stops at the field, and at no row while it is there.
    expect(tabStops(shapes)).toEqual([])
    expect(typed.tabIndex).toBe(-1)
    // The field's keys are its own: Space types, and the arrows, Home and End move in the text.
    for (const key of [' ', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      expect(await press(key), key).toBe(true)
    }
    expect(document.activeElement).toBe(field)
    // A click in it is a click in the text, and selects nothing.
    await act(async () => field.click())
    expect(selected()).toEqual(['a', 'b'])
    expect(nameField()).toBe(field)
    // Enter ends the name. The row is the element it was, and has the keyboard.
    await press('Enter')
    expect(nameField()).toBeNull()
    expect(rowById('b')).toBe(typed)
    expect(document.activeElement).toBe(typed)
    expect(tabStops(shapes)).toEqual(['b'])
  })

  it('leave the keyboard on a row when Enter or Esc ends its name, and nowhere else', async () => {
    await rename('c')
    await press('Enter')
    expect(focused()).toBe('c')
    await rename('c')
    await press('Escape')
    expect(nameField()).toBeNull()
    expect(focused()).toBe('c')
    // The keys go on from there.
    await press('ArrowDown')
    expect(focused()).toBe('d')

    // The keyboard goes to another control: the name ends, and the keyboard stays where it went.
    await rename('c')
    await focus(elsewhere)
    await nextFrame()
    expect(nameField()).toBeNull()
    expect(document.activeElement).toBe(elsewhere)
    // It goes nowhere, as on a click on the canvas.
    const field = await rename('c')
    await act(async () => field.blur())
    await nextFrame()
    expect(nameField()).toBeNull()
    expect(document.activeElement).toBe(document.body)
    expect(tabStops(tree('Bins'))).toEqual(['Bin one'])
  })
})

describe('where the keyboard is, is asked of the page', () => {
  /** Run something with the page deaf to the keyboard leaving a control. */
  const unheard = async (leave: () => void): Promise<void> => {
    const deaf = (e: Event): void => e.stopImmediatePropagation()
    for (const type of ['blur', 'focusout']) document.addEventListener(type, deaf, true)
    await act(async () => leave())
    for (const type of ['blur', 'focusout']) document.removeEventListener(type, deaf, true)
  }

  it('a row removed after the keyboard left it, unheard, takes the keyboard for no row', async () => {
    // The keyboard was on the row and has left it since, and the list never heard of that.
    await focus(row('b'))
    await unheard(() => row('b').blur())
    expect(document.activeElement).toBe(document.body)
    // The row is then deleted on the canvas. The keyboard is not pulled into the list.
    await act(async () => engine.removeShape('b'))
    await nextFrame()
    expect(document.activeElement).toBe(document.body)
    expect(await press(' '), 'Space is not a row’s').toBe(true)
    expect(selected()).toEqual([])
  })

  it('a row that comes back is not the Tab stop in place of the first selected row', async () => {
    await select('a')
    await focus(row('d'))
    expect(tabStops(tree('Bins'))).toEqual(['d'])
    // The row goes with the keyboard on it, and the keyboard is on another control before any
    // row takes it.
    await act(async () => engine.removeShape('d'))
    await focus(elsewhere)
    await nextFrame()
    expect(document.activeElement).toBe(elsewhere)
    expect(tabStops(tree('Bins'))).toEqual(['a'])
    // It comes back, as undo brings it.
    await act(async () => addPocket('d', 180, 'two'))
    expect(rowsOf(tree('Bins')).map(nameOf)).toEqual(['Bin one', 'Bin two', 'a', 'b', 'c', 'd'])
    expect(tabStops(tree('Bins'))).toEqual(['a'])
  })

  it('a row deleted from its right-click menu hands the keyboard to the row in its place', async () => {
    await openMenu('b')
    expect(selected()).toEqual(['b'])
    await choose('Delete')
    expect(rowsOf(tree('Bins')).map(nameOf)).toEqual(['Bin one', 'Bin two', 'a', 'c', 'd'])
    expect(focused(), 'where the Delete key would have left it').toBe('c')

    // The last row has none after it.
    await openMenu('d')
    await choose('Delete')
    expect(focused()).toBe('c')

    // A menu that closes with its row still there gives the keyboard back to where it was.
    await focus(row('a'))
    await openMenu('c')
    await choose('Select all')
    expect(rowsOf(tree('Bins')).map(nameOf)).toEqual(['Bin one', 'Bin two', 'a', 'c'])
    expect(focused()).toBe('a')
  })

  it('a menu that was closed is no reason to take the keyboard later', async () => {
    await openMenu('b')
    await choose('Select all')
    await act(async () => (document.activeElement as HTMLElement).blur())
    expect(document.activeElement).toBe(document.body)
    // The row the menu was opened on is deleted on the canvas, long after.
    await act(async () => engine.removeShape('b'))
    await nextTask()
    await nextFrame()
    expect(document.activeElement).toBe(document.body)
  })
})

describe('the drawer’s row and the baseplates', () => {
  const PLATE = { x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }

  beforeEach(async () => {
    await act(async () => {
      engine.setBaseplateMode(true)
      engine.setDrawer({ x: 0, y: 0, width: 400, depth: 300, clearance: 0.5 })
      engine.addBaseplate({ ...PLATE, id: 'p1', name: 'First' })
      engine.addBaseplate({ ...PLATE, id: 'p2', name: 'Second', x: 126 })
      engine.select([])
    })
  })

  it('are trees too, each with one Tab stop', () => {
    expect(rowsOf(tree('Space')).map((one) => one.textContent)).toEqual(['Drawer 400 × 300 mm'])
    expect(tree('Space').getAttribute('aria-multiselectable'), 'one row').toBeNull()
    expect(tree('Baseplates').getAttribute('aria-multiselectable')).toBe('true')
    expect(tabStops(tree('Space'))).toEqual(['Drawer'])
    expect(tabStops(tree('Baseplates'))).toEqual(['First'])
  })

  it('select from the keyboard: the drawer alone, the baseplates as the other lists do', async () => {
    await focus(row('First'))
    await press('Enter')
    await press('ArrowDown')
    await press(' ')
    expect(selected()).toEqual(['p1', 'p2'])
    await press(' ')
    expect(selected()).toEqual(['p1'])

    // The drawer is never selected with anything else, whatever key selects it.
    await focus(row('Drawer'))
    await press(' ')
    expect(selected()).toEqual([DRAWER_ID])
    await press(' ')
    expect(selected()).toEqual([DRAWER_ID])
    await select('p1')
    await focus(row('Drawer'))
    await press('Enter', { ctrlKey: true })
    expect(selected()).toEqual([DRAWER_ID])
    expect(row('Drawer').getAttribute('aria-selected')).toBe('true')
  })
})
