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
import { arrangeBinPockets, planPocketRows, pocketGap } from '../arrange-pockets'
import {
  COPIES_DONT_FIT_TEXT,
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

  it('leaves a pocket with no room where it was, and names it', () => {
    // 38.6 mm inside the margin: two rows of 15 fit, a third doesn't.
    engine.createGroup(bin('b', 1, 1))
    add(rect('a', 21, 165, 30, 15), 'b')
    add(rect('b2', 21, 180, 30, 15), 'b')
    add({ ...rect('c', 21, 190, 30, 15), metadata: { name: 'Screws', pocket: {} } }, 'b')
    const before = box('c')
    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toEqual({
      left: ['Screws'],
      rotationWouldHelp: false
    })
    expect(box('c')).toEqual(before)
  })

  it('turns a long pocket to fit only when rotation is allowed', () => {
    engine.createGroup(bin('b', 1, 2))
    add(rect('long', 21, 160, 60, 10), 'b')
    expect(arrangeBinPockets(engine, 'b', false, 0.25)).toEqual({
      left: [undefined],
      rotationWouldHelp: true
    })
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

  it('leaves out a patterned pocket whose copies have no room, and names it', () => {
    engine.createGroup(bin('b', 1, 1))
    add({ ...rect('a', 10, 170, 10, 10), metadata: { name: 'Sockets', pocket: {} } }, 'b')
    engine.addPattern(row('p', 'a', 4, 15))
    const before = whole('a')
    expect(arrangeBinPockets(engine, 'b', false, 0.25)!.left).toEqual(['Sockets'])
    expect(whole('a')).toEqual(before)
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
      expect(command.disabledReason, selected).toBe(COPIES_DONT_FIT_TEXT)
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
