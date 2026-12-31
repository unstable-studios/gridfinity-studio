/**
 * @vitest-environment jsdom
 *
 * Adding a bin and a baseplate by size, on a real engine: the row Add opens under the title of
 * Bins and of Baseplates in the left panel, with a width, a depth and a button. And the size in
 * Properties, which is W and D alone.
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
import { useEngineUndoRedo } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { ActiveTool, AppModeContext } from '@/hooks/useAppMode'
import { useAddRows } from '@/hooks/useAddRows'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The tools picked by what is under test. */
const picked = vi.fn<(tool: ActiveTool) => void>()
const APP_MODE: AppModeContext = {
  mode: 'layout',
  setMode: () => undefined,
  activeTool: 'select',
  setActiveTool: picked
}

let engine: LayoutEngine
let host: HTMLElement
let root: Root

/** What the window mounts once beside the panels: undo, with the name of each step. */
function History(): null {
  useEngineUndoRedo(engine)
  return null
}

/** Draw the window's parts: the left panel and Properties, or neither, as in Preview. */
const show = async (withPanels = true): Promise<void> => {
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={APP_MODE}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <History />
          {withPanels && (
            <>
              <div data-left>
                <Sidebar />
              </div>
              <div data-properties>
                <PropertiesSidebar />
              </div>
            </>
          )}
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
}

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  host = document.body.appendChild(document.createElement('div'))
  useProject.setState({ project: createEmptyProject('Sizes') })
  root = createRoot(host)
  await show()
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useProject.setState({ project: null })
  useOutlineOpen.getState().reset()
  localStorage.clear()
  // The Add rows as they are when the app starts, with nothing in storage.
  useAddRows.setState(useAddRows.getInitialState(), true)
  picked.mockClear()
})

type List = 'Bins' | 'Baseplates'
type Side = 'Width' | 'Depth'

const left = (): HTMLElement => host.querySelector<HTMLElement>('[data-left]')!
const properties = (): HTMLElement => host.querySelector<HTMLElement>('[data-properties]')!
const titleOf = (of: HTMLElement): string =>
  document.getElementById(of.getAttribute('aria-labelledby')!)!.textContent
/** A section of the left panel, whole, by its title without the count. */
const section = (title: List): HTMLElement =>
  [...left().querySelectorAll<HTMLElement>('[role="group"][aria-labelledby]')].find((one) =>
    titleOf(one).startsWith(title)
  )!
/** Add at a section's title. */
const addLink = (title: List): HTMLButtonElement =>
  section(title).querySelector<HTMLButtonElement>('button[aria-expanded]')!
/** The row a section's Add shows, or null while it is hidden. */
const addRow = (title: List): HTMLElement | null => {
  const id = addLink(title).getAttribute('aria-controls')
  return id === null ? null : document.getElementById(id)
}
/** The button of that row: "Add bin" or "Add baseplate". */
const addButton = (title: List): HTMLButtonElement =>
  [...addRow(title)!.querySelectorAll('button')].find((one) => one.textContent.startsWith('Add '))!
/** A size field as it is until it is typed in, in a part of the window. */
const fieldIn = (within: HTMLElement, side: Side): HTMLButtonElement =>
  within.querySelector<HTMLButtonElement>(`button[aria-label^="${side}, "]`)!
/** That field while it is typed in. */
const inputIn = (within: HTMLElement, side: Side): HTMLInputElement =>
  within.querySelector<HTMLInputElement>(`input[aria-label="${side}"]`)!
/** What a row's fields read: ["Width, 2u", "Depth, 2u"]. */
const fieldsOf = (title: List): Array<string | null> =>
  [...addRow(title)!.querySelectorAll('[data-numeric-field]')].map((one) =>
    one.getAttribute('aria-label')
  )
/** What is said about a control: the text its `aria-describedby` names. */
const describedBy = (control: Element): string =>
  (control.getAttribute('aria-describedby')?.split(' ') ?? [])
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

