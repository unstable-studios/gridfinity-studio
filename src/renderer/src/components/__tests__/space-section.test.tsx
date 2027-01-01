/**
 * @vitest-environment jsdom
 *
 * The drawer and the numbers of a baseplate (spec 014), on a real engine with the undo history
 * recording: what each control does, and that it is one step. The drawer's row is under Space
 * in the left panel (`SpaceSection`), and everything else is in the real properties panel, which
 * shows the drawer's properties or a baseplate's by what is selected.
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

import { act, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModeCtx, type ActiveTool, type AppModeContext } from '@/hooks/useAppMode'
import { useBaseplateCommands } from '@/hooks/useBaseplateCommands'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import type { EditCommands } from '@/hooks/useEditCommands'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { addBaseplate, renameBaseplates, resizeBaseplate, setFeatureField } from '@/lib/baseplates'
import { finishFields } from '@/lib/pending-commits'
import { removeItems } from '@/lib/remove-items'
import { DRAWER_ID, NO_PADDING } from '../../../../shared/baseplates'
import { COMMAND_NAMES, PANEL_NAMES, SECTION_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
import SpaceSection from '../left-panel/SpaceSection'
import { useOutline } from '../left-panel/useOutline'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement
let commands: EditCommands
/** The tools picked by what is under test. The Baseplate tool is the active one. */
const picked = vi.fn<(tool: ActiveTool) => void>()
const TOOLS: AppModeContext = {
  mode: 'layout',
  setMode: () => {},
  activeTool: 'baseplate',
  setActiveTool: picked
}

/** Takes the fields away, as leaving Design does. The history goes on recording. */
let hideFields: () => void

/** The drawer's part of the left panel, given the panel's outline as the panel gives it. */
function Space(): React.JSX.Element {
  return <SpaceSection outline={useOutline()} />
}

/** The drawer's part of the left panel, and the properties panel as the app mounts it. */
function Controls(): React.JSX.Element | null {
  useEngineUndoRedo(engine)
  const [isShown, setIsShown] = useState(true)
  useEffect(() => {
    hideFields = () => setIsShown(false)
  }, [])
  const latest = useBaseplateCommands()
  useEffect(() => {
    commands = latest
  }, [latest])
  if (!isShown) return null
  return (
    <>
      <Space />
      <PropertiesSidebar />
    </>
  )
}

