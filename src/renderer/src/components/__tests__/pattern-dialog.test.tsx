/**
 * @vitest-environment jsdom
 *
 * Create in the Pattern dialog, pressed while the pattern can't be made: the press is answered
 * with the warning, and makes nothing.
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
import { usePatternDialog } from '@/hooks/useEditCommands'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { NO_COPIES_TEXT } from '@/lib/pattern-edits'
import PatternDialog from '../PatternDialog'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root

/** The dialog as the app mounts it, with the history recording. */
function Host(): React.JSX.Element {
  useEngineUndoRedo(engine)
  return <PatternDialog />
}

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const bin = { type: 'bin', name: 'Bin', widthUnits: 4, depthUnits: 4, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id: 'bin', x: 0, y: 168, width: 168, height: 168, rotation: 0, childIds: [], style, metadata: bin }) // prettier-ignore
  engine.addShape({ ...style, id: 'pocket', type: 'rect', x: 20, y: 42, width: 10, height: 10, groupId: null, metadata: { name: 'Pocket' } }) // prettier-ignore
  engine.addToGroup('pocket', 'bin')
  engine.select(['pocket'])

  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Host />
      </LayoutEngineCtx.Provider>
    )
  )
  await act(async () => usePatternDialog.setState({ sourceId: 'pocket' }))
})

afterEach(async () => {
  await act(async () => usePatternDialog.setState({ sourceId: null }))
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]')
const button = (name: string): HTMLButtonElement =>
  [...dialog()!.querySelectorAll('button')].find((one) => one.textContent === name)!
/** What the dialog's status region says, which is announced when it changes. */
const status = (): string => dialog()!.querySelector('[role="status"]')!.textContent
/** One fewer copy along X, with the arrow key in the field, which opens for it. */
const oneFewerAlongX = async (): Promise<void> => {
  await act(async () => dialog()!.querySelector<HTMLElement>('button[aria-label^="Count X, "]')!.click()) // prettier-ignore
  await act(async () => {
    const init = { key: 'ArrowDown', bubbles: true, cancelable: true }
    dialog()!
      .querySelector('input[aria-label="Count X"]')!
      .dispatchEvent(new KeyboardEvent('keydown', init))
  })
  await act(async () => {
    const init = { key: 'Enter', bubbles: true, cancelable: true }
    dialog()!
      .querySelector('input[aria-label="Count X"]')!
      .dispatchEvent(new KeyboardEvent('keydown', init))
  })
}

it('answers Create with the warning while the pattern can’t be made, and makes nothing', async () => {
  // Two copies along X to start with, which can be made.
  expect(status()).toBe('')
  await oneFewerAlongX()
  expect(status()).toContain(NO_COPIES_TEXT)

  const create = button('Create')
  // Not dimmed: a form's own button answers when it is pressed.
  expect(create.disabled).toBe(false)
  expect(create.hasAttribute('aria-disabled')).toBe(false)
  const steps = useUndoRedo.getState().history.labels.length
  const before = JSON.stringify(engine.toSnapshot())
  await act(async () => create.focus())
  await act(async () => create.click())

  // Nothing is made, nothing is recorded, and the dialog stays.
  expect(engine.getPatterns()).toEqual([])
  expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  expect(useUndoRedo.getState().history.labels.length).toBe(steps)
  expect(dialog()).not.toBeNull()
  // The answer: the keyboard is on the warning, which shows it and has a screen reader read it.
  const warning = document.activeElement as HTMLElement
  expect(warning).not.toBe(create)
  expect(warning.textContent).toContain(NO_COPIES_TEXT)
  expect(dialog()!.querySelector('[role="status"]')!.contains(warning)).toBe(true)
  expect(create.getAttribute('aria-describedby')).toBe(warning.id)
})

it('makes the pattern when it can be made, as one undo step', async () => {
  const steps = useUndoRedo.getState().history.labels.length
  await act(async () => button('Create').click())
  expect(dialog()).toBeNull()
  expect(engine.getPatterns()).toHaveLength(1)
  expect(useUndoRedo.getState().history.labels.length).toBe(steps + 1)
})
