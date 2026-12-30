/**
 * @vitest-environment jsdom
 *
 * The drawer in the sidebar of baseplate mode, and the numbers of a baseplate (spec 014), on a
 * real engine with the undo history recording: what each control does, and that it is one step.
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

import { act, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModeCtx, type ActiveTool, type AppModeContext } from '@/hooks/useAppMode'
import { useBaseplateCommands } from '@/hooks/useBaseplateCommands'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import type { EditCommands } from '@/hooks/useEditCommands'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { useEngineState } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { addBaseplate, renameBaseplates, resizeBaseplate, setFeatureField } from '@/lib/baseplates'
import { finishFields } from '@/lib/pending-commits'
import { removeItems } from '@/lib/remove-items'
import { NO_PADDING } from '../../../../shared/baseplates'
import { COMMAND_NAMES } from '../../../../shared/names'
import BaseplateProperties from '../properties/BaseplateProperties'
import { DeleteSelected } from '../properties/DeleteSelected'
import DrawerSection from '../left-panel/DrawerSection'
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

/** Takes the fields away, as leaving baseplate mode does. The history goes on recording. */
let hideFields: () => void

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
  const { selectedIds } = useEngineState()
  const plates = engine.getAllBaseplates()
  const selected = plates.filter((plate) => selectedIds.includes(plate.id))
  if (!isShown) return null
  return (
    <>
      <DrawerSection />
      {selected.length > 0 && <BaseplateProperties engine={engine} baseplates={selected} />}
      {/* The panel puts its Delete selected button under them. */}
      {selected.length > 0 && <DeleteSelected engine={engine} ids={selectedIds} />}
    </>
  )
}

beforeEach(async () => {
  // A scroll is over once it has been quiet for a while. A slow test run must not end it.
  vi.useFakeTimers()
  useDrawerAlign.setState({ across: 'center', deep: 'middle' })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  engine.setBaseplateMode(true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={TOOLS}>
        <LayoutEngineCtx.Provider value={{ engine } as never}>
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
  document.body.replaceChildren()
  vi.useRealTimers()
})

const button = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll('button')].find((one) => one.textContent === label)!
const press = (label: string): Promise<void> => act(async () => button(label).click())
const undo = (): Promise<void> => act(async () => useUndoRedo.getState().undo())
/** What a control that can't be used says about it. */
const reason = (label: string): string | null | undefined => {
  const control = button(label)
  const noteId = control.getAttribute('aria-disabled') && control.getAttribute('aria-describedby')
  return noteId ? document.getElementById(noteId)?.textContent : null
}
const scroll = (label: string): Promise<void> =>
  act(async () => {
    const field = host.querySelector(`[aria-label^="${label}"]`)!
    field.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true, cancelable: true }))
  })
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

it('can do nothing without a drawer, and says why', async () => {
  const why = 'Add a drawer to align and fill it.'
  expect([reason('Fill drawer'), reason('Pad to drawer')]).toEqual([why, why])
  expect(button('Left').disabled).toBe(true)
  await press('Fill drawer')
  expect(engine.getAllBaseplates()).toEqual([])
  expect(picked).not.toHaveBeenCalled()
})

it('fills the drawer and ends with the Select tool, as drawing a baseplate does', async () => {
  await press('Add drawer')
  await type('Drawer width', '300')
  await type('Drawer depth', '200')
  expect(picked).not.toHaveBeenCalled()
  await press('Fill drawer')
  const [filled] = engine.getAllBaseplates()
  expect(engine.getSelectedIds(), 'the new baseplate is selected').toEqual([filled.id])
  expect(picked.mock.calls, 'and Select is what moves it').toEqual([['select']])
  expect(engine.getBaseplateMode(), 'with baseplates still worked on').toBe(true)
  // Lining it up and padding it add nothing, and pick no tool.
  await press('Left')
  await press('Pad to drawer')
  expect(picked).toHaveBeenCalledTimes(1)
})

it('adds a drawer, sets its size, fills it and pads to it, one step each', async () => {
  await press('Add drawer')
  await type('Drawer width', '300')
  await type('Drawer depth', '200')
  expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  expect(reason('Pad to drawer')).toBe('Select a baseplate to pad.')

  await press('Fill drawer')
  expect(engine.getAllBaseplates()).toMatchObject([{ widthUnits: 7, depthUnits: 4 }])
  expect(engine.getGridConfig().origin).toEqual({ x: 3, y: -16 })
  const filled = engine.toSnapshot()
  await press('Pad to drawer')
  const padding = { left: 2.5, right: 2.5, front: 15.5, back: 15.5 }
  expect(engine.getAllBaseplates()).toMatchObject([{ padding }])
  expect(useUndoRedo.getState().history.labels.slice(-5)).toEqual([
    'Add drawer',
    'Change drawer',
    'Change drawer',
    'Add Baseplate 1',
    'Pad Baseplate 1'
  ])

  await undo()
  expect(engine.toSnapshot()).toEqual(filled)
  await undo()
  // The baseplate and the grid, together.
  expect(engine.getAllBaseplates()).toEqual([])
  expect(engine.getGridConfig().origin).toEqual({ x: 0, y: 0 })

  await press('Delete drawer')
  expect(engine.getDrawer()).toBeNull()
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
  expect(reason('Fill drawer')).toBe(
    'No 42 mm cell fits in the drawer. Make the drawer larger or its clearance smaller.'
  )
  expect(reason('Pad to drawer')).toBe(
    'The baseplate doesn’t fit in the drawer. Remove cells or make the drawer larger.'
  )
})

