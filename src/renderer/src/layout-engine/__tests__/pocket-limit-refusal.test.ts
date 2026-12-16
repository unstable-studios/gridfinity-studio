/**
 * @vitest-environment jsdom
 *
 * A layout holds at most 50,000 pockets, every copy counted, and a pocket in a patterned bin
 * counts once for each copy of the bin. Every way the engine puts pockets in a bin keeps
 * them out when that would pass the limit: a drop, a drop of a selection, a nudge, a
 * transform, a pattern drag and a resize over them.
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
import type Konva from 'konva'
import { KonvaEngine } from '../konva-engine'
import type { EngineEventMap, LayoutGroup, LayoutPattern, LayoutShape } from '../types'
import type { KonvaPatternRenderer } from '../konva-pattern-renderer'

/** A 2×2 bin whose lower-left corner is at (x, 84): it covers y 0..84. */
function makeBin(id: string, x: number, hollow: boolean): LayoutGroup {
  return {
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: 'rgba(96, 165, 250, 0.05)', stroke: '#60a5fa', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, hollow, name: id }
  }
}

/** A 10 by 10 rectangle at world (x, 40). */
function makeRect(id: string, x: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y: 40,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#bbbbbb',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  } as LayoutShape
}

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  transformer: Konva.Transformer
  patternRenderer: KonvaPatternRenderer
}

/** `count` copies of `sourceId` along X, `pitch` apart: millimeters, or grid units for a bin. */
function row(id: string, sourceId: string, count: number, pitch: number): LayoutPattern {
  return {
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
  }
}

describe('the pocket limit, through a patterned bin', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let refused: Array<EngineEventMap['pocketLimitRefused']>

  const internals = (): EngineInternals => engine as unknown as EngineInternals
  const node = (id: string): Konva.Shape => internals().konvaMap.get(id)!
  const snapshot = (): string => JSON.stringify(engine.toSnapshot())
  /** Drag shapes by the same offset and let go, as Konva does. */
  const drag = (ids: string[], dx: number): void => {
    node(ids[0]).fire('dragstart')
    for (const id of ids) node(id).x(node(id).x() + dx)
    for (const id of ids) node(id).fire('dragend')
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    // A bin from x 0 to 84 holding five pockets, patterned 10,000 times: 50,000 pockets, and
    // with the five loose ones below the layout is already past the limit.
    engine.createGroup(makeBin('solid', 0, false))
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      engine.addShape(makeRect(id, 42))
      engine.addToGroup(id, 'solid')
    }
    const grid = row('bins', 'solid', 100, 3)
    expect(
      engine.addPattern({
        ...grid,
        axes: [grid.axes[0], { ...grid.axes[0], direction: { x: 0, y: 1 } }]
      })
    ).toBe(true)
    // Loose, right of the bin: a pocket patterned three times, and two pockets.
    engine.addShape(makeRect('src', 120))
    expect(engine.addPattern(row('loose', 'src', 3, 30))).toBe(true)
    engine.addShape(makeRect('a', 120))
    engine.addShape(makeRect('b', 140))
    refused = []
    engine.on('pocketLimitRefused', (payload) => refused.push(payload))
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('puts back a pocket dropped in the bin, which would count once per copy of it', () => {
    const before = snapshot()

    drag(['a'], -80)

    expect(snapshot()).toBe(before)
    expect(refused).toEqual([{ max: 50_000, moved: true }])
  })

  it('puts back a selection dropped in the bin', () => {
    engine.select(['a', 'b'])
    const before = snapshot()

    drag(['a', 'b'], -80)

    expect(snapshot()).toBe(before)
    expect(refused).toEqual([{ max: 50_000, moved: true }])
  })

  it('refuses a nudge into the bin, which moves nothing', () => {
    const before = snapshot()

    engine.translateShapes([{ id: 'a', dx: -80, dy: 0 }])

    expect(snapshot()).toBe(before)
    expect(refused).toEqual([{ max: 50_000, moved: true }])
  })

  it('puts back a pocket stretched so its center is in the bin', () => {
    engine.select(['a'])
    const before = snapshot()
    const { transformer } = internals()

    transformer.fire('transformstart')
    node('a').setAttrs({ x: 40, scaleX: 3 })
    transformer.fire('transformend')

    expect(snapshot()).toBe(before)
    expect(node('a').scaleX()).toBe(1)
    expect(refused).toEqual([{ max: 50_000, moved: true }])
  })

  it('puts back a pattern dragged into the bin, with its copies', () => {
    const before = snapshot()
    const group = internals().patternRenderer.node('loose')!
    const start = { x: group.x(), y: group.y() }

    group.fire('dragstart')
    group.x(group.x() - 110)
    group.fire('dragend')

    expect(snapshot()).toBe(before)
    expect({ x: group.x(), y: group.y() }).toEqual(start)
    expect(refused).toEqual([{ max: 50_000, moved: true }])
  })

  it('leaves out a loose pocket the bin is resized over, and says so', () => {
    engine.updateGroup('solid', { width: 168 })

    expect(engine.getGroup('solid')!.width).toBe(168)
    expect(engine.getShape('a')!.groupId).toBeNull()
    expect(refused).toEqual([{ max: 50_000, moved: false }])
  })

  it('lets a pocket move within the bin past the limit, which adds nothing', () => {
    engine.translateShapes([{ id: 'p1', dx: 5, dy: 0 }])
    drag(['a'], 5)

    expect(engine.getShape('p1')).toMatchObject({ x: 47, groupId: 'solid' })
    expect(engine.getShape('a')).toMatchObject({ x: 125, groupId: null })
    expect(refused).toEqual([])
  })

  it('lets a bin that is not patterned be resized over a loose pocket past the limit', () => {
    // From x -300 to -216; the pocket, at -180, is in it at twice the width.
    engine.createGroup(makeBin('other', -300, false))
    engine.addShape(makeRect('c', -180))

    engine.updateGroup('other', { width: 168 })

    expect(engine.getShape('c')!.groupId).toBe('other')
    expect(refused).toEqual([])
  })
})