beforeEach(async () => {
  // A burst of arrow keys is over once it has been quiet for a while. A slow test run must not
  // end it.
  vi.useFakeTimers()
  useDrawerAlign.setState({ across: 'center', deep: 'middle' })
  useProject.setState({ project: createEmptyProject('Drawer') })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  engine.setBaseplateMode(true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={TOOLS}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <Controls />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
})
afterEach(async () => {
  picked.mockClear()
  await act(async () => root.unmount())
  engine.dispose()
  useProject.setState({ project: null })
  document.body.replaceChildren()
  vi.useRealTimers()
})

const button = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((one) => one.textContent === label)!
const press = (label: string): Promise<void> => act(async () => button(label).click())
const undo = (): Promise<void> => act(async () => useUndoRedo.getState().undo())
const select = (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
/** The properties panel, which is there while something is selected. */
const panel = (): HTMLElement | null =>
  host.querySelector(`section[aria-label="${PANEL_NAMES.properties}"]`)
/** The drawer's row in the left panel, which is there while there is a drawer. */
const drawerRow = (): HTMLElement | undefined =>
  [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((one) =>
    one.textContent.startsWith('Size')
  )
/** The titles of the parts of the properties panel, from the top. */
const titles = (): string[] =>
  [...(panel()?.querySelectorAll('p.uppercase') ?? [])].map((one) => one.textContent)
const DRAWER = { x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 }
const PLATE = { x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }
/** What a control that can't be used says about it. */
const reason = (label: string): string | null | undefined => {
  const control = button(label)
  const noteId = control.getAttribute('aria-disabled') && control.getAttribute('aria-describedby')
  return noteId ? document.getElementById(noteId)?.textContent : null
}
/**
 * One step up with the arrow key in a field, which opens for it. The field is still being
 * stepped after it, until the keys have been quiet for a while.
 */
const step = async (label: string): Promise<void> => {
  const closed = host.querySelector<HTMLElement>(`button[aria-label^="${label}"]`)
  if (closed) await act(async () => closed.click())
  await act(async () => {
    host
      .querySelector(`input[aria-label="${label}"]`)!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
  })
}
const steps = (): string[] => useUndoRedo.getState().history.labels
const type = async (label: string, value: string): Promise<void> => {
  const show = host.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!
  await act(async () => show.click())
  const input = host.querySelector(`input[aria-label="${label}"]`)!
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}

it('can do nothing in the drawer without one, and says why', async () => {
  // Fill space is in the drawer's properties, so with no drawer it is not offered at all.
  expect(button('Fill space')).toBeUndefined()
  await act(async () => {
    engine.addBaseplate({ ...PLATE, id: 'a' })
    engine.select(['a'])
  })
  expect(button('Fill space')).toBeUndefined()
  // Lining up and padding are a baseplate's, and wait for a drawer.
  const why = 'Set a size under Space to align and pad to it.'
  expect(reason('Pad to space')).toBe(why)
  for (const name of ['Left', 'Center', 'Right', 'Front', 'Middle', 'Back']) {
    expect(button(name).disabled, name).toBe(true)
  }
  const described = ['Align across the space', 'Align front to back'].map((name) => {
    const noteId = panel()!
      .querySelector(`[aria-label="${name}"]`)!
      .getAttribute('aria-describedby')
    return document.getElementById(noteId!)?.textContent
  })
  expect(described).toEqual([why, why])
  const before = steps()
  await press('Pad to space')
  await press('Left')
  expect(engine.getBaseplate('a')).toMatchObject(PLATE)
  expect(useDrawerAlign.getState()).toEqual({ across: 'center', deep: 'middle' })
  expect(steps()).toEqual(before)
  expect(picked).not.toHaveBeenCalled()
})

it('fills the drawer and ends with the Select tool, as drawing a baseplate does', async () => {
  await press('Set size')
  await type('Space width', '300')
  await type('Space depth', '200')
  expect(picked).not.toHaveBeenCalled()
  await press('Fill space')
  const [filled] = engine.getAllBaseplates()
  expect(engine.getSelectedIds(), 'the new baseplate is selected').toEqual([filled.id])
  expect(picked.mock.calls, 'and Select is what moves it').toEqual([['select']])
  expect(engine.getBaseplateMode(), 'with baseplates still worked on').toBe(true)
  // Lining it up and padding it add nothing, and pick no tool.
  await press('Left')
  await press('Pad to space')
  expect(picked).toHaveBeenCalledTimes(1)
})

it('adds a drawer, sets its size, fills it and pads to it, one step each', async () => {
  await press('Set size')
  await type('Space width', '300')
  await type('Space depth', '200')
  expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  // Padding is in a baseplate's properties, so it is not offered until one is selected.
  expect(button('Pad to space')).toBeUndefined()

  await press('Fill space')
  expect(engine.getAllBaseplates()).toMatchObject([{ widthUnits: 7, depthUnits: 4 }])
  expect(engine.getGridConfig().origin).toEqual({ x: 3, y: -16 })
  const filled = engine.toSnapshot()
  await press('Pad to space')
  const padding = { left: 2.5, right: 2.5, front: 15.5, back: 15.5 }
  expect(engine.getAllBaseplates()).toMatchObject([{ padding }])
  expect(useUndoRedo.getState().history.labels.slice(-5)).toEqual([
    'Set space size',
    'Change space',
    'Change space',
    'Add Baseplate 1',
    'Pad Baseplate 1'
  ])

  await undo()
  expect(engine.toSnapshot()).toEqual(filled)
  await undo()
  // The baseplate and the grid, together.
  expect(engine.getAllBaseplates()).toEqual([])
  expect(engine.getGridConfig().origin).toEqual({ x: 0, y: 0 })

  // Undo left nothing selected. The drawer is deleted as anything is: selected, then removed.
  expect(button('Delete space')).toBeUndefined()
  await act(async () => drawerRow()!.click())
  await press(COMMAND_NAMES.deleteSelected)
  expect(engine.getDrawer()).toBeNull()
  expect(steps().at(-1)).toBe('Delete space')
})

it('lines the selected baseplates up, and again when the same place is chosen', async () => {
  engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  const at = { x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }
  await act(async () => {
    engine.addBaseplate({ ...at, id: 'a' })
    engine.addBaseplate({ ...at, id: 'b', x: 420 })
    engine.select(['a'])
  })
  await press('Right')
  expect(engine.getBaseplate('a')).toMatchObject({ x: 215.5, y: 0 })
  expect(engine.getBaseplate('b')).toMatchObject({ x: 420, y: 0 })
  expect(button('Right').getAttribute('aria-checked')).toBe('true')
  await act(async () => engine.updateBaseplate('a', { x: 0 }))
  await press('Right')
  expect(engine.getBaseplate('a')).toMatchObject({ x: 215.5, y: 0 })
  expect(button('Right').getAttribute('aria-checked')).toBe('true')
})

it('says why a drawer can’t be filled or padded to', async () => {
  await act(async () => {
    engine.setDrawer({ x: 0, y: 0, width: 40, depth: 200, clearance: 0.5 })
    engine.addBaseplate({ id: 'a', x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }) // prettier-ignore
    engine.select(['a'])
  })
  expect(reason('Pad to space')).toBe(
    'The baseplate doesn’t fit in the space. Remove cells or make the space larger.'
  )
  await select(DRAWER_ID)
  expect(reason('Fill space')).toBe(
    'No 42 mm cell fits in the space. Make the space larger or its clearance smaller.'
  )
})

/**
 * Each command with what is selected for it, the size in that selection's properties that is
 * still being stepped, and the step the steps become.
 */
const AFTER_A_STEP: Array<[string, string, string, string, string]> = [
  ['Fill space', 'the drawer', DRAWER_ID, 'Space width', 'Change space'],
  [COMMAND_NAMES.deleteSelected, 'the drawer', DRAWER_ID, 'Space width', 'Change space'],
  ['Pad to space', 'a baseplate', 'a', 'Width', 'Resize Base'],
  ['Right', 'a baseplate', 'a', 'Width', 'Resize Base']
]

it.each(AFTER_A_STEP)(
  'ends a size that is still being stepped as its own step: %s, with %s selected',
  async (command, _, id, field, stepped) => {
    await act(async () => {
      engine.setDrawer(DRAWER)
      engine.addBaseplate({ ...PLATE, id: 'a', name: 'Base' })
      engine.select([id])
    })
    const before = steps().length
    await step(field)
    await step(field)
    await press(command)
    expect(steps()).toHaveLength(before + 2)
    expect(steps()[before]).toBe(stepped)
    await undo()
    // The command is undone, and the size is as it was stepped to.
    expect(engine.getDrawer()).toMatchObject({ width: id === DRAWER_ID ? 302 : 300 })
    expect(engine.getBaseplate('a')).toMatchObject({ ...PLATE, widthUnits: id === 'a' ? 4 : 2 })
    expect(engine.getAllBaseplates()).toHaveLength(1)
  }
)

it('ends a size that is still being stepped when an alignment is only chosen', async () => {
  await act(async () => {
    engine.setDrawer(DRAWER)
    engine.select([DRAWER_ID])
  })
  const before = steps().length
  await step('Space width')
  await step('Space width')
  // With the drawer selected there is no baseplate to line up: it is chosen for Fill space.
  await press('Right')
  expect(steps().slice(before)).toEqual(['Change space'])
  expect(engine.getDrawer()).toMatchObject({ width: 302 })
  expect(useDrawerAlign.getState()).toEqual({ across: 'right', deep: 'middle' })
})

it('records steps of the padding as one step, for the baseplates they were made on', async () => {
  await act(async () => {
    for (const id of ['a', 'b']) {
      engine.addBaseplate({ id, x: 0, y: 0, widthUnits: 1, depthUnits: 1, padding: NO_PADDING, features: [] }) // prettier-ignore
    }
    engine.select(['a'])
  })
  const before = steps().length
  for (let i = 0; i < 6; i++) await step('Padding: left')
  expect(engine.getBaseplate('a')!.padding.left).toBe(3)
  expect(steps()).toHaveLength(before)
  // The other one next, before the keys have gone quiet.
  await act(async () => engine.select(['b']))
  await step('Padding: left')
  expect(steps()).toHaveLength(before + 1)
  await undo()
  expect(engine.getAllBaseplates().map(({ padding }) => padding.left)).toEqual([3, 0])
  await undo()
  expect(engine.getAllBaseplates().map(({ padding }) => padding.left)).toEqual([0, 0])
})

it('sets the padding on one side of each selected baseplate, within its limits', async () => {
  await act(async () => {
    for (const id of ['a', 'b']) {
      engine.addBaseplate({ id, x: 0, y: 0, widthUnits: 1, depthUnits: 1, padding: { ...NO_PADDING, left: 4 }, features: [] }) // prettier-ignore
    }
    engine.select(['a', 'b'])
  })
  await type('Padding: front', '7.25')
  await type('Padding: back', '5000')
  await type('Padding: right', '-1')
  const padding = { left: 4, right: 0, front: 7.25, back: 1000 }
  expect(engine.getAllBaseplates().map((plate) => plate.padding)).toEqual([padding, padding])
  await undo()
  await undo()
  expect(engine.getBaseplate('b')!.padding).toEqual({ ...NO_PADDING, left: 4 })
})

/** Number fields, where each starts, a larger value to type, and how to read it. */
const FIELDS: Array<[string, number, string, () => number]> = [
  ['Space width', 300, '320', () => engine.getDrawer()!.width],
  ['Space depth', 200, '220', () => engine.getDrawer()!.depth],
  ['Space clearance', 0.5, '2', () => engine.getDrawer()!.clearance],
  ['Padding: left', 300, '320', () => engine.getBaseplate('a')!.padding.left],
  ['Width', 2, '20', () => engine.getBaseplate('a')!.widthUnits],
  ['Depth', 1, '20', () => engine.getBaseplate('a')!.depthUnits],
  [
    'Magnet holes: diameter',
    5,
    '7',
    () => (engine.getBaseplate('a')!.features[0] as { diameter: number }).diameter
  ]
]

describe.each(FIELDS)('one visit to the field %s', (label, first, typed, value) => {
  const named = (): HTMLElement => host.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!
  const key = (name: string, times = 1): Promise<void> =>
    act(async () => {
      for (let i = 0; i < times; i++) {
        const event = new KeyboardEvent('keydown', { key: name, repeat: i > 0, bubbles: true, cancelable: true }) // prettier-ignore
        named().dispatchEvent(event)
        await Promise.resolve()
      }
    })
  const write = (value: string): Promise<void> =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(named(), value) // prettier-ignore
      named().dispatchEvent(new Event('input', { bubbles: true }))
    })
  /** What a drag starts on: the field's label, or its value. */
  type Area = 'label' | 'value'
  const point = (type: string, clientX: number, on: Area = 'label'): Promise<void> =>
    act(async () => {
      const label = named().parentElement!.parentElement!.querySelector('span')!
      const area = on === 'label' ? label : named()
      area.setPointerCapture = () => undefined
      area.hasPointerCapture = () => false
      area.dispatchEvent(
        new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true })
      )
    })
  const scrub = async (on: Area, ...to: number[]): Promise<void> => {
    await point('pointerdown', 0, on)
    for (const x of to) await point('pointermove', x, on)
    await point('pointerup', to.at(-1)!, on)
  }
  beforeEach(async () => {
    await act(async () => {
      engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
      engine.addBaseplate({ id: 'a', x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: { ...NO_PADDING, left: 300 }, features: [{ type: 'magnetHoles', diameter: 5, depth: 2 }] }) // prettier-ignore
      // The drawer's fields are in its properties, and a baseplate's in its own.
      engine.select([label.startsWith('Space') ? DRAWER_ID : 'a'])
    })
  })

  it.each<[string, () => Promise<void>]>([
    // More than the history holds.
    ['an arrow key held down', async () => { await act(async () => named().click()); for (let i = 0; i < 60; i++) await key('ArrowUp') }], // prettier-ignore
    ['a typed value', async () => { await act(async () => named().click()); await write(typed); await key('Enter') }], // prettier-ignore
    ['a typed value and then arrow keys', async () => { await act(async () => named().click()); await write(typed); for (let i = 0; i < 5; i++) await key('ArrowUp'); await key('Enter') }], // prettier-ignore
    ['a scrub', () => scrub('label', 8, 16, 40)],
    ['a drag on the value', () => scrub('value', 8, 16, 40)]
  ])('is one step to undo: %s', async (_, change) => {
    const before = steps()
    await change()
    await act(async () => vi.advanceTimersByTimeAsync(1000))
    expect(value()).toBeGreaterThan(first)
    expect(steps()).toHaveLength(before.length + 1)
    expect(steps().slice(0, -1)).toEqual(before)
    await undo()
    expect(value()).toBe(first)
  })

  it.each<Area>(['label', 'value'])(
    'is no step when it ends where it began, on the %s',
    async (on) => {
      const before = steps()
      const layout = engine.toSnapshot()
      await scrub(on, 8, 40, 0)
      expect(steps()).toEqual(before)
      expect(value()).toBe(first)
      expect(engine.toSnapshot()).toEqual(layout)
    }
  )

  it.each<Area>(['label', 'value'])('is no step when Esc gives it up, on the %s', async (on) => {
    const before = steps()
    const layout = engine.toSnapshot()
    await point('pointerdown', 0, on)
    await point('pointermove', 40, on)
    expect(value()).toBeGreaterThan(first)
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(value()).toBe(first)
    expect(engine.toSnapshot()).toEqual(layout)
    expect(steps()).toEqual(before)
    // Let go after it, there is still nothing to record, and the next change is a step.
    await point('pointermove', 80, on)
    await point('pointerup', 80, on)
    expect(engine.toSnapshot()).toEqual(layout)
    expect(steps()).toEqual(before)
    await scrub(on, 8)
    expect(steps()).toHaveLength(before.length + 1)
  })

  it('is not stepped by the wheel, which is no step', async () => {
    const before = steps()
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
    await act(async () => void named().dispatchEvent(wheel))
    await act(async () => vi.advanceTimersByTimeAsync(1000))
    expect(wheel.defaultPrevented).toBe(false)
    expect(value()).toBe(first)
    expect(steps()).toEqual(before)
  })

  describe('that is cut short with the pointer down', () => {
    let before: number
    let scrubbed: number
    beforeEach(async () => {
      before = steps().length
      await point('pointerdown', 0)
      await point('pointermove', 8)
      scrubbed = value()
      expect(scrubbed).toBeGreaterThan(first)
      expect(steps()).toHaveLength(before)
    })

    it('is two steps with a save in between, the first as it was saved', async () => {
      await act(async () => finishFields())
      expect(steps()).toHaveLength(before + 1)
      await point('pointermove', 40)
      await point('pointerup', 40)
      expect(value()).toBeGreaterThan(scrubbed)
      expect(steps()).toHaveLength(before + 2)
      await undo()
      expect(value()).toBe(scrubbed)
      await undo()
      expect(value()).toBe(first)
    })

    it('is one step when the field goes away, and keeps its value', async () => {
      await act(async () => hideFields())
      expect(value()).toBe(scrubbed)
      expect(steps()).toHaveLength(before + 1)
      await undo()
      expect(value()).toBe(first)
    })

    it.each([
      { events: ['pointercancel'] },
      { events: ['lostpointercapture'] },
      // What a browser sends when it takes the pointer away.
      { events: ['pointercancel', 'lostpointercapture'] }
    ])('is one step on $events', async ({ events }) => {
      for (const event of events) await point(event, 8)
      expect(steps()).toHaveLength(before + 1)
      // It is over: a move with no button down changes nothing.
      await point('pointermove', 40)
      expect(value()).toBe(scrubbed)
      expect(steps()).toHaveLength(before + 1)
      await undo()
      expect(value()).toBe(first)
    })

    it('is the step that Undo takes back', async () => {
      await undo()
      expect(value()).toBe(first)
      // Undo ends the selection, and the fields go with it, the drawer's as a baseplate's.
      expect(named()).toBeNull()
      expect(value()).toBe(first)
      await act(async () => useUndoRedo.getState().redo())
      expect(value()).toBe(scrubbed)
      expect(steps()).toHaveLength(before + 1)
    })
  })
})

