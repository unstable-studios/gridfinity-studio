/**
 * @vitest-environment jsdom
 *
 * A hollow bin holds no pockets. Every way the engine puts a shape in a bin refuses one:
 * a drop, a drop of a selection, a move, adding it, and a resize over it. Konva's drag is not
 * driven here: nodes are moved as a drag would move them, then their dragend is fired.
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
import type Konva from 'konva'
import { KonvaEngine } from '../konva-engine'
import type { KonvaPatternRenderer } from '../konva-pattern-renderer'
import type { EngineEventMap, LayoutGroup, LayoutShape } from '../types'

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
}

describe('a hollow bin', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let refused: Array<EngineEventMap['shapesRefused']>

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
    // Solid from x 0 to 84, hollow from x 200 to 284.
    engine.createGroup(makeBin('solid', 0, false))
    engine.createGroup(makeBin('hollow', 200, true))
    refused = []
    engine.on('shapesRefused', (payload) => refused.push(payload))
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('refuses a pocket dropped in it, which goes back where it was', () => {
    engine.addShape(makeRect('a', 20))
    engine.addToGroup('a', 'solid')
    const before = snapshot()

    drag(['a'], 220)

    expect(snapshot()).toBe(before)
    expect(engine.getShape('a')!.groupId).toBe('solid')
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['a'], moved: true }])
  })

  it('refuses a selection dropped in it, putting the whole selection back', () => {
    engine.addShape(makeRect('a', 20))
    engine.addShape(makeRect('b', 120))
    engine.select(['a', 'b'])
    const before = snapshot()

    // a lands between the bins, b in the hollow bin.
    drag(['a', 'b'], 100)

    expect(snapshot()).toBe(before)
    expect(engine.getShape('b')!.groupId).toBeNull()
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['b'], moved: true }])
  })

  it('refuses a move into it, which moves nothing', () => {
    engine.addShape(makeRect('a', 20))
    engine.addShape(makeRect('b', 120))
    const before = snapshot()

    engine.translateShapes([
      { id: 'a', dx: 10, dy: 0 },
      { id: 'b', dx: 100, dy: 0 }
    ])

    expect(snapshot()).toBe(before)
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['b'], moved: true }])
  })

  it('refuses a pocket added to it', () => {
    engine.addShape(makeRect('a', 220))
    engine.addToGroup('a', 'hollow')

    expect(engine.getShape('a')!.groupId).toBeNull()
    expect(engine.getGroup('hollow')!.childIds).toEqual([])
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['a'], moved: false }])
  })

  it('leaves out a loose shape it is resized over', () => {
    // Centered at x 300: outside the hollow bin, inside it at twice the width.
    engine.addShape(makeRect('loose', 300))

    engine.updateGroup('hollow', { width: 168 })

    expect(engine.getGroup('hollow')!.width).toBe(168)
    expect(engine.getShape('loose')!.groupId).toBeNull()
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['loose'], moved: false }])
  })

  it('refuses a pocket turned or resized so its center is in it, putting it back', () => {
    // Centered at x 150, between the bins.
    engine.addShape(makeRect('a', 150))
    engine.select(['a'])
    const before = snapshot()
    const { transformer } = internals()

    // Stretched to the right with a handle: three times as wide, centered at x 230.
    transformer.fire('transformstart')
    node('a').setAttrs({ x: 230, scaleX: 3 })
    transformer.fire('transformend')

    expect(snapshot()).toBe(before)
    expect(node('a').scaleX()).toBe(1)
    expect(refused).toEqual([{ groupId: 'hollow', shapeIds: ['a'], moved: true }])
  })

  it('lets a loose shape already over it move, which adds nothing to it', () => {
    // Left over the hollow bin when it was dragged or resized onto the shape.
    engine.addShape(makeRect('over', 230))

    engine.translateShapes([{ id: 'over', dx: 5, dy: 0 }])
    drag(['over'], 5)
    engine.updateGroup('hollow', { width: 168 })

    expect(engine.getShape('over')).toMatchObject({ x: 240, groupId: null })
    expect(engine.getGroup('hollow')!.childIds).toEqual([])
    expect(refused).toEqual([])
  })

  it('is not lit up as somewhere to drop a pocket', () => {
    engine.addShape(makeRect('a', 20))
    const highlighted = (): string | null =>
      (engine as unknown as { highlightedGroupId: string | null }).highlightedGroupId
    node('a').fire('dragstart')
    node('a').x(node('a').x() + 220)
    node('a').fire('dragmove')
    expect(highlighted()).toBeNull()
    node('a').x(node('a').x() - 200)
    node('a').fire('dragmove')
    expect(highlighted()).toBe('solid')
  })

  it('is passed over for the solid bin a pattern drops in, which is lit up', () => {
    // Its copies are at 70, 220 and 370: the source is over the solid bin, and their middle
    // over the hollow one.
    engine.addShape(makeRect('a', 90))
    const spacing = { mode: 'pitch', value: 150, measure: 'center' } as const
    const axes = [{ direction: { x: 1, y: 0 }, count: 3, spacing }]
    engine.addPattern({ id: 'p', sourceId: 'a', groupId: null, axes })
    const { patternRenderer } = engine as unknown as { patternRenderer: KonvaPatternRenderer }
    const group = patternRenderer.node('p')!
    const highlighted = (): string | null =>
      (engine as unknown as { highlightedGroupId: string | null }).highlightedGroupId

    group.fire('dragstart')
    group.x(group.x() - 20)
    // A pattern can have thousands of copies: a move goes over them once.
    const boxes = vi.spyOn(engine as unknown as { copyBoxes: () => unknown }, 'copyBoxes')
    group.fire('dragmove')
    expect(boxes).toHaveBeenCalledTimes(1)
    expect(highlighted()).toBe('solid')
    group.fire('dragend')
    expect(engine.getShape('a')!.groupId).toBe('solid')
    expect(refused).toEqual([])
  })

  it('is made solid when created with pockets, keeping them', () => {
    engine.addShape(makeRect('a', 420))
    engine.createGroup({ ...makeBin('given', 400, true), childIds: ['a'] })

    expect(engine.getGroup('given')!.metadata).toMatchObject({ hollow: false })
    expect(engine.getShape('a')!.groupId).toBe('given')
  })

  it('refuses to be made hollow while it has pockets', () => {
    engine.addShape(makeRect('a', 20))
    engine.addToGroup('a', 'solid')
    const solid = engine.getGroup('solid')!
    const before = snapshot()

    const changed = engine.updateGroup('solid', { metadata: { ...solid.metadata, hollow: true } })

    expect(changed).toBe(false)
    expect(snapshot()).toBe(before)
  })

  it('refuses to be given pockets while hollow', () => {
    engine.addShape(makeRect('a', 220))
    const before = snapshot()

    expect(engine.updateGroup('hollow', { childIds: ['a'] })).toBe(false)
    expect(snapshot()).toBe(before)
    expect(engine.getGroup('hollow')!.childIds).toEqual([])
  })

  it('takes pockets once it is solid again', () => {
    engine.addShape(makeRect('a', 20))
    const hollow = engine.getGroup('hollow')!
    engine.updateGroup('hollow', { metadata: { ...hollow.metadata, hollow: false } })

    drag(['a'], 200)

    expect(engine.getShape('a')!.groupId).toBe('hollow')
    expect(refused).toEqual([])
  })
})
