/**
 * @vitest-environment jsdom
 *
 * Which bins Print builds: one with too many grid cells never reaches the geometry worker,
 * where it would use up the memory every other bin needs too.
 */
import 'vitest-canvas-mock'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { BuildCrash } from '@/lib/build-crash'
import type { CSGBaseplateParams, CSGBinParams } from '../../../../shared/types/worker'
import { useBinBaker } from '../useBinBaker'
import { useProject } from '../useProject'

const { bakePockets, bakeBaseplate } = vi.hoisted(() => ({
  bakePockets: vi.fn(),
  bakeBaseplate: vi.fn()
}))
vi.mock('../useGeometryWorker', () => ({
  useGeometryWorker: () => ({ ready: true, bakePockets, bakeBaseplate })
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
  bakeBaseplate.mockReset().mockResolvedValue({ warnings: [] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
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
  expect(useProject.getState().bakeStatus.has('tray'), 'no longer failed').toBe(false)
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(built()).toContain('tray')
  expect(useProject.getState().bakeStatus.get('tray')).toBe('ready')
  await act(async () => root.unmount())
  engine.dispose()
})

it('builds each baseplate again when it changes, except one with too many cells', async () => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const add = (id: string, widthUnits: number, x: number): void =>
    engine.addBaseplate({
      id,
      name: id,
      x,
      y: 0,
      widthUnits,
      depthUnits: 32,
      padding: { left: 0, right: 0, front: 0, back: 0 },
      features: []
    })
  add('floor', 33, 0)
  add('drawer', 32, 5000)
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Baker />
      </LayoutEngineCtx.Provider>
    )
  )
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  const built = (): CSGBaseplateParams[] => bakeBaseplate.mock.calls.map(([plate]) => plate)
  expect(built().map((plate) => plate.name)).toEqual(['drawer'])
  const { bakeStatus } = useProject.getState()
  expect(Object.fromEntries(bakeStatus)).toEqual({ floor: 'error', drawer: 'ready' })

  const features = [{ type: 'binScrewHoles' as const, diameter: 3 }]
  await act(async () => engine.updateBaseplate('drawer', { features }))
  expect(useProject.getState().bakeStatus.has('drawer'), 'out of date at once').toBe(false)
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(built().at(-1)).toMatchObject({ name: 'drawer', baseUnit: 42, features })

  await act(async () => engine.removeBaseplate('drawer'))
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(useProject.getState().bakeResults.has('drawer')).toBe(false)
  await act(async () => root.unmount())
  engine.dispose()
})

it.each([
  ['names the pattern when a bin with too many copies crashes', new BuildCrash('memory access out of bounds'), 'Couldn’t build grid. Too many overlapping copies of Slot can cause this. Use fewer copies, or space them farther apart.'], // prettier-ignore
  ['gives no reason when the build was called off', new Error('Nothing is left of the bin after cutting its pockets.'), undefined] // prettier-ignore
])('%s, and builds the other bins', async (_, failure, reason) => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  for (const id of ['grid', 'other']) {
    engine.createGroup({
      id,
      x: id === 'grid' ? 0 : 200,
      y: 84,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: {
        type: 'bin',
        widthUnits: 2,
        depthUnits: 2,
        heightUnits: 3,
        hasLip: true,
        name: id
      }
    })
  }
  const slot = { id: 'slot', type: 'rect', x: 10, y: 40, width: 5, height: 5, rotation: 0 }
  const look = { fill: '#bbbbbb', stroke: '#000000', strokeWidth: 1, groupId: null }
  engine.addShape({ ...slot, ...look, metadata: { name: 'Slot' } } as LayoutShape)
  engine.addToGroup('slot', 'grid')
  const spacing = { mode: 'pitch' as const, value: 0.1, measure: 'center' as const }
  const axes: LayoutPattern['axes'] = [{ direction: { x: 1, y: 0 }, count: 600, spacing }]
  expect(engine.addPattern({ id: 'row', sourceId: 'slot', groupId: null, axes })).toBe(true)

  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  bakePockets.mockImplementation(({ pockets }: CSGBinParams) =>
    pockets.length > 500 ? Promise.reject(failure) : Promise.resolve({ warnings: [] })
  )
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Baker />
      </LayoutEngineCtx.Provider>
    )
  )
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  const state = (): Record<string, unknown> => {
    const { bakeStatus, bakeReasons } = useProject.getState()
    return { status: Object.fromEntries(bakeStatus), reasons: Object.fromEntries(bakeReasons) }
  }
  expect(state()).toEqual({
    status: { grid: 'error', other: 'ready' },
    reasons: reason ? { grid: reason } : {}
  })

  // A copy outside the bin isn't cut, and is said with the build's own warnings.
  bakePockets.mockResolvedValue({ warnings: ['From the build.'] })
  const wide = { mode: 'pitch' as const, value: 100, measure: 'center' as const }
  await act(async () =>
    engine.updatePattern('row', { axes: [{ ...axes[0], count: 3, spacing: wide }] })
  )
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(useProject.getState().bakeResults.get('grid')?.warnings).toEqual([
    'grid: 2 copies of Slot are outside the bin, so they aren’t cut.',
    'From the build.'
  ])

  await act(async () => engine.removePattern('row'))
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(state()).toEqual({ status: { grid: 'ready', other: 'ready' }, reasons: {} })
  await act(async () => root.unmount())
  engine.dispose()
})

it('does not report a build that fails after the bin was changed', async () => {
  const engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  const metadata = { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
  engine.createGroup({
    id: 'bin',
    x: 0,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  let fail = (): void => undefined
  bakePockets.mockImplementationOnce(
    () => new Promise((_, reject) => (fail = () => reject(new Error('old'))))
  )
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Baker />
      </LayoutEngineCtx.Provider>
    )
  )
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  const status = (): string | undefined => useProject.getState().bakeStatus.get('bin')
  expect(status()).toBe('baking')

  // The bin changes while it is built, and that build fails before the next has been asked for.
  await act(async () => engine.updateGroup('bin', { metadata: { ...metadata, heightUnits: 4 } }))
  await act(async () => fail())
  expect(status()).toBeUndefined()
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(status()).toBe('ready')
  await act(async () => root.unmount())
  engine.dispose()
})
