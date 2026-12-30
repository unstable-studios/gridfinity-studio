/**
 * @vitest-environment jsdom
 *
 * Whether baseplates are being worked on (spec 014), on a real engine: what starts and ends it,
 * when the selection is cleared, and that it is the engine's to hold and not the active tool.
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

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { getHint } from '@/lib/hints'
import { readSvgInWorker } from '@/lib/read-svg-in-worker'
import { readSvg } from '@/lib/__tests__/read-svg'
import { createEmptyProject } from '../../../../shared/types/project'
import { AppModeCtx, useAppMode } from '../useAppMode'
import type { ActiveTool, AppMode, AppModeContext } from '../useAppMode'
import { useBaseplateWorkFollowsTool, useWorkingOnBaseplates } from '../useBaseplateWork'
import { useEditCommands, type EditCommands } from '../useEditCommands'
import { useGroupCommands, useGroupShortcuts, type GroupCommands } from '../useGroupCommands'
import { useImportSvg } from '../useImportSvg'
import { useProject } from '../useProject'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/lib/read-svg-in-worker', () => ({ readSvgInWorker: vi.fn() }))

const plate: LayoutBaseplate = {
  id: 'plate',
  name: 'Baseplate 1',
  x: 0,
  y: 84,
  widthUnits: 3,
  depthUnits: 2,
  padding: { left: 0, right: 0, front: 0, back: 0 },
  features: []
}

const bin: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin' }
}

/** A square pocket, 10 by 10. */
function pocket(id: string, x: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y: 42,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null,
    metadata: { name: id }
  }
}

const svg = (body: string): { path: string; text: string } => ({
  path: '/drawings/wrench.svg',
  text: `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${body}</svg>`
})
/** Two squares 10 wide, centers 30 apart. */
const PAIR = '<rect width="10" height="10"/><rect x="30" width="10" height="10"/>'

const OTHER_TOOLS = ['select', 'bin', 'rectangle', 'circle', 'polygon', 'divider', null] as const

