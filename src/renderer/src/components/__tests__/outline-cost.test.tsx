/**
 * @vitest-environment jsdom
 *
 * What the left panel's outline costs: it is worked out again when the layout or the closed rows
 * change, and not for a click that only selects, on either side of the project.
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
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { AppModeContext } from '@/hooks/useAppMode'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { useProject } from '@/hooks/useProject'
import { buildOutline } from '@/lib/outline'
import { DRAWER_ID, NO_PADDING } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/lib/outline', async (original) => {
  const actual = await original<typeof import('@/lib/outline')>()
  return { ...actual, buildOutline: vi.fn(actual.buildOutline) }
})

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

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  panel = document.body.appendChild(document.createElement('div'))
  useProject.setState({ project: createEmptyProject('Outline') })
  for (const [id, x] of [
    ['one', 0],
    ['two', 126]
  ] as const) {
    engine.createGroup({ id, x, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata: { type: 'bin', name: `Bin ${id}`, widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, hollow: false } }) // prettier-ignore
  }
  for (const [id, x, binId] of [
    ['a', 15, 'one'],
    ['b', 35, 'one'],
    ['c', 150, 'two']
  ] as const) {
    engine.addShape({ ...style, id, type: 'rect', x, y: 42, width: 10, height: 10, groupId: null, metadata: { name: id } }) // prettier-ignore
    engine.addToGroup(id, binId)
  }
  engine.setDrawer({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  engine.addBaseplate({ id: 'p1', name: 'First', x: 0, y: 300, widthUnits: 2, depthUnits: 1, padding: NO_PADDING, features: [] }) // prettier-ignore
  engine.select([])
  root = createRoot(panel)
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
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useOutlineOpen.getState().reset()
  localStorage.clear()
})

const built = (): number => vi.mocked(buildOutline).mock.calls.length
const selectedRows = (): string[] =>
  [...panel.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map(
    (row) => row.querySelector('[data-row-name]')!.textContent
  )
const row = (id: string): HTMLElement => panel.querySelector<HTMLElement>(`[data-row="${id}"]`)!
const click = async (target: HTMLElement, init: MouseEventInit = {}): Promise<void> =>
  act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
  })

it('is not worked out again for a change of selection alone', async () => {
  const before = built()
  expect(before).toBeGreaterThan(0)
  // On the canvas, by a row, with Shift, and back to nothing: the rows follow each time.
  await act(async () => engine.select(['a']))
  expect(selectedRows()).toEqual(['a'])
  await click(row('c'))
  expect(selectedRows()).toEqual(['c'])
  await click(row('a'), { shiftKey: true })
  expect(selectedRows()).toEqual(['a', 'b', 'c'])
  await act(async () => engine.select(['one', 'two']))
  expect(selectedRows()).toEqual(['Bin one', 'Bin two'])
  await act(async () => engine.select([]))
  expect(selectedRows()).toEqual([])
  // A baseplate and the drawer, on the canvas and by their rows: that starts work on
  // baseplates, and a bin's row ends it. What is worked on is no part of the outline either.
  await act(async () => engine.select(['p1']))
  expect(selectedRows()).toEqual(['First'])
  expect(engine.getBaseplateMode()).toBe(true)
  await act(async () => engine.select([DRAWER_ID]))
  expect(selectedRows()).toEqual(['Drawer'])
  await click(row('p1'))
  expect(selectedRows()).toEqual(['First'])
  await click(row(DRAWER_ID))
  expect(selectedRows()).toEqual(['Drawer'])
  await click(row('one'))
  expect(selectedRows()).toEqual(['Bin one'])
  expect(engine.getBaseplateMode()).toBe(false)
  expect(built(), 'none of that changed the layout').toBe(before)
})

it('is worked out again when the layout changes, and when a row opens or closes', async () => {
  let before = built()
  await act(async () => engine.removeShape('b'))
  expect(built()).toBeGreaterThan(before)
  expect(row('b')).toBeNull()

  before = built()
  await click(row('one').querySelector<HTMLElement>('[data-row-toggle]')!)
  expect(built()).toBeGreaterThan(before)
  expect(row('a')).toBeNull()
})
