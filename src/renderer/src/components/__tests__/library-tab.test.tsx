/**
 * @vitest-environment jsdom
 *
 * The left panel's Library tab on a real engine, with the undo history recording: its list, the
 * picked item's fields under it, and what Add adds.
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

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLeftTab } from '@/hooks/useLeftTab'
import { openPocketLibrary, usePocketLibrary } from '@/hooks/usePocketLibrary'
import { useEditCommands, useEditShortcuts, type EditCommands } from '@/hooks/useEditCommands'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { STOCK_KIND, stockKey, stockSections } from '@/lib/library-sections'
import type { LibrarySection } from '@/lib/library-sections'
import { POCKET_LIBRARY, sizeText } from '@/lib/pocket-library'
import type { LibraryItem } from '@/lib/pocket-library'
import { LEFT_TAB_NAMES } from '../../../../shared/names'
import { repairLayout } from '../../../../shared/validation/project-validator'
import LibraryTab from '../left-panel/LibraryTab'
import type { LibraryKinds } from '../left-panel/LibraryTab'
import PocketLibraryFields from '../left-panel/PocketLibraryFields'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const start = usePocketLibrary.getState()

let engine: LayoutEngine
let root: Root
/** Where the tab is drawn: its list, and the picked item's fields under it. */
let fields: HTMLElement
let commands: EditCommands
/** What the tab is drawn with: the pocket library, unless a test gives it something else. */
let tabProps: { sections?: readonly LibrarySection[]; kinds?: LibraryKinds } = {}

function Panel(): React.JSX.Element {
  useEditShortcuts()
  const edit = useEditCommands()
  useEffect(() => {
    commands = edit
  })
  useEngineUndoRedo(engine)
  return <LibraryTab {...tabProps} />
}

const draw = (): Promise<void> =>
  act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Panel />
      </LayoutEngineCtx.Provider>
    )
  )

beforeEach(async () => {
  usePocketLibrary.setState(start, true)
  tabProps = {}
  // jsdom has no `scrollIntoView`, and the list brings its picked row into view.
  Element.prototype.scrollIntoView = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  engine = createLayoutEngine()
  engine.mount(container)
  engine.setGridConfig({ size: 42 })
  engine.createGroup({
    id: 'bin',
    x: 0,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
  })
  fields = document.body.appendChild(document.createElement('div'))
  root = createRoot(fields)
  await draw()
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useLeftTab.setState({ tab: 'outline' })
})

