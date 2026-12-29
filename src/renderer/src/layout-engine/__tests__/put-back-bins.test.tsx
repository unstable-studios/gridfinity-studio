/**
 * @vitest-environment jsdom
 *
 * Bins dragged less than half a cell snap back to where they were. That is no change: no undo
 * step, and nothing to save. On a real engine with Konva's own drag.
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

import Konva from 'konva'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createEmptyProject } from '../../../../shared/types/project'
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import type { LayoutEngine } from '../interface'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

let engine: LayoutEngine
let root: Root

function Sync(): null {
  useEngineUndoRedo(engine)
  useProjectEngineSync()
  return null
}

beforeEach(async () => {
  vi.stubGlobal('api', { project: { save: async () => ({ success: true, data: '/b.gfstudio' }) } })
  const container = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  engine = createLayoutEngine()
  engine.mount(container)
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

/** A saved project with two bins a cell apart, the first with a pocket, on a grid of `unit`. */
async function start(unit: number, cell: number): Promise<void> {
  const project = createEmptyProject('Bins')
  project.gridfinity.baseUnit = unit
  project.gridfinity.gridSpacing = unit
  await act(async () => {
    useProject.setState({ project, filePath: '/b.gfstudio', loadId: useProject.getState().loadId + 1 }) // prettier-ignore
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Sync />
      </LayoutEngineCtx.Provider>
    )
  })
  await act(async () => {
    for (const [i, id] of ['one', 'two'].entries()) {
      const at = cell + 2 * i
      const metadata = { type: 'bin', name: id, widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true } // prettier-ignore
      engine.createGroup({ id, x: at * unit, y: cell * unit, width: unit, height: unit, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
    }
    engine.addShape({ ...style, id: 'pocket', type: 'rect', x: (cell + 0.5) * unit, y: (cell - 0.5) * unit, width: 5, height: 5, groupId: null }) // prettier-ignore
    engine.addToGroup('pocket', 'one')
  })
  await act(async () => void (await useProject.getState().saveProject()))
}

const drag = (id: string, by: number): Promise<void> =>
  act(async () => {
    const stage = Konva.stages.at(-1)!
    const node = stage.findOne((one: Konva.Node) => one.id() === id)!
    const { x, y } = node.getAbsolutePosition()
    const to = by * stage.scaleX()
    stage.setPointersPositions({ clientX: x, clientY: y })
    node.startDrag()
    for (const part of [0.5, 1]) {
      const at = { clientX: x + to * part, clientY: y + to * part }
      window.dispatchEvent(new MouseEvent('mousemove', at))
    }
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: x + to, clientY: y + to }))
  })
const state = (): unknown => ({
  layout: JSON.stringify(engine.toSnapshot()),
  steps: useUndoRedo.getState().history.labels,
  unsaved: useProject.getState().isModified
})

it.each([42, 25.4])('moves only a loose pocket when its bin of %s mm goes back', async (unit) => {
  for (const cell of [-7, -3, 0, 1, 3, 6, 11]) {
    await start(unit, cell)
    const x = (cell + 5) * unit
    await act(async () => {
      engine.addShape({ ...style, id: 'loose', type: 'rect', x, y: cell * unit, width: 5, height: 5, groupId: null }) // prettier-ignore
      engine.select(['loose', 'one'])
    })
    const bins = JSON.stringify(engine.getAllGroups())
    const moved = vi.fn()
    const off = engine.on('groupMoved', moved)
    await drag('loose', unit * 0.4)
    off()
    expect(JSON.stringify(engine.getAllGroups()), `at cell ${cell}`).toBe(bins)
    expect(moved).not.toHaveBeenCalled()
    expect(engine.getShape('loose')!.x).toBeCloseTo(x + unit * 0.4)
    await act(async () => engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [] }))
  }
})

it('still says so when a bin goes back onto one it overlaps', async () => {
  await start(42, 0)
  const overlapping = engine.toSnapshot()
  overlapping.groups.find(({ id }) => id === 'two')!.x = 0
  await act(async () => engine.loadSnapshot(overlapping))
  for (const selected of [[], ['one', 'pocket']]) {
    engine.select(selected)
    const refused = vi.fn()
    const off = engine.on('collisionRejected', refused)
    await drag('one', 42 * 0.4)
    off()
    expect(refused).toHaveBeenCalled()
    expect(engine.getGroup('one')).toMatchObject({ x: 0, y: 0 })
  }
})

it.each([42, 25.4])(
  'leaves a pocket outside the bin of its group alone when the bin of %s mm goes back',
  async (unit) => {
    for (const cell of [-7, -3, 0, 1, 3, 6, 11]) {
      await start(unit, cell)
      await act(async () => {
        // Between the two bins, and grouped with the pocket in the first.
        engine.addShape({ ...style, id: 'outside', type: 'rect', x: (cell + 1.5) * unit, y: (cell - 0.5) * unit, width: 5, height: 5, groupId: null }) // prettier-ignore
        expect(engine.groupItems(['pocket', 'outside'])).not.toBeNull()
      })
      await act(async () => void (await useProject.getState().saveProject()))
      expect(engine.getShape('outside')!.groupId).toBeNull()
      for (const grabbed of ['one', 'outside']) {
        engine.select(['one', 'outside'])
        const before = state()
        expect(before).toMatchObject({ unsaved: false })
        // Drawn exactly where it was, too: not off by the rounding of the way there and back.
        const node = Konva.stages.at(-1)!.findOne('#outside')!
        const drawnAt = node.position()
        const moved = vi.fn()
        const offs = (['groupMoved', 'shapeMoved'] as const).map((name) => engine.on(name, moved))
        await drag(grabbed, unit * 0.4)
        offs.forEach((off) => off())
        expect(state(), `by ${grabbed} at cell ${cell}`).toEqual(before)
        expect(node.position(), `drawn, by ${grabbed} at cell ${cell}`).toEqual(drawnAt)
        expect(moved).not.toHaveBeenCalled()
      }
      await act(async () => engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [] }))
    }
  }
)

describe.each([
  ['a bin', [], 'one'],
  ['two bins', ['one', 'two'], 'two'],
  ['a pocket with its bin', ['pocket', 'one'], 'pocket'],
  ['a pocket with its bin and another', ['pocket', 'one', 'two'], 'pocket']
])('dragging %s', (_, selected, grabbed) => {
  // On a 25.4 mm grid a place worked out again can differ in its last digit.
  it.each([42, 25.4])('less than half a cell of %s mm changes nothing', async (unit) => {
    for (const cell of [-7, -3, 0, 1, 3, 6, 11]) {
      await start(unit, cell)
      engine.select(selected)
      const before = state()
      expect(before).toMatchObject({ unsaved: false })
      const moved = vi.fn()
      const off = engine.on('groupMoved', moved)
      await drag(grabbed, unit * 0.4)
      off()
      expect(state(), `at cell ${cell}`).toEqual(before)
      expect(moved).not.toHaveBeenCalled()
      await act(async () => engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [] }))
    }
  })

  it('more than half a cell is one step, and unsaved', async () => {
    await start(42, 0)
    engine.select(selected)
    const { length } = useUndoRedo.getState().history.labels
    await drag(grabbed, 42 * 0.6)
    expect(engine.getGroup(grabbed === 'two' ? 'two' : 'one')!.y).toBe(42)
    expect(useUndoRedo.getState().history.labels).toHaveLength(length + 1)
    expect(useProject.getState().isModified).toBe(true)
  })
})
