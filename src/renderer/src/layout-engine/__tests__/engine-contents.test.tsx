/**
 * @vitest-environment jsdom
 *
 * `useEngineContents` is `useEngineState` without the viewport: what reads it is run again when
 * the selection or the layout changes, and not on a pan or a zoom.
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
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import type { LayoutEngine } from '../interface'
import type { LayoutShape } from '../types'
import { useEngineContents, useEngineState } from '../useLayoutEngine'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const rect = (id: string): LayoutShape => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '#cccccc',
  stroke: '#000000',
  strokeWidth: 1,
  groupId: null
})

describe('the engine state without the viewport', () => {
  let engine: LayoutEngine
  let root: Root
  /** How often each reader was run, and what the one without the viewport read last. */
  let runs: { contents: number; state: number }
  let read: { selectedIds: string[]; tick: number }

  function Contents(): null {
    runs.contents += 1
    read = useEngineContents()
    return null
  }

  function State(): null {
    runs.state += 1
    useEngineState()
    return null
  }

  beforeEach(async () => {
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    engine.addShape(rect('a'))
    runs = { contents: 0, state: 0 }
    root = createRoot(document.createElement('div'))
    const ref = { current: null }
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider
          value={{ engine, containerRef: ref, sidebarRef: ref, gestureRef: ref }}
        >
          <Contents />
          <State />
        </LayoutEngineCtx.Provider>
      )
    )
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
  })

  it('is not read again on a pan or a zoom, which the whole state is', async () => {
    const before = { ...runs }
    const viewport = engine.getViewport()

    await act(async () => engine.panTo(viewport.panX + 40, viewport.panY + 25))
    await act(async () => engine.zoomTo(viewport.zoom * 2))

    expect(engine.getViewport()).not.toEqual(viewport)
    expect(runs.contents).toBe(before.contents)
    expect(runs.state).toBeGreaterThan(before.state)
  })

  it('is read again when the selection changes', async () => {
    const before = runs.contents
    await act(async () => engine.select(['a']))

    expect(runs.contents).toBeGreaterThan(before)
    expect(read.selectedIds).toEqual(['a'])
  })

  it('is read again when the layout changes, with a new tick', async () => {
    const before = { runs: runs.contents, tick: read.tick }
    await act(async () => engine.addShape(rect('b')))

    expect(runs.contents).toBeGreaterThan(before.runs)
    expect(read.tick).toBeGreaterThan(before.tick)
  })
})
