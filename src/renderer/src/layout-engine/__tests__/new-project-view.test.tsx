/**
 * @vitest-environment jsdom
 *
 * What a new project made with a size opens as, on a real engine with its undo history: its
 * space and baseplate are what it begins with, nothing is selected, and the view is fitted to
 * the space. Any other project opens with the view where it is.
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
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { EXAMPLE_PROJECTS } from '@/lib/example-projects'
import type { DrawerAlign } from '@/lib/drawer'
import type { NewSpace } from '@/lib/new-project-space'
import { hasUnsavedWork } from '@/lib/unsaved-work'
import { SPACE_VIEW } from '@/lib/window-layout'
import { createEmptyProject } from '../../../../shared/types/project'
import type { ProjectData } from '../../../../shared/types/project'
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import { viewToFit } from '../fit-view'
import type { LayoutEngine } from '../interface'
import type { ViewportState } from '../types'
import { useBaseUnitGrid } from '../useBaseUnitGrid'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CENTERED: DrawerAlign = { across: 'center', deep: 'middle' }
/** The canvas jsdom gives the engine, which has no layout to measure. */
const CANVAS = { width: 800, height: 600 }

let engine: LayoutEngine
let root: Root
/** What Open reads. */
let file: ProjectData

function Sync(): null {
  useEngineUndoRedo(engine)
  useProjectEngineSync()
  useBaseUnitGrid()
  return null
}

const create = (config: { name?: string; baseUnit?: number; space?: NewSpace }): Promise<void> =>
  act(async () => useProject.getState().createNewProject(config))
const open = (): Promise<void> =>
  act(async () => void (await useProject.getState().loadProject('/shelf.gfstudio')))

/** That two views are the same, whatever the last digit of each number. */
function expectSameView(view: ViewportState, expected: ViewportState): void {
  expect(view.zoom).toBeCloseTo(expected.zoom, 9)
  expect(view.panX).toBeCloseTo(expected.panX, 6)
  expect(view.panY).toBeCloseTo(expected.panY, 6)
}

/** The view fitted to a space of this size at the origin, at this base unit. */
const fitted = (width: number, depth: number, unit: number): ViewportState =>
  viewToFit({ minX: 0, maxX: width, minY: -depth, maxY: 0 }, CANVAS, SPACE_VIEW, {
    min: 0.1,
    max: 64 / unit
  })

beforeEach(async () => {
  file = createEmptyProject('Shelf')
  file.layoutSnapshot.drawer = { x: 0, y: 0, width: 900, depth: 500, clearance: 0.5 }
  vi.stubGlobal('api', {
    project: {
      load: async (filePath: string) => ({
        success: true,
        data: { project: structuredClone(file), filePath }
      })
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
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('begins with its space and the baseplate that fills it: nothing selected, nothing to undo', async () => {
  await create({
    name: 'Shelf',
    baseUnit: 42,
    space: { width: 400, depth: 300, fill: true, align: CENTERED }
  })

  expect(engine.getDrawer()).toEqual({ x: 0, y: 0, width: 400, depth: 300, clearance: 0.5 })
  expect(engine.getAllBaseplates()).toHaveLength(1)
  expect(engine.getAllBaseplates()[0]).toMatchObject({
    name: 'Baseplate 1',
    widthUnits: 9,
    depthUnits: 7
  })
  expect(engine.getAllGroups()).toEqual([])
  expect(engine.getSelectedIds()).toEqual([])
  expect(engine.getBaseplateMode()).toBe(false)
  expect(useUndoRedo.getState()).toMatchObject({ canUndo: false, canRedo: false })
  // The project the store holds is the one the engine has, so the first change is one step.
  expect(useProject.getState().project?.layoutSnapshot.baseplates).toEqual(
    engine.getAllBaseplates()
  )
})

it('opens on its space, at the base unit it was made with', async () => {
  await create({ baseUnit: 42, space: { width: 400, depth: 300, fill: true, align: CENTERED } })
  expectSameView(engine.getViewport(), fitted(400, 300, 42))

  // A space that has to be drawn smaller to show whole, and a grid of another size.
  await create({ baseUnit: 50, space: { width: 2000, depth: 900, fill: false, align: CENTERED } })
  expect(engine.getGridConfig().size).toBe(50)
  expectSameView(engine.getViewport(), fitted(2000, 900, 50))
  expect(engine.getViewport().zoom).toBeLessThan(64 / 50)
  expect(engine.getAllBaseplates()).toEqual([])
})

it('leaves the view where it is for a project with no size, and for one that is opened', async () => {
  await create({ name: 'Empty' })
  const start = engine.getViewport()
  expect(engine.getDrawer()).toBeNull()
  expect(useProject.getState().openingView).toBeNull()

  // Where a person left it.
  await act(async () => engine.zoomTo(0.7, { x: 300, y: 200 }))
  const left = engine.getViewport()
  expect(left).not.toEqual(start)
  await create({ name: 'Empty again' })
  expect(engine.getViewport()).toEqual(left)

  // A file with a space is opened as any file is.
  await open()
  expect(engine.getDrawer()).toMatchObject({ width: 900, depth: 500 })
  expect(engine.getViewport()).toEqual(left)

  // And after a project that was fitted, the next one with no size is not.
  await create({ space: { width: 400, depth: 300, fill: false, align: CENTERED } })
  const onSpace = engine.getViewport()
  expect(onSpace).not.toEqual(left)
  expect(useProject.getState().openingView).toEqual({
    load: useProject.getState().loadId,
    view: 'space'
  })
  await create({ name: 'Empty' })
  expect(useProject.getState().openingView).toBeNull()
  expect(engine.getViewport()).toEqual(onSpace)
})

it('opens an example on the home view, wherever the view was left', async () => {
  await create({ name: 'Empty' })
  const home = engine.getViewport()
  // Far from where an example is built, and drawn small.
  await act(async () => engine.zoomTo(0.3, { x: 700, y: 50 }))
  await act(async () => engine.applyPan(-4000, 3000))
  expect(engine.getViewport()).not.toEqual(home)

  for (const example of EXAMPLE_PROJECTS) {
    await act(async () => useProject.getState().openExample(example))
    expect(useProject.getState().project?.settings.name).toBe(example.name)
    // The same grid as the empty project's, so the same home view.
    expect(engine.getViewport(), example.name).toEqual(home)
    await act(async () => engine.applyPan(-900, 700))
  }

  // A file opened after an example is opened as any file is: where the view is.
  const left = engine.getViewport()
  await open()
  expect(engine.getViewport()).toEqual(left)
})

it('is work to ask about before it is closed or replaced, which a project with no size is not', async () => {
  await create({ name: 'Empty' })
  expect(hasUnsavedWork(useProject.getState())).toBe(false)

  // The size was typed: the space alone is something to lose.
  await create({ space: { width: 400, depth: 300, fill: false, align: CENTERED } })
  expect(hasUnsavedWork(useProject.getState())).toBe(true)
})

it('is not fitted again when the same project is loaded into the engine once more', async () => {
  await create({ space: { width: 400, depth: 300, fill: true, align: CENTERED } })
  await act(async () => engine.zoomTo(0.7, { x: 300, y: 200 }))
  const left = engine.getViewport()

  // A change to the layout gives the store a new snapshot, and the sync runs again.
  await act(async () => engine.setDrawer({ ...engine.getDrawer()!, width: 500 }))
  expect(engine.getViewport()).toEqual(left)
})
