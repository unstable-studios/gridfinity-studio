/**
 * @vitest-environment jsdom
 *
 * Esc while the cuts of a split are being placed, on a real engine.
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { callOffDragOnCommand } from '@/layout-engine/call-off-drag'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { useSplitMode } from '@/hooks/useSplitMode'
import { addBin } from '@/lib/new-bin'
import { DEFAULT_NEW_BIN } from '../../../../shared/types/project'
import SplitCutsLayer from '../SplitCutsLayer'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CUTS = { x: [1], y: [] }

describe('placing cuts', () => {
  let engine: KonvaEngine
  let root: Root
  let stop: () => void
  let binId: string

  beforeEach(() => {
    const container = document.body.appendChild(document.createElement('div'))
    engine = new KonvaEngine()
    engine.mount(container)
    stop = callOffDragOnCommand(engine)
    binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, 42, DEFAULT_NEW_BIN)
    engine.select([binId])
    root = createRoot(document.body.appendChild(document.createElement('div')))
    act(() =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <SplitCutsLayer />
        </LayoutEngineCtx.Provider>
      )
    )
    act(() => useSplitMode.getState().start(binId, CUTS))
  })

  afterEach(() => {
    act(() => root.unmount())
    stop()
    engine.dispose()
    document.body.replaceChildren()
  })

  const press = (): void =>
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    })

  it('goes on after an Esc that calls off a drag of the bin, and stops at the next', () => {
    const start = engine.toSnapshot()
    const node = Konva.stages.at(-1)!.findOne((each: Konva.Node) => each.id() === binId)!
    act(() => {
      node.startDrag()
      node.x(node.x() + 100)
    })
    press()
    expect(node.isDragging()).toBe(false)
    expect(engine.toSnapshot()).toEqual(start)
    expect(useSplitMode.getState()).toMatchObject({ binId, cuts: CUTS })
    press()
    expect(useSplitMode.getState().binId).toBeNull()
  })
})
