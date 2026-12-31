/**
 * @vitest-environment jsdom
 *
 * The features in a baseplate's properties (spec 014), on a real engine with the undo history
 * recording: what is set saves and opens again, and each change is one step.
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
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { NO_PADDING, type BaseplateFeature } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import BaseplateProperties from '../properties/BaseplateProperties'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement

function Properties(): React.JSX.Element {
  useEngineUndoRedo(engine)
  return <BaseplateProperties engine={engine} baseplates={engine.getAllBaseplates()} />
}

const render = (): Promise<void> => act(async () => root.render(<Properties />))

beforeEach(async () => {
  const project = createEmptyProject()
  project.gridfinity.magnetHoles = { enabled: true, diameter: 5.9, depth: 0 }
  useProject.setState({ project })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  for (const id of ['a', 'b']) {
    const x = id === 'a' ? 0 : 420
    engine.addBaseplate({ id, x, y: 0, widthUnits: 2, depthUnits: 2, padding: NO_PADDING, features: [] }) // prettier-ignore
  }
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await render()
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const checkbox = (label: string): HTMLButtonElement =>
  [...host.querySelectorAll('label')]
    .find((one) => one.textContent === label)!
    .querySelector('button')!
const toggle = async (label: string): Promise<void> => {
  await act(async () => checkbox(label).click())
  await render()
}
const features = (id: string): BaseplateFeature[] => engine.getBaseplate(id)!.features
const savedErrors = (): unknown[] =>
  validateProject({ ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() }).errors

it('adds a feature to every selected baseplate as the project has it, in one step', async () => {
  // Settled in the order the features are listed, whichever came first.
  await toggle('Mounting screw holes')
  await toggle('Magnet holes')
  const drawer = { type: 'drawerScrewHoles', diameter: 3.4, headDiameter: 8, cells: 'all' }
  // A depth of 0 in the project's settings is no hole, and a file with one would not open.
  const magnets = { type: 'magnetHoles', diameter: 5.9, depth: 2.4 }
  expect(features('a')).toEqual([magnets, drawer])
  expect(features('b')).toEqual([magnets, drawer])
  expect(savedErrors()).toEqual([])

  await act(async () => useUndoRedo.getState().undo())
  expect([features('a'), features('b')]).toEqual([[drawer], [drawer]])
})

it('shows the settings only when every selected baseplate has the feature', async () => {
  engine.updateBaseplate('b', { features: [{ type: 'binScrewHoles', diameter: 4 }] })
  await render()
  const field = (): Element | null =>
    host.querySelector('[aria-label^="Bin screw holes: diameter"]')
  expect(checkbox('Bin screw holes').getAttribute('aria-checked')).toBe('mixed')
  expect(field()).toBeNull()
  await toggle('Bin screw holes')
  expect(field()!.textContent).toContain('Mixed')
  expect(features('b'), 'one that has it keeps its own').toEqual([
    { type: 'binScrewHoles', diameter: 4 }
  ])
  await toggle('Bin screw holes')
  expect([features('a'), features('b')]).toEqual([[], []])
})

it('sets a choice, and a size within what the field takes', async () => {
  await toggle('Mounting screw holes')
  const other = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Every other')!
  await act(async () => other.click())
  expect(features('a')[0]).toMatchObject({ cells: 'alternate' })
  await render()

  const type = async (value: string): Promise<void> => {
    const show = host.querySelector<HTMLElement>(
      '[aria-label^="Mounting screw holes: head diameter"]'
    )!
    await act(async () => show.click())
    const input = host.querySelector('input[aria-label="Mounting screw holes: head diameter"]')!
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    await render()
  }
  await type('7.25')
  expect(features('b')[0]).toMatchObject({ headDiameter: 7.25 })
  for (const [typed, taken] of [
    ['1000000', 50],
    ['-3', 0.5]
  ] as const) {
    // prettier-ignore
    await type(typed)
    expect(features('a')[0]).toMatchObject({ headDiameter: taken })
    expect(savedErrors()).toEqual([])
  }
})

it('says when holes are left out, and that a magnet blocks a screw', async () => {
  const notes = (): string[] =>
    [...host.querySelectorAll('[role="status"]')].map((one) => one.textContent ?? '')
  await toggle('Bin screw holes')
  expect(notes()).toEqual(['', '', ''])
  await toggle('Magnet holes')
  expect(notes()).toEqual(['', '', 'A solid magnet blocks the screw in its corner.'])
  const magnets = { type: 'magnetHoles' as const, diameter: 12, depth: 2.4 }
  await act(async () => engine.updateBaseplate('b', { features: [magnets] }))
  await render()
  expect(notes()[0]).toBe('Left out: too large for a cell.')
})
