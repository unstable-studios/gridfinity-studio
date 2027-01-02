/**
 * @vitest-environment jsdom
 *
 * What is too big for the print bed, under the printer: each on its own line, with the button
 * that splits it and the one to place cuts by hand, or what to do in Design when it can't be cut.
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

import { act, createRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import { setBedChoice } from '@/hooks/usePrintBed'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutGroup } from '@/layout-engine/types'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import TooBig from '../left-panel/TooBig'
import { NO_PADDING } from '../../../../shared/baseplates'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const bin = (name: string, x: number, widthUnits: number, depthUnits: number): LayoutGroup => ({
  id: name,
  x,
  y: depthUnits * 42,
  width: widthUnits * 42,
  height: depthUnits * 42,
  rotation: 0,
  childIds: [],
  style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
  metadata: { name, widthUnits, depthUnits, heightUnits: 3, hasLip: false }
})

let engine: LayoutEngine
let root: Root
let history: ReturnType<typeof useEngineUndoRedo>

/** The window's undo. */
function History(): null {
  const now = useEngineUndoRedo(engine)
  useEffect(() => {
    history = now
  })
  return null
}

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  root = createRoot(document.body.appendChild(document.createElement('div')))
  const nothing = (): void => undefined
  const review = { mode: 'review', setMode: nothing, activeTool: null, setActiveTool: nothing } as const // prettier-ignore
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={review}>
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <History />
          <TooBig focusAfter={createRef()} />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
})

afterEach(async () => {
  await act(async () => setBedChoice(null))
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const lines = (): string[] =>
  [...document.querySelectorAll('li')].map((li) => li.textContent.replace('⚠', ''))
const show = async (side: number, ...bins: LayoutGroup[]): Promise<void> =>
  act(async () => {
    bins.forEach((one) => engine.createGroup(one))
    setBedChoice({ bed: { width: side, depth: side }, printer: null })
  })

it('splits each bin into the fewest pieces that fit, as one change', async () => {
  await show(180, bin('Long', 0, 5, 2), bin('Small', 300, 2, 2), bin('Wide', 500, 5, 5))
  expect(lines()).toEqual([
    'Long is larger than the print bed.Split into 2 pieces that fitPlace cuts',
    'Wide is larger than the print bed.Split into 4 pieces that fitPlace cuts'
  ])
  await act(async () => document.querySelector('button')!.click())
  expect(engine.getAllGroups()).toHaveLength(4)
  expect(lines()).toHaveLength(1)
  await act(async () => history.undo())
  expect(engine.getGroup('Long')).toBeDefined()
  expect(lines()).toHaveLength(2)
})

it('has only Place cuts where no split fits, and nothing for a bin that can’t be cut', async () => {
  // Not even one unit, 41.5 mm, fits a bed this small.
  await show(40, bin('Two', 0, 2, 1), bin('One', 200, 1, 1))
  expect(lines()).toEqual([
    'Two is larger than the print bed.Place cuts',
    'One is larger than the print bed. Make it smaller in Design.'
  ])
  expect(document.querySelectorAll('button')).toHaveLength(1)
})

it('sends a baseplate to Design, since it can’t be split', async () => {
  await show(180)
  await act(
    async () =>
    engine.addBaseplate({ id: 'plate', name: 'Base', x: 0, y: 0, widthUnits: 5, depthUnits: 5, padding: NO_PADDING, features: [] }) // prettier-ignore
  )
  expect(lines()).toEqual(['Base is larger than the print bed. Make it smaller in Design.'])
  expect(document.querySelectorAll('button')).toHaveLength(0)
})

it('says nothing with no printer', async () => {
  await show(180, bin('Long', 0, 5, 2))
  await act(async () => setBedChoice(null))
  expect(lines()).toEqual([])
})
