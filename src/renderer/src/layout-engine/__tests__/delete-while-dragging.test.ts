/**
 * @vitest-environment jsdom
 *
 * An item removed in the middle of a drag, by Delete, Cut, Undo or another project: the drag is
 * called off. Konva's own drag is driven here, through the window's mouse events, because
 * Konva ends the drag of a node that is destroyed.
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
import Konva from 'konva'
import { KonvaEngine } from '../konva-engine'
import { DROP_TARGET_STYLE } from '../konva-group-renderer'
import type {
  EngineEventMap,
  LayoutBaseplate,
  LayoutGroup,
  LayoutPattern,
  LayoutShape
} from '../types'
import { removeItems } from '@/lib/remove-items'

/** A 2×2 bin whose lower-left corner is at (x, 84): the one at 0 covers x 0..84 and y 0..84. */
function makeBin(id: string, x = 0, hollow = false): LayoutGroup {
  return {
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: 'rgba(96, 165, 250, 0.05)', stroke: '#60a5fa', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: id, hollow }
  }
}

/** A 10 by 10 pocket at world (x, 40). */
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

/** Two copies of `sourceId`, 15 mm apart. */
function makePattern(sourceId: string): LayoutPattern {
  return {
    id: 'pattern',
    sourceId,
    groupId: null,
    axes: [
      {
        direction: { x: 1, y: 0 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      }
    ]
  }
}

/** What a change on the canvas reports, by the names the undo history listens to and more. */
const REPORTS = [
  'shapeMoved',
  'shapeReassigned',
  'groupMoved',
  'collisionRejected',
  'shapesRefused',
  'pocketLimitRefused'
] as const satisfies readonly (keyof EngineEventMap)[]

describe('removing an item while it is dragged', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let reports: string[]

  const node = (id: string): Konva.Node =>
    Konva.stages.at(-1)!.findOne((n: Konva.Node) => n.id() === id)!
  const layout = (): unknown => {
    const { shapes, groups, patterns } = engine.toSnapshot()
    return structuredClone({ shapes, groups, patterns })
  }
  const childIds = (id: string): string[] => engine.getGroup(id)!.childIds
  const mouse = (type: string, x: number, y: number): void => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }))
  }
  /** Where the pointer is, on the screen. */
  let pointer = { x: 0, y: 0 }
  const moveBy = (dx: number, dy = 0): void => {
    const scale = Konva.stages.at(-1)!.scaleX()
    pointer = { x: pointer.x + dx * scale, y: pointer.y + dy * scale }
    mouse('mousemove', pointer.x, pointer.y)
  }
  /** Take hold of an item and drag it, with the rest of the selection, `dx` mm to the right. */
  const drag = (id: string, dx: number): void => {
    pointer = node(id).getAbsolutePosition()
    Konva.stages.at(-1)!.setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    node(id).startDrag()
    moveBy(dx / 2)
    moveBy(dx / 2)
    expect(node(id).isDragging()).toBe(true)
    reports = []
  }
  /** Let go, a little further on. */
  const release = (): void => {
    moveBy(3)
    mouse('mouseup', pointer.x, pointer.y)
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    engine.createGroup(makeBin('bin'))
    reports = []
    for (const event of REPORTS) engine.on(event, () => reports.push(event))
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('drags the whole selection, and drops it, as the app does', () => {
    engine.addShape(makeRect('a', 200))
    engine.addShape(makeRect('b', 230))
    engine.select(['a', 'b'])
    drag('a', -180)
    mouse('mouseup', pointer.x, pointer.y)
    expect(childIds('bin').sort()).toEqual(['a', 'b'])
    expect(engine.getShapeBounds('b')!.minX).toBeCloseTo(45, 6)
  })

  it('leaves no trace of a deleted pocket in the bin it was over', () => {
    engine.addShape(makeRect('a', 200))
    engine.select(['a'])
    drag('a', -180)
    removeItems(engine, ['a'])
    release()

    expect(childIds('bin')).toEqual([])
    expect(reports).toEqual([])
    const metadata = { ...engine.getGroup('bin')!.metadata, hollow: true }
    expect(engine.updateGroup('bin', { metadata })).toBe(true)
  })

  it('puts the other shapes back where they started when one of several is deleted', () => {
    engine.addShape(makeRect('b', 230))
    engine.addShape(makeRect('c', 260))
    const others = layout()
    engine.addShape(makeRect('a', 200))
    engine.select(['a', 'b', 'c'])
    drag('a', -180)
    engine.removeShape('a')
    // What the undo step of the delete records: nothing half dragged.
    expect(layout()).toEqual(others)
    release()

    expect(layout()).toEqual(others)
    expect(reports).toEqual([])
    expect(engine.getSelectedIds()).toEqual(['b', 'c'])
  })

  it('does so whichever of them was under the pointer', () => {
    engine.addShape(makeRect('b', 230))
    const others = layout()
    engine.addShape(makeRect('a', 200))
    engine.select(['a', 'b'])
    drag('b', -180)
    removeItems(engine, ['a'])
    release()

    expect(layout()).toEqual(others)
    expect(reports).toEqual([])
  })

  it('puts a dragged shape back when another item is deleted', () => {
    engine.addShape(makeRect('a', 200))
    const others = layout()
    engine.addShape(makeRect('b', 230))
    engine.select(['b'])
    drag('a', -180)
    expect(engine.getShape('b')!.x).toBe(230)
    removeItems(engine, ['b'])
    release()

    expect(layout()).toEqual(others)
    expect(reports).toEqual([])
  })

  it('takes the highlight off the bin a remaining shape was over', () => {
    engine.addShape(makeRect('a', 200))
    engine.addShape(makeRect('b', 230))
    engine.select(['b'])
    const background = (node('bin') as Konva.Group).findOne<Konva.Rect>('.__groupBg')!
    drag('a', -180)
    expect(background.fill()).toBe(DROP_TARGET_STYLE.fill)
    removeItems(engine, ['b'])
    expect(background.fill()).not.toBe(DROP_TARGET_STYLE.fill)
  })

  it('reports nothing for a bin deleted over another, nor for its pockets', () => {
    engine.createGroup(makeBin('other', 168))
    engine.addShape(makeRect('a', 200))
    engine.addToGroup('a', 'other')
    engine.select(['other'])
    drag('other', -60)
    reports = []
    removeItems(engine, ['other'])
    release()

    expect(engine.getAllGroups().map((group) => group.id)).toEqual(['bin'])
    expect(engine.getAllShapes()).toEqual([])
    expect(childIds('bin')).toEqual([])
    expect(reports).toEqual([])
  })

  it('puts the other bins back when one of several is deleted', () => {
    engine.createGroup(makeBin('b', 210))
    const others = layout()
    engine.createGroup(makeBin('a', 420))
    engine.select(['a', 'b'])
    drag('a', 50)
    engine.removeGroup('a')
    expect(layout()).toEqual(others)
    release()

    expect(layout()).toEqual(others)
    expect(reports).toEqual([])
  })

  it('leaves the pockets of a bin where they are when the bin is removed, zoomed or not', () => {
    engine.addShape(makeRect('a', 20))
    engine.addToGroup('a', 'bin')
    const before = engine.getShapeBounds('a')!
    engine.panTo(35, -20)
    engine.applyZoom(-300, 120, 80)
    expect(Konva.stages.at(-1)!.scaleX()).not.toBe(1)
    engine.removeGroup('bin')
    expect(engine.getShape('a')!.groupId).toBeNull()
    const after = engine.getShapeBounds('a')!
    for (const side of ['minX', 'minY', 'maxX', 'maxY'] as const) {
      expect(after[side]).toBeCloseTo(before[side], 6)
    }
  })

  it('leaves a pattern where it is, copies included, when its bin is removed while zoomed', () => {
    engine.addShape(makeRect('a', 20))
    engine.addToGroup('a', 'bin')
    expect(engine.addPattern(makePattern('a'))).toBe(true)
    // The box around both copies as drawn. Their lines are as wide on screen at any zoom.
    const drawn = (): ReturnType<Konva.Node['getClientRect']> => {
      const pattern = node('pattern')
      return pattern.getClientRect({ relativeTo: pattern.getLayer()!, skipStroke: true })
    }
    const before = drawn()
    expect(before.width).toBeGreaterThan(20)
    engine.panTo(35, -20)
    engine.applyZoom(-300, 120, 80)
    engine.removeGroup('bin')
    expect(engine.getShape('a')!.groupId).toBeNull()
    const after = drawn()
    for (const side of ['x', 'y', 'width', 'height'] as const) {
      expect(after[side]).toBeCloseTo(before[side], 6)
    }
  })

  it('deletes a bin while a pocket of it is dragged over another', () => {
    engine.createGroup(makeBin('other', 168))
    engine.addShape(makeRect('a', 200))
    engine.addToGroup('a', 'other')
    engine.select(['other'])
    drag('a', -180)
    removeItems(engine, ['other'])
    release()

    expect(engine.getAllShapes()).toEqual([])
    expect(childIds('bin')).toEqual([])
    expect(reports).toEqual([])
  })

  it('calls the drag off when an undo, a redo or another project replaces the layout', () => {
    engine.createGroup(makeBin('hollow', 168, true))
    engine.addShape(makeRect('a', 400))
    engine.addShape(makeRect('b', 430))
    const before = engine.toSnapshot()
    engine.select(['a', 'b'])
    // Over a bin that would refuse them, which must not be said.
    drag('a', -200)
    engine.loadSnapshot(before)
    release()

    expect(engine.toSnapshot()).toEqual(before)
    expect(reports).toEqual([])
  })

  describe('a pattern', () => {
    beforeEach(() => {
      engine.addShape(makeRect('a', 200))
      expect(engine.addPattern(makePattern('a'))).toBe(true)
      engine.select(['pattern'])
    })

    it('leaves no trace when it is deleted', () => {
      drag('pattern', -180)
      removeItems(engine, ['pattern'])
      release()

      expect(engine.getAllShapes()).toEqual([])
      expect(engine.getPatterns()).toEqual([])
      expect(childIds('bin')).toEqual([])
      expect(reports).toEqual([])
    })

    it('leaves its source where it was when only the pattern is removed', () => {
      const source = engine.getShape('a')
      drag('pattern', -180)
      engine.removePattern('pattern')
      release()

      expect(engine.getShape('a')).toEqual(source)
      expect(node('a').visible()).toBe(true)
      expect(childIds('bin')).toEqual([])
      expect(reports).toEqual([])
    })

    it('stays where it was when it is changed', () => {
      const source = engine.getShape('a')
      drag('pattern', -180)
      const axes = makePattern('a').axes.map((axis) => ({ ...axis, count: 3 }))
      expect(engine.updatePattern('pattern', { axes })).toBe(true)
      release()

      expect(engine.getShape('a')).toEqual(source)
      expect(childIds('bin')).toEqual([])
      expect(reports).toEqual([])
    })
  })

  it('keeps a dragged bin where it was when it is made smaller and loses a divider', () => {
    engine.addShape({
      ...makeRect('d', 70),
      type: 'divider',
      length: 60,
      thickness: 1.2,
      rotation: 90
    } as unknown as LayoutShape)
    engine.updateGroup('bin', { metadata: { ...engine.getGroup('bin')!.metadata, hollow: true } })
    engine.addToGroup('d', 'bin')
    expect(childIds('bin')).toEqual(['d'])
    engine.select(['bin'])
    drag('bin', 90)
    expect(engine.updateGroup('bin', { width: 42 })).toBe(true)
    release()
    expect(childIds('bin')).toEqual([])
    expect(engine.getGroup('bin')).toMatchObject({ x: 0, y: 84, width: 42 })
  })

  it('leaves the other baseplates where they were when one of several is deleted', () => {
    const plate = (id: string, x: number): LayoutBaseplate => ({
      id,
      name: id,
      x,
      y: 84,
      widthUnits: 2,
      depthUnits: 2,
      padding: { left: 0, right: 0, front: 0, back: 0 },
      features: []
    })
    engine.addBaseplate(plate('a', 0))
    engine.addBaseplate(plate('b', 126))
    engine.setBaseplateMode(true)
    engine.select(['a', 'b'])
    drag('a', 84)
    let changes = 0
    engine.on('baseplatesChanged', () => changes++)
    engine.removeBaseplate('a')
    expect(engine.getAllBaseplates()).toEqual([plate('b', 126)])
    release()

    expect(engine.getAllBaseplates()).toEqual([plate('b', 126)])
    expect(node('b').position()).toEqual({ x: 168, y: 42 })
    expect(changes).toBe(1)
  })

  it('can be dragged again after', () => {
    engine.addShape(makeRect('a', 200))
    engine.addShape(makeRect('b', 230))
    engine.select(['a', 'b'])
    drag('a', -180)
    engine.removeShape('a')
    release()
    drag('b', -180)
    mouse('mouseup', pointer.x, pointer.y)

    expect(childIds('bin')).toEqual(['b'])
    expect(reports).toContain('shapeMoved')
  })

  it('does not fail when the engine is disposed of', () => {
    engine.addShape(makeRect('a', 200))
    engine.addShape(makeRect('b', 230))
    engine.select(['a', 'b'])
    drag('a', -180)
    expect(() => engine.dispose()).not.toThrow()
    expect(() => mouse('mouseup', pointer.x, pointer.y)).not.toThrow()
    expect(reports).toEqual([])
  })
})
