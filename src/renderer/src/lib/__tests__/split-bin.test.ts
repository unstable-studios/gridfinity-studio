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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { LayoutShape } from '@/layout-engine/types'
import { addBin, nextBinName } from '../new-bin'
import { autoCuts, clipToBox, pieceNames, splitBin } from '../split-bin'
import { MAX_NAME_LENGTH } from '../item-name'
import { PRINTERS, binFootprint, binTooBig } from '../print-bed'
import { planPlates } from '../print-plates'
import { cutPieces } from '../split-cuts'
import { DEFAULT_GRIDFINITY_CONFIG, DEFAULT_NEW_BIN } from '../../../../shared/types/project'
import { notifyDividersRemoved, notifyPocketLimit } from '../project-notices'

vi.mock('../project-notices', () => ({
  notifyAutoDepthsKept: vi.fn(),
  notifyDividersRemoved: vi.fn(),
  notifyPocketLimit: vi.fn()
}))

const U = 42
const GRID = { baseUnit: U, tolerance: 0.25 }

describe('autoCuts', () => {
  it('cuts into the fewest even pieces that fit', () => {
    // 256 mm takes 6 units (251.5 mm); 10 units need two pieces of 5.
    expect(autoCuts({ widthUnits: 10, depthUnits: 4 }, GRID, { width: 256, depth: 256 })).toEqual({
      x: [5],
      y: []
    })
    // 7 units over a 6-unit bed: 4 and 3.
    expect(autoCuts({ widthUnits: 7, depthUnits: 7 }, GRID, { width: 256, depth: 256 })).toEqual({
      x: [4],
      y: [4]
    })
  })

  it('turns the pieces when that needs fewer', () => {
    // A 250 × 130 bed takes 5 × 3 units; a 3 × 10 bin fits in 2 pieces turned, 4 square.
    expect(autoCuts({ widthUnits: 3, depthUnits: 10 }, GRID, { width: 250, depth: 130 })).toEqual({
      x: [],
      y: [5]
    })
  })

  it('makes pieces that clear the corner the printer keeps free', () => {
    // 6 × 6 fits the bare bed, but not beside the corner or behind it: 5 units do.
    const bed = { width: 256, depth: 256, excluded: { width: 18, depth: 28 } }
    const cuts = autoCuts({ widthUnits: 6, depthUnits: 6 }, GRID, bed)!
    expect((cuts.x.length + 1) * (cuts.y.length + 1)).toBe(2)
    expect(autoCuts({ widthUnits: 12, depthUnits: 5 }, GRID, bed)).toEqual({ x: [6], y: [] })
  })

  it('makes pieces that a print plate takes, on every bed and grid', () => {
    // Two pieces of 11 × 12 clear the corner of a P1 only when they are off center.
    const small = { baseUnit: 21, tolerance: 0.25 }
    const p1 = { width: 256, depth: 256, excluded: { width: 18, depth: 28 } }
    expect(autoCuts({ widthUnits: 22, depthUnits: 12 }, small, p1)).toEqual({ x: [8, 15], y: [] })

    for (const { name, bed } of PRINTERS) {
      for (const baseUnit of [21, 24.5, 30, 42, 50]) {
        const grid = { baseUnit, tolerance: 0.25 }
        for (let widthUnits = 1; widthUnits <= 24; widthUnits++) {
          for (let depthUnits = 1; depthUnits <= widthUnits; depthUnits++) {
            const bin = { widthUnits, depthUnits }
            if (!binTooBig(bin, grid, bed)) continue
            const parts = cutPieces(autoCuts(bin, grid, bed)!, bin).map((piece, i) => ({
              id: `${i}`,
              ...binFootprint(piece, grid)
            }))
            const { unplaced } = planPlates(parts, bed, { margin: 0, gap: 0 })
            expect(unplaced, `${widthUnits} × ${depthUnits} at ${baseUnit} mm, ${name}`).toEqual([])
          }
        }
      }
    }
  })

  it('gives none when not even one unit fits', () => {
    expect(autoCuts({ widthUnits: 3, depthUnits: 3 }, GRID, { width: 30, depth: 300 })).toBeNull()
  })
})

