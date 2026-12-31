/**
 * @vitest-environment jsdom
 *
 * Delete selected in the properties panel, pressed in the real panel on a real engine: the panel
 * shows it under the properties of each kind of selection, and it removes what is selected as one
 * undo step.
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
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { DRAWER_ID, NO_PADDING } from '../../../../shared/baseplates'
import { COMMAND_NAMES, PANEL_NAMES, SECTION_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement

/** The panel as the app mounts it, with the history recording. */
function Panel(): React.JSX.Element {
  useEngineUndoRedo(engine)
  return <PropertiesSidebar />
}

beforeEach(async () => {
  useProject.setState({ project: createEmptyProject('Delete') })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const bin = { type: 'bin', name: 'Bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id: 'bin', x: 0, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata: bin }) // prettier-ignore
  engine.addShape({ ...style, id: 'pocket', type: 'rect', x: 20, y: 42, width: 10, height: 10, groupId: null, metadata: { name: 'Pocket' } }) // prettier-ignore
  engine.addToGroup('pocket', 'bin')
  engine.addBaseplate({ id: 'plate', x: 0, y: 420, widthUnits: 2, depthUnits: 2, padding: NO_PADDING, features: [] }) // prettier-ignore
  engine.setDrawer({ x: 0, y: 420, width: 300, depth: 200, clearance: 0.5 })

  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
        <Panel />
      </LayoutEngineCtx.Provider>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  useProject.setState({ project: null })
  document.body.replaceChildren()
})

const panel = (): HTMLElement | null =>
  host.querySelector(`section[aria-label="${PANEL_NAMES.properties}"]`)
/** The buttons in the panel with this accessible name. */
const buttons = (name: string): HTMLElement[] =>
  [...(panel()?.querySelectorAll<HTMLElement>('button, [role="button"]') ?? [])].filter(
    (one) => (one.getAttribute('aria-label') ?? one.textContent.trim()) === name
  )
/** Whether the layout has this bin, shape or baseplate, or the drawer for the drawer's id. */
const has = (id: string): boolean =>
  id === DRAWER_ID
    ? engine.getDrawer() !== null
    : Boolean(engine.getGroup(id) ?? engine.getShape(id) ?? engine.getBaseplate(id))
const ALL = ['bin', 'pocket', 'plate', DRAWER_ID]

it('is closed, with no button, while nothing is selected', () => {
  expect(panel()).toBeNull()
})

it.each([
  ['a baseplate, in baseplate mode', 'plate', SECTION_NAMES.baseplateProperties],
  ['the drawer, in baseplate mode', DRAWER_ID, SECTION_NAMES.drawerProperties],
  ['a bin', 'bin', SECTION_NAMES.binProperties],
  ['a pocket', 'pocket', SECTION_NAMES.shapeProperties]
])('removes %s, and one undo brings it back', async (_, id, title) => {
  await act(async () => {
    engine.setBaseplateMode(id === 'plate' || id === DRAWER_ID)
    engine.select([id])
  })
  const steps = useUndoRedo.getState().history.labels.length
  // The properties of that kind of selection, with one Delete selected button under them.
  expect(panel()!.textContent).toContain(title)
  const [button, ...others] = buttons(COMMAND_NAMES.deleteSelected)
  expect(button).toBeDefined()
  expect(others).toEqual([])
  expect([...panel()!.querySelectorAll('button')].at(-1), 'it is the last control').toBe(button)

  const before = engine.toSnapshot()
  await act(async () => button.click())
  expect(has(id)).toBe(false)
  // What else is in the layout stays. A bin takes the pocket in it along.
  const gone = id === 'bin' ? ['bin', 'pocket'] : [id]
  expect(ALL.filter(has)).toEqual(ALL.filter((one) => !gone.includes(one)))
  expect(panel(), 'nothing is selected, so the panel closes').toBeNull()
  expect(useUndoRedo.getState().history.labels, 'it is one step').toHaveLength(steps + 1)

  await act(async () => useUndoRedo.getState().undo())
  expect(has(id)).toBe(true)
  expect(engine.toSnapshot()).toEqual(before)
})

it('names the step for the drawer, and offers nothing else under its properties', async () => {
  await act(async () => engine.select([DRAWER_ID]))
  expect(engine.getBaseplateMode(), 'selecting it starts work on baseplates').toBe(true)
  // Join and Arrange are for bins and pockets.
  expect(panel()!.textContent).not.toContain(SECTION_NAMES.join)
  expect(buttons(COMMAND_NAMES.joinBins)).toEqual([])
  expect(panel()!.querySelector('[role="group"][aria-label="Align"]')).toBeNull()
  expect(buttons(COMMAND_NAMES['align-left'])).toEqual([])
  await act(async () => buttons(COMMAND_NAMES.deleteSelected)[0].click())
  expect(useUndoRedo.getState().history.labels.at(-1)).toBe('Delete drawer')
  expect(engine.getBaseplateMode(), 'baseplates are still worked on').toBe(true)
})
