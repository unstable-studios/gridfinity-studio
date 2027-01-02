/**
 * @vitest-environment jsdom
 *
 * Export with nothing to export: it opens, and says the one thing. And with something that is
 * not ready: its formats are busy, not dimmed, and an export's start is announced.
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

import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import {
  useExport,
  useExportChoiceReset,
  useRequestExport,
  useWaitingExport,
  useWaitingExportDrops
} from '@/hooks/useExport'
import type { ExportCommands } from '@/hooks/useExport'
import { useProject } from '@/hooks/useProject'
import { setBedChoice } from '@/hooks/usePrintBed'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutGroup } from '@/layout-engine/types'
import ExportMenu from '../ExportMenu'
import { COMMAND_NAMES } from '../../../../shared/names'

/** The 3MF file an export waits for, which a test hands over when it has looked. */
const file = vi.hoisted(() => ({ finish: (): void => undefined }))
vi.mock('@/lib/export-baked', async (original) => ({
  ...(await original<typeof import('@/lib/export-baked')>()),
  build3MFArrayBuffer: () =>
    new Promise<ArrayBuffer>((resolve) => {
      file.finish = () => resolve(new ArrayBuffer(1))
    })
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOTHING = 'Nothing to export. Add a bin or baseplate in Design.'

const BIN: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: false }
}
const project = useProject.getState()

let engine: LayoutEngine
let root: Root
let commands: ExportCommands
let request: (format: '3mf' | 'stl') => void
let waiting: string | null
/** Go to Design or to Print. */
let show: (mode: 'layout' | 'review') => Promise<void>

/** What Print's sidebar does with the same choices. */
function Choices(): null {
  const now = useExport()
  const ask = useRequestExport()
  const format = useWaitingExport()
  useExportChoiceReset()
  useWaitingExportDrops()
  useEffect(() => {
    commands = now
    request = ask
    waiting = format
  })
  return null
}

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  root = createRoot(document.body.appendChild(document.createElement('div')))
  const nothing = (): void => undefined
  show = (mode) =>
    act(async () =>
      root.render(
        <AppModeCtx.Provider
          value={{ mode, setMode: nothing, activeTool: null, setActiveTool: nothing }}
        >
          <LayoutEngineCtx.Provider value={{ engine } as never}>
            <Choices />
            {mode === 'review' && <ExportMenu />}
          </LayoutEngineCtx.Provider>
        </AppModeCtx.Provider>
      )
    )
  await show('review')
})

afterEach(async () => {
  // The choices are the window's, and would stay for the next test.
  await act(async () => {
    commands.setView('layout')
    if (popover()) exportButton().click()
  })
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  useProject.setState({
    bakeStatus: new Map(),
    bakeResults: new Map(),
    export3MF: project.export3MF
  })
})

const exportButton = (): HTMLButtonElement =>
  [...document.querySelectorAll('button')].find((one) => one.textContent.includes('Export'))!
const popover = (): HTMLElement | null => document.querySelector('[role="dialog"]')

it.each(['layout', 'plates'] as const)(
  'opens with nothing to export and says only that, in the %s view',
  async (view) => {
    await act(async () => commands.setView(view))
    // Not dimmed: nothing in Print would turn it back on.
    expect(exportButton().disabled).toBe(false)
    expect(exportButton().hasAttribute('aria-disabled')).toBe(false)
    await act(async () => exportButton().click())
    expect(popover()!.textContent).toBe(NOTHING)
    expect(popover()!.querySelectorAll('button')).toHaveLength(0)
  }
)

/** The two format buttons in the open popover. */
const formats = (): HTMLButtonElement[] => {
  const buttons = [...popover()!.querySelectorAll('button')]
  expect(buttons.map((one) => one.textContent)).toEqual([
    COMMAND_NAMES.exportAs3mf,
    COMMAND_NAMES.exportAsStl
  ])
  return buttons
}
/** The progress line in the open popover, or null. */
const progress = (): string | null =>
  popover()!.querySelector('[role="status"]')?.textContent ?? null
/** What the status region outside the popover says, which is there whether or not it is open. */
const said = (): string => {
  const regions = [...document.querySelectorAll('[role="status"]')]
  const [region, ...others] = regions.filter((one) => !popover()?.contains(one))
  expect(others).toEqual([])
  return region.textContent
}
/** What the open popover is described by, or null. */
const describedBy = (): string | null => {
  const id = popover()!.getAttribute('aria-describedby')
  return id ? (document.getElementById(id)?.textContent ?? null) : null
}
const expectBusy = (button: HTMLButtonElement): void => {
  expect(button.disabled).toBe(true)
  expect(button.hasAttribute('aria-disabled')).toBe(false)
  expect(button.hasAttribute('aria-describedby')).toBe(false)
}

it('is busy, not dimmed, while the model is being built: that is progress, and no reason', async () => {
  await act(async () => {
    engine.createGroup(BIN)
  })
  await act(async () => exportButton().click())
  formats().forEach(expectBusy)
  expect(progress()).toBe('Building the model…')
  expect(said()).toBe('')
  // The line came onto the page already filled, which is not announced: the popover is
  // described by it, so it is read when the popover takes the keyboard.
  expect(describedBy()).toBe('Building the model…')

  // Built, they can run, and the line is gone.
  await act(async () => useProject.setState({ bakeStatus: new Map([['bin', 'ready']]) }))
  for (const button of formats()) expect(button.disabled).toBe(false)
  expect(progress()).toBeNull()
  expect(describedBy()).toBeNull()
})

