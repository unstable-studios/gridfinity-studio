/**
 * @vitest-environment jsdom
 *
 * Whether baseplates are being worked on (spec 014), on a real engine: what starts and ends it
 * (the selection, the tools, Esc), what it does to the tool, when the selection is cleared, and
 * that it is the engine's to hold and not the active tool.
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
import type { GestureRecognizer } from '@/layout-engine/gesture-recognizer'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { useProjectEngineSync } from '@/layout-engine/useProjectEngineSync'
import { getHint } from '@/lib/hints'
import { readSvgInWorker } from '@/lib/read-svg-in-worker'
import { readSvg } from '@/lib/__tests__/read-svg'
import { DRAWER_ID } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { AppModeCtx, useAppMode } from '../useAppMode'
import type { ActiveTool, AppMode, AppModeContext } from '../useAppMode'
import { useBaseplateWorkRules, useWorkingOnBaseplates } from '../useBaseplateWork'
import { useEditCommands, type EditCommands } from '../useEditCommands'
import { useGroupCommands, useGroupShortcuts, type GroupCommands } from '../useGroupCommands'
import { useImportSvg } from '../useImportSvg'
import { useProject } from '../useProject'
import { useUndoRedo } from '../useUndoRedo'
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

/** The tools for bins and what goes in them. */
const BIN_TOOLS = ['bin', 'rectangle', 'circle', 'polygon', 'divider'] as const