const select = (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
const button = (name: RegExp): HTMLButtonElement =>
  [...fields.querySelectorAll('button')].find((el) => name.test(el.textContent ?? ''))!
const click = (name: RegExp): Promise<void> => act(async () => button(name).click())
const status = (): string => fields.querySelector('[role="status"]')!.textContent ?? ''

const list = (): HTMLElement => fields.querySelector<HTMLElement>('[role="listbox"]')!
const rows = (): HTMLElement[] => [...list().querySelectorAll<HTMLElement>('[role="option"]')]
const pickedRows = (): HTMLElement[] =>
  rows().filter((row) => row.getAttribute('aria-selected') === 'true')
const pickedRow = (): HTMLElement => pickedRows()[0]
const rowNamed = (name: string): HTMLElement =>
  rows().find((row) => row.querySelector('[data-row-name]')?.textContent === name)!
/** The name over the picked item's fields. */
const shownItem = (): string | null | undefined =>
  fields.querySelector('[data-library-item]')?.textContent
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
/** That the fields under the list are those of this item of the pocket library. */
function expectFieldsOf(item: LibraryItem): void {
  expect(shownItem()).toBe(item.name)
  const details = fields.querySelector('dl')!
  expect([...details.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
    'Largest size',
    'Clearance',
    'Depth',
    'Source'
  ])
  expect([...details.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual([
    sizeText(item.outline),
    `${item.clearance} mm per side`,
    `${item.depth} mm`,
    item.source.title
  ])
  expect(details.querySelector('a')!.getAttribute('href')).toBe(item.source.url)
}

describe('the fields of the picked item', () => {
  it('adds nothing until a bin is selected, and says so', async () => {
    const add = button(/^Add/)
    expect(status()).toBe('Select a bin.')
    expect(add.getAttribute('aria-disabled')).toBe('true')
    const note = document.getElementById(add.getAttribute('aria-describedby')!)
    expect(note?.textContent).toBe('Select a bin.')
    await click(/^Add/)
    expect(engine.getAllShapes()).toEqual([])

    await select('bin')
    expect(status()).toBe('')
    expect(add.getAttribute('aria-disabled')).toBeNull()
  })

  it('shows the size, the clearance and where the size is from', () => {
    expect(fields.querySelector('dl')!.textContent).toContain('Ø 10.5 mm')
    expect(fields.querySelector('dl')!.textContent).toContain('0.25 mm per side')
    expect(fields.querySelector('a')!.href).toMatch(/^https:/)
  })

  it('fills the bin as one step to undo, and copies like any pocket', async () => {
    const before = JSON.stringify(engine.toSnapshot())
    await act(async () => usePocketLibrary.setState({ picked: stockKey('aa') }))
    await select('bin')
    await click(/^Fill bin$/)
    const count = Number(/^Add (\d+) pockets$/.exec(button(/^Add/).textContent!)![1])
    expect(count).toBeGreaterThan(1)
    await click(/^Add/)

    const [pattern] = engine.getPatterns()
    expect(pattern.axes.reduce((copies, axis) => copies * axis.count, 1)).toBe(count)
    expect(engine.getAllShapes()).toHaveLength(1)
    const saved = engine.toSnapshot()
    expect(repairLayout(saved), 'nothing to put right on open').toBe(saved)
    const { labels } = useUndoRedo.getState().history
    expect(labels.slice(1)).toEqual([`Add ${count} × AA`])
    expect(status()).toBe('This bin has pockets. Use One or Grid.')

    await act(async () => commands.duplicate())
    expect(engine.getPatterns()).toHaveLength(2)
    expect(engine.getAllShapes().map((shape) => shape.metadata?.name)).toEqual([
      'AA 1',
      'AA 1 copy'
    ])

    await act(async () => useUndoRedo.getState().undo())
    await act(async () => useUndoRedo.getState().undo())
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('adds one after another, each a step of its own', async () => {
    await select('bin')
    await click(/^Add pocket$/)
    await click(/^Add pocket$/)
    expect(engine.getAllShapes().map((shape) => shape.metadata?.name)).toEqual(['AAA 1', 'AAA 2'])
    expect(useUndoRedo.getState().history.labels.slice(1)).toEqual(['Add AAA 1', 'Add AAA 2'])
  })

  it('names its number fields', async () => {
    const names = (): Array<string | null> =>
      [...fields.querySelectorAll('button[aria-label]')].map((el) => el.getAttribute('aria-label'))
    await click(/^Grid$/)
    expect(names()).toEqual(['Columns, 2', 'Rows, 2', 'Spacing, 0.95mm'])
    await click(/^Fill bin$/)
    expect(names()).toEqual(['Minimum spacing, 0.95mm'])
  })

  it('takes the keyboard when it is opened from a menu', async () => {
    await act(async () => openPocketLibrary())
    expect(document.activeElement?.getAttribute('role')).toBe('option')
    expect(document.activeElement).toBe(pickedRow())
    expect(useLeftTab.getState().tab).toBe('library')
    expect(usePocketLibrary.getState()).toMatchObject({ focus: false })
  })

  it('are under the list, and named by the item for a screen reader', () => {
    const group = fields.querySelector<HTMLElement>('[data-library-fields] [role="group"]')!
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent).toBe(
      POCKET_LIBRARY[0].name
    )
    expect(
      list().compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
      'the fields come after the list'
    ).toBeTruthy()
    // The item is picked in the list: no dropdown is left to pick it from.
    expect(fields.querySelector('[role="combobox"]')).toBeNull()
  })
})

describe('the list', () => {
  const categories = [...new Set(POCKET_LIBRARY.map((item) => item.category))]

  it('has the pocket library’s categories as groups and its items as rows, in the data’s order', () => {
    expect(list().getAttribute('aria-label')).toBe(LEFT_TAB_NAMES.library)
    const groups = [...list().querySelectorAll<HTMLElement>('[role="group"]')]
    const titleOf = (group: HTMLElement): string | null | undefined =>
      document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent
    expect(groups.map(titleOf)).toEqual(categories)
    for (const [at, group] of groups.entries()) {
      const items = POCKET_LIBRARY.filter((item) => item.category === categories[at])
      const listed = [...group.querySelectorAll<HTMLElement>('[role="option"]')]
      expect(
        listed.map((row) => [
          row.querySelector('[data-row-name]')?.textContent,
          row.querySelector('[data-row-kind]')?.textContent
        ]),
        categories[at]
      ).toEqual(items.map((item) => [item.name, sizeText(item.outline)]))
    }
    // Every item is a row, and nothing else is: a title is no row of the list.
    expect(rows()).toHaveLength(POCKET_LIBRARY.length)
    expect(list().querySelectorAll('[role="option"] [role="option"]')).toHaveLength(0)
    expect(list().textContent).not.toContain('Your own')
  })

  it('has one row picked, the first until another is, and Tab stops at that row alone', () => {
    expect(pickedRows()).toHaveLength(1)
    expect(pickedRow()).toBe(rows()[0])
    expect(rows().map((row) => row.getAttribute('aria-selected'))).toEqual(
      POCKET_LIBRARY.map((_, at) => String(at === 0))
    )
    expect(rows().map((row) => row.tabIndex)).toEqual(POCKET_LIBRARY.map((_, at) => (at ? -1 : 0)))
    expectFieldsOf(POCKET_LIBRARY[0])
  })

  it('moves the pick with Down, Up, Home and End, and the fields follow', async () => {
    const last = POCKET_LIBRARY.length - 1
    await act(async () => pickedRow().focus())

    expect(await press('ArrowDown'), 'the key is taken, so the list does not scroll').toBe(false)
    expect(document.activeElement).toBe(rows()[1])
    expect(pickedRows()).toEqual([rows()[1]])
    expect(rows()[1].tabIndex).toBe(0)
    expect(rows()[0].tabIndex).toBe(-1)
    expectFieldsOf(POCKET_LIBRARY[1])
    expect(usePocketLibrary.getState().picked).toBe(stockKey(POCKET_LIBRARY[1].id))

    await press('End')
    expect(document.activeElement).toBe(rows()[last])
    expectFieldsOf(POCKET_LIBRARY[last])
    // Down on the last row stays there, across no edge.
    await press('ArrowDown')
    expect(pickedRows()).toEqual([rows()[last]])

    await press('ArrowUp')
    expect(document.activeElement).toBe(rows()[last - 1])
    expectFieldsOf(POCKET_LIBRARY[last - 1])

    await press('Home')
    expect(document.activeElement).toBe(rows()[0])
    expectFieldsOf(POCKET_LIBRARY[0])
    await press('ArrowUp')
    expect(pickedRows()).toEqual([rows()[0]])
  })

  it('leaves the other keys alone, but takes Space so the list does not scroll', async () => {
    await act(async () => pickedRow().focus())
    for (const key of [
      'Enter',
      'Delete',
      'Backspace',
      'Escape',
      'Tab',
      'ArrowLeft',
      'ArrowRight'
    ]) {
      expect(await press(key), key).toBe(true)
    }
    // A letter with a command key is a command, and goes to no row: two rows start with A.
    for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
      await press(POCKET_LIBRARY[0].name[0].toLowerCase(), held)
      expect(pickedRows()).toEqual([rows()[0]])
    }
    expect(await press(' ')).toBe(false)
    expect(pickedRows()).toEqual([rows()[0]])
  })

  it('picks the row that is clicked', async () => {
    const item = POCKET_LIBRARY[3]
    await act(async () => rowNamed(item.name).click())
    expect(pickedRows()).toEqual([rowNamed(item.name)])
    expectFieldsOf(item)
  })

  it('is as it was left when the tab is drawn again', async () => {
    const item = POCKET_LIBRARY[2]
    await act(async () => rowNamed(item.name).click())
    await click(/^Fill bin$/)
    await act(async () => root.unmount())
    root = createRoot(fields)
    await draw()
    expect(pickedRows()).toEqual([rowNamed(item.name)])
    expectFieldsOf(item)
    expect(button(/^Fill bin$/).getAttribute('data-state')).toBe('on')
  })
})

describe('a section of another kind', () => {
  /** A kind the stock code has never heard of, with fields of its own. */
  const SAVED = 'saved-for-this-test'
  const saved: LibrarySection = {
    id: 'own',
    title: 'Your own',
    entries: [
      { kind: SAVED, id: 'tray', name: 'Bit tray', size: '12 pockets' },
      // The id of a stock item, which the list must still tell from it.
      { kind: SAVED, id: POCKET_LIBRARY[0].id, name: 'Spare cells', size: '2 pockets' }
    ]
  }
  function SavedFields({ id }: { id: string }): React.JSX.Element {
    return <p data-saved-fields="">Saved entry {id}</p>
  }
  const savedFields = (): string | null | undefined =>
    fields.querySelector('[data-saved-fields]')?.textContent

  beforeEach(async () => {
    tabProps = {
      sections: [saved, ...stockSections()],
      kinds: { [STOCK_KIND]: PocketLibraryFields, [SAVED]: SavedFields }
    }
    await draw()
  })

  it('is listed above the stock categories, with its own title and rows', () => {
    const titles = [...list().querySelectorAll<HTMLElement>('[role="group"]')].map(
      (group) => document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent
    )
    expect(titles).toEqual(['Your own', ...new Set(POCKET_LIBRARY.map((item) => item.category))])
    expect(rows().map((row) => row.querySelector('[data-row-name]')?.textContent)).toEqual([
      'Bit tray',
      'Spare cells',
      ...POCKET_LIBRARY.map((item) => item.name)
    ])
    expect(rows()[0].querySelector('[data-row-kind]')?.textContent).toBe('12 pockets')
  })

  it('leaves the stock item picked, and shows each kind’s own fields as the pick moves', async () => {
    // What was picked before the section came is still the one row picked.
    expect(pickedRows()).toEqual([rowNamed(POCKET_LIBRARY[0].name)])
    expectFieldsOf(POCKET_LIBRARY[0])
    expect(savedFields()).toBeUndefined()

    // Up from the first stock row crosses into the section above it.
    await act(async () => pickedRow().focus())
    await press('ArrowUp')
    expect(document.activeElement).toBe(rowNamed('Spare cells'))
    expect(pickedRows()).toEqual([rowNamed('Spare cells')])
    expect(savedFields()).toBe(`Saved entry ${POCKET_LIBRARY[0].id}`)
    expect(fields.querySelector('dl'), 'no stock fields for it').toBeNull()
    expect(button(/^Add/)).toBeUndefined()

    await press('Home')
    expect(savedFields()).toBe('Saved entry tray')

    // And back down into the stock items, whose fields and button return.
    await press('ArrowDown')
    await press('ArrowDown')
    expect(pickedRows()).toEqual([rowNamed(POCKET_LIBRARY[0].name)])
    expectFieldsOf(POCKET_LIBRARY[0])
    expect(savedFields()).toBeUndefined()
    expect(button(/^Add/)).toBeDefined()
  })

  it('goes to a row by the start of its name as it is typed, whatever its kind', async () => {
    // Made-up names, so the rows typing passes by are known: three start with B.
    tabProps = {
      sections: [
        {
          id: 'made-up',
          title: 'Made up',
          entries: ['Alpha', 'Beta', 'Bolt', 'Bond'].map((name) => ({
            kind: SAVED,
            id: name,
            name,
            size: ''
          }))
        }
      ],
      kinds: { [SAVED]: SavedFields }
    }
    await draw()
    await act(async () => pickedRow().focus())
    expect(pickedRow()).toBe(rowNamed('Alpha'))

    expect(await press('b'), 'a letter is taken').toBe(false)
    expect(document.activeElement).toBe(rowNamed('Beta'))
    await press('o')
    expect(document.activeElement).toBe(rowNamed('Bolt'))
    await press('n')
    expect(document.activeElement).toBe(rowNamed('Bond'))
    expect(pickedRows()).toEqual([rowNamed('Bond')])
    expect(savedFields()).toBe('Saved entry Bond')
    // A name no row starts with moves nothing.
    await press('x')
    expect(pickedRows()).toEqual([rowNamed('Bond')])
  })

  it('picks the first row of the list when what was picked is not listed', async () => {
    await act(async () => usePocketLibrary.setState({ picked: 'gone:from-the-list' }))
    expect(pickedRows()).toEqual([rows()[0]])
    expect(savedFields()).toBe('Saved entry tray')
  })
})
