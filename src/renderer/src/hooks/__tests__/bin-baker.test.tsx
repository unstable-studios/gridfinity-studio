/**
 * @vitest-environment jsdom
 *
 * Which bins Preview builds: one with too many grid cells never reaches the geometry worker,
 * where it would use up the memory every other bin needs too.
 */
import 'vitest-canvas-mock'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { CSGBinParams } from '../../../../shared/types/worker'
import { useBinBaker } from '../useBinBaker'
import { useProject } from '../useProject'

const bakePockets = vi.hoisted(() => vi.fn())
vi.mock('../useGeometryWorker', () => ({
  useGeometryWorker: () => ({ ready: true, bakePockets })
}))

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  vi.useFakeTimers()
  bakePockets.mockReset().mockResolvedValue({ warnings: [] })
})
afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
  useProject.getState().clearAllBakeResults()
})

function Baker(): null {
  useBinBaker(true)
  return null
}

it('builds no bin with too many cells, and builds it once it is smaller', async () => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const add = (id: string, widthUnits: number, depthUnits: number, x: number): void =>
    engine.createGroup({
      id,
      x,
      y: 0,
      width: widthUnits * 42,
      height: depthUnits * 42,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: { type: 'bin', widthUnits, depthUnits, heightUnits: 3, hasLip: true, name: id }
    })
  add('tray', 33, 32, 0)
  add('strip', 0.001, 1_000_000, 5000)
  add('small', 2, 2, 9000)
  const root = createRoot(document.createElement('div'))
  const render = async (): Promise<void> => {
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Baker />
        </LayoutEngineCtx.Provider>
      )
    )
    await act(async () => vi.advanceTimersByTimeAsync(1000))
  }
  const built = (): Array<string | undefined> =>
    bakePockets.mock.calls.map(([params]) => (params as CSGBinParams).name)

  await render()
  expect(built()).toEqual(['small'])
  expect(Object.fromEntries(useProject.getState().bakeStatus)).toEqual({
    tray: 'error',
    strip: 'error',
    small: 'ready'
  })

  const tray = engine.getGroup('tray')!
  await act(async () =>
    engine.updateGroup('tray', { metadata: { ...tray.metadata, widthUnits: 32 } })
  )
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(built()).toContain('tray')
  expect(useProject.getState().bakeStatus.get('tray')).toBe('ready')
  await act(async () => root.unmount())
  engine.dispose()
})
