/**
 * @vitest-environment jsdom
 *
 * The keyboard in the properties panel, when the control it is on its way to goes before it
 * arrives: the control now in that place takes it, and it is not left on nothing.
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
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { PANEL_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
let host: HTMLElement

beforeEach(async () => {
  useProject.setState({ project: createEmptyProject('Focus') })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const bin = { type: 'bin', name: 'Bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id: 'bin', x: 0, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata: bin }) // prettier-ignore
  engine.addShape({ ...style, id: 'pocket', type: 'rect', x: 20, y: 42, width: 10, height: 10, groupId: null, metadata: { name: 'Pocket' } }) // prettier-ignore
  engine.addToGroup('pocket', 'bin')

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
        <PropertiesSidebar />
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

const panel = (): HTMLElement =>
  host.querySelector<HTMLElement>(`section[aria-label="${PANEL_NAMES.properties}"]`)!
/** The number fields in the panel, which are buttons until they are typed in. */
const numberFields = (): HTMLElement[] => [
  ...panel().querySelectorAll<HTMLElement>('button[data-numeric-field]')
]
/** Long enough for a timer set for the next moment to have run. */
const aMoment = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

it('gives the keyboard to the control in its place when the one it was going to has gone', async () => {
  await act(async () => engine.select(['pocket']))
  const fields = numberFields()
  const [from, to] = [fields.at(-2)!, fields.at(-1)!]
  await act(async () => from.focus())
  expect(document.activeElement).toBe(from)

  // Tab: focus leaves the one field for the other. Before it arrives the panel shows another
  // selection's controls, so both fields are gone and focus is on nothing.
  await act(async () => {
    from.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }))
    engine.select(['bin'])
  })
  expect(from.isConnected).toBe(false)
  expect(to.isConnected).toBe(false)

  await aMoment()
  expect(document.activeElement, 'not left on nothing').not.toBe(document.body)
  expect(panel().contains(document.activeElement)).toBe(true)
})

it('leaves the keyboard on the control it arrives at', async () => {
  await act(async () => engine.select(['pocket']))
  const fields = numberFields()
  const [from, to] = [fields.at(-2)!, fields.at(-1)!]
  await act(async () => from.focus())
  await act(async () => to.focus())
  await aMoment()
  expect(document.activeElement).toBe(to)
})
