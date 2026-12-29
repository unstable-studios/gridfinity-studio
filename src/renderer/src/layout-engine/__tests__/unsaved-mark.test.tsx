/**
 * @vitest-environment jsdom
 *
 * The unsaved mark says whether the project differs from what is saved, on a real engine with
 * its undo history: so it goes away when Undo brings the saved project back.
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
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GridfinitySettings from '@/components/settings/GridfinitySettings'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { FILE_LIMITS } from '../../../../shared/file-limits'
import { createEmptyProject } from '../../../../shared/types/project'
import type { ProjectData } from '../../../../shared/types/project'
import type { OperationResult } from '../../../../shared/types/results'
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import type { LayoutEngine } from '../interface'
import { useBaseUnitGrid } from '../useBaseUnitGrid'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let engine: LayoutEngine
let root: Root
/** What Open reads. */
let file: ProjectData
/** What the last save was given, in JSON. */
let written: string
/** Runs while a save is being written. */
let duringSave: () => void
/** How a save ends, when it does not succeed. */
let saveResult: OperationResult<string> | null

function Sync(): null {
  useEngineUndoRedo(engine)
  useProjectEngineSync()
  useBaseUnitGrid()
  return null
}

const rect = (id: string): Parameters<LayoutEngine['addShape']>[0] => ({
  id,
  type: 'rect',
  x: 200,
  y: 40,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '#cccccc',
  stroke: '#000000',
  strokeWidth: 1,
  groupId: null
})

const open = (): Promise<void> =>
  act(async () => void (await useProject.getState().loadProject('/bins.gfstudio')))
const add = (id: string): Promise<void> => act(async () => engine.addShape(rect(id)))
const save = (): Promise<void> => act(async () => void (await useProject.getState().saveProject()))
const undo = (): Promise<void> => act(async () => useUndoRedo.getState().undo())
const redo = (): Promise<void> => act(async () => useUndoRedo.getState().redo())
const isUnsaved = (): boolean => useProject.getState().isModified

beforeEach(async () => {
  duringSave = () => {}
  saveResult = null
  file = createEmptyProject('Bins')
  file.layoutSnapshot.shapes = [rect('first')] as typeof file.layoutSnapshot.shapes
  vi.stubGlobal('api', {
    project: {
      load: async (filePath: string) => ({
        success: true,
        data: { project: structuredClone(file), filePath }
      }),
      save: async (project: ProjectData, filePath: string) => {
        written = JSON.stringify(project)
        duringSave()
        return saveResult ?? { success: true, data: filePath }
      }
    }
  })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Sync />
      </LayoutEngineCtx.Provider>
    )
  )
  await open()
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('goes away when Undo brings the opened project back, and returns with Redo', async () => {
  expect(isUnsaved()).toBe(false)
  await add('a')
  await add('b')
  expect(isUnsaved()).toBe(true)
  await undo()
  expect(isUnsaved()).toBe(true)
  await undo()
  expect(isUnsaved()).toBe(false)
  await redo()
  expect(isUnsaved()).toBe(true)
  await act(async () => useUndoRedo.getState().goTo(0))
  expect(isUnsaved()).toBe(false)
})

it('goes by the last save, also one made after Undo', async () => {
  await add('a')
  await save()
  expect(isUnsaved()).toBe(false)
  await undo()
  expect(isUnsaved(), 'before what was saved').toBe(true)
  await redo()
  expect(isUnsaved()).toBe(false)

  await undo()
  await save()
  expect(isUnsaved()).toBe(false)
  await redo()
  expect(isUnsaved(), 'after what was saved').toBe(true)
  await undo()
  expect(isUnsaved()).toBe(false)
})

it('stays when a change after Undo leaves the saved project out of reach', async () => {
  await add('a')
  await save()
  await undo()
  await add('b')
  expect(isUnsaved()).toBe(true)
  await undo()
  expect(isUnsaved()).toBe(true)
})

it('goes by each project that is opened, and stays on one that was never saved', async () => {
  await add('a')
  file = createEmptyProject('Other')
  await open()
  expect(isUnsaved()).toBe(false)
  await add('b')
  expect(isUnsaved()).toBe(true)
  await undo()
  expect(isUnsaved()).toBe(false)

  await act(async () => useProject.getState().createNewProject({ name: 'New' }))
  expect(isUnsaved()).toBe(true)
  await add('c')
  await undo()
  expect(isUnsaved()).toBe(true)
})

it('goes away for a file whose layout is put right when it is opened', async () => {
  // The grid is the project's base unit, whatever size the layout has.
  file.layoutSnapshot.gridConfig.size = 30
  await open()
  expect(engine.getGridConfig().size).toBe(42)
  expect(isUnsaved()).toBe(false)
  await add('a')
  await undo()
  expect(isUnsaved()).toBe(false)
})