const click = async (target: HTMLElement): Promise<void> =>
  act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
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
const setText = async (input: HTMLInputElement, text: string): Promise<void> =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
/** Open a size field of a part of the window, and type a number in place of its own. */
const typeIn = async (within: HTMLElement, side: Side, text: string): Promise<void> => {
  await click(fieldIn(within, side))
  await setText(inputIn(within, side), text)
}
/**
 * Press a button with the pointer, as a person does while a field is still typed in: the press
 * lands first, the field loses the keyboard and takes its number, and then the button is clicked.
 */
const pointAndClick = async (target: HTMLElement): Promise<void> => {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
    target.focus()
  })
  await click(target)
}

/** The label of a size field, which drags it as its value does. */
const labelOf = (field: HTMLElement): HTMLElement =>
  field.closest('[data-numeric-drag]')!.querySelector('span')!
/** A pointer event of a drag on a field's value or its label. */
const point = (area: HTMLElement, type: string, clientX: number, init = {}): Promise<void> =>
  act(async () => {
    // jsdom has no pointer capture.
    area.setPointerCapture = () => undefined
    area.hasPointerCapture = () => false
    area.dispatchEvent(
      new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true, ...init })
    )
  })
/** Drag a field's value or its label `by` pixels and let go, with the click a mouse then makes. */
const drag = async (area: HTMLElement, by: number): Promise<void> => {
  await point(area, 'pointerdown', 0)
  await point(area, 'pointermove', by)
  await point(area, 'pointerup', by)
  await point(area, 'click', by, { detail: 1 })
}

/** The bins' sizes, in the order they were added. */
const binSizes = (): unknown[][] =>
  engine.getAllGroups().map(({ metadata }) => [metadata?.widthUnits, metadata?.depthUnits])
const plateSizes = (): number[][] =>
  engine.getAllBaseplates().map((plate) => [plate.widthUnits, plate.depthUnits])
/** The newest steps of the history, newest first. */
const steps = (count: number): string[] =>
  useUndoRedo.getState().history.labels.slice(-count).reverse()

describe('Enter in the row Add opens', () => {
  it('adds a bin of the size typed, selected, and leaves the keyboard on the field', async () => {
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
    await typeIn(addRow('Bins')!, 'Width', '3')
    expect(await press('Enter'), 'the key is taken').toBe(false)

    expect(binSizes()).toEqual([[3, 2]])
    const [bin] = engine.getAllGroups()
    expect(engine.getSelectedIds()).toEqual([bin.id])
    expect(bin.metadata?.name).toBe('Bin 1')
    // The row stays, with the size that was added, and the keyboard is on the field it was in.
    expect(addLink('Bins').getAttribute('aria-expanded')).toBe('true')
    expect(fieldsOf('Bins')).toEqual(['Width, 3u', 'Depth, 2u'])
    expect(document.activeElement).toBe(fieldIn(addRow('Bins')!, 'Width'))
    // The field is not typed in any more, so the app's keys work: undo would reach it.
    expect(addRow('Bins')!.querySelector('input')).toBeNull()
  })

  it('adds another on the field as it is, and one for one press however long it is held', async () => {
    await typeIn(addRow('Bins')!, 'Depth', '4')
    await press('Enter')
    expect(binSizes()).toEqual([[2, 4]])
    expect(document.activeElement).toBe(fieldIn(addRow('Bins')!, 'Depth'))

    expect(await press('Enter'), 'Enter does not open the field').toBe(false)
    expect(addRow('Bins')!.querySelector('input')).toBeNull()
    expect(binSizes()).toEqual([
      [2, 4],
      [2, 4]
    ])
    // The key repeats while it is held.
    await press('Enter', { repeat: true })
    await press('Enter', { repeat: true })
    expect(binSizes()).toHaveLength(2)
    // The two are clear of each other. A bin's x and y are its lower left corner, y down.
    const [a, b] = engine.getAllGroups()
    const overlap =
      a.x < b.x + b.width && b.x < a.x + a.width && a.y - a.height < b.y && b.y - b.height < a.y
    expect(overlap).toBe(false)
  })

  it('adds a bin larger than six by six', async () => {
    await typeIn(addRow('Bins')!, 'Width', '9')
    await press('Enter')
    await typeIn(addRow('Bins')!, 'Depth', '12')
    await press('Enter')
    expect(binSizes()).toEqual([
      [9, 2],
      [9, 12]
    ])
    expect(engine.getAllGroups()[1]).toMatchObject({ width: 9 * 42, height: 12 * 42 })
  })

  it('takes a number typed on a field that is not open, as its first digit', async () => {
    await act(async () => fieldIn(addRow('Bins')!, 'Width').focus())
    expect(await press('1'), 'the key is taken').toBe(false)
    const input = inputIn(addRow('Bins')!, 'Width')
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('1')
    // The next digit goes after it: nothing is selected for it to replace.
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 1])
    await setText(input, '10')
    await press('Enter')
    expect(binSizes()).toEqual([[10, 2]])
    // A key with Ctrl or Cmd is a command, not a number.
    expect(await press('1', { ctrlKey: true })).toBe(true)
    expect(addRow('Bins')!.querySelector('input')).toBeNull()
  })

  it('adds a baseplate, selected, with Select to move it, as the button does', async () => {
    await click(addLink('Baseplates'))
    await typeIn(addRow('Baseplates')!, 'Width', '7')
    await press('Enter')
    expect(plateSizes()).toEqual([[7, 2]])
    expect(engine.getSelectedIds()).toEqual([engine.getAllBaseplates()[0].id])
    expect(engine.getBaseplateMode()).toBe(true)
    expect(picked.mock.calls).toEqual([['select']])
    expect(document.activeElement).toBe(fieldIn(addRow('Baseplates')!, 'Width'))

    await click(addButton('Baseplates'))
    expect(plateSizes()).toEqual([
      [7, 2],
      [7, 2]
    ])
    expect(steps(2)).toEqual(['Add Baseplate 2', 'Add Baseplate 1'])
  })
})