it('keeps the cuts of a baseplate that is only passed through a smaller size', async () => {
  const cuts = { x: [2, 5], y: [] }
  await act(async () => {
    engine.addBaseplate({ id: 'a', x: 0, y: 0, widthUnits: 6, depthUnits: 1, padding: NO_PADDING, features: [], cuts }) // prettier-ignore
    engine.select(['a'])
  })
  const area = host.querySelector('[aria-label^="Width"]')!.parentElement!.parentElement!.querySelector('span')! // prettier-ignore
  area.setPointerCapture = () => undefined
  area.hasPointerCapture = () => false
  const point = (type: string, clientX: number): Promise<void> =>
    act(async () => {
      area.dispatchEvent(
        new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true })
      )
    })
  await point('pointerdown', 0)
  await point('pointermove', -12)
  expect(engine.getBaseplate('a')).toMatchObject({ widthUnits: 3, cuts: { x: [2], y: [] } })
  await point('pointermove', 4)
  await point('pointerup', 4)
  expect(engine.getBaseplate('a')).toMatchObject({ widthUnits: 7, cuts })
})

describe('a size that is still being stepped', () => {
  /** What is done next, before the keys have gone quiet. */
  const NEXT: Array<[string, () => void]> = [
    ['deleting', () => removeItems(engine, ['a'])],
    ['deleting with the button', () => button(COMMAND_NAMES.deleteSelected).click()],
    ['a new name', () => renameBaseplates(engine, ['a'], 'New')],
    ['duplicating', () => commands.duplicate()],
    ['adding a drawer', () => button('Set size').click()],
    ['adding a baseplate', () => void addBaseplate(engine, { x: 420, y: 0, widthUnits: 1, depthUnits: 1 })], // prettier-ignore
    ['another feature', () => host.querySelectorAll<HTMLElement>('[role="checkbox"]')[1].click()],
    ['a setting of a feature', () => setFeatureField(engine, ['a'], 'magnetHoles', 'diameter', () => 6)], // prettier-ignore
    ['a size from the picker', () => resizeBaseplate(engine, 'a', { widthUnits: 1, depthUnits: 1 })]
  ]
  beforeEach(async () => {
    await act(async () => {
      engine.addBaseplate({ id: 'a', name: 'Old', x: 0, y: 0, widthUnits: 4, depthUnits: 1, padding: NO_PADDING, features: [{ type: 'magnetHoles', diameter: 5, depth: 2 }] }) // prettier-ignore
      engine.select(['a'])
    })
    await step('Width')
    await step('Width')
  })

  it.each(NEXT)('is a step of its own before %s', async (_, next) => {
    const before = steps().length
    const stepped = engine.toSnapshot()
    expect(engine.getBaseplate('a')!.widthUnits).toBe(6)
    await act(async () => next())
    expect(steps()).toHaveLength(before + 2)
    await undo()
    expect(engine.toSnapshot()).toEqual(stepped)
    await undo()
    expect(engine.getBaseplate('a')!.widthUnits).toBe(4)
  })

  it('leaves another change alone when it goes on', async () => {
    const field = host.querySelector<HTMLInputElement>('[aria-label="Baseplate name"]')!
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => field.focus())
    await act(async () => {
      set.call(field, 'New')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      field.blur()
    })
    expect(engine.getBaseplate('a')).toMatchObject({ name: 'New', widthUnits: 6 })
    expect(steps().slice(-2)).toEqual(['Resize Old', 'Rename New'])
    await step('Width')
    expect(engine.getBaseplate('a')).toMatchObject({ name: 'New', widthUnits: 7 })
  })
})

