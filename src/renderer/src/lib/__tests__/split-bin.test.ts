/**
 * @vitest-environment jsdom
 *
 * Splitting a bin too big for the bed: where the cuts go, and what happens to its pockets,
 * through the real canvas engine.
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { isBinGroup } from '@/layout-engine/types'
import { addBin } from '../new-bin'
import { autoCuts, clipToBox, splitBin } from '../split-bin'
import { DEFAULT_NEW_BIN } from '../../../../shared/types/project'

const U = 42
const GRID = { baseUnit: U, tolerance: 0.25 }

describe('autoCuts', () => {
  it('cuts into the fewest even pieces that fit', () => {
    // 256 mm takes 6 units (251.5 mm); 10 units need two pieces of 5.
    expect(autoCuts({ widthUnits: 10, depthUnits: 4 }, GRID, { width: 256, depth: 256 })).toEqual(
      { x: [5], y: [] }
    )
    // 7 units over a 6-unit bed: 4 and 3.
    expect(autoCuts({ widthUnits: 7, depthUnits: 7 }, GRID, { width: 256, depth: 256 })).toEqual({
      x: [4],
      y: [4]
    })
  })

  it('turns the pieces when that needs fewer', () => {
    // A 250 × 130 bed takes 5 × 3 units; a 3 × 10 bin fits in 2 pieces turned, 4 square.
    expect(autoCuts({ widthUnits: 3, depthUnits: 10 }, GRID, { width: 250, depth: 130 })).toEqual(
      { x: [], y: [5] }
    )
  })

  it('gives none when not even one unit fits', () => {
    expect(autoCuts({ widthUnits: 3, depthUnits: 3 }, GRID, { width: 30, depth: 300 })).toBeNull()
  })
})

describe('clipToBox', () => {
  it('keeps the part of a square inside the box', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 }
    ]
    const part = clipToBox(square, { left: 5, right: 20, top: -5, bottom: 20 })
    expect(Math.min(...part.map((p) => p.x))).toBeCloseTo(5)
    expect(Math.max(...part.map((p) => p.x))).toBeCloseTo(10)
  })
})

describe('splitBin', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('cuts a pocket that crosses a cut, keeps one that does not, and can be put back', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
    const style = { fill: '#000', stroke: '#000', strokeWidth: 1, rotation: 0, groupId: null }
    // Across the middle of the bin, where the cut goes.
    engine.addShape({
      id: 'across',
      type: 'rect',
      x: center.x,
      y: center.y,
      width: 40,
      height: 20,
      ...style
    })
    engine.addToGroup('across', binId)
    // Well inside the left half.
    engine.addShape({
      id: 'left',
      type: 'rect',
      x: bin.x + 20,
      y: center.y,
      width: 10,
      height: 10,
      ...style
    })
    engine.addToGroup('left', binId)
    const before = engine.toSnapshot()

    const ids = splitBin(engine, binId, { x: [2], y: [] }, U)

    expect(ids).toHaveLength(2)
    expect(engine.getGroup(binId)).toBeUndefined()
    const pieces = ids.map((id) => engine.getGroup(id)!)
    expect(pieces.every((p) => isBinGroup(p) && p.metadata.widthUnits === 2)).toBe(true)
    expect(pieces[0].x).toBeCloseTo(bin.x)
    expect(pieces[1].x).toBeCloseTo(bin.x + 2 * U)

    const shapes = engine.getAllShapes()
    expect(shapes.find((s) => s.id === 'left')?.groupId).toBe(ids[0])
    const parts = shapes.filter((s) => s.id !== 'left')
    expect(parts).toHaveLength(2)
    expect(parts.map((s) => s.groupId).sort()).toEqual([...ids].sort())
    for (const part of parts) {
      expect(part.type).toBe('rect')
      if (part.type === 'rect') expect(part.width).toBeCloseTo(20)
    }

    // The snapshot before can be put back whole: what undo does.
    engine.loadSnapshot(before)
    expect(engine.getGroup(binId)).toBeDefined()
  })

  it('leaves a bin with no cuts alone', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    expect(splitBin(engine, binId, { x: [], y: [] }, U)).toEqual([])
    expect(engine.getGroup(binId)).toBeDefined()
  })
})
