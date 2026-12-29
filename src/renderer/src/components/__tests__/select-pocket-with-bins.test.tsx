/**
 * @vitest-environment jsdom
 *
 * A pocket or a pattern selected in the sidebar with Ctrl+click, together with its bin and
 * another: a drag by it moves them all, on a real engine with Konva's own drag.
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

import Konva from 'konva'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { createEmptyProject } from '../../../../shared/types/project'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const U = 42
const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

let engine: LayoutEngine
let root: Root
let list: HTMLElement

function addBin(id: string, x: number): void {
  const metadata = { type: 'bin', name: id, widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id, x, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
}

beforeEach(async () => {
  const container = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  engine = createLayoutEngine()
  engine.mount(container)
  useProject.setState({ project: createEmptyProject('Bins') })
  addBin('one', 0)
  addBin('two', 3 * U)
  engine.addShape({ ...style, id: 'pocket', type: 'rect', x: 20, y: 20, width: 6, height: 6, groupId: null }) // prettier-ignore
  engine.addToGroup('pocket', 'one')
  list = document.body.appendChild(document.createElement('div'))
  root = createRoot(list)
  const ref = { current: null }
  const mode = { mode: 'layout', setMode: () => undefined, activeTool: 'select', setActiveTool: () => undefined } as const // prettier-ignore
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={mode}>
        <LayoutEngineCtx.Provider
          value={{ engine, containerRef: ref, sidebarRef: ref, gestureRef: ref }}
        >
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
})

/** The rows of the lists: the two bins, and then the pocket, under the patterns of it. */
const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('button[aria-pressed]')]
const ctrlClick = (row: number): Promise<void> =>
  act(async () => {
    rows()[row].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
  })
const drag = (id: string, dx: number): Promise<void> =>
  act(async () => {
    const stage = Konva.stages.at(-1)!
    const node = stage.findOne((one: Konva.Node) => one.id() === id)!
    const { x, y } = node.getAbsolutePosition()
    const to = x + dx * stage.scaleX()
    stage.setPointersPositions({ clientX: x, clientY: y })
    node.startDrag()
    for (const clientX of [(x + to) / 2, to]) {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY: y }))
    }
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: to, clientY: y }))
  })

/** Copies along one side, `pitch` mm apart, of a pocket or of another pattern. */
const addPattern = (id: string, sourceId: string, direction: { x: number; y: number }): boolean =>
  engine.addPattern({
    id,
    sourceId,
    groupId: 'one',
    axes: [{ direction, count: 2, spacing: { mode: 'pitch', value: 15, measure: 'center' } }]
  })

it.each([
  ['a pocket', 0, 2, 'pocket'],
  ['a pattern', 1, 2, 'inner'],
  ['a pattern of a pattern', 2, 2, 'outer'],
  ['the pattern in a pattern', 2, 3, 'outer']
])('moves %s with the bins it was selected with', async (_, patterns, row, grabbed) => {
  await act(async () => {
    if (patterns > 0) addPattern('inner', 'pocket', { x: 1, y: 0 })
    if (patterns > 1) addPattern('outer', 'inner', { x: 0, y: 1 })
  })
  expect(rows()).toHaveLength(3 + patterns)
  const before = engine.getShape('pocket')

  await ctrlClick(row)
  await ctrlClick(0)
  await ctrlClick(1)
  expect(engine.getSelectedIds().sort()).toEqual(['one', 'two'])
  await drag(grabbed, U)

  expect(engine.getAllGroups().map(({ x }) => x)).toEqual([U, 4 * U])
  expect(engine.getShape('pocket'), 'in its place in its bin').toEqual(before)
})