describe('Esc in the row Add opens', () => {
  it('gives up what is typed in a field, and closes the row the next time', async () => {
    await typeIn(addRow('Bins')!, 'Width', '5')
    expect(await press('Escape'), 'the key is taken, so nothing else acts on it').toBe(false)
    // As in every number field: the field is closed with what it held, and has the keyboard.
    expect(addLink('Bins').getAttribute('aria-expanded')).toBe('true')
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
    expect(document.activeElement).toBe(fieldIn(addRow('Bins')!, 'Width'))

    expect(await press('Escape')).toBe(false)
    expect(addLink('Bins').getAttribute('aria-expanded')).toBe('false')
    expect(addRow('Bins')).toBeNull()
    expect(document.activeElement).toBe(addLink('Bins'))
    expect(binSizes()).toEqual([])
    await click(addLink('Bins'))
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
  })

  it('does not close the row from a field that was only opened, either', async () => {
    await click(fieldIn(addRow('Bins')!, 'Depth'))
    expect(await press('Escape')).toBe(false)
    expect(addRow('Bins')).not.toBeNull()
    expect(document.activeElement).toBe(fieldIn(addRow('Bins')!, 'Depth'))
  })

  it.each([
    ['a field that is not open', (): HTMLElement => fieldIn(addRow('Bins')!, 'Depth')],
    ['the button', (): HTMLElement => addButton('Bins')]
  ])('closes it from %s, and puts the keyboard on Add', async (_, control) => {
    await act(async () => control().focus())
    // Held down from a press before, the key does nothing here, and goes no further.
    expect(await press('Escape', { repeat: true }), 'the key is taken').toBe(false)
    expect(addRow('Bins')).not.toBeNull()
    expect(document.activeElement).toBe(control())

    expect(await press('Escape')).toBe(false)
    expect(addRow('Bins')).toBeNull()
    expect(document.activeElement).toBe(addLink('Bins'))
  })

  it('closes Baseplates’ row and leaves the work on baseplates as it is', async () => {
    await click(addLink('Baseplates'))
    await click(addButton('Baseplates'))
    expect(engine.getBaseplateMode()).toBe(true)
    const [plate] = engine.getAllBaseplates()

    await typeIn(addRow('Baseplates')!, 'Width', '6')
    expect(await press('Escape')).toBe(false)
    expect(addRow('Baseplates')).not.toBeNull()
    expect(await press('Escape')).toBe(false)
    expect(addRow('Baseplates')).toBeNull()
    expect(document.activeElement).toBe(addLink('Baseplates'))
    expect(engine.getBaseplateMode()).toBe(true)
    expect(engine.getSelectedIds()).toEqual([plate.id])
  })
})