describe('autoCuts of a bin past the size limit', () => {
  it('offers no split into thousands of pieces', () => {
    const bed = { width: 5 * U, depth: 5 * U }
    const pieces = (units: number): number | null => {
      const cuts = autoCuts({ widthUnits: units, depthUnits: units }, GRID, bed)
      return cuts && (cuts.x.length + 1) * (cuts.y.length + 1)
    }
    expect(pieces(100)).toBe(400)
    expect(pieces(1_000_000)).toBeNull()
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

  it('cuts a pocket that crosses a cut and keeps one that does not', () => {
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

    const ids = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)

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
  })

  it('keeps what hangs over the outer edge, and cuts a rounded rect with its rounded corners', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
    // 100 mm wide across the 84 mm bin: 8 mm past each outer edge, and across the cut.
    engine.addShape({
      id: 'long',
      type: 'rect',
      x: center.x,
      y: center.y,
      width: 100,
      height: 20,
      cornerRadius: 3,
      fill: '#000',
      stroke: '#000',
      strokeWidth: 1,
      rotation: 0,
      groupId: null
    })
    engine.addToGroup('long', binId)

    splitBin(engine, binId, { x: [1], y: [] }, DEFAULT_GRIDFINITY_CONFIG)

    const parts = engine.getAllShapes()
    expect(parts).toHaveLength(2)
    const widths = parts.map((part) => {
      const b = engine.getShapeBounds(part.id)!
      return b.maxX - b.minX
    })
    expect(widths[0]).toBeCloseTo(50, 6)
    expect(widths[1]).toBeCloseTo(50, 6)
    // A rect's corners are all alike, so a part with a square seam is drawn as its outline.
    expect(parts.every((part) => part.type === 'polygon')).toBe(true)
    for (const part of parts) {
      if (part.type !== 'polygon') continue
      const xs = part.points.map((p) => p.x)
      // How far apart the points on each end of the part are, top to bottom.
      const spans = [Math.min(...xs), Math.max(...xs)].map((end) => {
        const ys = part.points.filter((p) => Math.abs(p.x - end) < 1e-6).map((p) => p.y)
        return Math.max(...ys) - Math.min(...ys)
      })
      // Square at the seam: its corners the full 20 mm apart. Rounded at the outer end: the
      // straight part of that edge is shorter by the two radii.
      expect(Math.max(...spans)).toBeCloseTo(20, 6)
      expect(Math.min(...spans)).toBeCloseTo(20 - 2 * 3, 6)
    }
  })

  it('names the pieces afresh when a piece is split again', () => {
    const none = new Set<string>()
    expect(pieceNames('Bin 1', 2, none)).toEqual(['Bin 1 (1 of 2)', 'Bin 1 (2 of 2)'])
    expect(pieceNames('Bin 1 (2 of 2)', 3, none)[0]).toBe('Bin 1 (1 of 3)')
    const long = 'x'.repeat(MAX_NAME_LENGTH)
    const named = pieceNames(long, 12, none)[9]
    expect(Array.from(named)).toHaveLength(MAX_NAME_LENGTH)
    expect(named.endsWith(' (10 of 12)')).toBe(true)
  })

  it('never names a piece the same as another bin', () => {
    // Bin 1 was split in two; its first piece is split in two again.
    const taken = new Set(['Bin 1 (2 of 2)'])
    expect(pieceNames('Bin 1 (1 of 2)', 2, taken)).toEqual(['Bin 1b (1 of 2)', 'Bin 1b (2 of 2)'])
    taken.add('Bin 1b (1 of 2)')
    expect(pieceNames('Bin 1 (1 of 2)', 2, taken)[0]).toBe('Bin 1c (1 of 2)')
    // A piece of the second set is named from Bin 1, not "Bin 1bb".
    expect(pieceNames('Bin 1b (2 of 2)', 2, taken)[0]).toBe('Bin 1c (1 of 2)')
    // A letter the bin was named with stays when no pieces of the name without it are about.
    expect(pieceNames('Drawer 2b (1 of 2)', 2, new Set(['Drawer 2b (2 of 2)']))[0]).toBe(
      'Drawer 2b 2 (1 of 2)'
    )
    expect(pieceNames('Drawer 2b (1 of 2)', 2, new Set(['Drawer 3 (1 of 2)']))[0]).toBe(
      'Drawer 2b (1 of 2)'
    )
    expect(pieceNames('Screws (1 of 2)', 2, new Set(['Screws (2 of 2)']))).toEqual([
      'Screws 2 (1 of 2)',
      'Screws 2 (2 of 2)'
    ])
    const long = 'x'.repeat(MAX_NAME_LENGTH)
    const first = pieceNames(long, 2, new Set(pieceNames(long, 2, new Set())))
    expect(first.every((n) => Array.from(n).length <= MAX_NAME_LENGTH)).toBe(true)
    expect(first[0].endsWith('x 2 (1 of 2)')).toBe(true)
  })

  it('names a lettered piece split again so the next new bin counts it', () => {
    // Bin 1's unlettered pieces were deleted; one of its lettered pieces is split again.
    const sibling = 'Bin 1b (2 of 2)'
    const names = pieceNames('Bin 1b (1 of 2)', 2, new Set([sibling]))
    expect(names).toEqual(['Bin 1c (1 of 2)', 'Bin 1c (2 of 2)'])
    expect(nextBinName(names)).toBe('Bin 2')
    // The next free letter after its own, even with no other pieces of Bin 1 left.
    expect(pieceNames('Bin 1b (1 of 2)', 2, new Set())[0]).toBe('Bin 1c (1 of 2)')
    expect(pieceNames('Bin 1b (1 of 2)', 2, new Set(['Bin 1c (2 of 2)']))[0]).toBe(
      'Bin 1d (1 of 2)'
    )
    // Past z there are no letters left: a number instead.
    const last = pieceNames('Bin 1z (1 of 2)', 2, new Set())
    expect(last).toEqual(['Bin 1 2 (1 of 2)', 'Bin 1 2 (2 of 2)'])
    expect(nextBinName(last)).toBe('Bin 2')
    expect(pieceNames('Bin 1z (1 of 2)', 2, new Set(last))[0]).toBe('Bin 1 3 (1 of 2)')
    // A bin named by hand keeps its letter.
    expect(pieceNames('Drawer 2b (1 of 2)', 2, new Set())[0]).toBe('Drawer 2b (1 of 2)')
  })

  it('splits a hollow bin into hollow pieces', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...bin.metadata, hollow: true } })
    const pieces = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
    expect(pieces).toHaveLength(2)
    for (const id of pieces) {
      expect(engine.getGroup(id)!.metadata).toMatchObject({ hollow: true, widthUnits: 2 })
      expect(engine.getGroup(id)!.childIds).toEqual([])
    }
  })

  it('refuses a split that cuts a pocket in two past the pocket limit, and says so', () => {
    vi.mocked(notifyPocketLimit).mockClear()
    const style = { fill: '#000', stroke: '#000', strokeWidth: 1, rotation: 0, groupId: null }
    const pocketIn = (id: string, binId: string, width = 10): void => {
      const bin = engine.getGroup(binId)!
      engine.addShape({
        id,
        type: 'rect',
        x: bin.x + bin.width / 2,
        y: bin.y - bin.height / 2,
        width,
        height: 10,
        ...style
      })
      engine.addToGroup(id, binId)
    }
    /** A pattern of bin `sourceId`, `columns` by `rows` times, far to the right. */
    const binGrid = (sourceId: string, columns: number, rows: number): void => {
      const along = (x: number, count: number) => ({
        direction: { x, y: 1 - x },
        count,
        spacing: { mode: 'pitch' as const, value: 3, measure: 'center' as const }
      })
      const axes = [along(1, columns), along(0, rows)]
      expect(engine.addPattern({ id: `p-${sourceId}`, sourceId, groupId: null, axes })).toBe(true)
    }
    // 40,000 and 9,999 pockets in two patterned bins, and one across the bin to split: 50,000.
    const four = addBin(engine, { x: 10, y: 0, widthUnits: 1, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    for (const id of ['a', 'b', 'c', 'd']) pocketIn(id, four)
    binGrid(four, 100, 100)
    const one = addBin(engine, { x: 12, y: 0, widthUnits: 1, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    pocketIn('e', one)
    binGrid(one, 99, 101)
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    pocketIn('across', binId, 40)
    const before = JSON.stringify(engine.toSnapshot())

    expect(splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)).toEqual([])
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
    expect(notifyPocketLimit).toHaveBeenCalledOnce()
    expect(notifyPocketLimit).toHaveBeenCalledWith(50_000, 'split')
  })

  it('cuts a divider that crosses a cut, and keeps one that does not', () => {
    vi.mocked(notifyDividersRemoved).mockClear()
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...bin.metadata, hollow: true } })
    const middle = bin.y - bin.height / 2
    const divider = (id: string, x: number, length: number): void => {
      engine.addShape({
        id,
        type: 'divider',
        x,
        y: middle,
        rotation: 0,
        length,
        thickness: 1,
        fill: '#000',
        stroke: '#000',
        strokeWidth: 1,
        groupId: null
      })
      engine.addToGroup(id, binId)
    }
    // From 60 to 110 mm in, across the cut at 84; and from 10 to 30 mm in.
    divider('across', bin.x + 85, 50)
    divider('left', bin.x + 20, 20)

    const [left, right] = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
    const parts = (piece: string): LayoutShape[] =>
      engine.getAllShapes().filter((shape) => shape.groupId === piece)
    const lengths = (piece: string): number[] =>
      parts(piece).map((shape) =>
        shape.type === 'divider' ? Math.round(shape.length * 1e6) / 1e6 : NaN
      )
    // Cut at the inside of each piece's wall, 1.45 mm from the cut: the tolerance and the wall.
    expect(lengths(left).sort((a, b) => a - b)).toEqual([20, 22.55])
    expect(lengths(right)).toEqual([24.55])
    expect(engine.getShape('left')!.groupId).toBe(left)
    expect(engine.getShape('across')).toBeUndefined()
    expect(notifyDividersRemoved).not.toHaveBeenCalled()
  })

  it('removes a divider there is no room for beside a cut, and says which', () => {
    vi.mocked(notifyDividersRemoved).mockClear()
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...bin.metadata, hollow: true } })
    /** A divider from front to back, `x` mm from the bin's left edge. */
    const divider = (id: string, x: number, name?: string): void => {
      engine.addShape({
        id,
        type: 'divider',
        x: bin.x + x,
        y: bin.y - bin.height / 2,
        rotation: 90,
        length: 40,
        thickness: 1,
        fill: '#000',
        stroke: '#000',
        strokeWidth: 1,
        groupId: null,
        ...(name && { metadata: { name } })
      })
      engine.addToGroup(id, binId)
    }
    // The cut is at 84 mm, and the inside of each piece starts 1.45 mm from it.
    divider('on', 84, 'Divider 1')
    divider('beside', 85)
    divider('clear', 86)

    const pieces = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
    expect(engine.getAllShapes().map(({ id, groupId }) => [id, groupId])).toEqual([
      ['clear', pieces[1]]
    ])
    expect(notifyDividersRemoved).toHaveBeenCalledOnce()
    expect(notifyDividersRemoved).toHaveBeenCalledWith(['Divider 1', undefined], [])
  })

  it('says which divider lost a part too short to keep', () => {
    vi.mocked(notifyDividersRemoved).mockClear()
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    const bin = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...bin.metadata, hollow: true } })
    /** A divider from left to right, starting 60 mm in and ending `end` mm in. */
    const divider = (id: string, y: number, end: number): void => {
      engine.addShape({
        id,
        type: 'divider',
        x: bin.x + (60 + end) / 2,
        y: bin.y - y,
        rotation: 0,
        length: end - 60,
        thickness: 1,
        fill: '#000',
        stroke: '#000',
        strokeWidth: 1,
        groupId: null,
        metadata: { name: id }
      })
      engine.addToGroup(id, binId)
    }
    // The cut is at 84 mm, and the inside of the right piece starts at 85.45 mm.
    divider('In the wall', 20, 85)
    divider('To the wall', 30, 85.45)
    divider('Stub', 40, 87)
    divider('Kept', 50, 88)

    const [left, right] = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
    const lengths = (piece: string): number[] =>
      engine
        .getAllShapes()
        .flatMap((s) => (s.type === 'divider' && s.groupId === piece ? [s.length] : []))
    expect(lengths(left)).toHaveLength(4)
    expect(lengths(right).map((length) => length.toFixed(2))).toEqual(['2.55'])
    expect(notifyDividersRemoved).toHaveBeenCalledOnce()
    expect(notifyDividersRemoved).toHaveBeenCalledWith([], ['Stub'])
  })

  it('leaves a bin with no cuts alone', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 2 }, U, DEFAULT_NEW_BIN)
    expect(splitBin(engine, binId, { x: [], y: [] }, DEFAULT_GRIDFINITY_CONFIG)).toEqual([])
    expect(engine.getGroup(binId)).toBeDefined()
  })
})

