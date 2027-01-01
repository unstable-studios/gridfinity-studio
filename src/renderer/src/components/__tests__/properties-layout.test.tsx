/**
 * @vitest-environment jsdom
 *
 * How the Properties panel is laid out: its heading and Delete selected in place, the fields
 * between them the one part that scrolls, and where it ends when History is open.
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
import { useHintHeight } from '@/hooks/useHintHeight'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import {
  EDGE_GAP,
  HISTORY_EDGE_GAP,
  HISTORY_PANEL_FOOT,
  HISTORY_PANEL_MAX_HEIGHT,
  HISTORY_PANEL_WIDTH,
  SIDE_PANEL_WIDTH,
  propertiesMaxHeight
} from '@/lib/window-layout'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { COMMAND_NAMES, PANEL_NAMES, SECTION_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import HistoryPanel from '../HistoryPanel'
import LeftPanel from '../left-panel/LeftPanel'
import PropertiesSidebar from '../PropertiesSidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement
const refs = {
  containerRef: { current: null },
  sidebarRef: { current: null as HTMLDivElement | null },
  gestureRef: { current: null }
}

beforeEach(async () => {
  localStorage.clear()
  useOutlineHidden.setState({ hidden: false, said: '' })
  useProject.setState({ project: createEmptyProject('Layout') })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const bin = { type: 'bin', name: 'Bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id: 'bin', x: 0, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata: bin }) // prettier-ignore
  for (const [id, x] of [
    ['a', 20],
    ['b', 50]
  ] as const) {
    engine.addShape({ ...style, id, type: 'rect', x, y: 42, width: 10, height: 10, groupId: null, metadata: { name: id } }) // prettier-ignore
    engine.addToGroup(id, 'bin')
  }

  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
        <LeftPanel>
          <button type="button">Set size</button>
          <div tabIndex={0} data-row="bin">
            Bin
          </div>
        </LeftPanel>
        <PropertiesSidebar />
        <HistoryPanel />
      </LayoutEngineCtx.Provider>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  useProject.setState({ project: null })
  useUndoRedo.setState({ historyOpen: false, historyPanelHeight: 0 })
  useHintHeight.setState({ height: 0 })
  useOutlineHidden.setState({ hidden: false, said: '' })
  document.body.replaceChildren()
})

const panel = (): HTMLElement =>
  host.querySelector<HTMLElement>(`section[aria-label="${PANEL_NAMES.properties}"]`)!
const headingPlace = (): HTMLElement => panel().querySelector('[data-properties-heading]')!
const fields = (): HTMLElement => panel().querySelector('[data-properties-fields]')!
const remove = (): HTMLButtonElement =>
  [...panel().querySelectorAll('button')].find(
    (one) => one.textContent === COMMAND_NAMES.deleteSelected
  )!
const titles = (within: HTMLElement): string[] =>
  [...within.querySelectorAll('p.uppercase')].map((one) => one.textContent)
const select = (...ids: string[]): Promise<void> => act(async () => engine.select(ids))

it('has the heading over the fields and Delete selected under them, and only the fields scroll', async () => {
  await select('bin')
  // Three parts, in this order.
  expect([...panel().children]).toEqual([
    headingPlace(),
    fields(),
    remove().closest('section > div')
  ])
  expect(titles(headingPlace())).toEqual([SECTION_NAMES.binProperties])
  expect(titles(fields()), 'the heading is not among the fields').not.toContain(
    SECTION_NAMES.binProperties
  )
  expect(fields().contains(remove()), 'nor is Delete selected').toBe(false)
  expect(fields().querySelector('[data-numeric-field]'), 'the fields are').not.toBeNull()
  // The fields are the part that scrolls, and gives way when the panel is short.
  expect(fields().className).toContain('panel-scroll')
  expect(fields().className).toContain('min-h-0')
  expect(panel().className).not.toContain('panel-scroll')
  for (const part of [headingPlace(), remove().closest('section > div')!]) {
    expect(part.className, 'the two that stay keep their height').toContain('flex-none')
  }
  // Every button of the panel is still reached in order, Delete selected last.
  expect([...panel().querySelectorAll('button')].at(-1)).toBe(remove())
})

it('has one heading for each kind of selection, the title of its first fields', async () => {
  const headings: string[][] = []
  for (const ids of [['bin'], ['a'], ['a', 'b']]) {
    await select(...ids)
    headings.push(titles(headingPlace()))
  }
  expect(headings).toEqual([
    [SECTION_NAMES.binProperties],
    [SECTION_NAMES.shapeProperties],
    ['2 shapes selected']
  ])
})

it('keeps the title of a whole group’s members among the fields, under the group’s heading', async () => {
  await act(async () => void engine.groupItems(['a', 'b']))
  await select(...engine.selectionFor('a'))
  expect(titles(headingPlace())).toEqual([SECTION_NAMES.groupProperties])
  expect(titles(fields())).toContain('2 shapes selected')
})

it('ends above the History panel while that is open, by how tall History is', async () => {
  await select('bin')
  const { top, right, width } = panel().style
  expect([top, right, width], 'at the canvas’s upper right').toEqual(
    [EDGE_GAP, EDGE_GAP, SIDE_PANEL_WIDTH].map((px) => `${px}px`)
  )
  expect(panel().style.maxHeight, 'above the hint and the History button').toBe(
    propertiesMaxHeight(0)
  )

  await act(async () => useUndoRedo.setState({ historyOpen: true }))
  const history = host.querySelector<HTMLElement>(`section[aria-label="${PANEL_NAMES.history}"]`)!
  // jsdom lays nothing out: the panel measures 0 until it is told otherwise.
  expect(useUndoRedo.getState().historyPanelHeight).toBe(0)
  expect(panel().style.maxHeight).toBe(propertiesMaxHeight(0))
  expect(
    [history.style.right, history.style.bottom, history.style.width],
    'History is over its button'
  ).toEqual([HISTORY_EDGE_GAP, HISTORY_PANEL_FOOT, HISTORY_PANEL_WIDTH].map((px) => `${px}px`))
  expect(history.style.maxHeight, 'History leaves Properties room in a short window').toBe(
    HISTORY_PANEL_MAX_HEIGHT
  )
  await act(async () => useUndoRedo.setState({ historyPanelHeight: 180 }))
  expect(panel().style.maxHeight).toBe(propertiesMaxHeight(180))
  expect(propertiesMaxHeight(180)).not.toBe(propertiesMaxHeight(0))

  await act(async () => useUndoRedo.setState({ historyOpen: false }))
  expect(useUndoRedo.getState().historyPanelHeight, 'History closed measures nothing').toBe(0)
  expect(panel().style.maxHeight).toBe(propertiesMaxHeight(0))
})

it('ends above the hint as it is drawn, when the hint takes more lines than it keeps room for', async () => {
  await select('bin')
  expect(panel().style.maxHeight).toBe(propertiesMaxHeight(0))
  await act(async () => useHintHeight.setState({ height: 120 }))
  expect(panel().style.maxHeight).toBe(propertiesMaxHeight(0, 120))
  expect(propertiesMaxHeight(0, 120)).not.toBe(propertiesMaxHeight(0))
})

it('scrolls a new element for each selection, so its fields start at their top', async () => {
  await select('a')
  const first = fields()
  // The same selection, changed: the fields stay, with how far they are scrolled.
  await act(async () => engine.updateShape('a', { x: 22 }))
  expect(fields()).toBe(first)
  // Another in its place, with the panel open throughout, and one more added to it.
  await select('b')
  const second = fields()
  expect(second).not.toBe(first)
  expect(first.isConnected).toBe(false)
  await select('b', 'a')
  expect(fields()).not.toBe(second)
})

it('gives the keyboard to Show outline when it closes with the outline hidden', async () => {
  const row = host.querySelector<HTMLElement>('[data-row="bin"]')!
  // The row had the keyboard before Properties did, and is hidden with the outline after: it is
  // still on the page, and takes no keyboard.
  await act(async () => row.focus())
  expect(document.activeElement).toBe(row)
  await select('bin')
  await act(async () => remove().focus())
  await act(async () => useOutlineHidden.getState().setHidden(true))
  await act(async () => engine.clearSelection())
  expect(host.querySelector(`section[aria-label="${PANEL_NAMES.properties}"]`)).toBeNull()
  const toggle = host.querySelector<HTMLElement>('[data-outline-toggle]')!
  expect(toggle.getAttribute('aria-label')).toBe(COMMAND_NAMES.showOutline)
  expect(document.activeElement).toBe(toggle)
})

it('gives it to the first control listed when the outline shows', async () => {
  await select('bin')
  await act(async () => remove().focus())
  await act(async () => engine.clearSelection())
  expect(document.activeElement?.textContent).toBe('Set size')
})