describe('the fields of the row Add opens', () => {
  it('start at two by two, and then at the last size added, for bins and baseplates apart', async () => {
    await click(addLink('Baseplates'))
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
    expect(fieldsOf('Baseplates')).toEqual(['Width, 2u', 'Depth, 2u'])

    await typeIn(addRow('Bins')!, 'Width', '3')
    await press('Enter')
    await typeIn(addRow('Bins')!, 'Depth', '5')
    await press('Enter')
    await typeIn(addRow('Baseplates')!, 'Width', '8')
    await press('Enter')
    // A size typed and not added is not kept. One Esc for the field, one for the row.
    await typeIn(addRow('Bins')!, 'Width', '11')
    await press('Escape')
    await press('Escape')

    // The panel is taken away and drawn again, as for a visit to Preview.
    await show(false)
    await show()
    expect(addLink('Bins').getAttribute('aria-expanded'), 'closed with Esc').toBe('false')
    expect(addLink('Baseplates').getAttribute('aria-expanded'), 'opened with Add').toBe('true')
    expect(fieldsOf('Baseplates')).toEqual(['Width, 8u', 'Depth, 2u'])
    await click(addLink('Bins'))
    expect(fieldsOf('Bins')).toEqual(['Width, 3u', 'Depth, 5u'])
    // Not in the project, and not in storage: only whether each row is open is kept there.
    expect(JSON.stringify(useProject.getState().project)).not.toContain('"widthUnits":8')
    const kept = Object.entries(localStorage).filter(([key]) => /:add-/.test(key))
    expect(kept.sort()).toEqual([
      ['gridfinity-studio:add-baseplate-open', 'true'],
      ['gridfinity-studio:add-bin-open', 'true']
    ])
    expect(JSON.stringify(Object.entries(localStorage))).not.toMatch(/widthUnits|depthUnits/)
  })

  it('are the fields of Properties, and the arrow keys step them', async () => {
    await typeIn(addRow('Bins')!, 'Width', '3')
    await press('Enter')
    expect(binSizes()).toEqual([[3, 2]])
    await click(fieldIn(addRow('Bins')!, 'Depth'))
    await press('ArrowUp')
    await press('ArrowUp')
    expect(inputIn(addRow('Bins')!, 'Depth').value).toBe('4')
    await press('Enter')
    expect(binSizes()).toEqual([
      [3, 2],
      [3, 4]
    ])
  })

  it('leave the wheel to the panel, which scrolls', async () => {
    const field = fieldIn(addRow('Bins')!, 'Width')
    let passedOn = false
    await act(async () => {
      passedOn = field.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
      )
    })
    expect(passedOn, 'the wheel is not taken').toBe(true)
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
    // The same over a field that is open.
    await click(field)
    const input = inputIn(addRow('Bins')!, 'Width')
    await act(async () => {
      passedOn = input.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
      )
    })
    expect(passedOn).toBe(true)
    expect(input.value).toBe('2')
  })
})

