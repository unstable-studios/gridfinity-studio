/**
 * @vitest-environment jsdom
 *
 * What Preview and Export say about bins that couldn't be built.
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
import { expect, it } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import ExportMenu from '../ExportMenu'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('gives the reason for each bin that has one, in the sidebar and in Export', async () => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  for (const [i, id] of ['a', 'b', 'c'].entries()) {
    engine.createGroup({
      id,
      x: i * 100,
      y: 0,
      width: 42,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: '', stroke: '', strokeWidth: 1 },
      metadata: { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
    })
  }
  const { setBakeStatus } = useProject.getState()
  setBakeStatus('a', 'error', 'Slot has too many copies.')
  setBakeStatus('b', 'error', 'Cup has too many copies.')
  setBakeStatus('c', 'ready')

  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const nothing = (): void => undefined
  const review = { mode: 'review', setMode: nothing, activeTool: null, setActiveTool: nothing } as const // prettier-ignore
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={review}>
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <aside>
            <Sidebar />
          </aside>
          <ExportMenu />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
  const said = (from: string): string[] =>
    [...document.querySelectorAll(`${from} p`)]
      .map((p) => p.textContent)
      .filter((text) => /copies|build/.test(text))
  await act(async () =>
    [...document.querySelectorAll('button')]
      .find((button) => button.textContent.includes('Export'))!
      .click()
  )
  const both = ['Slot has too many copies.', 'Cup has too many copies.']
  expect(said('aside')).toEqual(both)
  expect(said('[role="dialog"]')).toEqual([both.join(' ')])

  // Two bins with the same name, or none, can have the same reason.
  await act(async () => setBakeStatus('c', 'error', both[0]))
  expect(said('aside')).toEqual(both)
  expect(said('[role="dialog"]')).toEqual([both.join(' ')])

  await act(async () => setBakeStatus('c', 'error'))
  const all = [...both, 'Couldn’t build one or more bins. Edit them in Design to try again.']
  expect(said('aside')).toEqual(all)
  expect(said('[role="dialog"]')).toEqual([all.join(' ')])

  await act(async () => root.unmount())
  engine.dispose()
  useProject.getState().clearAllBakeResults()
  document.body.replaceChildren()
})
