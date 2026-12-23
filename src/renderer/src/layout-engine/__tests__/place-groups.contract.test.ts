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
import type { LayoutEngine } from '../interface'
import type { EngineEventMap, LayoutPattern, LayoutShape, LayoutGroup } from '../types'
import { createLayoutEngine } from '../create-engine'
import { wholeShapeBounds } from '@/lib/pattern-bounds'
import type Konva from 'konva'

/** What the test reaches past the interface for: a bin's artwork on the canvas. */
interface EngineInternals {
  rendererMap: Map<string, { konvaGroup: Konva.Group }>
}

function makeContainer(): HTMLDivElement {
  const div = document.createElement('div')
  Object.defineProperty(div, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(div, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(div)
  return div
}

const base = {
  rotation: 0,
  fill: '#cccccc',
  stroke: '#000000',
  strokeWidth: 1,
  groupId: null
}

function rect(id: string, x: number, y: number, width = 20, height = 10): LayoutShape {
  return { ...base, id, type: 'rect', x, y, width, height }
}

/** A bin `units` wide and one deep, 42 mm a unit, its lower-left corner at (x, y). */
function bin(id: string, x: number, y = 100, units = 1): LayoutGroup {
  return {
    id,
    x,
    y,
    width: 42 * units,
    height: 42,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
    metadata: { widthUnits: units, depthUnits: 1, heightUnits: 3, hasLip: true }
  }
}

const EVENTS: Array<keyof EngineEventMap> = [
  'groupsRotated',
  'groupMoved',
  'groupResized',
  'groupChanged',
  'shapeMoved',
  'shapeUpdated'
]

describe('placeGroups', () => {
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

  const bounds = (id: string): number[] => {
    const b = engine.getShapeBounds(id)!
    return [b.minX, b.minY, b.maxX, b.maxY].map((n) => Math.round(n * 100) / 100)
  }
  const corner = (id: string): number[] => {
    const g = engine.getGroup(id)!
    return [g.x, g.y, g.width, g.height]
  }

  /** Every event the call raises, with the snapshot each listener saw. */
  const recording = (): { seen: string[]; snapshots: Set<string> } => {
    const seen: string[] = []
    const snapshots = new Set<string>()
    for (const event of EVENTS) {
      engine.on(event, () => {
        seen.push(event)
        snapshots.add(JSON.stringify(engine.toSnapshot()))
      })
    }
    return { seen, snapshots }
  }

  it('swaps two bins, which one move at a time with updateGroup refuses', () => {
    engine.createGroup(bin('a', 0))
    engine.createGroup(bin('b', 42))
    engine.addShape(rect('r', 21, 79))
    engine.addToGroup('r', 'a')
    expect(engine.updateGroup('a', { x: 42 }), 'one at a time lands on b').toBe(false)

    const { seen, snapshots } = recording()
    expect(
      engine.placeGroups([
        { id: 'a', x: 42, y: 100 },
        { id: 'b', x: 0, y: 100 }
      ])
    ).toBe(true)

    expect(corner('a')).toEqual([42, 100, 42, 42])
    expect(corner('b')).toEqual([0, 100, 42, 42])
    expect(bounds('r'), 'the pocket goes with its bin').toEqual([53, 74, 73, 84])
    expect(engine.getShape('r')!.groupId).toBe('a')
    expect(seen.filter((e) => e === 'groupMoved')).toHaveLength(2)
    // Every listener saw the same, final state: one undo step.
    expect(snapshots.size).toBe(1)
    expect([...snapshots][0]).toBe(JSON.stringify(engine.toSnapshot()))
  })

  it('turns a bin a quarter turn clockwise, with its pockets', () => {
    // Two units wide: 84 × 42, from (0, 58) to (84, 100). Its center is (42, 79).
    engine.createGroup(bin('a', 0, 100, 2))
    // A 20 × 10 pocket to the right of center, 20 mm along.
    engine.addShape(rect('r', 62, 79))
    engine.addToGroup('r', 'a')

    const { seen, snapshots } = recording()
    expect(engine.placeGroups([{ id: 'a', x: 21, y: 121, turn: true }])).toBe(true)
    // First, so the history knows the bin rotated before it records the change.
    expect(seen[0]).toBe('groupsRotated')

    // 42 × 84 now, about the same center.
    expect(corner('a')).toEqual([21, 121, 42, 84])
    const meta = engine.getGroup('a')!.metadata!
    expect([meta.widthUnits, meta.depthUnits]).toEqual([1, 2])
    // Clockwise on screen, with Y down: to the right of center goes to below it.
    expect(bounds('r')).toEqual([37, 89, 47, 109])
    // A rectangle swaps its sides instead of turning, so it stays square to the bin.
    expect(engine.getShape('r')).toMatchObject({ width: 10, height: 20, rotation: 0 })
    expect(engine.getShape('r')!.groupId).toBe('a')
    expect(snapshots.size, 'one undo step').toBe(1)
  })

  it('turns the patterns of its pockets with a bin, every level, and no others', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    engine.addShape(rect('r', 12, 79))
    engine.addShape(rect('loose', 300, 79))
    engine.addToGroup('r', 'a')
    const row = (id: string, sourceId: string, x: number, y: number): LayoutPattern => ({
      id,
      sourceId,
      groupId: null,
      axes: [
        { direction: { x, y }, count: 3, spacing: { mode: 'pitch', value: 4, measure: 'gap' } }
      ]
    })
    expect(engine.addPattern(row('across', 'r', 1, 0))).toBe(true)
    expect(engine.addPattern(row('up', 'across', 0, 1))).toBe(true)
    expect(engine.addPattern(row('apart', 'loose', 1, 0))).toBe(true)
    const before = wholeShapeBounds(engine, ['r']).get('r')!

    const { snapshots } = recording()
    engine.placeGroups([{ id: 'a', x: 21, y: 121, turn: true }])

    expect(engine.getPattern('across')!.axes[0].direction).toEqual({ x: 0, y: -1 })
    expect(engine.getPattern('up')!.axes[0].direction).toEqual({ x: 1, y: 0 })
    expect(engine.getPattern('apart')!.axes[0].direction).toEqual({ x: 1, y: 0 })
    expect(snapshots.size, 'one undo step').toBe(1)
    // The box around every copy turns about the bin's center (42, 79), as the bin does.
    const after = wholeShapeBounds(engine, ['r']).get('r')!
    expect(after.minX).toBeCloseTo(42 - (before.maxY - 79))
    expect(after.maxX).toBeCloseTo(42 - (before.minY - 79))
    expect(after.minY).toBeCloseTo(79 + (before.minX - 42))
    expect(after.maxY).toBeCloseTo(79 + (before.maxX - 42))
  })

  it('turns ellipses, angled rectangles and polygons with the bin', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    const ellipse: LayoutShape = {
      ...base,
      id: 'e',
      type: 'circle',
      x: 22,
      y: 79,
      radiusX: 8,
      radiusY: 4
    }
    const polygon: LayoutShape = {
      ...base,
      id: 'p',
      type: 'polygon',
      x: 62,
      y: 74,
      rotation: 300,
      points: [
        { x: -6, y: -3 },
        { x: 6, y: -3 },
        { x: 0, y: 5 }
      ]
    }
    engine.addShape(ellipse)
    engine.addShape({ ...rect('r', 42, 84, 12, 4), rotation: 30 })
    engine.addShape(polygon)
    for (const id of ['e', 'r', 'p']) engine.addToGroup(id, 'a')
    const before = { e: bounds('e'), r: bounds('r'), p: bounds('p') }

    engine.placeGroups([{ id: 'a', x: 21, y: 121, turn: true }])

    // A box turned clockwise about the center (42, 79): (x, y) to (42 − (y − 79), 79 + (x − 42)).
    const turned = ([minX, minY, maxX, maxY]: number[]): number[] =>
      [42 - (maxY - 79), 79 + (minX - 42), 42 - (minY - 79), 79 + (maxX - 42)].map(
        (n) => Math.round(n * 100) / 100
      )
    expect(bounds('e')).toEqual(turned(before.e))
    expect(engine.getShape('e')).toMatchObject({ radiusX: 4, radiusY: 8, rotation: 0 })
    expect(bounds('r')).toEqual(turned(before.r))
    expect(engine.getShape('r')).toMatchObject({ width: 4, height: 12, rotation: 30 })
    expect(bounds('p')).toEqual(turned(before.p))
    expect(engine.getShape('p')!.rotation).toBe(30)
  })

  it('keeps a turned bin as it is through a saved snapshot', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    engine.addShape(rect('r', 62, 79))
    engine.addToGroup('r', 'a')
    engine.placeGroups([{ id: 'a', x: 21, y: 121, turn: true }])
    const turned = bounds('r')

    engine.loadSnapshot(engine.toSnapshot())
    expect(bounds('r')).toEqual(turned)
    expect(corner('a')).toEqual([21, 121, 42, 84])
  })

  it('moves and turns bins together into places that only fit once all have moved', () => {
    // a is 2 × 1 at the left, b is 1 × 1 beside it. Turned, a stands where b was.
    engine.createGroup(bin('a', 0, 100, 2))
    engine.createGroup(bin('b', 84))
    expect(
      engine.placeGroups([
        { id: 'a', x: 84, y: 142, turn: true },
        { id: 'b', x: 0, y: 100 }
      ])
    ).toBe(true)
    expect(corner('a')).toEqual([84, 142, 42, 84])
    expect(corner('b')).toEqual([0, 100, 42, 42])
  })

  it('changes nothing when any bin would land on another', () => {
    engine.createGroup(bin('a', 0))
    engine.createGroup(bin('b', 42))
    engine.createGroup(bin('c', 200))
    const before = JSON.stringify(engine.toSnapshot())
    const rejected: Array<EngineEventMap['collisionRejected']> = []
    engine.on('collisionRejected', (e) => rejected.push(e))
    const { seen } = recording()

    expect(
      engine.placeGroups([
        { id: 'c', x: 300, y: 100 },
        { id: 'a', x: 20, y: 100 }
      ])
    ).toBe(false)
    expect(rejected).toEqual([{ id: 'a', reason: 'move' }])
    expect(seen).toEqual([])
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('refuses two bins placed on each other, and a turn that no longer fits', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    engine.createGroup(bin('b', 200))
    engine.createGroup(bin('c', 0, 142))
    const rejected: Array<EngineEventMap['collisionRejected']> = []
    engine.on('collisionRejected', (e) => rejected.push(e))
    const before = JSON.stringify(engine.toSnapshot())

    expect(
      engine.placeGroups([
        { id: 'a', x: 300, y: 100 },
        { id: 'b', x: 320, y: 100 }
      ])
    ).toBe(false)
    // Turned in place, a reaches down over c.
    expect(engine.placeGroups([{ id: 'a', x: 0, y: 121, turn: true }])).toBe(false)
    expect(rejected).toEqual([
      { id: 'a', reason: 'move' },
      { id: 'a', reason: 'resize' }
    ])
    expect(engine.placeGroups([{ id: 'b', x: Number.NaN, y: 100 }])).toBe(false)
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('records nothing for groups placed where they are', () => {
    engine.createGroup(bin('a', 0))
    const { seen } = recording()
    expect(engine.placeGroups([{ id: 'a', x: 0, y: 100 }])).toBe(true)
    expect(seen).toEqual([])
  })

  it('refuses a placement for a group that is not there, and changes nothing', () => {
    engine.createGroup(bin('a', 0))
    const before = JSON.stringify(engine.toSnapshot())
    const { seen } = recording()
    expect(
      engine.placeGroups([
        { id: 'a', x: 84, y: 100 },
        { id: 'missing', x: 5, y: 5 }
      ])
    ).toBe(false)
    expect(seen).toEqual([])
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('comes back to where it started after four turns', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    engine.addShape({ ...rect('r', 62, 79, 12, 4), rotation: 30 })
    engine.addShape({
      ...base,
      id: 'p',
      type: 'polygon',
      x: 30,
      y: 74,
      rotation: 300,
      points: [
        { x: -6, y: -3 },
        { x: 6, y: -3 },
        { x: 0, y: 5 }
      ]
    })
    for (const id of ['r', 'p']) engine.addToGroup(id, 'a')
    const start = engine.toSnapshot()
    // The center stays at (42, 79): the corner alternates between 84 × 42 and 42 × 84.
    const corners = [
      { x: 21, y: 121 },
      { x: 0, y: 100 },
      { x: 21, y: 121 },
      { x: 0, y: 100 }
    ]
    for (const { x, y } of corners) {
      expect(engine.placeGroups([{ id: 'a', x, y, turn: true }])).toBe(true)
    }
    expect(engine.toSnapshot()).toEqual(start)
  })

  it('rotates a square bin in place, with its pockets and artwork', () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('r', 31, 79))
    engine.addToGroup('r', 'a')
    engine.setGroupDecorations('a', [
      { type: 'rect', x: 0, y: -12, width: 30, height: 6, fill: '', stroke: '', strokeWidth: 1 }
    ])
    const rotated: string[][] = []
    engine.on('groupsRotated', ({ ids }) => rotated.push(ids))
    const { snapshots } = recording()

    expect(engine.placeGroups([{ id: 'a', x: 0, y: 100, turn: true }])).toBe(true)

    expect(corner('a')).toEqual([0, 100, 42, 42])
    expect(rotated).toEqual([['a']])
    // The pocket 10 mm right of the center (21, 79) is now 10 mm below it.
    expect(bounds('r')).toEqual([16, 79, 26, 99])
    const artwork = (engine as unknown as EngineInternals).rendererMap
      .get('a')!
      .konvaGroup.findOne('.__binArtwork')!
    // 12 mm above the center goes to 12 mm right of it, turned with the bin.
    expect([artwork.x(), artwork.y(), artwork.rotation()]).toEqual([12, 0, 90])
    expect(snapshots.size, 'one undo step').toBe(1)
  })

  it('says which groups rotated first, even inside an outer batch', () => {
    engine.createGroup(bin('a', 0, 100, 2))
    engine.createGroup(bin('b', 200))
    engine.addShape(rect('r', 62, 79))
    engine.addToGroup('r', 'a')
    const { seen, snapshots } = recording()
    engine.batch(() => {
      engine.updateGroup('b', { x: 300 })
      engine.placeGroups([{ id: 'a', x: 21, y: 121, turn: true }])
    })
    expect(seen[0]).toBe('groupsRotated')
    expect(seen.filter((e) => e === 'groupsRotated')).toHaveLength(1)
    expect(snapshots.size, 'one undo step').toBe(1)
  })
})
