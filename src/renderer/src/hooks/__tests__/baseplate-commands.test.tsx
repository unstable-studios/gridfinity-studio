/**
 * @vitest-environment jsdom
 *
 * The edit commands in baseplate mode (spec 014), on a real engine with the undo history
 * recording: they act on baseplates only, and each is one step.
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
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { createEmptyProject } from '../../../../shared/types/project'
import { AppModeCtx, type ActiveTool } from '../useAppMode'
import { useEditShortcuts, type EditCommands } from '../useEditCommands'
import { useProject } from '../useProject'
import { useUndoRedo } from '../useUndoRedo'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function plate(id: string, x: number): LayoutBaseplate {
  return {
    id,
    name: `Baseplate ${id}`,
    x,
    y: 84,
    widthUnits: 3,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: []
  }
}

/** A bin standing on the baseplate at x 0. */
const bin: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin 1' }
}

describe('edit commands in baseplate mode', () => {
  let engine: LayoutEngine
  let root: Root
  let commands: EditCommands

  function Editor(): null {
    commands = useEditShortcuts()
    useEngineUndoRedo(engine)
    return null
  }

  const use = async (activeTool: ActiveTool): Promise<void> => {
    engine.setBaseplateMode(activeTool === 'baseplate')
    await act(async () =>
      root.render(
        <AppModeCtx.Provider
          value={{ mode: 'layout', activeTool, setMode: () => {}, setActiveTool: () => {} }}
        >
          <LayoutEngineCtx.Provider value={{ engine } as never}>
            <Editor />
          </LayoutEngineCtx.Provider>
        </AppModeCtx.Provider>
      )
    )
  }
  const run = async (name: 'copy' | 'cut' | 'paste' | 'duplicate' | 'remove' | 'selectAll') =>
    act(async () => commands[name]())
  const select = async (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
  const undo = async (): Promise<void> => act(async () => useUndoRedo.getState().undo())
  const redo = async (): Promise<void> => act(async () => useUndoRedo.getState().redo())
  const press = async (key: string): Promise<void> =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
    })
  const steps = (): string[] => useUndoRedo.getState().history.labels.slice(1)
  const layout = (): string => JSON.stringify(engine.toSnapshot())
  const names = (): Array<string | undefined> => engine.getAllBaseplates().map((p) => p.name)

  beforeEach(async () => {
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    engine.addBaseplate(plate('1', 0))
    engine.addBaseplate(plate('2', 126))
    engine.createGroup(bin)
    root = createRoot(document.createElement('div'))
    await use('baseplate')
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
  })

  it('deletes a baseplate and leaves the bin on it, as one step that undoes exactly', async () => {
    const before = layout()
    await select('1')
    await run('remove')
    expect(names()).toEqual(['Baseplate 2'])
    expect(engine.getAllGroups()).toEqual([bin])
    expect(steps()).toEqual(['Delete Baseplate 1'])
    const after = layout()
    await undo()
    expect(layout()).toBe(before)
    await redo()
    expect(layout()).toBe(after)
  })

  it('copies and pastes baseplates without the bins on them', async () => {
    await select('1')
    await run('copy')
    await run('paste')
    expect(names()).toEqual(['Baseplate 1', 'Baseplate 2', 'Baseplate 1 copy'])
    expect(engine.getAllGroups()).toHaveLength(1)
    const pasted = engine.getAllBaseplates()[2]
    expect(engine.getSelectedIds()).toEqual([pasted.id])
    expect(steps()).toEqual(['Add Baseplate 1 copy'])
  })

  it('forgets a cut baseplate when the base unit changes, which would put it off the grid', async () => {
    const project = createEmptyProject('Drawer')
    const setUnit = async (baseUnit: number): Promise<void> =>
      act(async () =>
        useProject.setState({
          project: { ...project, gridfinity: { ...project.gridfinity, baseUnit } }
        })
      )
    await setUnit(42)
    await select('1')
    await run('cut')
    expect(commands.canPaste).toBe(true)
    await setUnit(50)
    expect(commands.canPaste).toBe(false)
    await act(async () => useProject.setState({ project: null }))
  })

  it('puts a cut baseplate back where it was, under its own name, then pastes copies', async () => {
    await select('1')
    await run('cut')
    await run('paste')
    await run('paste')
    expect(engine.getAllBaseplates().map(({ name, x }) => [name, x])).toEqual([
      ['Baseplate 2', 126],
      ['Baseplate 1', 0],
      ['Baseplate 1 copy', 294]
    ])
  })

  it('duplicates and moves several as one step each', async () => {
    await run('selectAll')
    expect(engine.getSelectedIds()).toEqual(['1', '2'])
    await run('duplicate')
    expect(names()).toHaveLength(4)
    expect(steps()).toEqual(['Add 2 baseplates'])
  })

  it('offers what a baseplate can do, and nothing for bins', async () => {
    await select('1')
    expect(commands).toMatchObject({
      canCopy: true,
      canRename: true,
      canSelectAll: true,
      canPattern: false,
      offersUnlock: false
    })
    expect(commands.unlockReason).not.toBeNull()
  })

  it('works from the keyboard', async () => {
    await press('a')
    expect(engine.getSelectedIds()).toEqual(['1', '2'])
    await press('c')
    await press('v')
    expect(names()).toHaveLength(4)
  })

  it('keeps what was copied apart from bins', async () => {
    await select('1')
    await run('copy')
    await use('select')
    expect(commands.canPaste, 'a baseplate is not pasted outside the mode').toBe(false)
    await press('v')
    expect(names()).toHaveLength(2)

    await select('bin')
    await run('copy')
    await use('baseplate')
    await run('paste')
    expect(engine.getAllGroups(), 'a bin is not pasted in it').toHaveLength(1)
    expect(names()).toHaveLength(3)
  })
})
