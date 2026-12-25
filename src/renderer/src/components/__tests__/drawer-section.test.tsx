/**
 * @vitest-environment jsdom
 *
 * The drawer in the sidebar of baseplate mode, and a baseplate's padding (spec 014), on a real
 * engine with the undo history recording: what each control does, and that it is one step.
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

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useDrawerAlign } from '@/hooks/useDrawerAlign'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { useEngineState } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { NO_PADDING } from '../../../../shared/baseplates'
import BaseplateProperties from '../BaseplateProperties'
import DrawerSection from '../DrawerSection'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement

function Controls(): React.JSX.Element {
  useEngineUndoRedo(engine)
  const { selectedIds } = useEngineState()
  const plates = engine.getAllBaseplates()
  const selected = plates.filter((plate) => selectedIds.includes(plate.id))
  return (
    <>
      <DrawerSection engine={engine} plates={plates} />
      {selected.length > 0 && <BaseplateProperties engine={engine} baseplates={selected} />}
    </>
  )
}

beforeEach(async () => {
  useDrawerAlign.setState({ across: 'center', deep: 'middle' })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  engine.setBaseplateMode(true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Controls />
      </LayoutEngineCtx.Provider>
    )
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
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
  const both =
    'Less its clearance, the drawer is smaller than a 42 mm cell. ' +
    'The baseplate is larger than the drawer, less its clearance.'
  expect([reason('Fill drawer'), reason('Pad to drawer')]).toEqual([both, both])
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
