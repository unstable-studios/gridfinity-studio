/**
 * @vitest-environment jsdom
 *
 * Baseplates in the layout engine (spec 014): the operations, baseplate mode, which keeps
 * them and the bins apart, and moving and resizing them. Konva's own drag is not driven here:
 * nodes are moved as the drag would move them and their events are fired.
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { createLayoutEngine } from '../create-engine'
import type { LayoutEngine } from '../interface'
import type { LayoutBaseplate, LayoutGroup, LayoutShape } from '../types'

function plate(id: string, overrides: Partial<LayoutBaseplate> = {}): LayoutBaseplate {
  return {
    id,
    name: `Baseplate ${id}`,
    x: 0,
    y: 84,
    widthUnits: 3,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: [],
    ...overrides
  }
}

const bin: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
}

const loose: LayoutShape = {
  id: 'loose',
  type: 'rect',
  x: 200,
  y: 20,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '#cccccc',
  stroke: '#000000',
  strokeWidth: 1,
  groupId: null
}

const everything = { x: -1000, y: -1000, width: 3000, height: 3000 }

describe('baseplates in the engine', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let changes: string[][]

  /** The baseplate's node on the canvas. */
  const node = (id: string): Konva.Group =>
    Konva.stages.at(-1)!.findOne<Konva.Group>((n: Konva.Node) => n.id() === id)!
  const drag = (lead: string, dx: number, dy: number): void => {
    const start = node(lead).position()
    node(lead).fire('dragstart')
    node(lead).position({ x: start.x + dx, y: start.y + dy })
    node(lead).fire('dragmove')
    node(lead).fire('dragend')
  }
  const hits = (): string[] => engine.objectsInRect(everything).map((hit) => hit.id)

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    changes = []
    engine.on('baseplatesChanged', ({ ids }) => changes.push(ids))
  })

  afterEach(() => {
    engine.dispose()
    document.body.replaceChildren()
  })

  it('adds, changes and removes them, reporting each once and nothing for no change', () => {
    engine.addBaseplate(plate('a'))
    engine.updateBaseplate('a', { name: 'Drawer' })
    engine.updateBaseplate('a', { name: 'Drawer' })
    engine.updateBaseplate('gone', { name: 'Drawer' })
    expect(engine.getBaseplate('a')).toEqual(plate('a', { name: 'Drawer' }))
    engine.removeBaseplate('a')
    engine.removeBaseplate('a')
    expect(engine.getAllBaseplates()).toEqual([])
    expect(changes).toEqual([['a'], ['a'], ['a']])
  })

  it('hands out copies, so changing one does not change the layout', () => {
    engine.addBaseplate(plate('a'))
    engine.getAllBaseplates()[0].padding.left = 9
    engine.getBaseplate('a')!.features.push({ type: 'binScrewHoles', diameter: 3 })
    expect(engine.getBaseplate('a')).toEqual(plate('a'))
  })

  it('keeps every part of the format through a snapshot, in either mode', () => {
    const saved = {
      ...engine.toSnapshot(),
      baseplates: [
        plate('a', {
          padding: { left: 1, right: 2, front: 3, back: 4 },
          features: [{ type: 'magnetHoles', diameter: 6, depth: 2 }],
          cuts: { x: [1], y: [] }
        }),
        plate('b', { x: 200 })
      ],
      drawer: { x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 },
      gridConfig: { size: 42, enabled: true, visible: true, origin: { x: 4, y: 5 } }
    }
    const loaded = structuredClone(saved)
    for (const mode of [false, true]) {
      engine.setBaseplateMode(mode)
      engine.loadSnapshot(loaded)
      expect(engine.toSnapshot()).toEqual(saved)
    }
    expect(
      validateProject({ ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() }).errors
    ).toEqual([])
  })

  it('reports loading a layout whose only difference is a baseplate', () => {
    const without = engine.toSnapshot()
    engine.addBaseplate(plate('a'))
    const withPlate = engine.toSnapshot()
    changes = []
    engine.loadSnapshot(without)
    engine.loadSnapshot(withPlate)
    expect(changes).toEqual([['a'], ['a']])
  })

  it('leaves the drawer and the baseplates of the last layout behind', () => {
    const empty = engine.toSnapshot()
    engine.loadSnapshot({
      ...empty,
      baseplates: [plate('a')],
      drawer: { x: 0, y: 0, width: 1, depth: 1, clearance: 0 }
    })
    engine.loadSnapshot(empty)
    expect(engine.toSnapshot()).toEqual(empty)
  })

  describe('outside baseplate mode', () => {
    beforeEach(() => {
      engine.addBaseplate(plate('a'))
      engine.createGroup(bin)
      engine.addShape(loose)
    })

    it('are not hit or selected', () => {
      expect(hits().sort()).toEqual(['bin', 'loose'])
      engine.select(['a'])
      expect(engine.getSelectedIds()).toEqual([])
      engine.select(['a', 'bin'])
      expect(engine.getSelectedIds()).toEqual(['bin'])
    })

    it('take no pointer events and lie under the bins', () => {
      const layer = node('a').getLayer()!
      expect(layer.isListening()).toBe(false)
      expect(layer.zIndex()).toBeLessThan(node('bin').getLayer()!.zIndex())
      engine.setBaseplateMode(true)
      engine.setBaseplateMode(false)
      expect(layer.isListening()).toBe(false)
      expect(layer.zIndex()).toBeLessThan(node('bin').getLayer()!.zIndex())
      expect(node('bin').getLayer()!.isListening()).toBe(true)
      expect(node('bin').getLayer()!.opacity()).toBe(1)
    })
  })

  describe('in baseplate mode', () => {
    beforeEach(() => {
      engine.addBaseplate(plate('a'))
      engine.addBaseplate(plate('b', { x: 420 }))
      engine.createGroup(bin)
      engine.addShape(loose)
      engine.select(['bin'])
      engine.setBaseplateMode(true)
      changes = []
    })

    it('starts and ends with nothing selected', () => {
      expect(engine.getSelectedIds()).toEqual([])
      engine.select(['a'])
      engine.setBaseplateMode(false)
      expect(engine.getSelectedIds()).toEqual([])
    })

    it('finds and selects only baseplates', () => {
      expect(engine.objectsInRect(everything)).toEqual([
        { type: 'baseplate', id: 'a' },
        { type: 'baseplate', id: 'b' }
      ])
      const seen = vi.fn()
      engine.on('selectionChanged', seen)
      engine.select(['bin', 'loose', 'a'])
      expect(engine.getSelectedIds()).toEqual(['a'])
      expect(seen).toHaveBeenLastCalledWith({ ids: ['a'] })
      engine.addToSelection(['b', 'bin'])
      expect(engine.getSelectedIds()).toEqual(['a', 'b'])
      engine.removeFromSelection(['a'])
      expect(engine.getSelectedIds()).toEqual(['b'])
      expect(node('bin').getLayer()!.isListening()).toBe(false)
    })

    it('keeps the selection when a selected baseplate is changed', () => {
      engine.select(['a'])
      engine.updateBaseplate('a', { widthUnits: 5 })
      expect(engine.getSelectedIds()).toEqual(['a'])
    })

    it('moves one by whole cells, and leaves the bin on it', () => {
      const before = engine.getGroup('bin')
      drag('a', 50, -30)
      expect(engine.getBaseplate('a')).toEqual(plate('a', { x: 42, y: 42 }))
      expect(engine.getGroup('bin')).toEqual(before)
      expect(changes).toEqual([['a']])
      expect(engine.getSelectedIds()).toEqual(['a'])
    })

    it('stops a move at the limit on its place', () => {
      drag('a', 1e7, 0)
      // 2380 cells of 42: one more would be past 100,000.
      expect(engine.getBaseplate('a')).toEqual(plate('a', { x: 99_960 }))
    })

    it('moves a selection together as one change', () => {
      engine.select(['a', 'b'])
      drag('b', 90, 0)
      expect(engine.getBaseplate('a')!.x).toBe(84)
      expect(engine.getBaseplate('b')!.x).toBe(504)
      expect(changes).toEqual([['a', 'b']])
    })

    it('does not count a drag that ends where it began', () => {
      drag('a', 10, 10)
      expect(engine.getBaseplate('a')).toEqual(plate('a'))
      expect(changes).toEqual([])
    })

    it('keeps a baseplate that is off the grid as far off it', () => {
      engine.updateBaseplate('a', { x: 7 })
      drag('a', 45, 0)
      expect(engine.getBaseplate('a')!.x).toBe(49)
    })

    it('calls a drag off when an undo changes the layout under it', () => {
      const before = engine.toSnapshot()
      node('a').fire('dragstart')
      engine.loadSnapshot(before)
      changes = []
      node('a').position({ x: 500, y: 500 })
      node('a').fire('dragmove')
      node('a').fire('dragend')
      expect(node('a').position()).toEqual({ x: 63, y: 42 })
      expect(engine.toSnapshot()).toEqual(before)
      expect(changes).toEqual([])
    })

    /** Let go of a handle with the node scaled about its middle, which has moved. */
    const resize = (id: string, scaleX: number, dx: number): void => {
      node(id).fire('transformstart')
      node(id).setAttrs({ scaleX, x: node(id).x() + dx })
      node(id).fire('transform')
      node(id).fire('transformend')
    }

    it('resizes to whole cells from the edge dragged, keeping padding and features', () => {
      const padded = { padding: { left: 5, right: 6, front: 7, back: 8 }, cuts: { x: [2], y: [] } }
      engine.updateBaseplate('a', padded)
      changes = []
      // The right edge dragged in by about one cell of three.
      resize('a', 0.65, (-126 * 0.35) / 2)
      expect(engine.getBaseplate('a')).toEqual(
        plate('a', { padding: padded.padding, widthUnits: 2 })
      )
      expect(changes).toEqual([['a']])
      expect(node('a').scaleX()).toBe(1)
    })

    it('does not count a click on a handle as a change', () => {
      resize('a', 1, 0)
      expect(changes).toEqual([])
    })

    describe('while a handle is held', () => {
      /** Press the right handle of a baseplate and drag it `dx` pixels, without letting go. */
      const holdRightHandle = (id: string, dx: number): ((dx: number) => void) => {
        engine.select([id])
        const transformer = node(id).getLayer()!.findOne<Konva.Transformer>('Transformer')!
        const { x, y } = transformer.findOne('.middle-right')!.getAbsolutePosition()
        const mouse = (type: string, by: number): MouseEvent =>
          new MouseEvent(type, { clientX: x + by, clientY: y })
        transformer.getStage()!.setPointersPositions(mouse('mousedown', 0))
        transformer.findOne('.middle-right')!.fire('mousedown', { evt: mouse('mousedown', 0) })
        window.dispatchEvent(mouse('mousemove', dx))
        expect(transformer.isTransforming()).toBe(true)
        return (by) => {
          window.dispatchEvent(mouse('mousemove', by))
          window.dispatchEvent(mouse('mouseup', by))
        }
      }

      it('resizes when it is let go of', () => {
        holdRightHandle('a', 30)(42)
        expect(engine.getBaseplate('a')).toEqual(plate('a', { widthUnits: 4 }))
        expect(changes).toEqual([['a']])
      })

      it('is let go of when the baseplate is deleted, and leaves nothing behind', () => {
        const layer = node('a').getLayer()!
        const drawn = layer.getChildren().length
        const release = holdRightHandle('a', 30)
        engine.removeBaseplate('a')
        release(42)
        expect(layer.getChildren()).toHaveLength(drawn - 1)
      })

      it('does not go on with a baseplate selected meanwhile', () => {
        const release = holdRightHandle('a', 30)
        engine.addBaseplate(plate('c', { x: 420 }))
        engine.select(['c'])
        changes = []
        release(42)
        expect(engine.getBaseplate('c')).toEqual(plate('c', { x: 420 }))
        expect(engine.getBaseplate('a')).toEqual(plate('a'))
        expect(changes).toEqual([])
      })

      it('draws the baseplate as it was when the mode is left', () => {
        const at = node('a').position()
        const release = holdRightHandle('a', 30)
        engine.setBaseplateMode(false)
        release(42)
        expect(node('a').getAttrs()).toMatchObject({ ...at, scaleX: 1, opacity: 1 })
        expect(engine.getBaseplate('a')).toEqual(plate('a'))
      })
    })

    it('counts a drag as over when it is let go of outside the canvas', () => {
      node('a').fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true)
      expect(engine.isInteracting()).toBe(true)
      window.dispatchEvent(new MouseEvent('mouseup'))
      expect(engine.isInteracting()).toBe(false)
    })

    it('measures its handles around the cells, not the padding', () => {
      engine.updateBaseplate('a', { padding: { left: 50, right: 0, front: 0, back: 0 } })
      expect(node('a').getClientRect({ skipTransform: true })).toEqual({
        x: -63,
        y: -42,
        width: 126,
        height: 84
      })
    })
  })
})