it('says that an export has started, though it closes the popover', async () => {
  await act(async () => {
    engine.createGroup(BIN)
    useProject.setState({
      bakeStatus: new Map([['bin', 'ready']]),
      bakeResults: new Map([['bin', { mesh: {} as never, timestamp: 0, warnings: [] }]]),
      export3MF: async () => true
    })
  })
  // There before anything is said, so that what comes is announced.
  expect(said()).toBe('')
  await act(async () => exportButton().click())
  await act(async () => formats()[0].click())
  expect(popover()).toBeNull()
  expect(said()).toBe('Exporting…')

  // Opened again, the popover says it, and it is on the page once.
  await act(async () => exportButton().click())
  expect(progress()).toBe('Exporting…')
  expect(describedBy()).toBe('Exporting…')
  expect(said()).toBe('')
  formats().forEach(expectBusy)

  // Closed again while it runs: nothing started, so nothing is said a second time.
  await act(async () => exportButton().click())
  expect(popover()).toBeNull()
  expect(said()).toBe('')
  await act(async () => exportButton().click())

  await act(async () => file.finish())
  expect(progress()).toBeNull()
  expect(said()).toBe('')
  for (const button of formats()) expect(button.disabled).toBe(false)
})

/** One bin with nothing built, and a count of the files saved. */
const withBin = async (): Promise<{ saved: () => number }> => {
  let files = 0
  await act(async () => {
    engine.createGroup(BIN)
    useProject.setState({
      export3MF: async () => {
        files += 1
        return true
      }
    })
  })
  return { saved: () => files }
}
const built = (): Promise<void> =>
  act(async () =>
    useProject.setState({
      bakeStatus: new Map([['bin', 'ready']]),
      bakeResults: new Map([['bin', { mesh: {} as never, timestamp: 0, warnings: [] }]])
    })
  )
/** What waits is looked at in a timer. */
const settle = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, 20)))

it('saves what the File menu asked for in Design once the model is built, and once', async () => {
  const { saved } = await withBin()
  await show('layout')
  await act(async () => request('3mf'))
  await show('review')
  await settle()
  expect(waiting).toBe('3mf')
  expect(said()).toBe('Building the model…')
  expect(popover()).toBeNull()

  await built()
  await settle()
  expect(waiting).toBeNull()
  expect(said()).toBe('Exporting…')
  await act(async () => file.finish())
  await settle()
  expect(saved()).toBe(1)
  expect(popover()).toBeNull()
})

it('opens and says what is in the way of a File menu export, and forgets it', async () => {
  const { saved } = await withBin()
  await act(async () => useProject.setState({ bakeStatus: new Map([['bin', 'error']]) }))
  await show('layout')
  await act(async () => request('3mf'))
  await show('review')
  await settle()
  // Print builds it again first: the last failure is not the answer.
  expect(popover()).toBeNull()
  expect(waiting).toBe('3mf')
  await act(async () => useProject.setState({ bakeStatus: new Map([['bin', 'error']]) }))
  await settle()
  expect(describedBy()).toContain('Couldn’t build')
  expect(popover()!.textContent).toContain('Couldn’t build')
  expect(waiting).toBeNull()
  await built()
  await settle()
  expect(saved()).toBe(0)
})

it.each<[string, () => unknown]>([
  ['an edit', () => act(async () => engine.updateGroup('bin', { x: 42 }))],
  ['going to Design', () => show('layout')],
  ['a change to what is checked', () => act(async () => commands.setChecked('bin', true))],
  ['a change of view', () => act(async () => commands.setView('layout'))],
  [
    'a change to the project’s settings',
    () =>
      act(async () =>
        useProject.setState({ project: { settings: {}, gridfinity: { baseUnit: 42 } } as never })
      )
  ],
  [
    'another project',
    () =>
      act(async () =>
        useProject.setState({ project: { settings: { createdAt: 'another' } } as never })
      )
  ]
])('%s drops an export that waits', async (_, change) => {
  const { saved } = await withBin()
  await act(async () => request('3mf'))
  await settle()
  expect(waiting).toBe('3mf')
  await change()
  expect(waiting).toBeNull()
  await show('review')
  await built()
  await settle()
  expect(saved()).toBe(0)
  await act(async () => useProject.setState({ project: project.project }))
})

it.each([
  ['drops a file per plate', 'plates', null],
  ['leaves one file waiting', 'layout', '3mf']
] as const)('a change of printer %s', async (_, view, after) => {
  await withBin()
  await act(async () => setBedChoice({ printer: null, bed: { width: 200, depth: 200 } }))
  await act(async () => commands.setView(view))
  await act(async () => request('3mf'))
  await settle()
  expect(waiting).toBe('3mf')
  await act(async () => setBedChoice({ printer: null, bed: { width: 210, depth: 200 } }))
  expect(waiting).toBe(after)
  await act(async () => setBedChoice(null))
})

it('takes no request while a file is being saved', async () => {
  await withBin()
  await built()
  await act(async () => request('3mf'))
  await settle()
  expect(said()).toBe('Exporting…')
  await act(async () => request('stl'))
  expect(waiting).toBeNull()
  await act(async () => file.finish())
})

it('closes the popover when what waits starts', async () => {
  await withBin()
  await act(async () => request('3mf'))
  await act(async () => exportButton().click())
  expect(progress()).toBe('Building the model…')
  await built()
  await settle()
  expect(popover()).toBeNull()
  await act(async () => file.finish())
})

it('takes the last format asked for', async () => {
  await withBin()
  await act(async () => request('3mf'))
  await act(async () => request('stl'))
  expect(waiting).toBe('stl')
})