it('goes on from a typed value with the steps after it, for every selected baseplate', async () => {
  await act(async () => {
    for (const [id, left] of [
      ['a', 1],
      ['b', 4]
    ] as const) {
      // prettier-ignore
      engine.addBaseplate({ id, x: 0, y: 0, widthUnits: 1, depthUnits: 1, padding: { ...NO_PADDING, left }, features: [] }) // prettier-ignore
    }
    engine.select(['a', 'b'])
  })
  const field = host.querySelector<HTMLElement>('[aria-label^="Padding: left"]')!
  await act(async () => field.click())
  const input = host.querySelector('input[aria-label="Padding: left"]')!
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(input, '6')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
  })
  await step('Padding: left')
  expect(engine.getAllBaseplates().map(({ padding }) => padding.left)).toEqual([7, 7])
})

describe('Space in the left panel', () => {
  it('says there is no drawer, and Set size adds one and selects it', async () => {
    expect(drawerRow()).toBeUndefined()
    expect(host.textContent).toContain('No size set')
    expect(panel()).toBeNull()

    await press('Set size')
    expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 400, depth: 300, clearance: 0.5 })
    expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
    expect(drawerRow()!.textContent).toBe('Size 400 × 300 mm')
    expect(drawerRow()!.getAttribute('aria-selected')).toBe('true')
    expect(button('Set size')).toBeUndefined()
    expect(host.textContent).not.toContain('No size set')
    expect(titles()[0]).toBe(SECTION_NAMES.drawerProperties)
    expect(steps().at(-1)).toBe('Set space size')
    // The button is gone, so the row has the keyboard: Delete is for the drawer.
    await act(async () => vi.advanceTimersByTimeAsync(50))
    expect(document.activeElement).toBe(drawerRow())

    await undo()
    expect(engine.getDrawer()).toBeNull()
    expect(drawerRow()).toBeUndefined()
    expect(host.textContent).toContain('No size set')
    expect(panel(), 'nothing is selected').toBeNull()
  })

  it('shows the drawer’s size, and selects the drawer alone', async () => {
    await act(async () => {
      engine.setDrawer({ ...DRAWER, width: 1300.5 })
      engine.addBaseplate({ ...PLATE, id: 'a' })
      engine.select(['a'])
    })
    expect(drawerRow()!.textContent).toBe('Size 1,300.5 × 200 mm')
    expect(drawerRow()!.getAttribute('aria-selected')).toBe('false')
    expect(titles()[0]).toBe(SECTION_NAMES.baseplateProperties)
    const before = steps()

    await act(async () => drawerRow()!.click())
    expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
    expect(drawerRow()!.getAttribute('aria-selected')).toBe('true')
    expect(titles()).toEqual([SECTION_NAMES.drawerProperties, SECTION_NAMES.fill])
    expect(steps(), 'selecting is no step').toEqual(before)

    // A size that is typed shows in the row at once.
    await type('Space depth', '250')
    expect(drawerRow()!.textContent).toBe('Size 1,300.5 × 250 mm')
    // A baseplate selected takes the selection from it.
    await select('a')
    expect(drawerRow()!.getAttribute('aria-selected')).toBe('false')
  })

  it('has a right-click menu that deletes the drawer, selecting it first', async () => {
    await act(async () => {
      engine.setDrawer(DRAWER)
      engine.addBaseplate({ ...PLATE, id: 'a' })
      engine.select(['a'])
    })
    const before = engine.toSnapshot()
    await act(async () => {
      drawerRow()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    })
    expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    const names = items.map((one) => one.textContent)
    // It is only ever deleted: it has no name, and one project has one drawer.
    expect(names).toContain(COMMAND_NAMES.delete)
    for (const id of ['rename', 'cut', 'copy', 'duplicate'] as const) {
      expect(names, id).not.toContain(COMMAND_NAMES[id])
    }
    await act(async () => items.find((one) => one.textContent === COMMAND_NAMES.delete)!.click())
    expect(engine.getDrawer()).toBeNull()
    expect(engine.getBaseplate('a'), 'the baseplates stay').toBeDefined()
    expect(steps().at(-1)).toBe('Delete space')
    await undo()
    expect(engine.toSnapshot()).toEqual(before)
    expect(engine.getBaseplateMode(), 'baseplates are still worked on').toBe(true)
  })
})

