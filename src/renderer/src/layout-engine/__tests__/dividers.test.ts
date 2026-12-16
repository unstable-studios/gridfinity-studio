/**
 * @vitest-environment jsdom
 *
 * Dividers in the engine: a divider goes in a hollow bin and stays in one, its ends snap and
 * stay inside the walls, and it is cut back when its bin is made smaller. Konva's drag and
 * handles are not driven here: nodes are moved as they would move them, then their events
 * are fired.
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
import { arrangeTarget } from '../arrange-target'
import type { DividerShape, EngineEventMap, LayoutGroup, LayoutShape } from '../types'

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

/** A divider along x centered on world (x, y). */
function makeDivider(id: string, x: number, y: number, length: number): DividerShape {
  return {
    id,
    type: 'divider',
    x,
    y,
    rotation: 0,
    length,
    thickness: 1,
    fill: '#bbbbbb',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  }
}

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  transformer: Konva.Transformer
}

describe('a divider', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let refused: Array<EngineEventMap['shapesRefused']>

  const internals = (): EngineInternals => engine as unknown as EngineInternals
  const node = (id: string): Konva.Shape => internals().konvaMap.get(id)!
  const divider = (id: string): DividerShape => engine.getShape(id) as DividerShape
  /** Put a divider in the hollow bin, which covers x 200..284 and has its center at (242, 42). */
  const addTo = (bin: string, shape: DividerShape): void => {
    engine.addShape(shape)
    engine.addToGroup(shape.id, bin)
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    // The inside of the walls is 1 mm in from a bin's edge: 41 mm either side of its center.
    engine.setWallInset(1)
    engine.createGroup(makeBin('solid', 0, false))
    engine.createGroup(makeBin('hollow', 200, true))
    refused = []
    engine.on('shapesRefused', (payload) => refused.push(payload))
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('goes in a hollow bin, measured from its center, and is refused by a solid bin', () => {
    addTo('hollow', makeDivider('d', 252, 42, 20))
    expect(divider('d')).toMatchObject({ groupId: 'hollow', x: 10, y: 0 })

    addTo('solid', makeDivider('e', 42, 42, 20))
    expect(divider('e').groupId).toBeNull()
    expect(refused).toEqual([{ groupId: 'solid', shapeIds: ['e'], moved: false }])
  })

  it('keeps its bin hollow: the bin can be made solid only once its dividers are gone', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    const solid = { metadata: { ...engine.getGroup('hollow')!.metadata, hollow: false } }
    expect(engine.updateGroup('hollow', solid)).toBe(false)
    engine.removeShape('d')
    expect(engine.updateGroup('hollow', solid)).toBe(true)
  })

  it('keeps its bin hollow when the layout is loaded again, as undo does', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    engine.loadSnapshot(engine.toSnapshot())
    expect(engine.getGroup('hollow')!.metadata).toMatchObject({ hollow: true })
    expect(divider('d').groupId).toBe('hollow')
  })

  it('snaps to a wall it is dragged near, and stays inside the walls', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    const reach = engine.dividerReach()
    node('d').fire('dragstart')
    // Its right end short of the wall, at 41, by half the reach.
    node('d').x(31 - reach / 2)
    node('d').fire('dragmove', { evt: { ctrlKey: false, metaKey: false } })
    expect(node('d').x()).toBeCloseTo(31)
    // Dragged far past the wall, it stops at it.
    node('d').x(120)
    node('d').fire('dragmove', { evt: { ctrlKey: false, metaKey: false } })
    expect(node('d').x()).toBeCloseTo(31)
    node('d').fire('dragend')
    expect(divider('d')).toMatchObject({ groupId: 'hollow' })
    expect(divider('d').x).toBeCloseTo(31)
  })

  it('snaps to the end of another divider in the bin', () => {
    // Along y from (242, 22) to (242, 62): from the center, x 0 and y -20 to 20.
    addTo('hollow', { ...makeDivider('upright', 242, 42, 40), rotation: 90 })
    // From x -20 to 0, at y -30: out of reach of the upright, so not snapped when added.
    addTo('hollow', makeDivider('d', 232, 12, 20))
    const reach = engine.dividerReach()
    node('d').fire('dragstart')
    // Its right end a little way from the upright's top end, at (0, -20).
    node('d').y(-20 + reach / 3)
    node('d').fire('dragmove', { evt: { ctrlKey: false, metaKey: false } })
    expect(node('d').x()).toBeCloseTo(-10)
    expect(node('d').y()).toBeCloseTo(-20)
  })

  it('is refused when a selection moves it out of its bin, and the selection goes back', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    // Loose, well above the bins, and still in no bin once moved.
    const rect = { ...makeDivider('x', 0, -100, 1), type: 'rect', width: 5, height: 5 }
    engine.addShape(rect as unknown as LayoutShape)
    engine.select(['d', 'x'])
    const before = JSON.stringify(engine.toSnapshot())
    node('d').fire('dragstart')
    for (const id of ['d', 'x']) node(id).x(node(id).x() + 200)
    for (const id of ['d', 'x']) node(id).fire('dragend')
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
    expect(refused).toEqual([{ groupId: null, shapeIds: ['d'], moved: true }])
  })

  it('is cut back when its bin is made smaller, and is gone when nothing of it is left', () => {
    // From x 220 to 260, and from 262 to 282.
    addTo('hollow', makeDivider('cut', 240, 42, 40))
    addTo('hollow', makeDivider('gone', 272, 42, 20))
    const metadata = { ...engine.getGroup('hollow')!.metadata, widthUnits: 1 }
    // Now x 200..242, so the inside of its walls ends at 241.
    expect(engine.updateGroup('hollow', { width: 42, metadata })).toBe(true)

    expect(engine.getShape('gone')).toBeUndefined()
    expect(engine.getGroup('hollow')!.childIds).toEqual(['cut'])
    const bounds = engine.getShapeBounds('cut')!
    // Its rounded ends reach half its thickness past its ends, as printed.
    expect(bounds.minX).toBeCloseTo(219.5)
    expect(bounds.maxX).toBeCloseTo(241.5)
    expect(divider('cut').length).toBeCloseTo(21)
  })

  it('moved past a wall by a nudge or Move to bin, stops at the wall', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    // Its right end would be at 45, past the wall at 41.
    engine.translateShapes([{ id: 'd', dx: 35, dy: 0 }])
    expect(divider('d').x).toBeCloseTo(31)
    expect(divider('d').length).toBeCloseTo(20)
    expect(divider('d').groupId).toBe('hollow')
  })

  it('makes a hollow bin with pockets solid when a layout is loaded, as undo does', () => {
    const layout = engine.toSnapshot()
    const pocket = { ...makeDivider('p', 0, 0, 1), type: 'rect', width: 5, height: 5 }
    engine.loadSnapshot({
      ...layout,
      groups: layout.groups.map((group) =>
        group.id === 'hollow' ? { ...group, childIds: ['p'] } : group
      ),
      shapes: [{ ...pocket, groupId: 'hollow' } as unknown as LayoutShape]
    })
    expect(engine.getGroup('hollow')!.metadata).toMatchObject({ hollow: false })
    expect(engine.getShape('p')!.groupId).toBe('hollow')
  })

  it('is not a pocket to arrange: a hollow bin holding dividers offers no arranging', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    addTo('hollow', makeDivider('e', 242, 60, 20))
    expect(arrangeTarget(engine, ['hollow'], 0.5)).toBeNull()
    // Selected together, they still line up with each other.
    expect(arrangeTarget(engine, ['d', 'e'], 0.5)?.kind).toBe('shapes')
  })

  it('gets the handles on its ends only, and none in a selection of several', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    addTo('hollow', makeDivider('e', 242, 60, 20))
    engine.select(['d'])
    const transformer = internals().transformer
    expect(transformer.enabledAnchors()).toEqual(['middle-left', 'middle-right'])
    expect(transformer.rotateEnabled()).toBe(true)
    engine.select(['d', 'e'])
    expect(transformer.resizeEnabled()).toBe(false)
  })

  it('made longer than its bin by its handles, is cut back to the wall', () => {
    addTo('hollow', makeDivider('d', 242, 42, 20))
    engine.select(['d'])
    const transformer = internals().transformer as Konva.Transformer & { _transforming: boolean }
    transformer.fire('transformstart')
    node('d').scaleX(10)
    node('d').fire('transform')
    transformer._transforming = true
    transformer.stopTransform()
    expect(divider('d').length).toBeCloseTo(82)
    expect(divider('d').x).toBeCloseTo(0)
  })
})