describe('a size dragged to in the row Add opens', () => {
  it('is added by the next press, from the value or the label, with the field left closed', async () => {
    await drag(fieldIn(addRow('Bins')!, 'Width'), 12)
    expect(fieldsOf('Bins')).toEqual(['Width, 5u', 'Depth, 2u'])
    expect(inputIn(addRow('Bins')!, 'Width'), 'a drag opens nothing').toBeNull()
    expect(binSizes(), 'and adds nothing').toEqual([])
    await drag(labelOf(fieldIn(addRow('Bins')!, 'Depth')), 8)
    expect(fieldsOf('Bins')).toEqual(['Width, 5u', 'Depth, 4u'])
    expect(addRow('Bins')!.textContent, 'no note: nothing was refused').toBe('W5uD4uAdd bin')
    await pointAndClick(addButton('Bins'))
    expect(binSizes()).toEqual([[5, 4]])
    // Enter on the field that was dragged adds too.
    await drag(fieldIn(addRow('Bins')!, 'Width'), -8)
    await act(async () => fieldIn(addRow('Bins')!, 'Width').focus())
    await press('Enter')
    expect(binSizes()).toEqual([
      [5, 4],
      [3, 4]
    ])
  })

  it('stops at the most and the least with nothing refused, and that size is added', async () => {
    await drag(fieldIn(addRow('Bins')!, 'Width'), 4000)
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 2u'])
    await drag(fieldIn(addRow('Bins')!, 'Depth'), -4000)
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 1u'])
    await pointAndClick(addButton('Bins'))
    expect(binSizes()).toEqual([[100, 1]])
  })

  it('is added though a number typed in the other field was not taken as typed', async () => {
    await typeIn(addRow('Bins')!, 'Width', '5000')
    // The press on Depth takes the keyboard from Width, which takes what it can of its number.
    const depth = fieldIn(addRow('Bins')!, 'Depth')
    await point(depth, 'pointerdown', 0)
    await act(async () => depth.focus())
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 2u'])
    await point(depth, 'pointermove', 8)
    await point(depth, 'pointerup', 8)
    await point(depth, 'click', 8, { detail: 1 })
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 4u'])
    expect(binSizes(), 'the drag adds nothing').toEqual([])
    // The fields show what they hold, and the next press adds that.
    await pointAndClick(addButton('Bins'))
    expect(binSizes()).toEqual([[100, 4]])
  })

  it('is given up with Esc, which leaves the row open', async () => {
    const width = fieldIn(addRow('Bins')!, 'Width')
    await point(width, 'pointerdown', 0)
    await point(width, 'pointermove', 12)
    expect(fieldsOf('Bins')).toEqual(['Width, 5u', 'Depth, 2u'])
    await act(async () => width.focus())
    expect(await press('Escape'), 'Esc is taken').toBe(false)
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 2u'])
    expect(addRow('Bins'), 'the row stays').not.toBeNull()
    await point(width, 'pointerup', 12)
    // Let go, Esc closes the row as before.
    await press('Escape')
    expect(addRow('Bins')).toBeNull()
  })
})

