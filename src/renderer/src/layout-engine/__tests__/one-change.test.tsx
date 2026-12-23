/**
 * @vitest-environment jsdom
 *
 * A change of many shapes, and a layout loaded by Undo or on open, is one change: reported at
 * one revision, recorded once, and stacked once at its end.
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
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { createLayoutEngine } from '../create-engine'
import type { LayoutEngine } from '../interface'
import type { LayoutGroup, LayoutShape } from '../types'
import { useBinArtwork } from '../useBinArtwork'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function rect(id: string, size: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x: 0,
    y: 0,
    width: size,
    height: size,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  }
}

const bin: LayoutGroup = {
  id: 'bin',
  x: 100,
  y: 184,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
}

describe('a change of many shapes', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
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
  })

  it('is reported at one revision, and the next change at another', () => {
    const seen: number[] = []
    engine.on('shapeCreated', () => seen.push(engine.getRevision()))

    engine.batch(() => ['a', 'b', 'c'].forEach((id) => engine.addShape(rect(id, 10))))
    engine.addShape(rect('d', 10))

    expect(new Set(seen.slice(0, 3)).size).toBe(1)
    expect(seen[3]).toBeGreaterThan(seen[2])
  })

  /** The shapes on the canvas, bottom first. */
  const stacked = (): string[] =>
    Konva.stages
      .at(-1)!
      .find('.shape')
      .sort((a, b) => a.zIndex() - b.zIndex())
      .map((node) => node.id())

  it('leaves the smallest shape on top, however the shapes were added', () => {
    engine.batch(() => {
      engine.addShape(rect('small', 10))
      engine.addShape(rect('large', 60))
      engine.addShape(rect('middle', 30))
    })
    expect(stacked()).toEqual(['large', 'middle', 'small'])

    engine.loadSnapshot(engine.toSnapshot())
    expect(stacked()).toEqual(['large', 'middle', 'small'])
  })

  it('is read once for the undo history, as one step', async () => {
    let history: ReturnType<typeof useEngineUndoRedo> | undefined
    function Recorder(): null {
      history = useEngineUndoRedo(engine)
      return null
    }
    await act(async () => root.render(<Recorder />))
    const read = vi.spyOn(engine, 'toSnapshot')

    await act(async () => {
      engine.batch(() => {
        for (let i = 0; i < 20; i++) engine.addShape(rect(`s${i}`, 10))
      })
    })
    expect(read).toHaveBeenCalledTimes(1)

    await act(async () => history?.undo())
    expect(engine.getAllShapes()).toEqual([])
    expect(history?.canUndo).toBe(false)
    // Recording goes on after an undo.
    await act(async () => engine.addShape(rect('later', 10)))
    expect(history?.canUndo).toBe(true)
  })

  it('has its bins’ artwork drawn again after a layout is loaded', async () => {
    engine.createGroup(bin)
    function Artwork({ tick }: { tick: number }): null {
      useBinArtwork(engine, DEFAULT_GRIDFINITY_CONFIG, tick)
      return null
    }
    await act(async () => root.render(<Artwork tick={1} />))
    const draw = vi.spyOn(engine, 'setGroupDecorations')

    // The same bin, made again on the canvas without its artwork.
    engine.loadSnapshot(engine.toSnapshot())
    await act(async () => root.render(<Artwork tick={2} />))

    expect(draw).toHaveBeenCalledWith('bin', expect.any(Array))
  })
})
