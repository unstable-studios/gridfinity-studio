/**
 * @vitest-environment jsdom
 */
import 'vitest-canvas-mock'

// jsdom doesn't provide ResizeObserver — stub it
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { UndoRedoStack } from '@/layout-engine/undo-redo-stack'
import { arrangeBinPockets, movesBeside, planPocketRows, pocketGap } from '../arrange-pockets'
import {
  COPIES_DONT_FIT_TEXT,
  POCKETS_DONT_FIT_TEXT,
  TOGETHER_DONT_FIT_TEXT,
  arrangeCommands,
  canRun,
  runArrangeCommand
} from '../arrange-commands'
import { wholeShapeBounds } from '../pattern-bounds'
import { stepName } from '../step-name'

function makeContainer(): HTMLDivElement {
  const div = document.createElement('div')
  Object.defineProperty(div, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(div, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(div)
  return div
}

const base = { rotation: 0, fill: '#ccc', stroke: '#000', strokeWidth: 1, groupId: null }

function rect(id: string, x: number, y: number, width: number, height: number): LayoutShape {
  return {
    ...base,
    id,
    type: 'rect',
    x,
    y,
    width,
    height,
    metadata: { pocket: { clearance: 0.5 } }
  }
}

/** A bin `w` × `d` units with no lip, its lower-left corner at (0, 200). */
function bin(id: string, w: number, d: number, hasLip = false): LayoutGroup {
  return {
    id,
    x: 0,
    y: 200,
    width: 42 * w,
    height: 42 * d,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
    metadata: { widthUnits: w, depthUnits: d, heightUnits: 3, hasLip }
  }
}

describe('movesBeside', () => {
  const bin = { minX: 0, minY: 100, maxX: 42, maxY: 142 }

  it('lines the boxes up right of the bin, level with its top, past anything in the way', () => {
    const boxes = [
      { id: 'a', minX: 10, minY: 120, maxX: 20, maxY: 130 },
      { id: 'b', minX: 5, minY: 110, maxX: 25, maxY: 115 }
    ]
    const obstacles = [{ minX: 44, minY: 90, maxX: 60, maxY: 105 }]
    const moves = movesBeside(bin, boxes, obstacles, 2)
    // a goes 2 past the obstacle at 60; b 2 past a.
    expect(moves).toEqual([
      { id: 'a', dx: 62 - 10, dy: 100 - 120 },
      { id: 'b', dx: 74 - 5, dy: 100 - 110 }
    ])
  })

  it('moves on past an edge whose gap rounds down, without looping', () => {
    // 62.6 + 1.45 − 1.45 is a hair less than 62.6, so a test that takes the gap off again
    // finds the shape still in the way.
    const right = 52.6 + 10
    expect(right + 1.45 - 1.45, 'rounds down').toBeLessThan(right)
    const box = { id: 'a', minX: 0, minY: 100, maxX: 60, maxY: 160 }
    const obstacle = { minX: 42.6, minY: 100, maxX: right, maxY: 120 }
    const [move] = movesBeside(bin, [box], [obstacle], 1.45)
    expect(move.dx).toBeCloseTo(right + 1.45)
  })

  it('ends for any right edge, and clears every box in the way', () => {
    for (let i = 0; i < 2000; i++) {
      const gap = [0, 0.95, 1.45, 1.95][i % 4]
      const obstacles = [0, 1, 2].map((k) => {
        const minX = 43 + k * 25 + i * 0.0137
        return { minX, minY: 100, maxX: minX + 20 + i / 300, maxY: 120 }
      })
      const boxes = [30, 7].map((size, k) => ({
        id: `p${k}`,
        minX: i / 7,
        minY: 0,
        maxX: i / 7 + size,
        maxY: size
      }))
      const placed = movesBeside(bin, boxes, obstacles, gap).map(({ dx, dy }, k) => ({
        minX: boxes[k].minX + dx,
        maxX: boxes[k].maxX + dx,
        minY: boxes[k].minY + dy
      }))
      for (const p of placed) {
        expect(p.minX - bin.maxX).toBeGreaterThan(gap - 1e-9)
        for (const o of obstacles) {
          expect(Math.max(p.minX - o.maxX, o.minX - p.maxX)).toBeGreaterThan(gap - 1e-9)
        }
      }
      expect(placed[1].minX - placed[0].maxX).toBeGreaterThan(gap - 1e-9)
    }
  })
})

describe('planPocketRows', () => {
  const frame = { minX: 10, minY: 100, maxX: 70, maxY: 130 }

  it('places boxes from the bottom of the frame up, in canvas coordinates', () => {
    const plan = planPocketRows(
      [{ id: 'a', minX: 0, minY: 0, maxX: 10, maxY: 10 }],
      frame,
      2,
      false
    )
    // 60 × 30 frame: 25 either side, 10 above and below.
    expect(plan.placements).toEqual([{ id: 'a', minX: 35, maxY: 120, turned: false }])
    expect(plan.left).toEqual([])
  })

  it('leaves every box out of a frame with no room', () => {
    const plan = planPocketRows(
      [{ id: 'a', minX: 0, minY: 0, maxX: 10, maxY: 10 }],
      { minX: 10, minY: 10, maxX: 10, maxY: 20 },
      2,
      false
    )
    expect(plan.left).toEqual(['a'])
  })

  it('sets the gap from the clearance and the wall', () => {
    expect(pocketGap(0.5)).toBeCloseTo(1 + 0.95)
    expect(pocketGap(-1)).toBeCloseTo(0.95)
  })
})

describe('arrangeBinPockets', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = makeContainer()
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  const add = (shape: LayoutShape, binId: string): void => {
    engine.addShape(shape)
    engine.addToGroup(shape.id, binId)
  }
  const box = (id: string): number[] => {
    const b = engine.getShapeBounds(id)!
    return [b.minX, b.minY, b.maxX, b.maxY]
  }

  /** `count` copies of a pocket or a pattern along X, `pitch` apart. */
  const row = (id: string, sourceId: string, count: number, pitch: number): LayoutPattern => ({
    id,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: { x: 1, y: 0 },
        count,
        spacing: { mode: 'pitch', value: pitch, measure: 'center' }
      }
    ]
  })
  /** The box around a pocket and all its copies. */
  const whole = (id: string): [number, number, number, number] => {
    const b = wholeShapeBounds(engine, [id]).get(id)!
    return [b.minX, b.minY, b.maxX, b.maxY]
  }

  it('packs pockets into rows inside the margin, with equal gaps, as one change', () => {
    engine.createGroup(bin('b', 2, 1))
    add(rect('p1', 20, 180, 20, 10), 'b')
    add(rect('p2', 60, 170, 20, 10), 'b')
    // As the history records it: a step per new snapshot, named when it is recorded.
    const steps = new Map<string, string | null>()
    for (const event of ['shapeMoved', 'shapeUpdated', 'shapeResized'] as const) {
      engine.on(event, () => {
        const json = JSON.stringify(engine.toSnapshot())
        if (!steps.has(json)) steps.set(json, stepName())
      })
    }

    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toEqual({
      left: [],
      rotationWouldHelp: false
    })
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    const [a, b] = [box('p1'), box('p2')]
    // One row: the gaps at the ends and between the two are equal.
    const left = a[0] - frame.minX
    expect(b[0] - a[2]).toBeCloseTo(left)
    expect(frame.maxX - b[2]).toBeCloseTo(left)
    expect(a[1]).toBeCloseTo(b[1])
    expect(a[1] - frame.minY).toBeCloseTo(frame.maxY - a[3])
    // Every pocket stays in its bin.
    expect(engine.getShape('p1')!.groupId).toBe('b')
    expect(engine.getShape('p2')!.groupId).toBe('b')
    expect([...steps.values()], 'one step, named for what was done').toEqual(['Arrange 2 pockets'])
    expect(stepName(), 'and only that step').toBeNull()
  })

  it('puts a pocket with no room loose beside the bin, past a shape, and names it', () => {
    // 38.6 mm inside the margin: two rows of 15 fit, a third doesn't.
    engine.createGroup(bin('b', 1, 1))
    add(rect('a', 21, 165, 30, 15), 'b')
    add(rect('b2', 21, 180, 30, 15), 'b')
    add({ ...rect('c', 21, 190, 30, 15), metadata: { name: 'Screws', pocket: {} } }, 'b')
    // A loose shape just right of the bin, level with its top: in the way of the first spot.
    engine.addShape(rect('loose', 60, 168, 20, 20))
    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toEqual({
      left: ['Screws'],
      rotationWouldHelp: false
    })
    expect(engine.getShape('c')!.groupId, 'out of the bin').toBeNull()
    expect(engine.getGroup('b')!.childIds.sort()).toEqual(['a', 'b2'])
    const [minX, minY] = box('c')
    expect(minY, 'level with the top of the bin').toBeCloseTo(158)
    expect(minX, 'past the loose shape').toBeGreaterThan(box('loose')[2])
    // Nothing overlaps: not the bin, not the loose shape, not the pockets.
    for (const other of ['a', 'b2', 'loose']) {
      const [ox0, oy0, ox1, oy1] = box(other)
      const [x0, y0, x1, y1] = box('c')
      expect(x0 >= ox1 || ox0 >= x1 || y0 >= oy1 || oy0 >= y1, `clear of ${other}`).toBe(true)
    }
    expect(minX).toBeGreaterThanOrEqual(42)
  })

  it('puts a pocket beside a shape whose right edge rounds down, without looping', () => {
    engine.createGroup(bin('b', 1, 1))
    add({ ...rect('big', 21, 179, 60, 60), metadata: { pocket: { clearance: 0.25 } } }, 'b')
    engine.addShape(rect('loose', 52.6, 168, 20, 20))
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toHaveLength(1)
    expect(box('big')[0]).toBeCloseTo(62.6 + pocketGap(0.25))
  })

  it('puts a pattern with no room and another pocket beside the bin, clear of each other', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('row', 10, 190, 20, 10), 'b')
    add(rect('big', 21, 179, 60, 60), 'b')
    // 65 mm wide with its copy, more than the bin holds, so it can't stay in the rows.
    engine.addPattern(row('p', 'row', 2, 45))
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toHaveLength(2)
    expect(engine.getShape('row')!.groupId).toBeNull()
    expect(engine.getPattern('p')!.groupId).toBeNull()
    expect(engine.getShape('big')!.groupId).toBeNull()
    expect(whole('row')[0]).toBeCloseTo(42 + pocketGap(0.5))
    expect(whole('row')[2] - whole('row')[0]).toBeCloseTo(65)
    expect(box('big')[0], 'past the copy').toBeCloseTo(whole('row')[2] + pocketGap(0.5))
  })

  it('turns a pattern into the rows, and puts a pocket with no room clear of it', () => {
    engine.createGroup(bin('b', 1, 2))
    add(rect('row', 10, 150, 10, 10), 'b')
    add(rect('big', 21, 160, 60, 60), 'b')
    // 58 mm along X, turned to run up the 84 mm of the bin.
    engine.addPattern(row('p', 'row', 4, 16))
    expect(arrangeBinPockets(engine, 'b', true, 0.25)!.left).toHaveLength(1)
    expect(engine.getPattern('p')!.axes[0].direction).toEqual({ x: 0, y: -1 })
    expect(engine.getShape('row')!.groupId).toBe('b')
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    expect(whole('row')[1]).toBeGreaterThanOrEqual(frame.minY)
    expect(whole('row')[3]).toBeLessThanOrEqual(frame.maxY)
    expect(engine.getShape('big')!.groupId).toBeNull()
    expect(box('big')[0]).toBeCloseTo(42 + pocketGap(0.5))
  })

  it('puts a pocket with no room past the copies of a pattern in its path', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('a', 21, 165, 30, 15), 'b')
    add(rect('b2', 21, 180, 30, 15), 'b')
    add(rect('c', 21, 190, 30, 15), 'b')
    // A loose shape at 50..70 with copies at 80..100 and 110..130: too close for c between.
    engine.addShape(rect('loose', 60, 168, 20, 20))
    expect(
      engine.addPattern({
        id: 'p',
        sourceId: 'loose',
        groupId: null,
        axes: [
          {
            direction: { x: 1, y: 0 },
            count: 3,
            spacing: { mode: 'pitch', value: 30, measure: 'center' }
          }
        ]
      })
    ).toBe(true)
    arrangeBinPockets(engine, 'b', false, 0.25)
    expect(engine.getShape('c')!.groupId).toBeNull()
    expect(box('c')[0], 'past the last copy').toBeGreaterThan(130)
  })

  it('puts a pocket with no room past one hanging over the edge of another bin', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('big', 21, 179, 60, 60), 'b')
    // Another bin well below, with a pocket reaching up level with the first bin.
    engine.createGroup({ ...bin('low', 1, 1), x: 84, y: 326 })
    add(rect('over', 105, 250, 20, 90), 'low')
    expect(box('over').map(Math.round)).toEqual([95, 205, 115, 295])
    arrangeBinPockets(engine, 'b', false, 0.25)
    expect(engine.getShape('big')!.groupId).toBeNull()
    expect(box('big')[0], 'past the pocket').toBeCloseTo(115 + pocketGap(0.5))
    expect(engine.getShape('over')!.groupId).toBe('low')
  })

  it('puts a pocket with no room past the pockets of a patterned bin’s copies', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('big', 21, 179, 60, 60), 'b')
    // Far to the left, with a pocket over its right edge. Its copy is 7 grid units, 294 mm, further right.
    engine.createGroup({ ...bin('far', 1, 1), x: -200 })
    add(rect('over', -160, 179, 20, 20), 'far')
    expect(engine.addPattern({ ...row('p', 'far', 2, 7), groupId: null })).toBe(true)
    arrangeBinPockets(engine, 'b', false, 0.25)
    expect(box('over')[2]).toBeCloseTo(-150)
    expect(box('big')[0], 'past the copy’s pocket').toBeCloseTo(-150 + 294 + pocketGap(0.5))
  })

  it('finds room past a full layout of bins with pockets over their edges', () => {
    engine.createGroup(bin('b', 1, 1))
    for (const id of ['p0', 'p1', 'p2']) add(rect(id, 21, 179, 60, 60), 'b')
    // Bins side by side, each with a pocket over its right edge, into the next one.
    for (let i = 1; i <= 40; i++) {
      engine.createGroup({ ...bin(`n${i}`, 1, 1), x: 42 * i })
      add(rect(`over${i}`, 42 * i + 35, 179, 30.1, 20), `n${i}`)
    }
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toHaveLength(3)
    const lefts = ['p0', 'p1', 'p2'].map((id) => box(id)[0])
    const gap = pocketGap(0.5)
    // The last pocket ends 8.05 mm past the last bin.
    expect(lefts[0]).toBeCloseTo(box('over40')[2] + gap)
    expect(lefts[1]).toBeCloseTo(lefts[0] + 60 + gap)
    expect(lefts[2]).toBeCloseTo(lefts[1] + 60 + gap)
  })

  it('turns a long pocket to fit only when rotation is allowed', () => {
    engine.createGroup(bin('b', 1, 2))
    add(rect('long', 21, 160, 60, 10), 'b')
    const before = engine.toSnapshot()
    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toEqual({
      left: [undefined],
      rotationWouldHelp: true
    })
    // It was put beside the bin, so the bin has no pockets to arrange until that is undone.
    expect(arrangeBinPockets(engine, 'b', true, 0.25)).toBeNull()
    engine.loadSnapshot(before)
    expect(arrangeBinPockets(engine, 'b', true, 0.25)!.left).toEqual([])
    const [minX, minY, maxX, maxY] = box('long')
    expect(maxX - minX).toBeCloseTo(10)
    expect(maxY - minY).toBeCloseTo(60)
    expect(engine.getShape('long')!.rotation).toBe(0)
  })

  it('turns a polygon by its rotation and keeps it inside the margin', () => {
    engine.createGroup(bin('b', 1, 2))
    const points = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 10 },
      { x: 0, y: 10 }
    ]
    add({ ...base, id: 'poly', type: 'polygon', x: -9, y: 155, points, metadata: {} }, 'b')
    expect(arrangeBinPockets(engine, 'b', true, 0.25)!.left).toEqual([])
    expect(engine.getShape('poly')!.rotation).toBe(90)
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    const [minX, minY, maxX, maxY] = box('poly')
    expect(maxX - minX).toBeCloseTo(10)
    expect(maxY - minY).toBeCloseTo(60)
    expect(minX).toBeGreaterThanOrEqual(frame.minX - 1e-6)
    expect(maxX).toBeLessThanOrEqual(frame.maxX + 1e-6)
    expect(minY).toBeGreaterThanOrEqual(frame.minY - 1e-6)
    expect(maxY).toBeLessThanOrEqual(frame.maxY + 1e-6)
    expect(engine.getShape('poly')!.groupId).toBe('b')
  })

  it('packs a patterned pocket by the box around all its copies', () => {
    engine.createGroup(bin('b', 2, 2))
    add(rect('a', 20, 150, 10, 10), 'b')
    add(rect('c', 40, 180, 20, 12), 'b')
    engine.addPattern(row('p', 'a', 4, 15))
    expect(whole('a').map(Math.round)).toEqual([15, 145, 70, 155])
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toEqual([])
    const [ax0, ay0, ax1, ay1] = whole('a')
    const [cx0, cy0, cx1, cy1] = box('c')
    expect(ax1 - ax0, 'the copies keep their spacing').toBeCloseTo(55)
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    expect(ax0).toBeGreaterThanOrEqual(frame.minX - 1e-6)
    expect(ax1).toBeLessThanOrEqual(frame.maxX + 1e-6)
    expect(ax1 <= cx0 || cx1 <= ax0 || ay1 <= cy0 || cy1 <= ay0, 'clear of the other').toBe(true)
  })

  it('puts a patterned pocket with no room beside the bin with its copies, and names it', () => {
    engine.createGroup(bin('b', 1, 1))
    add({ ...rect('a', 10, 170, 10, 10), metadata: { name: 'Sockets', pocket: {} } }, 'b')
    engine.addPattern(row('p', 'a', 4, 15))
    // Loose copies in its path, the last ending at 160.
    engine.addShape(rect('loose', 70, 165, 20, 20))
    engine.addPattern(row('q', 'loose', 3, 40))
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toEqual(['Sockets'])
    expect(engine.getShape('a')!.groupId).toBeNull()
    expect(whole('a')[0], 'past every loose copy').toBeGreaterThan(160)
    expect(whole('a')[1], 'level with the top of the bin').toBeCloseTo(158)
    expect(whole('a')[2] - whole('a')[0]).toBeCloseTo(55)
  })

  it('turns a patterned pocket with every level of its pattern', () => {
    engine.createGroup(bin('b', 1, 2))
    add(rect('a', 10, 150, 14, 10), 'b')
    engine.addPattern(row('p', 'a', 4, 16))
    engine.addPattern({
      ...row('q', 'p', 2, 12),
      axes: [
        {
          direction: { x: 0, y: 1 },
          count: 2,
          spacing: { mode: 'pitch', value: 2, measure: 'gap' }
        }
      ]
    })
    // 62 × 22: too wide for the bin, but not turned.
    expect(arrangeBinPockets(engine, 'b', true, 0.25)!.left).toEqual([])
    const [x0, y0, x1, y1] = whole('a')
    expect([x1 - x0, y1 - y0].map(Math.round)).toEqual([22, 62])
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    expect(y0).toBeGreaterThanOrEqual(frame.minY - 1e-6)
    expect(y1).toBeLessThanOrEqual(frame.maxY + 1e-6)
    expect(engine.getShape('a')!.groupId).toBe('b')
  })

  it('centers and distributes a bin’s pockets with their copies', () => {
    engine.createGroup(bin('b', 3, 1))
    add(rect('a', 10, 180, 10, 10), 'b')
    add(rect('c', 100, 180, 20, 10), 'b')
    engine.addPattern(row('p', 'a', 3, 15))
    runArrangeCommand(engine, ['b'], 'distribute-horizontal', 0.25)
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    const [ax0, , ax1] = whole('a')
    const [cx0, , cx1] = box('c')
    expect(cx0 - ax1).toBeCloseTo(ax0 - frame.minX)
    expect(cx0 - ax1).toBeCloseTo(frame.maxX - cx1)

    runArrangeCommand(engine, ['a'], 'align-centerX', 0.25)
    const [x0, , x1] = whole('a')
    expect((x0 + x1) / 2).toBeCloseTo(63)
  })

  it('does not center copies that don’t fit, so the pocket stays in its bin', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('a', 21, 180, 10, 10), 'b')
    engine.addPattern(row('p', 'a', 5, 15))
    for (const selected of ['b', 'a']) {
      const target = arrangeTarget(engine, [selected], 0.25)
      const command = arrangeCommands(target).find((c) => c.id === 'align-centerX')!
      expect(command.disabledReason, selected).toBe(COPIES_DONT_FIT_TEXT.centerX)
      // Up and down they fit.
      expect(canRun(arrangeCommands(target).find((c) => c.id === 'align-centerY')!)).toBe(true)
      runArrangeCommand(engine, [selected], 'align-centerX', 0.25)
    }
    expect(box('a')[0]).toBeCloseTo(16)
    // Widening the bin or nudging the pocket keeps it, and its copies.
    engine.updateGroup('b', { width: 126 })
    engine.translateShapes([{ id: 'a', dx: 1, dy: 0 }])
    expect(engine.getShape('a')!.groupId).toBe('b')
  })

  it('names the pockets together, not the copies, when the box around them all is too wide', () => {
    engine.createGroup(bin('b', 2, 1))
    add(rect('a', 6, 180, 10, 10), 'b')
    engine.addPattern(row('p', 'a', 3, 10))
    add(rect('c', 78, 180, 10, 10), 'b')
    const frame = arrangeTarget(engine, ['b'], 0.25)!.frame!
    const room = frame.maxX - frame.minX
    const why = (selected: string, id: string): string | undefined =>
      arrangeCommands(arrangeTarget(engine, [selected], 0.25)).find((c) => c.id === id)!
        .disabledReason
    // The copies take 1 to 31, and fit. With the pocket at 73 to 83, all of them don't.
    expect(whole('a')[2] - whole('a')[0]).toBeLessThan(room)
    expect(box('c')[2] - whole('a')[0]).toBeGreaterThan(room)
    expect(why('b', 'align-centerX')).toBe(TOGETHER_DONT_FIT_TEXT.centerX)
    expect(why('b', 'align-centerY')).toBeUndefined()
    // The patterned pocket on its own can be centered: its copies were measured, and fit.
    expect(why('a', 'align-centerX')).toBeUndefined()

    // A smaller pattern doesn't turn it back on. Pockets closer together do.
    const [axis] = engine.getPattern('p')!.axes
    engine.updatePattern('p', { axes: [{ ...axis, count: 2 }] })
    expect(why('b', 'align-centerX')).toBe(TOGETHER_DONT_FIT_TEXT.centerX)
    engine.translateShapes([{ id: 'c', dx: -10, dy: 0 }])
    expect(why('b', 'align-centerX')).toBeUndefined()
  })

  it('says why a pattern and a pocket can’t be spaced side by side, in words that hold for both', () => {
    engine.createGroup(bin('b', 2, 1))
    add(rect('a', 10, 180, 10, 10), 'b')
    // Five copies take 70, and the pocket 20: 90 in a bin with less than 84 of room.
    engine.addPattern(row('p', 'a', 5, 15))
    add(rect('c', 60, 165, 20, 10), 'b')
    const commands = arrangeCommands(arrangeTarget(engine, ['b'], 0.25))
    const why = (id: string): string | undefined =>
      commands.find((c) => c.id === id)!.disabledReason
    expect(why('distribute-horizontal')).toBe(POCKETS_DONT_FIT_TEXT.horizontal)
    expect(why('distribute-vertical')).toBeUndefined()
  })

  it('still centers one pocket too big for its bin', () => {
    engine.createGroup(bin('b', 1, 1))
    add(rect('a', 25, 180, 60, 10), 'b')
    runArrangeCommand(engine, ['b'], 'align-centerX', 0.25)
    expect(box('a')[0]).toBeCloseTo(-9)
    expect(engine.getShape('a')!.groupId).toBe('b')
  })

  it('undoes rows with a turned pattern in one step', () => {
    engine.createGroup(bin('b', 1, 2))
    add(rect('a', 10, 150, 10, 10), 'b')
    engine.addPattern(row('p', 'a', 4, 16))
    const before = engine.toSnapshot()
    const history = new UndoRedoStack()
    history.init(JSON.stringify(before))
    for (const event of [
      'shapeMoved',
      'shapeResized',
      'shapeUpdated',
      'patternsChanged'
    ] as const) {
      engine.on(event, () => history.push(JSON.stringify(engine.toSnapshot()), stepName() ?? '?'))
    }
    expect(arrangeBinPockets(engine, 'b', true, 0.25)!.left).toEqual([])
    expect(engine.getPattern('p')!.axes[0].direction).toEqual({ x: 0, y: -1 })
    expect(history.history.labels).toEqual(['Start', 'Arrange 1 pocket'])
    engine.loadSnapshot(JSON.parse(history.undo()!))
    expect(engine.toSnapshot()).toEqual(before)
  })

  it('does nothing for a bin with no pockets, or an id that is no bin', () => {
    engine.createGroup(bin('b', 1, 1))
    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toBeNull()
    expect(arrangeBinPockets(engine, 'nope', false, 0.25)).toBeNull()
  })
})