describe('a size the app does not allow', () => {
  const BIN_NOTE = 'A bin can be up to 100 × 100 units.'
  const LEAST_NOTE = 'A bin is at least 1 × 1 unit.'
  const WHOLE_NOTE = 'Width and depth are whole numbers of grid units.'
  /** Where the note is said from. It is there before it has anything to say. */
  const status = (title: List): HTMLElement =>
    addRow(title)!.querySelector<HTMLElement>('[role="status"]')!

  it('says why under the row and adds nothing, and what the field then shows can be added', async () => {
    expect(addRow('Bins')!.textContent).toBe('W2uD2uAdd bin')
    // The place the note is said from is on the page already, empty and with nothing to hide
    // it, so the note arriving is what a screen reader says.
    const said = status('Bins')
    expect(said.textContent).toBe('')
    expect(said.className).toBe('')
    expect(said.hidden).toBe(false)
    await typeIn(addRow('Bins')!, 'Width', '101')
    await press('Enter')

    expect(binSizes(), 'nothing is added').toEqual([])
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 2u'])
    expect(addRow('Bins')!.textContent).toBe(`W100uD2uAdd bin${BIN_NOTE}`)
    // Said aloud when it appears, from the place that was there, and about both fields.
    expect(status('Bins')).toBe(said)
    expect(said.textContent).toBe(BIN_NOTE)
    expect(describedBy(fieldIn(addRow('Bins')!, 'Width'))).toBe(BIN_NOTE)
    expect(describedBy(fieldIn(addRow('Bins')!, 'Depth'))).toBe(BIN_NOTE)
    expect(document.activeElement).toBe(fieldIn(addRow('Bins')!, 'Width'))

    // The same key again adds what the field shows.
    await press('Enter')
    expect(binSizes()).toEqual([[100, 2]])
    // The note stays while a field is at the most, as in a bin's properties.
    expect(addRow('Bins')!.textContent).toContain(BIN_NOTE)
    await typeIn(addRow('Bins')!, 'Width', '99')
    await press('Enter')
    expect(binSizes()).toEqual([
      [100, 2],
      [99, 2]
    ])
    expect(addRow('Bins')!.textContent).toBe('W99uD2uAdd bin')
    expect(describedBy(fieldIn(addRow('Bins')!, 'Width'))).toBe('')
    expect(status('Bins')).toBe(said)
    expect(said.textContent).toBe('')
  })

  it('says why for the latest press, while a note is showing already', async () => {
    await typeIn(addRow('Bins')!, 'Width', '100')
    await press('Enter')
    expect(binSizes()).toEqual([[100, 2]])
    expect(status('Bins').textContent).toBe(BIN_NOTE)

    // Past the most again, in the field that is at its most: nothing changes but the press.
    await typeIn(addRow('Bins')!, 'Width', '500')
    await press('Enter')
    expect(binSizes(), 'nothing more is added').toHaveLength(1)
    expect(fieldsOf('Bins')).toEqual(['Width, 100u', 'Depth, 2u'])
    expect(status('Bins').textContent).toBe(BIN_NOTE)
    // Another reason, in the other field: the note is the one for that press.
    await typeIn(addRow('Bins')!, 'Depth', '0')
    await press('Enter')
    expect(binSizes()).toHaveLength(1)
    expect(status('Bins').textContent).toBe(LEAST_NOTE)
    await typeIn(addRow('Bins')!, 'Depth', 'deep')
    await press('Enter')
    expect(binSizes()).toHaveLength(1)
    expect(status('Bins').textContent).toBe(WHOLE_NOTE)
    expect(describedBy(fieldIn(addRow('Bins')!, 'Depth'))).toBe(WHOLE_NOTE)
    // Then what the fields show is added, and the note is the one for a field at its most.
    await press('Enter')
    expect(binSizes()).toEqual([
      [100, 2],
      [100, 1]
    ])
    expect(status('Bins').textContent).toBe(BIN_NOTE)
  })

  it('is not added by the button either, pressed while the number is still typed', async () => {
    await typeIn(addRow('Bins')!, 'Depth', '5000')
    await pointAndClick(addButton('Bins'))
    expect(binSizes(), 'nothing is added').toEqual([])
    expect(fieldsOf('Bins')).toEqual(['Width, 2u', 'Depth, 100u'])
    expect(status('Bins').textContent).toBe(BIN_NOTE)
    // Nor a fraction, which the field rounds.
    await typeIn(addRow('Bins')!, 'Width', '3.5')
    await pointAndClick(addButton('Bins'))
    expect(binSizes(), 'nothing is added').toEqual([])
    expect(fieldsOf('Bins')).toEqual(['Width, 4u', 'Depth, 100u'])
    expect(status('Bins').textContent).toBe(WHOLE_NOTE)

    // The same button again adds what the fields show.
    await pointAndClick(addButton('Bins'))
    expect(binSizes()).toEqual([[4, 100]])
    // A number the field takes as it is typed is added by the same press.
    await typeIn(addRow('Bins')!, 'Depth', '7')
    await pointAndClick(addButton('Bins'))
    expect(binSizes()).toEqual([
      [4, 100],
      [4, 7]
    ])
  })

  it.each([
    // Less than one.
    ['0', LEAST_NOTE, 1],
    ['-3', LEAST_NOTE, 1],
    // Not a whole number: a fraction is rounded, and a number is read from the start of text.
    ['2.6', WHOLE_NOTE, 3],
    ['7.5', WHOLE_NOTE, 8],
    ['6 wide', WHOLE_NOTE, 6],
    // No number at all: the field keeps what it held.
    ['wide', WHOLE_NOTE, 4],
    ['', WHOLE_NOTE, 4]
  ])('is not added when "%s" is typed, and the note says why', async (text, note, took) => {
    await typeIn(addRow('Bins')!, 'Width', '4')
    await press('Enter')
    await typeIn(addRow('Bins')!, 'Width', text)
    await press('Enter')
    expect(binSizes(), 'nothing more is added').toEqual([[4, 2]])
    expect(fieldsOf('Bins')).toEqual([`Width, ${took}u`, 'Depth, 2u'])
    expect(addRow('Bins')!.textContent).toBe(`W${took}uD2uAdd bin${note}`)
    await press('Enter')
    expect(binSizes()).toEqual([
      [4, 2],
      [took, 2]
    ])
    expect(addRow('Bins')!.textContent).toBe(`W${took}uD2uAdd bin`)
  })

  it('says the same of a baseplate, in a baseplate’s words', async () => {
    const note = 'A baseplate can be up to 100 × 100 units.'
    await click(addLink('Baseplates'))
    await typeIn(addRow('Baseplates')!, 'Depth', '250')
    await press('Enter')
    expect(plateSizes()).toEqual([])
    expect(engine.getBaseplateMode()).toBe(false)
    expect(addRow('Baseplates')!.textContent).toBe(`W2uD100uAdd baseplate${note}`)
    expect(describedBy(fieldIn(addRow('Baseplates')!, 'Depth'))).toBe(note)
    await typeIn(addRow('Baseplates')!, 'Depth', '0')
    await press('Enter')
    expect(plateSizes()).toEqual([])
    expect(addRow('Baseplates')!.textContent).toBe(
      'W2uD1uAdd baseplateA baseplate is at least 1 × 1 unit.'
    )
    await press('Enter')
    expect(plateSizes()).toEqual([[2, 1]])
  })
})

