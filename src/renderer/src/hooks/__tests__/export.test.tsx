/**
 * @vitest-environment jsdom
 *
 * Exporting from Preview: what goes into a file, and that an export that can't be made says so.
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
import JSZip from 'jszip'
import { toast } from '@unstable-studios/ui'
import { AppModeCtx } from '@/hooks/useAppMode'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import * as writer from '@/lib/threemf-writer'
import { NO_PADDING } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { useExport } from '../useExport'
import type { ExportCommands } from '../useExport'
import { setBedChoice } from '../usePrintBed'
import { useProject } from '../useProject'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@unstable-studios/ui', async (original) => ({
  ...(await original<object>()),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }
}))
vi.mock('@/lib/threemf-writer', async (original) => {
  const real = await original<typeof writer>()
  return { ...real, export3MF: vi.fn(real.export3MF) }
})

let engine: LayoutEngine
let root: Root
let commands: ExportCommands
let saved: ArrayBuffer[]

function Export(): null {
  const now = useExport()
  useEffect(() => {
    commands = now
  })
  return null
}

const mesh = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 2]),
  normals: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  solidVertices: new Uint32Array([0, 1, 2]),
  colors: new Float32Array(0)
}

beforeEach(async () => {
  vi.clearAllMocks()
  saved = []
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  engine.createGroup({
    id: 'bin',
    x: 0,
    y: 0,
    width: 42,
    height: 42,
    rotation: 0,
    childIds: [],
    style: { fill: '', stroke: '', strokeWidth: 1 },
    metadata: { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true, name: 'Tray' } // prettier-ignore
  })
  engine.addBaseplate({
    id: 'plate',
    name: 'Drawer',
    x: 0,
    y: 0,
    widthUnits: 2,
    depthUnits: 1,
    padding: NO_PADDING,
    features: [{ type: 'magnetHoles', diameter: 6.5, depth: 2.4 }]
  })
  const baked = { mesh, timestamp: 0, warnings: [] }
  useProject.setState({
    project: createEmptyProject(),
    bakeResults: new Map([['bin', baked], ['plate', baked]]), // prettier-ignore
    bakeStatus: new Map([['bin', 'ready'], ['plate', 'ready']]), // prettier-ignore
    export3MF: async (data) => {
      saved.push(data)
      return true
    }
  })
  root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={{ mode: 'review' } as never}>
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Export />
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

const run = (): Promise<void> => act(async () => commands.exportAs('3mf'))
const objects = async (): Promise<string[]> => {
  const zip = await JSZip.loadAsync(saved.at(-1)!)
  const xml = await zip.file('3D/3dmodel.model')!.async('string')
  return [...xml.matchAll(/<object [^>]*name="([^"]*)"/g)].map((m) => m[1])
}

it('writes an object for each item when a baseplate is in the file, and says bins are in place', async () => {
  await run()
  expect(await objects()).toEqual(['Tray', 'Drawer'])
  expect(toast.info).toHaveBeenCalledWith('Bins are in place on their baseplates', {
    description: 'To print them, choose File per plate in Export.'
  })
})

it('writes one object, and says nothing, without the baseplate', async () => {
  await act(async () => commands.setChecked('plate', false))
  await run()
  expect(await objects()).toEqual(['Tray'])
  expect(toast.info).not.toHaveBeenCalled()
  await act(async () => commands.setChecked('plate', true))
})

it('writes an object for each bin on a print plate, so a slicer checks each on its own', async () => {
  const baked = useProject.getState().bakeResults.get('bin')!
  await act(async () => {
    setBedChoice({ bed: { width: 256, depth: 256 }, printer: null })
    engine.createGroup({ ...engine.getGroup('bin')!, id: 'second', x: 84 })
    useProject.setState((s) => ({
      bakeResults: new Map([...s.bakeResults, ['second', baked]]),
      bakeStatus: new Map([...s.bakeStatus, ['second', 'ready']])
    }))
    commands.setFiles('perPlate')
    commands.setChecked('plate', false)
  })
  await run()
  await act(async () => {
    setBedChoice(null)
    commands.setFiles('one')
    commands.setChecked('plate', true)
  })
  expect(await objects()).toEqual(['Tray', 'Tray'])
})

it.each<[string, Error, string]>([
  [
    'for want of room',
    new RangeError('Invalid string length'),
    'Too large for one file. Choose File per item, or check fewer items.'
  ],
  ['otherwise', new Error('Broken'), 'Try again. Details: Broken']
])(
  'says so when a file can’t be made, %s, and can export again',
  async (_why, err, description) => {
    vi.mocked(writer.export3MF).mockRejectedValueOnce(err)
    await run()
    expect(saved).toHaveLength(0)
    expect(toast.error).toHaveBeenCalledWith(
      'Couldn’t export',
      expect.objectContaining({ description })
    )
    expect(commands.canExport).toBe(true)
    await run()
    expect(saved).toHaveLength(1)
  }
)
