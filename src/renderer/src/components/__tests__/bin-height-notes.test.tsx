/**
 * @vitest-environment jsdom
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import PropertiesSidebar from '../PropertiesSidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it.each([
  ['at the size limit', 1000],
  ['past the size limit', 1200]
])('a bin %s with a pocket too deep for it says both under its height', async (_, heightUnits) => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const style = { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  engine.createGroup({
    id: 'bin',
    x: 0,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style,
    metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits, hasLip: true }
  })
  engine.addShape({
    id: 'slot',
    type: 'rect',
    x: 42,
    y: 42,
    width: 10,
    height: 10,
    rotation: 0,
    ...style,
    groupId: null,
    metadata: { name: 'Slot', pocket: { clearance: 0.25, depth: 9000 } }
  })
  engine.addToGroup('slot', 'bin')
  engine.select(['bin'])
  const panel = document.body.appendChild(document.createElement('div'))
  const root = createRoot(panel)
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <PropertiesSidebar />
      </LayoutEngineCtx.Provider>
    )
  )

  const description = (field: string): string => {
    const control = panel.querySelector(`[aria-label^="${field}, "]`)!
    const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
    return ids.map((id) => document.getElementById(id)!.textContent).join(' ')
  }
  expect(description('Height')).toContain('Slot cuts through the bottom.')
  expect(description('Height')).toContain('A bin can be up to 100 × 100 units, 1,000 units high.')
  expect(description('Width')).toBe('')

  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})