describe('the bin a shape is in, by the center of the box around it', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  const style = { fill: '#000', stroke: '#000', strokeWidth: 1, groupId: null }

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

  it('takes a turned triangle into a bin drawn over it, as a drop would', () => {
    // A right triangle 30 × 40 turned 45°: its box reaches from y 90 - 35/√2 to 90 + 5/√2,
    // so its box center is above y 84, inside the bin. Its position, y 90, is below it.
    engine.addShape({
      ...style,
      id: 't',
      type: 'polygon',
      x: 40,
      y: 90,
      rotation: 45,
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 0, y: 40 }
      ]
    })
    const binId = addBin(
      engine,
      { x: 0, y: 2 * U, widthUnits: 2, depthUnits: 2 },
      U,
      DEFAULT_NEW_BIN,
      {
        adoptShapes: true
      }
    )
    expect(engine.getShape('t')?.groupId).toBe(binId)
  })

  it('gives a split path to the piece it is drawn in, not the one its origin is in', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 4, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    // The bin's center is x 84. The path's origin is 20 left of it, in the left piece, and
    // its drawing is 40 to 60 right of the origin, in the right piece.
    engine.addShape({
      ...style,
      id: 'p',
      type: 'svgPath',
      x: 64,
      y: -U / 2,
      rotation: 0,
      pathData: 'M 40 -5 L 60 -5 L 60 5 L 40 5 Z'
    })
    engine.addToGroup('p', binId)

    const ids = splitBin(engine, binId, { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)

    expect(engine.getShape('p')?.groupId).toBe(ids[1])
  })

  it('cuts a path with its hole, and leaves a piece wholly in the hole without a part', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 3, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    // A frame 100 × 30 around the middle of the bin, 10 thick at its ends and open above and
    // below in the middle piece: its hole is 80 wide and as tall as the frame.
    engine.addShape({
      ...style,
      id: 'p',
      type: 'svgPath',
      x: 63,
      y: -U / 2,
      rotation: 0,
      pathData: 'M-50 -15H50V15H-50ZM-40 -15V15H40V-15Z'
    })
    engine.addToGroup('p', binId)

    const ids = splitBin(engine, binId, { x: [1, 2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)

    const parts = engine.getAllShapes()
    expect(parts.map((part) => part.groupId).sort()).toEqual([ids[0], ids[2]].sort())
    expect(parts.every((part) => part.type === 'svgPath')).toBe(true)
    const left = engine.getShapeBounds(parts.find((part) => part.groupId === ids[0])!.id)!
    expect(left.minX).toBeCloseTo(13)
    expect(left.minY).toBeCloseTo(-U / 2 - 15)
    expect(left.maxY).toBeCloseTo(-U / 2 + 15)
  })
})