describe('work on baseplates', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let root: Root
  let app: AppModeContext
  let working: boolean
  let edit: EditCommands
  let grouping: GroupCommands
  let importFile: () => Promise<void>
  /** Whether a baseplate is being drawn, and the calls that called it off. */
  let drawing: boolean
  let calledOff: number

  /** Whether the engine is kept in step with the project, as the Viewport keeps it. */
  let syncsProject: boolean

  function Sync(): null {
    useProjectEngineSync()
    return null
  }

  /** What reads the state, and the one hook that ties it to the tool, as the Viewport has it. */
  function Readers(): null {
    app = useAppMode()
    useEngineUndoRedo(engine)
    useBaseplateWorkRules()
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
    const gestures = {
      isDrawing: () => drawing,
      cancel: () => {
        calledOff++
        drawing = false
      }
    }
    const refs = {
      containerRef: { current: container },
      sidebarRef: { current: null },
      gestureRef: { current: gestures as unknown as GestureRecognizer }
    }
    return (
      <AppModeCtx.Provider value={{ mode, setMode, activeTool, setActiveTool }}>
        <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
          <Readers />
          {syncsProject && <Sync />}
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
  /** Press Esc on `target`. Returns whether it was taken, so that nothing else gets it. */
  const esc = async (target: EventTarget = document.body, repeat = false): Promise<boolean> => {
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      repeat
    })
    await act(async () => void target.dispatchEvent(event))
    return event.defaultPrevented
  }
  const undo = async (): Promise<void> => act(async () => useUndoRedo.getState().undo())
  const redo = async (): Promise<void> => act(async () => useUndoRedo.getState().redo())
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
    engine.setDrawer({ x: 0, y: 84, width: 300, depth: 200, clearance: 0.5 })
    drawing = false
    calledOff = 0
    syncsProject = false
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

  it.each(BIN_TOOLS)('ends when %s is picked, which clears the selection', async (tool) => {
    await pick('baseplate')
    await select('plate')
    await pick(tool)
    expect(state()).toEqual(OFF)
    expect(selected()).toEqual([])
    await select('bin')
    expect(selected(), 'bins are what is selected again').toEqual(['bin'])
  })

  it('goes on, with its selection, when Select is picked: Select is for baseplates too', async () => {
    await pick('baseplate')
    await select('plate')
    await pick('select')
    expect(app.activeTool).toBe('select')
    expect(state()).toEqual(ON)
    expect(selected()).toEqual(['plate'])
    // And back to the Baseplate tool, which draws: still no change.
    await pick('baseplate')
    await pick('select')
    expect(state()).toEqual(ON)
    expect(selected()).toEqual(['plate'])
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

  it('goes on with no tool in Design, which reads as Select there', async () => {
    await pick('baseplate')
    await select('plate')
    await pick(null)
    expect(state()).toEqual(ON)
    expect(selected()).toEqual(['plate'])
    expect(app.activeTool, 'and the work leaves it as it is').toBeNull()
    // As the hint does, and the right-click menu.
    expect(getHint('layout', null, true)).toBe(getHint('layout', 'select', true))
    expect(getHint('layout', null, false)).toBe(getHint('layout', 'select', false))
    await select('bin')
    expect(state()).toEqual(OFF)
    expect(app.activeTool).toBeNull()
  })

  it('lasts only in Design, whatever the tool, and has not started again on the way back', async () => {
    await pick('baseplate')
    await act(async () => app.setMode('review'))
    expect(state()).toEqual(OFF)
    // It ended with the Baseplate tool active, which is put away like every time it does.
    expect(app.activeTool).toBe('select')
    await act(async () => app.setMode('layout'))
    expect(state()).toEqual(OFF)

    await pick('baseplate')
    await pick('select')
    await act(async () => app.setMode('review'))
    expect(state(), 'with Select active too').toEqual(OFF)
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

    it('can end while the Baseplate tool is the active one, which puts the tool away', async () => {
      await pick('baseplate')
      await act(async () => engine.setBaseplateMode(false))
      expect(state()).toEqual(OFF)
      expect(app.activeTool).toBe('select')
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

    it('decides the hint with the tool: one for Select, one for the Baseplate tool', () => {
      // As drawn in docs/design/phase-1-outline.html, screen 2.
      expect(getHint('layout', 'select', true)).toEqual({
        text: 'Click to select. Drag to move.',
        shortcuts: [
          { keys: 'Shift+click', does: 'add to selection' },
          { keys: 'Esc', does: 'back to bins' }
        ]
      })
      expect(getHint('layout', 'baseplate', true)).toEqual({
        text: 'Drag to draw a baseplate.',
        shortcuts: [{ keys: 'Esc', does: 'back to bins' }]
      })
      const bins = getHint('layout', 'select', false)
      expect(bins.text).toBe('Click to select. Drag to move.')
      expect(bins.shortcuts?.map(({ keys }) => keys)).toEqual([
        'Shift+click',
        'Middle-drag',
        'Scroll'
      ])
      expect(getHint('review', null, false)).toBe(getHint('review', null, true))
      expect(getHint('review', null, false).text).not.toContain('select')
    })
  })

  describe('by what is selected', () => {
    it.each(['plate', DRAWER_ID])('starts when %s is selected, with no tool picked', async (id) => {
      await select('bin')
      await select(id)
      expect(state()).toEqual(ON)
      expect(selected(), 'and the switch did not clear it').toEqual([id])
      expect(app.activeTool).toBe('select')
    })

    it.each(['bin', 'a'])('ends when %s is selected, and it is what is selected', async (id) => {
      await pick('baseplate')
      await pick('select')
      await select('plate')
      await select(id)
      expect(state()).toEqual(OFF)
      expect(selected()).toEqual([id])
      expect(app.activeTool).toBe('select')
    })

    it('goes on when the selection is emptied', async () => {
      await select('plate')
      await act(async () => engine.clearSelection())
      expect(state()).toEqual(ON)
      await select('plate')
      await select()
      expect(state()).toEqual(ON)
      expect(selected()).toEqual([])
    })

    it('goes on through undo and redo, which leave nothing selected', async () => {
      // A change to a pocket first, for an undo to bring back while baseplates are worked on.
      await act(async () => engine.removeShape('b'))
      await select('plate')
      await act(async () => engine.updateBaseplate('plate', { widthUnits: 5 }))
      await undo()
      expect(engine.getBaseplate('plate')?.widthUnits, 'the undo did undo').toBe(3)
      expect(selected()).toEqual([])
      expect(state()).toEqual(ON)
      await undo()
      expect(engine.getShape('b'), 'and so did the one of a change to a pocket').toBeDefined()
      expect(state()).toEqual(ON)
      await redo()
      await redo()
      expect(engine.getShape('b')).toBeUndefined()
      expect(engine.getBaseplate('plate')?.widthUnits).toBe(5)
      expect(state()).toEqual(ON)
    })

    it('stays off through undo and redo of a change to a baseplate', async () => {
      await act(async () => engine.updateBaseplate('plate', { widthUnits: 5 }))
      await undo()
      await redo()
      expect(state()).toEqual(OFF)
    })
  })

  describe('with the engine kept in step with the project', () => {
    /** Put another project in place of the open one, as New, Open and Open recent do. */
    const replaceProject = async (): Promise<void> =>
      act(async () =>
        useProject.setState(({ loadId }) => ({
          project: { ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() as never },
          loadId: loadId + 1
        }))
      )

    beforeEach(async () => {
      // The layout as it is, so that the first load leaves the baseplate and the bin there.
      useProject.setState({
        project: { ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() as never }
      })
      syncsProject = true
      await act(async () => root.render(<Window />))
      expect(engine.getBaseplate('plate')).toBeDefined()
    })

    it.each(['baseplate', 'select'] as const)(
      'ends when another project takes the open one’s place, with the %s tool active',
      async (tool) => {
        await pick('baseplate')
        await pick(tool)
        await select('plate')
        expect(state()).toEqual(ON)
        await replaceProject()
        expect(state()).toEqual(OFF)
        expect(app.activeTool).toBe('select')
        expect(selected()).toEqual([])
        // The new project's bins are there to be worked on.
        await select('bin')
        expect(selected()).toEqual(['bin'])
        expect(state()).toEqual(OFF)
      }
    )

    it('stays off when a project is opened from the bins', async () => {
      await select('bin')
      await replaceProject()
      expect(state()).toEqual(OFF)
      expect(app.activeTool).toBe('select')
    })

    it('goes on through undo and redo, which load a layout another way', async () => {
      await select('plate')
      await act(async () => engine.updateBaseplate('plate', { widthUnits: 5 }))
      await undo()
      expect(engine.getBaseplate('plate')?.widthUnits, 'the undo did undo').toBe(3)
      expect(state()).toEqual(ON)
      await redo()
      expect(engine.getBaseplate('plate')?.widthUnits).toBe(5)
      expect(state()).toEqual(ON)
    })
  })

  describe('and the tool it leaves active', () => {
    it.each(BIN_TOOLS)('picks Select when it starts with %s active', async (tool) => {
      await pick(tool)
      await select('plate')
      expect(state()).toEqual(ON)
      expect(app.activeTool).toBe('select')
      expect(selected(), 'the change of tool did not end it or clear it').toEqual(['plate'])
    })

    it('leaves Select active when it starts or ends with it', async () => {
      await select('plate')
      expect(app.activeTool).toBe('select')
      await select('bin')
      expect(app.activeTool).toBe('select')
    })

    it('picks Select when it ends with the Baseplate tool active', async () => {
      await pick('baseplate')
      await select('bin')
      expect(state()).toEqual(OFF)
      expect(app.activeTool).toBe('select')
      expect(selected(), 'the change of tool did not clear it').toEqual(['bin'])
    })

    it.each(BIN_TOOLS)('leaves %s active when picking it is what ended the work', async (tool) => {
      await pick('baseplate')
      await pick(tool)
      expect(state()).toEqual(OFF)
      expect(app.activeTool).toBe(tool)
    })

    it('leaves the Baseplate tool active when picking it is what started the work', async () => {
      await pick('rectangle')
      await pick('baseplate')
      expect(state()).toEqual(ON)
      expect(app.activeTool).toBe('baseplate')
    })
  })

  describe('Esc', () => {
    it.each(['baseplate', 'select'] as const)(
      'ends it with the %s tool active, and leaves Select',
      async (tool) => {
        await pick('baseplate')
        await pick(tool)
        await select('plate')
        expect(await esc()).toBe(true)
        expect(state()).toEqual(OFF)
        expect(app.activeTool).toBe('select')
        expect(selected()).toEqual([])
      }
    )

    it('ends it with the drawer selected', async () => {
      await select(DRAWER_ID)
      expect(await esc()).toBe(true)
      expect(state()).toEqual(OFF)
      expect(selected()).toEqual([])
    })

    it('calls off a baseplate being drawn first, and ends the work the next time', async () => {
      await pick('baseplate')
      drawing = true
      expect(await esc()).toBe(true)
      expect(calledOff).toBe(1)
      expect(state()).toEqual(ON)
      expect(app.activeTool).toBe('baseplate')
      expect(await esc()).toBe(true)
      expect(calledOff).toBe(1)
      expect(state()).toEqual(OFF)
    })

    it('does one thing however long it is held: the repeats end nothing', async () => {
      await pick('baseplate')
      drawing = true
      expect(await esc()).toBe(true)
      expect(calledOff).toBe(1)
      for (let held = 0; held < 3; held++) {
        expect(await esc(document.body, true), 'taken, so nothing else acts on it').toBe(true)
      }
      expect(state()).toEqual(ON)
      expect(app.activeTool).toBe('baseplate')
      // Let go and pressed again, it goes back to the bins.
      expect(await esc()).toBe(true)
      expect(state()).toEqual(OFF)
    })

    it('is left alone when baseplates are not worked on', async () => {
      await select('bin')
      expect(await esc()).toBe(false)
      expect(selected()).toEqual(['bin'])
    })

    it('does not end it once something else took the key', async () => {
      await pick('baseplate')
      const taken = (e: KeyboardEvent): void => e.preventDefault()
      window.addEventListener('keydown', taken, true)
      await esc()
      window.removeEventListener('keydown', taken, true)
      expect(state()).toEqual(ON)
    })

    it('does not end it from a text field, or with a dialog open', async () => {
      await pick('baseplate')
      const field = document.body.appendChild(document.createElement('input'))
      expect(await esc(field)).toBe(false)
      expect(state()).toEqual(ON)
      field.remove()
      const dialog = document.body.appendChild(document.createElement('div'))
      dialog.setAttribute('role', 'dialog')
      dialog.dataset.state = 'open'
      expect(await esc()).toBe(false)
      expect(state()).toEqual(ON)
    })

    it('does not end it while a baseplate is held, which would let it be dragged on', async () => {
      await pick('baseplate')
      await pick('select')
      vi.spyOn(engine, 'isInteracting').mockReturnValue(true)
      expect(await esc(), 'the key is taken all the same').toBe(true)
      expect(state()).toEqual(ON)
    })
  })
})
