/**
 * @vitest-environment jsdom
 *
 * Whatever interrupts a drag of baseplates does what it does with no drag going on: the
 * baseplates and the bins on them are where they were first, and letting go adds nothing. No key
 * is pressed here, as when closing the window asks for a save, so nothing else calls the drag off.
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
import { useCloseGuard } from '@/hooks/useCloseGuard'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { joinBins, planJoin } from '@/lib/join-bins'
import { removeItems } from '@/lib/remove-items'
import { splitBin } from '@/lib/split-bin'
import { DEFAULT_GRIDFINITY_CONFIG, createEmptyProject } from '../../../../shared/types/project'
import { LayoutEngineCtx } from '../engine-context'
import { KonvaEngine } from '../konva-engine'
import type { LayoutBaseplate, LayoutGroup, LayoutSnapshot } from '../types'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const plate = (id: string, x: number, widthUnits: number): LayoutBaseplate => ({
  id,
  name: id,
  x,
  y: 84,
  widthUnits,
  depthUnits: 2,
  padding: { left: 0, right: 0, front: 0, back: 0 },
  features: []
})

const bin = (id: string, x: number): LayoutGroup => ({
  id,
  x,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin' }
})

describe.each([
  ['with the bins on them', true],
  ['without their bins', false]
])('a drag of baseplates %s, interrupted by', (_, moveContents) => {
  let engine: KonvaEngine
  let root: Root
  let layout: LayoutSnapshot
  /** What the main process asks for as the window is closed. */
  let finishTyping: () => boolean
  let saveOnRequest: () => Promise<boolean>
  const save = vi.fn()

  function Editor(): null {
    useEngineUndoRedo(engine)
    useProjectEngineSync()
    useCloseGuard()
    return null
  }

  const stage = (): Konva.Stage => Konva.stages.at(-1)!
  const node = (id: string): Konva.Node | undefined =>
    stage().findOne((each: Konva.Node) => each.id() === id)

  /** Drag it this far, in millimeters. Returns what moves on and lets go. */
  const hold = async (id: string, dx: number, dy: number): Promise<() => Promise<void>> => {
    const from = node(id)!.getAbsolutePosition()
    const mouse = (type: string, x: number, y: number): Promise<void> =>
      act(async () => {
        const scale = stage().scaleX()
        const at = { clientX: from.x + x * scale, clientY: from.y + y * scale }
        window.dispatchEvent(new MouseEvent(type, at))
      })
    stage().setPointersPositions({ clientX: from.x, clientY: from.y })
    node(id)!.startDrag()
    await mouse('mousemove', dx / 2, dy / 2)
    await mouse('mousemove', dx, dy)
    return async () => {
      await mouse('mousemove', dx + 42, dy)
      await mouse('mouseup', dx + 42, dy)
    }
  }

  const COMMANDS: Record<string, () => unknown> = {
    'deleting one of the baseplates': () => removeItems(engine, ['a']),
    'deleting a bin on it': () => removeItems(engine, ['left']),
    undo: () => useUndoRedo.getState().undo(),
    'joining the bins on it': () => {
      const plan = planJoin(engine, ['left', 'right'], 42)
      if (plan?.kind !== 'join') throw new Error('The bins can’t be joined')
      joinBins(engine, plan, {}, () => 'joined')
    },
    'splitting a bin on it': () =>
      splitBin(engine, 'left', { x: [1], y: [] }, DEFAULT_GRIDFINITY_CONFIG),
    saving: () => useProject.getState().saveProject(),
    'opening another project': () => useProject.getState().loadProject('/other.gfstudio'),
    'closing the window': () => {
      finishTyping()
      return saveOnRequest()
    }
  }

  /** What there is to see, save and undo. New ids are random, so they go by their order. */
  const state = (): unknown => {
    const { history, canUndo, canRedo } = useUndoRedo.getState()
    const ids: string[] = []
    const all = JSON.stringify({
      layout: engine.toSnapshot(),
      drawn: [...engine.getAllBaseplates(), ...engine.getAllGroups()].map(({ id }) => [
        id,
        node(id)!.position()
      ]),
      selected: engine.getSelectedIds(),
      history: { ...history, canUndo, canRedo },
      project: useProject.getState().project?.layoutSnapshot,
      unsaved: useProject.getState().isModified,
      saved: save.mock.calls.map(([project]) => project.layoutSnapshot)
    })
    return JSON.parse(
      all.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (id) => {
        if (!ids.includes(id)) ids.push(id)
        return `new ${ids.indexOf(id)}`
      })
    )
  }

  /** The project as opened, with one change made to it, and both baseplates selected. */
  const open = (): Promise<void> =>
    act(async () => {
      save.mockClear()
      engine.loadSnapshot(structuredClone(layout))
      useUndoRedo.getState().reset()
      const left = engine.getGroup('left')!
      engine.updateGroup('left', { metadata: { ...left.metadata!, name: 'Renamed' } })
      engine.select(['a', 'b'])
    })

  beforeEach(async () => {
    const other = createEmptyProject('Other')
    save.mockImplementation(async () => ({ success: true, data: '/drawer.gfstudio' }))
    vi.stubGlobal('api', {
      closeGuard: {
        setUnsaved: () => {},
        setTyping: () => {},
        onFinishTyping: (finish: () => boolean) => ((finishTyping = finish), () => {}),
        onSaveRequested: (asked: () => Promise<boolean>) => ((saveOnRequest = asked), () => {})
      },
      project: {
        save,
        load: async () => ({
          success: true,
          data: {
            filePath: '/other.gfstudio',
            project: {
              ...other,
              layoutSnapshot: { ...other.layoutSnapshot, baseplates: [plate('a', 210, 3)] }
            }
          }
        })
      }
    })
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = new KonvaEngine()
    engine.mount(container)
    root = createRoot(document.createElement('div'))
    useProject.setState({ project: createEmptyProject('Drawer'), filePath: '/drawer.gfstudio' })
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Editor />
        </LayoutEngineCtx.Provider>
      )
    )
    layout = {
      ...engine.toSnapshot(),
      baseplates: [plate('a', 0, 4), plate('b', 420, 2)],
      groups: [bin('left', 0), bin('right', 84), bin('away', 420)]
    }
    engine.setBaseplateMode(true)
    engine.setMoveContents(moveContents)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    useProject.setState({ project: null, filePath: null, isModified: false })
  })

  it.each(Object.keys(COMMANDS))('%s', async (name) => {
    await open()
    const before = state()
    await act(async () => void (await COMMANDS[name]()))
    const undisturbed = state()
    expect(undisturbed).not.toEqual(before)

    await open()
    const starts = ['a', 'b', 'left'].map((id) => node(id)!.y())
    const letGo = await hold('a', 0, 210)
    const went = ['a', 'b', 'left'].map((id, i) => node(id)!.y() - starts[i])
    expect(went).toEqual([210, 210, moveContents ? 210 : 0])
    await act(async () => void (await COMMANDS[name]()))
    expect(state()).toEqual(undisturbed)
    await letGo()
    expect(state()).toEqual(undisturbed)

    // The next drag is one like any other, and stays when a key would call one off.
    const [next] = engine.getAllBaseplates()
    await act(async () => engine.select([next.id]))
    await (
      await hold(next.id, 0, 420)
    )()
    const moved = { ...next, x: next.x + 42, y: next.y + 420 }
    engine.callOffDrag()
    expect(engine.getBaseplate(next.id)).toEqual(moved)
  })
})