it('goes by what was written when the project changes during a save', async () => {
  await add('a')
  let meanwhile: boolean | null = null
  duringSave = () => {
    useUndoRedo.getState().undo()
    meanwhile = isUnsaved()
  }
  await save()
  expect(meanwhile, 'as the file was before, while it is written over').toBe(true)
  expect(isUnsaved()).toBe(true)
  await redo()
  expect(isUnsaved()).toBe(false)
})

it('goes by what was written when a bin is resized by its handle during a save', async () => {
  const bin = { type: 'bin', widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true }
  await act(async () =>
    engine.createGroup({
      id: 'bin',
      x: 0,
      y: 0,
      width: 84,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: bin
    })
  )
  // The handle changes the bin's own details in place, and they are those in the project too.
  const setWidth = (units: number): void => {
    const [{ metadata }] = useProject.getState().project!.layoutSnapshot.groups
    ;(metadata as typeof bin).widthUnits = units
  }
  duringSave = () => setWidth(3)
  await save()
  expect(isUnsaved()).toBe(true)
  setWidth(2)
  await add('a')
  await undo()
  expect(isUnsaved()).toBe(false)
})

it('stays after a save that failed, whatever the project goes back to', async () => {
  await add('a')
  saveResult = { success: false, error: 'ENOSPC' }
  await save()
  expect(isUnsaved()).toBe(true)
  await undo()
  expect(isUnsaved(), 'the file can be cut short').toBe(true)
  saveResult = null
  await save()
  expect(isUnsaved()).toBe(false)
})

it('comes on when a save with nothing to save fails', async () => {
  saveResult = { success: false, error: 'ENOSPC' }
  await save()
  expect(isUnsaved()).toBe(true)
})

it.each(['cancelled', 'invalid'] as const)(
  'goes by what was saved before when a save is %s, which writes nothing',
  async (reason) => {
    saveResult = { success: false, reason }
    await save()
    expect(isUnsaved()).toBe(false)
    await add('a')
    await save()
    expect(isUnsaved()).toBe(true)
    await undo()
    expect(isUnsaved()).toBe(false)
  }
)

it('goes away when the base unit is set back', async () => {
  file.layoutSnapshot.shapes = []
  await open()
  const { gridfinity } = useProject.getState().project!
  const setUnit = (baseUnit: number): Promise<void> =>
    act(async () => useProject.getState().updateGridfinity({ ...gridfinity, baseUnit }))
  await setUnit(50)
  await add('a')
  await undo()
  expect(isUnsaved()).toBe(true)
  await setUnit(gridfinity.baseUnit)
  expect(isUnsaved()).toBe(false)
})

/** The Gridfinity settings, as Preferences has them. */
function Settings(): React.JSX.Element {
  const { project, updateGridfinity } = useProject()
  return <GridfinitySettings config={project!.gridfinity} onChange={updateGridfinity} />
}

// Past its limit, a value is taken only when the field is left, here by the save itself.
it.each([
  ['Base unit', '0.5', { baseUnit: 1, gridSpacing: 1 }],
  ['Unit height', '0', { unitHeight: FILE_LIMITS.unitHeight.least }],
  ['Tolerance', '-101', { tolerance: FILE_LIMITS.tolerance.least }]
])('goes away with a save that settles %s, typed past its limit', async (name, typed, settled) => {
  file.layoutSnapshot.shapes = []
  await open()
  await add('undone')
  await undo()
  const panel = document.body.appendChild(document.createElement('div'))
  const settings = createRoot(panel)
  await act(async () => settings.render(<Settings />))
  const field = panel.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
  await act(async () => {
    field.focus()
    const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
    set!.call(field, typed)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await save()
  const { gridfinity, layoutSnapshot } = JSON.parse(written) as ProjectData
  expect(gridfinity).toMatchObject(settled)
  expect(layoutSnapshot.gridConfig.size, 'the grid in the file').toBe(gridfinity.baseUnit)
  expect(isUnsaved()).toBe(false)
  const { canRedo } = useUndoRedo.getState()
  expect(canRedo, 'a step from before is kept, but not on another grid').toBe(name !== 'Base unit')
  await act(async () => settings.unmount())
})

it('stays while the settings differ, and goes away when they are set back', async () => {
  const { name } = useProject.getState().project!.settings
  await act(async () => useProject.getState().updateSettings({ name: 'Bits' }))
  await add('a')
  await undo()
  expect(isUnsaved()).toBe(true)
  await act(async () => useProject.getState().updateSettings({ name }))
  expect(isUnsaved()).toBe(false)
})
