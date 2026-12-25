/**
 * @vitest-environment jsdom
 *
 * The drawer that Auto-arrange packs into: the project's, until another size is typed.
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { AutoArrangeDialog } from '../AutoArrangeDialog'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <AutoArrangeDialog open onOpenChange={() => {}} />
      </LayoutEngineCtx.Provider>
    )
  )
  const drawer = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Drawer')!
  await act(async () => drawer.click())
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const field = (label: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!
const sizes = (): number[] =>
  ['Drawer width', 'Drawer depth'].map((label) => parseFloat(field(label).textContent!))
const setDrawer = (width: number, depth: number): Promise<void> =>
  act(async () => engine.setDrawer({ x: 0, y: 0, width, depth, clearance: 0.5 }))

it('starts at the project’s drawer, and at 400 × 300 without one', async () => {
  expect(sizes()).toEqual([400, 300])
  await setDrawer(300.4, 200)
  expect(sizes()).toEqual([300.4, 200])
})

it('keeps a size that was entered until the project’s drawer changes', async () => {
  await setDrawer(320, 200)
  const wheel = new WheelEvent('wheel', { deltaY: -1, bubbles: true, cancelable: true })
  await act(async () => field('Drawer width').dispatchEvent(wheel))
  expect(sizes()).toEqual([321, 200])
  expect(engine.getDrawer()).toMatchObject({ width: 320 })
  await setDrawer(500, 200)
  expect(sizes()).toEqual([500, 200])
})