it.each(['Fill drawer', 'Pad to drawer', 'Right', 'Delete drawer'])(
  'ends a size that is still being scrolled as its own step: %s',
  async (command) => {
    await act(async () => {
      engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
      engine.addBaseplate({ id: 'a', x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }) // prettier-ignore
      engine.select(['a'])
    })
    const before = steps().length
    await scroll('Drawer width')
    await scroll('Drawer width')
    await press(command)
    expect(steps()).toHaveLength(before + 2)
    expect(steps()[before]).toBe('Change drawer')
    await undo()
    expect(engine.getDrawer()).toMatchObject({ width: 302 })
  }
)

it('records a scroll of the padding as one step, for the baseplates it was made on', async () => {
  await act(async () => {
    for (const id of ['a', 'b']) {
      engine.addBaseplate({ id, x: 0, y: 0, widthUnits: 1, depthUnits: 1, padding: NO_PADDING, features: [] }) // prettier-ignore
    }
    engine.select(['a'])
  })
  const before = steps().length
  for (let i = 0; i < 6; i++) await scroll('Padding: left')
  expect(engine.getBaseplate('a')!.padding.left).toBe(3)
  expect(steps()).toHaveLength(before)
  // The other one next, before the first scroll has gone quiet.
  await act(async () => engine.select(['b']))
  await scroll('Padding: left')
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
  ['Drawer width', 300, '320', () => engine.getDrawer()!.width],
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
  const point = (type: string, clientX: number): Promise<void> =>
    act(async () => {
      const area = named().parentElement!.parentElement!.querySelector('span')!
      area.setPointerCapture = () => undefined
      area.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true, cancelable: true }))
    })
  const scrub = async (...to: number[]): Promise<void> => {
    await point('pointerdown', 0)
    for (const x of to) await point('pointermove', x)
    await point('pointerup', to.at(-1)!)
  }
  beforeEach(async () => {
    await act(async () => {
      engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
      engine.addBaseplate({ id: 'a', x: 0, y: 0, widthUnits: 2, depthUnits: 1, padding: { ...NO_PADDING, left: 300 }, features: [{ type: 'magnetHoles', diameter: 5, depth: 2 }] }) // prettier-ignore
      engine.select(['a'])
    })
  })

  it.each<[string, () => Promise<void>]>([
    // More than the history holds.
    ['an arrow key held down', async () => { await act(async () => named().click()); for (let i = 0; i < 60; i++) await key('ArrowUp') }], // prettier-ignore
    ['a typed value', async () => { await act(async () => named().click()); await write(typed); await key('Enter') }], // prettier-ignore
    ['a typed value and then arrow keys', async () => { await act(async () => named().click()); await write(typed); for (let i = 0; i < 5; i++) await key('ArrowUp'); await key('Enter') }], // prettier-ignore
    ['a scrub', () => scrub(8, 16, 40)],
    ['a scroll', async () => { for (let i = 0; i < 5; i++) await scroll(label) }] // prettier-ignore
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

  it('is no step when it ends where it began', async () => {
    const before = steps()
    await scrub(8, 40, 0)
    expect(steps()).toEqual(before)
    expect(value()).toBe(first)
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
      // Undo ends the selection, and the fields of a baseplate go with it.
      expect(named() === null).toBe(label !== 'Drawer width')
      if (named()) await point('pointerup', 8)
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
  const point = (type: string, clientX: number): Promise<void> =>
    act(async () => {
      area.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true, cancelable: true }))
    })
  await point('pointerdown', 0)
  await point('pointermove', -12)
  expect(engine.getBaseplate('a')).toMatchObject({ widthUnits: 3, cuts: { x: [2], y: [] } })
  await point('pointermove', 4)
  await point('pointerup', 4)
  expect(engine.getBaseplate('a')).toMatchObject({ widthUnits: 7, cuts })
})

describe('a size that is still being scrolled', () => {
  /** What is done next, before the scroll has gone quiet. */
  const NEXT: Array<[string, () => void]> = [
    ['deleting', () => removeItems(engine, ['a'])],
    ['deleting with the button', () => button(COMMAND_NAMES.deleteSelected).click()],
    ['a new name', () => renameBaseplates(engine, ['a'], 'New')],
    ['duplicating', () => commands.duplicate()],
    ['adding a drawer', () => button('Add drawer').click()],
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
    await scroll('Width')
    await scroll('Width')
  })

  it.each(NEXT)('is a step of its own before %s', async (_, next) => {
    const before = steps().length
    const scrolled = engine.toSnapshot()
    expect(engine.getBaseplate('a')!.widthUnits).toBe(6)
    await act(async () => next())
    expect(steps()).toHaveLength(before + 2)
    await undo()
    expect(engine.toSnapshot()).toEqual(scrolled)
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
    await scroll('Width')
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
  await scroll('Padding: left')
  expect(engine.getAllBaseplates().map(({ padding }) => padding.left)).toEqual([7, 7])
})