/** What a part of the panel holds, from its title to the next: labels, options and buttons. */
function partUnder(title: string): string[] {
  const heading = [...panel()!.querySelectorAll('p.uppercase')].find(
    (one) => one.textContent === title
  )!
  // The panel's heading stays in its own place over the fields, which are the first of them.
  const part = heading.parentElement!.matches('[data-properties-heading]')
    ? panel()!.querySelector('[data-headed-fields]')!
    : heading.parentElement!
  // A number field's label, an option, a button that is not a field's value, and a checkbox.
  const controls = part.querySelectorAll<HTMLElement>(
    'span.select-none, [role="radio"], button:not([role]):not([data-numeric-field]), label'
  )
  return [...controls].map((one) => one.textContent.trim()).filter((text) => text !== '')
}

describe('the drawer’s properties', () => {
  beforeEach(async () => {
    await act(async () => {
      engine.setDrawer(DRAWER)
      engine.addBaseplate({ ...PLATE, id: 'a' })
      engine.select([DRAWER_ID])
    })
  })

  it('has its size and clearance, then Fill with the alignment it uses, then Delete', () => {
    expect(titles()).toEqual([SECTION_NAMES.drawerProperties, SECTION_NAMES.fill])
    const names = [...panel()!.querySelectorAll('[aria-label]')].map((one) =>
      one.getAttribute('aria-label')
    )
    expect(names).toEqual([
      'Space width, 300.0mm',
      'Space depth, 200.0mm',
      'Space clearance on each side, 0.50mm',
      // Nothing is lined up here: they say where Fill space puts the baseplate.
      'Fill position across the space',
      'Fill position front to back'
    ])
    expect(partUnder(SECTION_NAMES.drawerProperties)).toEqual(['W', 'D', 'Clearance'])
    expect(partUnder(SECTION_NAMES.fill)).toEqual([
      'Left',
      'Center',
      'Right',
      'Front',
      'Middle',
      'Back',
      'Fill space'
    ])
    // The code's own choice to start with, and nothing a baseplate's properties have.
    expect(['Center', 'Middle'].map((name) => button(name).getAttribute('aria-checked'))).toEqual([
      'true',
      'true'
    ])
    for (const name of ['Pad to space', 'Delete space', COMMAND_NAMES.joinBins]) {
      expect(button(name), name).toBeUndefined()
    }
    expect(panel()!.querySelector('[role="checkbox"]')).toBeNull()
    const all = [...panel()!.querySelectorAll('button')]
    expect(all.at(-1)).toBe(button(COMMAND_NAMES.deleteSelected))
    expect(all.at(-2)).toBe(button('Fill space'))
  })

  it('changes the width, the depth and the clearance as one step each', async () => {
    const before = steps().length
    await type('Space width', '320')
    await type('Space depth', '210')
    await type('Space clearance on each side', '1')
    expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 320, depth: 210, clearance: 1 })
    expect(steps().slice(before)).toEqual(['Change space', 'Change space', 'Change space'])
    expect(engine.getSelectedIds(), 'the drawer stays selected').toEqual([DRAWER_ID])
    await undo()
    expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 320, depth: 210, clearance: 0.5 })
  })

  it('chooses where Fill space puts the baseplate, which moves none that is there', async () => {
    const before = steps().length
    await press('Left')
    await press('Back')
    expect(useDrawerAlign.getState()).toEqual({ across: 'left', deep: 'back' })
    expect(engine.getBaseplate('a')).toMatchObject({ x: 0, y: 0 })
    expect(steps()).toHaveLength(before)
    await press('Fill space')
    const filled = engine.getAllBaseplates().at(-1)!
    // 7 × 4 cells in 299 × 199 mm, against the left side and the back.
    expect(filled).toMatchObject({ x: 0.5, y: -31.5, widthUnits: 7, depthUnits: 4 })
    expect(steps()).toHaveLength(before + 1)
    // The new baseplate is selected, and the panel is its properties, with the same choice.
    expect(engine.getSelectedIds()).toEqual([filled.id])
    expect(titles()[0]).toBe(SECTION_NAMES.baseplateProperties)
    expect(['Left', 'Back'].map((name) => button(name).getAttribute('aria-checked'))).toEqual([
      'true',
      'true'
    ])
  })

  it('is removed by Delete selected as one step, and one undo brings it back', async () => {
    const before = engine.toSnapshot()
    const count = steps().length
    await press(COMMAND_NAMES.deleteSelected)
    expect(engine.getDrawer()).toBeNull()
    expect(engine.getBaseplate('a'), 'the baseplates stay').toBeDefined()
    expect(steps().slice(count)).toEqual(['Delete space'])
    expect(panel()).toBeNull()
    expect(button('Set size')).toBeDefined()
    await undo()
    expect(engine.toSnapshot()).toEqual(before)
    expect(drawerRow()!.getAttribute('aria-selected'), 'undo selects nothing').toBe('false')
  })
})

