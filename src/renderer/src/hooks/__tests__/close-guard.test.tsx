/**
 * @vitest-environment jsdom
 *
 * What the renderer tells the main process about unsaved work, on a real engine: that is what
 * decides whether closing the window asks first.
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useProjectEngineSync } from '@/layout-engine/useProjectEngineSync'
import { useCloseGuard } from '../useCloseGuard'
import { useProject } from '../useProject'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Each kind of item, on its own in a project. */
const ADD: Record<string, (engine: LayoutEngine) => void> = {
  bin: (engine) =>
    engine.createGroup({
      id: 'item',
      x: 0,
      y: 84,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
    }),
  shape: (engine) =>
    engine.addShape({
      id: 'item',
      type: 'rect',
      x: 10,
      y: 10,
      width: 20,
      height: 20,
      rotation: 0,
      groupId: null,
      fill: '#eeeeee',
      stroke: '#000000',
      strokeWidth: 1
    }),
  baseplate: (engine) =>
    engine.addBaseplate({
      id: 'item',
      x: 0,
      y: 84,
      widthUnits: 3,
      depthUnits: 2,
      padding: { left: 0, right: 0, front: 0, back: 0 },
      features: []
    })
}

describe('useCloseGuard', () => {
  const setUnsaved = vi.fn()
  /** Answers the main process's request to save, as the hook registered it. */
  let saveOnRequest: () => Promise<boolean>
  let engine: LayoutEngine
  let root: Root

  function Editor(): null {
    useProjectEngineSync()
    useCloseGuard()
    return null
  }

  let finishOnRequest: () => boolean

  beforeEach(async () => {
    setUnsaved.mockReset()
    vi.stubGlobal('api', {
      closeGuard: {
        setUnsaved,
        setTyping: () => {},
        onFinishTyping: (finish: () => boolean) => {
          finishOnRequest = finish
          return () => {}
        },
        onSaveRequested: (save: () => Promise<boolean>) => {
          saveOnRequest = save
          return () => {}
        }
      },
      project: {
        // The bin is drawn while the save dialog is up, too late for the file.
        save: async () => {
          ADD.bin(engine)
          return { success: true, data: '/drawer.gfstudio' }
        }
      }
    })
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    useProject.getState().createNewProject()
    root = createRoot(document.createElement('div'))
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Editor />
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

  it('has nothing to lose in a new project with nothing in it', () => {
    expect(setUnsaved).toHaveBeenLastCalledWith(false)
  })

  it.each(Object.keys(ADD))(
    'has a new project’s only %s to lose, until it is deleted',
    async (kind) => {
      await act(async () => ADD[kind](engine))
      expect(setUnsaved).toHaveBeenLastCalledWith(true)

      await act(async () => {
        if (kind === 'bin') engine.removeGroup('item')
        else if (kind === 'shape') engine.removeShape('item')
        else engine.removeBaseplate('item')
      })
      expect(setUnsaved).toHaveBeenLastCalledWith(false)
    }
  )

  it('has a typed value stored from where things were before a drag that is going on', async () => {
    await act(async () => ADD.shape(engine))
    const before = engine.getShape('item')
    let read: unknown
    const field = document.body.appendChild(document.createElement('input'))
    field.addEventListener('blur', () => (read = engine.getShape('item')))
    field.focus()
    const node = Konva.stages.at(-1)!.findOne((each: Konva.Node) => each.id() === 'item')!
    node.startDrag()
    node.x(node.x() + 30)

    await act(async () => void finishOnRequest())
    expect(read).toEqual(before)
    expect(node.isDragging()).toBe(false)
  })

  it('does not call the work saved when some was added during the save', async () => {
    await act(async () => ADD.baseplate(engine))
    let saved: boolean | undefined
    await act(async () => {
      saved = await saveOnRequest()
    })
    expect(saved).toBe(false)
    expect(setUnsaved).toHaveBeenLastCalledWith(true)
  })
})
