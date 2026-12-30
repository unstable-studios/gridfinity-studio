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

const both = ['Slot has too many copies.', 'Cup has too many copies.']

/** Preview and Export with a bin for each width, named "Bin 1" and on, and what they say. */
async function open(widths: number[]): Promise<{
  /** What the sidebar says of builds, then what Export says. */
  said: () => [sidebar: string[], exporting: string[]]
  close: () => Promise<void>
}> {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  for (const [i, widthUnits] of widths.entries()) {
    const id = 'abcdef'[i]
    engine.createGroup({
      id,
      x: i * 100_000,
      y: 0,
      width: widthUnits * 42,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: '', stroke: '', strokeWidth: 1 },
      metadata: { type: 'bin', name: `Bin ${i + 1}`, widthUnits, depthUnits: 1, heightUnits: 3, hasLip: true } // prettier-ignore
    })
  }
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
  const toggleExport = (): Promise<void> =>
    act(async () =>
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Export'))!
        .click()
    )
  await toggleExport()
  return {
    said: () => [said('aside'), said('[role="dialog"]')],
    close: async () => {
      // It stays open for the next test otherwise.
      await toggleExport()
      await act(async () => root.unmount())
      engine.dispose()
      useProject.getState().clearAllBakeResults()
      document.body.replaceChildren()
    }
  }
}

const { setBakeStatus } = useProject.getState()

it('gives the reason for each bin that has one, in the sidebar and in Export', async () => {
  setBakeStatus('a', 'error', both[0])
  setBakeStatus('b', 'error', both[1])
  setBakeStatus('c', 'ready')
  const { said, close } = await open([1, 1, 1])
  expect(said()).toEqual([both, [both.join(' ')]])

  // Two bins with the same name, or none, can have the same reason.
  await act(async () => setBakeStatus('c', 'error', both[0]))
  expect(said()).toEqual([both, [both.join(' ')]])

  await act(async () => setBakeStatus('c', 'error'))
  const all = [...both, 'Couldn’t build Bin 3. Edit it in Design to try again.']
  expect(said()).toEqual([all, [all.join(' ')]])
  await close()
})

it('names every bin that is too large and every one that failed', async () => {
  for (const id of 'abcd') setBakeStatus(id, 'error')
  const { said, close } = await open([2000, 1, 3000, 1])
  const all = [
    'Bin 1 and Bin 3 are too large to build. Split them in Design, or make them smaller.',
    'Couldn’t build Bin 2 and Bin 4. Edit them in Design to try again.'
  ]
  expect(said()).toEqual([all, [all.join(' ')]])
  await close()
})