describe('the size in Properties', () => {
  /** Buttons that read as a size, "2×2", as the squares of the grid did. */
  const squares = (): Element[] =>
    [...host.querySelectorAll('button')].filter((one) => /^\d+×\d+$/.test(one.textContent))

  it('is a bin’s W and D, with no squares to pick it from, and they resize it', async () => {
    await click(addButton('Bins'))
    const [bin] = engine.getAllGroups()
    expect(engine.getSelectedIds()).toEqual([bin.id])
    expect(fieldIn(properties(), 'Width').getAttribute('aria-label')).toBe('Width, 2u')
    expect(fieldIn(properties(), 'Depth').getAttribute('aria-label')).toBe('Depth, 2u')
    expect(squares()).toEqual([])
    expect(host.textContent).not.toContain('Pick a size')
    expect(properties().textContent).not.toContain('2×2')

    await typeIn(properties(), 'Width', '8')
    await press('Enter')
    await typeIn(properties(), 'Depth', '7')
    await press('Enter')
    expect(binSizes()).toEqual([[8, 7]])
    expect(engine.getGroup(bin.id)).toMatchObject({ width: 8 * 42, height: 7 * 42 })
    expect(steps(3)).toEqual(['Resize Bin 1', 'Resize Bin 1', 'Add Bin 1'])
    // Enter there enters the number and adds nothing: that is the row's.
    expect(engine.getAllGroups()).toHaveLength(1)
  })

  it('is one number for every bin selected', async () => {
    await click(addButton('Bins'))
    await typeIn(addRow('Bins')!, 'Width', '1')
    await press('Enter')
    await act(async () => engine.select(engine.getAllGroups().map(({ id }) => id)))
    expect(fieldIn(properties(), 'Width').getAttribute('aria-label')).toBe('Width, Mixed')
    expect(squares()).toEqual([])
    await typeIn(properties(), 'Depth', '3')
    await press('Enter')
    expect(binSizes()).toEqual([
      [2, 3],
      [1, 3]
    ])
  })

  it('is a baseplate’s W and D, with no squares to pick it from, and they resize it', async () => {
    await click(addLink('Baseplates'))
    await click(addButton('Baseplates'))
    expect(fieldIn(properties(), 'Width').getAttribute('aria-label')).toBe('Width, 2u')
    expect(squares()).toEqual([])
    expect(host.textContent).not.toContain('Pick a size')

    await typeIn(properties(), 'Width', '9')
    await press('Enter')
    await typeIn(properties(), 'Depth', '8')
    await press('Enter')
    expect(plateSizes()).toEqual([[9, 8]])
  })
})