describe('work on baseplates', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let root: Root
  let app: AppModeContext
  let working: boolean
  let edit: EditCommands
  let grouping: GroupCommands
  let importFile: () => Promise<void>

  /** What reads the state, and the one hook that ties it to the tool, as the Viewport has it. */
  function Readers(): null {
    app = useAppMode()
    useBaseplateWorkFollowsTool(engine)
    working = useWorkingOnBaseplates()
    edit = useEditCommands()
    useGroupShortcuts()
    grouping = useGroupCommands()
    importFile = useImportSvg().importFile
    return null
  }

  /** The mode and the tool, held as App.tsx holds them. */
  function Window(): React.JSX.Element {
    const [mode, setMode] = useState<AppMode>('layout')
    const [activeTool, setActiveTool] = useState<ActiveTool>('select')
    const refs = {
      containerRef: { current: container },
      sidebarRef: { current: null },
      gestureRef: { current: null }
    }
    return (
      <AppModeCtx.Provider value={{ mode, setMode, activeTool, setActiveTool }}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <Readers />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  }

  const pick = async (tool: ActiveTool): Promise<void> => act(async () => app.setActiveTool(tool))
  /** As the Design and Preview switch in the bar does it. */
  const switchTo = async (mode: AppMode): Promise<void> =>
    act(async () => {
      app.setMode(mode)
      app.setActiveTool(mode === 'layout' ? 'select' : null)
    })
  const select = async (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
  const selected = (): string[] => engine.getSelectedIds()
  /** What React is told, and what the engine holds: never two answers. */
  const state = (): { react: boolean; engine: boolean } => ({
    react: working,
    engine: engine.getBaseplateMode()
  })
  const ON = { react: true, engine: true }
  const OFF = { react: false, engine: false }
  const offer = (file: { path: string; text: string }): void => {
    vi.stubGlobal('api', { import: { svg: async () => ({ success: true, data: file }) } })
  }

  beforeEach(async () => {
    vi.mocked(readSvgInWorker).mockImplementation((text) => Promise.resolve(readSvg(text)))
    useProject.setState({ project: createEmptyProject() })
    container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    engine.addBaseplate(plate)
    engine.createGroup(bin)
    engine.addShape(pocket('a', 15))
    engine.addToGroup('a', 'bin')
    engine.addShape(pocket('b', 35))
    engine.addToGroup('b', 'bin')
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Window />))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
    useProject.setState({ project: null })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('has not started in a window that opens on the Select tool', () => {
    expect(app).toMatchObject({ mode: 'layout', activeTool: 'select' })
    expect(state()).toEqual(OFF)
  })

  it('starts when the Baseplate tool is picked, which clears the selection', async () => {
    await select('bin')
    await pick('baseplate')
    expect(state()).toEqual(ON)
    expect(selected()).toEqual([])
    await select('plate')
    expect(selected(), 'baseplates are what is selected now').toEqual(['plate'])
  })

  it.each(OTHER_TOOLS)('ends when %s is picked, which clears the selection', async (tool) => {
    await pick('baseplate')
    await select('plate')
    await pick(tool)
    expect(state()).toEqual(OFF)
    expect(selected()).toEqual([])
    await select('bin')
    expect(selected(), 'bins are what is selected again').toEqual(['bin'])
  })

  it('is left alone, with the selection, by a change between other tools', async () => {
    await select('bin')
    await pick('rectangle')
    expect(state()).toEqual(OFF)
    expect(selected()).toEqual(['bin'])
    await pick('select')
    expect(selected()).toEqual(['bin'])

    await pick('baseplate')
    await select('plate')
    await pick('baseplate')
    expect(state()).toEqual(ON)
    expect(selected(), 'picking the tool it started with is no change').toEqual(['plate'])
  })

  it('ends when Design is left, and has not started again on the way back', async () => {
    await pick('baseplate')
    await select('plate')
    await switchTo('review')
    expect(state()).toEqual(OFF)
    expect(selected()).toEqual([])
    await switchTo('layout')
    expect(app.activeTool).toBe('select')
    expect(state()).toEqual(OFF)
  })

  it('lasts only in Design, whatever the tool', async () => {
    await pick('baseplate')
    await act(async () => app.setMode('review'))
    expect(app.activeTool).toBe('baseplate')
    expect(state()).toEqual(OFF)
    await act(async () => app.setMode('layout'))
    expect(state()).toEqual(ON)
  })

  it('is ended by an SVG import, which selects its outlines and picks the Select tool', async () => {
    await pick('baseplate')
    await select('plate')
    offer(svg(PAIR))
    await act(async () => importFile())
    expect(state()).toEqual(OFF)
    expect(app.activeTool).toBe('select')
    const outlines = engine.getAllShapes().filter((shape) => shape.type === 'svgPath')
    expect(outlines).toHaveLength(2)
    expect(selected()).toEqual(outlines.map((shape) => shape.id))
  })

  it('goes on, with its selection, when an import adds nothing', async () => {
    await pick('baseplate')
    await select('plate')
    offer(svg('<text>M20</text>'))
    await act(async () => importFile())
    expect(state()).toEqual(ON)
    expect(app.activeTool).toBe('baseplate')
    expect(selected()).toEqual(['plate'])
  })

  describe('apart from the tool', () => {
    it('starts and ends in the engine with no tool asked for, and React follows', async () => {
      await select('bin')
      await act(async () => engine.setBaseplateMode(true))
      expect(app.activeTool).toBe('select')
      expect(state()).toEqual(ON)
      expect(selected()).toEqual([])
      await act(async () => engine.setBaseplateMode(false))
      expect(state()).toEqual(OFF)
    })

    it('can end while the Baseplate tool is still the active one', async () => {
      await pick('baseplate')
      await act(async () => engine.setBaseplateMode(false))
      expect(app.activeTool).toBe('baseplate')
      expect(state()).toEqual(OFF)
    })

    it('tells its listeners once for each change', async () => {
      const changes: boolean[] = []
      engine.on('baseplateModeChanged', ({ on }) => changes.push(on))
      await act(async () => {
        engine.setBaseplateMode(false)
        engine.setBaseplateMode(true)
        engine.setBaseplateMode(true)
        engine.setBaseplateMode(false)
      })
      expect(changes).toEqual([true, false])
    })

    it('decides whose the edit and group commands are, not the tool', async () => {
      const info = vi.spyOn(toast, 'info').mockReturnValue('')
      /** Whether Ctrl+G was taken, so that nothing else gets it. */
      const groupKeyTaken = async (shiftKey: boolean): Promise<boolean> => {
        const init = { key: shiftKey ? 'G' : 'g', shiftKey, ctrlKey: true }
        const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
        await act(async () => void window.dispatchEvent(event))
        return event.defaultPrevented
      }
      await act(async () => engine.addBaseplate({ ...plate, id: 'plate 2', x: 420 }))
      await select('a', 'b')
      expect(grouping).toMatchObject({ canGroup: true, offersGroup: true })
      await act(async () => edit.selectAll())
      expect(selected()).toContain('bin')
      await select('a')
      expect(await groupKeyTaken(false), 'the key works on bins and pockets').toBe(true)
      expect(info).toHaveBeenCalledTimes(1)
      info.mockClear()

      await act(async () => engine.setBaseplateMode(true))
      expect(app.activeTool).toBe('select')
      await act(async () => edit.selectAll())
      // Two baseplates selected: nothing but the work on them turns the group commands off.
      expect(selected()).toEqual(['plate', 'plate 2'])
      expect(grouping).toMatchObject({ canGroup: false, canUngroup: false, offersGroup: false })
      expect(await groupKeyTaken(false)).toBe(false)
      expect(await groupKeyTaken(true)).toBe(false)
      expect(info).not.toHaveBeenCalled()
      expect(engine.getItemGroups()).toEqual([])
    })

    it('decides the hint, not the tool', () => {
      const baseplates = getHint('layout', 'baseplate', true)
      expect(baseplates.text).toContain('baseplate')
      expect(getHint('layout', 'select', true)).toBe(baseplates)
      expect(getHint('layout', 'select', false)).not.toBe(baseplates)
      expect(getHint('review', null, false)).toBe(getHint('review', null, true))
      expect(getHint('review', null, false)).not.toBe(baseplates)
    })
  })
})