describe('In the space, in a baseplate’s properties', () => {
  const moveContents = (): boolean => useProject.getState().project!.baseplates.moveContents
  const checkbox = (label: string): HTMLButtonElement =>
    [...panel()!.querySelectorAll('label')]
      .find((one) => one.textContent === label)!
      .querySelector('button')!

  beforeEach(async () => {
    await act(async () => {
      engine.addBaseplate({ ...PLATE, id: 'a', name: 'Base', features: [{ type: 'magnetHoles', diameter: 5, depth: 2 }] }) // prettier-ignore
      engine.select(['a'])
    })
  })

  it('comes after Features, with the alignment, Pad to space and Move contents', async () => {
    expect(titles()).toEqual([
      SECTION_NAMES.baseplateProperties,
      SECTION_NAMES.padding,
      SECTION_NAMES.features,
      SECTION_NAMES.inTheDrawer
    ])
    const part = [
      'Left',
      'Center',
      'Right',
      'Front',
      'Middle',
      'Back',
      'Pad to space',
      'Move contents with baseplate'
    ]
    expect(partUnder(SECTION_NAMES.inTheDrawer)).toEqual(part)
    // A feature that is checked still shows its settings, above it.
    expect(partUnder(SECTION_NAMES.features)).toEqual([
      'Magnet holes',
      'Diameter',
      'Depth',
      'Mounting screw holes',
      'Bin screw holes'
    ])
    expect(button('Fill space'), 'filling is the drawer’s').toBeUndefined()
    expect([...panel()!.querySelectorAll('button')].at(-1)).toBe(
      button(COMMAND_NAMES.deleteSelected)
    )
    // The same with a drawer, but for the note.
    await act(async () => engine.setDrawer(DRAWER))
    expect(partUnder(SECTION_NAMES.inTheDrawer)).toEqual(part)
  })

  it('waits for a drawer, with a note, and Move contents works without one', async () => {
    const why = 'Set a size under Space to align and pad to it.'
    expect(panel()!.textContent).toContain(why)
    expect(reason('Pad to space')).toBe(why)
    expect(button('Right').disabled).toBe(true)
    expect(checkbox('Move contents with baseplate').getAttribute('aria-checked')).toBe('true')
    expect(checkbox('Move contents with baseplate').disabled).toBe(false)

    await act(async () => engine.setDrawer(DRAWER))
    expect(panel()!.textContent).not.toContain(why)
    expect(reason('Pad to space')).toBeNull()
    expect(button('Right').disabled).toBe(false)
  })

  it('lines the baseplate up and pads it to the drawer, one step each', async () => {
    await act(async () => engine.setDrawer(DRAWER))
    const before = steps().length
    await press('Left')
    expect(engine.getBaseplate('a')).toMatchObject({ x: 0.5, y: 0 })
    await press('Front')
    // 0.5 mm clear of the front, which is where y is.
    expect(engine.getBaseplate('a')).toMatchObject({ x: 0.5, y: -0.5 })
    await press('Pad to space')
    expect(engine.getBaseplate('a')).toMatchObject({
      x: 0.5,
      y: -0.5,
      padding: { left: 0, right: 215, front: 0, back: 157 }
    })
    expect(steps().slice(before)).toEqual(['Move Base', 'Move Base', 'Pad Base'])
    expect(engine.getSelectedIds(), 'it stays selected').toEqual(['a'])
    await undo()
    expect(engine.getBaseplate('a')).toMatchObject({ x: 0.5, y: -0.5, padding: NO_PADDING })
  })

  it('keeps Move contents for the whole project, and not as a step', async () => {
    const before = steps()
    expect(moveContents()).toBe(true)
    await act(async () => checkbox('Move contents with baseplate').click())
    expect(moveContents()).toBe(false)
    expect(steps()).toEqual(before)
    // Another baseplate shows the same setting: it is the project's, not the baseplate's.
    await act(async () => {
      engine.addBaseplate({ ...PLATE, id: 'b', x: 420 })
      engine.select(['b'])
    })
    expect(checkbox('Move contents with baseplate').getAttribute('aria-checked')).toBe('false')
    // Undo takes back the baseplate, not the setting.
    await undo()
    expect(engine.getBaseplate('b')).toBeUndefined()
    expect(moveContents()).toBe(false)
  })
})
