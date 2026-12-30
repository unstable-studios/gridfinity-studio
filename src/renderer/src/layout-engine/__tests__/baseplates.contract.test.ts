/**
 * @vitest-environment jsdom
 *
 * Baseplates in the layout engine (spec 014): the operations, baseplate mode, which keeps
 * them and the bins apart, and moving and resizing them. A whole drag is done by moving the node
 * and firing its events, and one that is interrupted with the mouse, which drives Konva's own.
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
import { DRAWER_ID } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { createLayoutEngine } from '../create-engine'
import type { LayoutEngine } from '../interface'
import type { KonvaEngine } from '../konva-engine'
import type {
  LayoutBaseplate,
  LayoutGroup,
  LayoutPattern,
  LayoutShape,
  LayoutSnapshot
} from '../types'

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
  /**
   * Take hold of a baseplate with the mouse and drag it this far, in millimeters. Returns what
   * moves the mouse on a little and lets go.
   */
  const hold = (lead: string, dx: number, dy = 0): (() => void) => {
    const stage = node(lead).getStage()!
    const from = node(lead).getAbsolutePosition()
    const mouse = (type: string, x: number, y: number): boolean =>
      window.dispatchEvent(
        new MouseEvent(type, {
          clientX: from.x + x * stage.scaleX(),
          clientY: from.y + y * stage.scaleX()
        })
      )
    stage.setPointersPositions({ clientX: from.x, clientY: from.y })
    node(lead).startDrag()
    mouse('mousemove', dx / 2, dy / 2)
    mouse('mousemove', dx, dy)
    return () => {
      mouse('mousemove', dx + 50, dy)
      mouse('mouseup', dx + 50, dy)
    }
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

  it('records a scrub once, when it ends where the last step left it', () => {
    const adjusting: string[][] = []
    engine.on('baseplatesAdjusting', ({ ids }) => adjusting.push(ids))
    engine.addBaseplate(plate('a'))
    changes = []
    engine.updateBaseplate('a', { x: 1 }, { transient: true })
    engine.updateBaseplate('a', { x: 2 }, { transient: true })
    engine.updateBaseplate('a', { x: 2 }, { transient: true })
    expect([adjusting, changes]).toEqual([[['a'], ['a']], []])
    engine.updateBaseplate('a', {})
    engine.updateBaseplate('a', {})
    expect(changes).toEqual([['a']])
    expect(engine.getBaseplate('a')).toEqual(plate('a', { x: 2 }))
  })

  it('records nothing for a scrub that ends where it began', () => {
    const adjusting: string[][] = []
    engine.on('baseplatesAdjusting', ({ ids }) => adjusting.push(ids))
    engine.addBaseplate(plate('a'))
    const { x } = engine.getBaseplate('a')!
    changes = []
    engine.updateBaseplate('a', { x: x + 1 }, { transient: true })
    engine.updateBaseplate('a', { x }, { transient: true })
    engine.updateBaseplate('a', {})
    expect([adjusting, changes]).toEqual([[['a'], ['a']], []])
    // Put back by the change that ends it: shown, and still nothing to record.
    engine.updateBaseplate('a', { x: x + 1 }, { transient: true })
    engine.updateBaseplate('a', { x })
    expect([adjusting.length, changes]).toEqual([4, []])
    engine.updateBaseplate('a', { x: x + 1 })
    expect(changes).toEqual([['a']])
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

  describe('the drawer and the grid it moves', () => {
    const drawer: DrawerData = { x: 10, y: 20, width: 300, depth: 200, clearance: 0.5 }
    let reported: string[]

    beforeEach(() => {
      reported = []
      for (const event of ['drawerChanged', 'drawerAdjusting', 'gridMoved'] as const) {
        engine.on(event, () => reported.push(event))
      }
    })

    it('sets, changes and removes the drawer, reporting each once', () => {
      expect(engine.getDrawer()).toBeNull()
      engine.setDrawer(drawer)
      engine.setDrawer({ ...drawer })
      expect(engine.toSnapshot().drawer).toEqual(drawer)
      engine.setDrawer(null)
      expect(engine.toSnapshot()).not.toHaveProperty('drawer')
      expect(reported).toEqual(['drawerChanged', 'drawerChanged'])
    })

    it('records a scrub once, when it ends where the last step left it', () => {
      engine.setDrawer(drawer)
      engine.setDrawer({ ...drawer, width: 301 }, { transient: true })
      engine.setDrawer({ ...drawer, width: 302 }, { transient: true })
      engine.setDrawer(engine.getDrawer())
      engine.setDrawer(engine.getDrawer())
      expect(reported).toEqual([
        'drawerChanged',
        'drawerAdjusting',
        'drawerAdjusting',
        'drawerChanged'
      ])
      expect(engine.getDrawer()).toMatchObject({ width: 302 })
    })

    it('records nothing for a scrub that ends where it began', () => {
      engine.setDrawer(drawer)
      reported = []
      engine.setDrawer({ ...drawer, width: 301 }, { transient: true })
      engine.setDrawer(drawer, { transient: true })
      engine.setDrawer(engine.getDrawer())
      expect(reported).toEqual(['drawerAdjusting', 'drawerAdjusting'])
      engine.setDrawer({ ...drawer, width: 301 }, { transient: true })
      engine.setDrawer(drawer)
      expect(reported).toEqual(Array(4).fill('drawerAdjusting'))
      engine.setDrawer({ ...drawer, width: 301 })
      expect(reported.at(-1)).toBe('drawerChanged')
    })

    describe('its outline', () => {
      const outline = (): Konva.Rect => Konva.stages.at(-1)!.findOne<Konva.Rect>('.drawer')!
      /** How the outline is drawn, and whether it is. */
      const look = (): unknown[] => [
        outline().isVisible(),
        outline().getAbsoluteOpacity(),
        outline().stroke(),
        outline().strokeWidth(),
        outline().dash()
      ]
      /** Neither the outline nor the layer it is on takes a pointer event for it. */
      const takesClicks = (): boolean => outline().listening() || outline().isListening()

      it('is there all the time, out of the way of clicks', () => {
        engine.createGroup(bin)
        engine.setDrawer(drawer)
        expect(engine.getBaseplateMode()).toBe(false)
        expect(outline().isVisible(), 'while bins are worked on').toBe(true)
        expect(takesClicks()).toBe(false)
        expect(outline().getAttrs()).toMatchObject({ x: 10, y: -180, width: 300, height: 200 })
        expect(hits(), 'a drag over everything takes the bin alone').toEqual(['bin'])

        engine.setBaseplateMode(true)
        expect(outline().isVisible(), 'while baseplates are worked on').toBe(true)
        expect(takesClicks(), 'its layer takes clicks now, for the baseplates').toBe(false)
        expect(outline().getLayer()!.isListening()).toBe(true)
        expect(hits()).toEqual([])

        engine.setBaseplateMode(false)
        expect(outline().isVisible(), 'back at the bins').toBe(true)
        expect(takesClicks()).toBe(false)

        // Drawn anew when the drawer changes, in either mode.
        engine.setDrawer({ ...drawer, depth: 100 })
        expect(outline().getAttrs()).toMatchObject({ y: -80, height: 100 })
        expect(outline().isVisible()).toBe(true)
        expect(takesClicks()).toBe(false)
        engine.setBaseplateMode(true)
        engine.setDrawer({ ...drawer, depth: 150 })
        expect(outline().getAttrs()).toMatchObject({ y: -130, height: 150 })
        expect(outline().isVisible()).toBe(true)
        expect(takesClicks()).toBe(false)
      })

      it('looks the same whichever side is worked on, and lies under the bins and baseplates', () => {
        engine.createGroup(bin)
        engine.addBaseplate(plate('a'))
        engine.setDrawer(drawer)
        const amongBins = look()
        expect(amongBins.slice(0, 2), 'shown, and not dimmed').toEqual([true, 1])
        const layer = outline().getLayer()!
        expect(layer).toBe(node('a').getLayer())
        expect(layer.zIndex()).toBeLessThan(node('bin').getLayer()!.zIndex())
        expect(outline().zIndex()).toBeLessThan(node('a').zIndex())

        engine.setBaseplateMode(true)
        expect(look()).toEqual(amongBins)
        expect(outline().zIndex()).toBeLessThan(node('a').zIndex())

        // Selected, it is drawn in another color, and that ends with the work.
        engine.select([DRAWER_ID])
        expect(look()).not.toEqual(amongBins)
        expect(takesClicks()).toBe(false)
        engine.select(['bin'])
        expect(engine.getBaseplateMode()).toBe(false)
        expect(look()).toEqual(amongBins)
        expect(layer.zIndex()).toBeLessThan(node('bin').getLayer()!.zIndex())
      })

      it('goes with the drawer in either mode, and comes with one that is loaded', () => {
        engine.setDrawer(drawer)
        engine.setDrawer(null)
        expect(outline()).toBeUndefined()
        engine.setBaseplateMode(true)
        expect(outline()).toBeUndefined()

        engine.setDrawer(drawer)
        expect(outline().isVisible()).toBe(true)
        engine.setDrawer(null)
        expect(outline()).toBeUndefined()
        engine.setBaseplateMode(false)
        expect(outline()).toBeUndefined()

        // As a project is opened: with the bins worked on.
        const empty = engine.toSnapshot()
        engine.loadSnapshot({ ...empty, drawer })
        expect(engine.getBaseplateMode()).toBe(false)
        expect(outline().isVisible()).toBe(true)
        expect(takesClicks()).toBe(false)
        engine.loadSnapshot(empty)
        expect(outline()).toBeUndefined()
      })
    })

    it('moves the grid, and nothing on it', () => {
      engine.addBaseplate(plate('a'))
      const before = engine.toSnapshot()
      engine.setGridOrigin({ x: 3, y: -16 })
      engine.setGridOrigin({ x: 3, y: -16 })
      const after = engine.toSnapshot()
      expect(after).toEqual({
        ...before,
        gridConfig: { ...before.gridConfig, origin: { x: 3, y: -16 } }
      })
      expect(reported).toEqual(['gridMoved'])
    })

    it('reports loading a layout whose only difference is the drawer or the grid', () => {
      const empty = engine.toSnapshot()
      engine.loadSnapshot({ ...empty, drawer })
      engine.loadSnapshot({
        ...empty,
        drawer,
        gridConfig: { ...empty.gridConfig, origin: { x: 3, y: 0 } }
      })
      expect(reported).toEqual(['drawerChanged', 'gridMoved'])
    })

    it('snaps a dropped bin to the grid where it is', () => {
      engine.setGridOrigin({ x: 3, y: -16 })
      engine.createGroup(bin)
      drag('bin', 1, 1)
      // From 0, 84 to the nearest corner of the grid.
      expect(engine.getGroup('bin')).toMatchObject({ x: 3, y: 68 })
    })
  })

  describe('outside baseplate mode', () => {
    beforeEach(() => {
      engine.addBaseplate(plate('a'))
      engine.createGroup(bin)
      engine.addShape(loose)
    })

    it('are not hit, nor selected with a bin', () => {
      expect(hits().sort()).toEqual(['bin', 'loose'])
      engine.select(['a', 'bin'])
      expect(engine.getSelectedIds()).toEqual(['bin'])
      expect(engine.getBaseplateMode()).toBe(false)
    })

    it('are selected alone, which starts baseplate mode', () => {
      engine.select(['a'])
      expect(engine.getSelectedIds()).toEqual(['a'])
      expect(engine.getBaseplateMode()).toBe(true)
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

  describe('what is selected decides what is worked on', () => {
    const drawer: DrawerData = { x: 10, y: 20, width: 300, depth: 200, clearance: 0.5 }
    const pattern: LayoutPattern = {
      id: 'row',
      sourceId: 'loose',
      groupId: null,
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 2,
          spacing: { mode: 'pitch', value: 20, measure: 'center' }
        }
      ]
    }
    let told: unknown[]

    beforeEach(() => {
      engine.addBaseplate(plate('a'))
      engine.addBaseplate(plate('b', { x: 420 }))
      engine.createGroup(bin)
      engine.addShape(loose)
      expect(engine.addPattern(pattern)).toBe(true)
      engine.setDrawer(drawer)
      changes = []
      told = []
      engine.on('selectionChanged', ({ ids }) => told.push(['selection', ids]))
      engine.on('baseplateModeChanged', ({ on }) =>
        told.push({ on, answer: engine.getBaseplateMode(), selected: engine.getSelectedIds() })
      )
    })

    it.each([
      ['a baseplate', ['a']],
      ['baseplates', ['a', 'b']],
      ['the drawer', [DRAWER_ID]]
    ])('starts work on baseplates for %s: the switch first, then the selection', (_what, ids) => {
      engine.select(['bin'])
      told.length = 0
      engine.select(ids)
      // One of each, and the switch did not clear what was then selected.
      expect(told).toEqual([{ on: true, answer: true, selected: [] }, ['selection', ids]])
      expect(engine.getSelectedIds()).toEqual(ids)
      expect(node('a').getLayer()!.isListening()).toBe(true)
      expect(node('bin').getLayer()!.isListening()).toBe(false)
    })

    it.each([
      ['a bin', ['bin']],
      ['a pocket', ['loose']],
      ['a pattern', ['row']],
      ['a bin and a pocket', ['bin', 'loose']]
    ])('ends it for %s: the switch first, then the selection', (_what, ids) => {
      engine.setBaseplateMode(true)
      engine.select(['a', 'b'])
      told.length = 0
      engine.select(ids)
      expect(told).toEqual([{ on: false, answer: false, selected: [] }, ['selection', ids]])
      expect(engine.getSelectedIds()).toEqual(ids)
      expect(node('a').getLayer()!.isListening()).toBe(false)
      expect(node('bin').getLayer()!.isListening()).toBe(true)
    })

    it.each([
      ['nothing', []],
      ['an id of nothing', ['gone']],
      ['a baseplate with a bin', ['a', 'bin']],
      ['the drawer with a pocket', [DRAWER_ID, 'loose']],
      ['a baseplate with an id of nothing', ['a', 'gone']],
      ['a bin with an id of nothing', ['bin', 'gone']]
    ])('neither starts nor ends it for %s', (_what, ids) => {
      for (const on of [false, true]) {
        engine.setBaseplateMode(on)
        told.length = 0
        engine.select(ids)
        expect(engine.getBaseplateMode(), `working on baseplates: ${on}`).toBe(on)
        const kinds = told.map((one) => (Array.isArray(one) ? one[0] : one))
        expect(kinds, 'only the selection is told of').toEqual(['selection'])
      }
    })

    it('goes on when the selection is emptied, and when a snapshot is loaded as undo does', () => {
      engine.select(['a', 'b'])
      const snapshot = engine.toSnapshot()
      told.length = 0
      engine.removeFromSelection(['a'])
      engine.removeFromSelection(['b'])
      expect(engine.getSelectedIds()).toEqual([])
      engine.select(['a'])
      engine.clearSelection()
      engine.select([])
      engine.loadSnapshot(snapshot)
      engine.removeBaseplate('a')
      engine.removeBaseplate('b')
      expect(engine.getBaseplateMode()).toBe(true)
      expect(told.filter((one) => !Array.isArray(one))).toEqual([])
    })

    it('stays off when bins are deselected', () => {
      engine.select(['bin'])
      engine.clearSelection()
      engine.select([])
      expect(engine.getBaseplateMode()).toBe(false)
    })

    it('takes what is added to the selection from the other side as the whole selection', () => {
      engine.select(['bin'])
      engine.addToSelection(['a'])
      expect(engine.getBaseplateMode()).toBe(true)
      expect(engine.getSelectedIds()).toEqual(['a'])
      engine.addToSelection(['b'])
      expect(engine.getSelectedIds()).toEqual(['a', 'b'])
      engine.addToSelection(['bin', 'loose'])
      expect(engine.getBaseplateMode()).toBe(false)
      expect(engine.getSelectedIds()).toEqual(['bin', 'loose'])
    })

    it('calls a drag off before it switches, and puts the baseplate back', () => {
      engine.select(['a'])
      const at = node('a').position()
      const letGo = hold('a', 210)
      expect(node('a').position()).not.toEqual(at)
      engine.select(['bin'])
      expect(node('a').position()).toEqual(at)
      letGo()
      expect(engine.getBaseplate('a')).toEqual(plate('a'))
      expect(engine.getSelectedIds()).toEqual(['bin'])
      expect(changes).toEqual([])
    })

    it('still clears the selection when it is switched by itself', () => {
      engine.select(['bin'])
      engine.setBaseplateMode(true)
      expect(engine.getSelectedIds()).toEqual([])
      engine.select(['a'])
      engine.setBaseplateMode(false)
      expect(engine.getSelectedIds()).toEqual([])
    })

    describe('the drawer', () => {
      it('tells of no change to the selection when it changes or goes while not selected', () => {
        const seen = vi.fn()
        engine.select(['a'])
        engine.on('selectionChanged', seen)
        engine.setDrawer({ ...drawer, width: drawer.width + 10 })
        engine.setDrawer(null)
        expect(seen).not.toHaveBeenCalled()
        expect(engine.getSelectedIds()).toEqual(['a'])
      })

      it('tells of no change to the selection when it changes while it is selected', () => {
        const seen = vi.fn()
        engine.select([DRAWER_ID])
        engine.on('selectionChanged', seen)
        engine.setDrawer({ ...drawer, width: drawer.width + 10 })
        expect(seen).not.toHaveBeenCalled()
        expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
      })

      const SELECTED = '#14b8a6'
      const outline = (): Konva.Rect => Konva.stages.at(-1)!.findOne<Konva.Rect>('.drawer')!
      /** The baseplates that have handles around them. */
      const handled = (): string[] =>
        node('a')
          .getLayer()!
          .find<Konva.Transformer>('Transformer')
          .flatMap((transformer) => transformer.nodes().map((one) => one.id()))

      it('is selected alone, in the baseplates’ color, with no handles and no clicks', () => {
        const plain = outline().stroke()
        expect(plain).not.toBe(SELECTED)
        engine.select([DRAWER_ID])
        expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
        expect(outline().stroke()).toBe(SELECTED)
        expect(outline().listening()).toBe(false)
        expect(handled()).toEqual([])
        expect(hits(), 'the drawer is not among what a drag over everything takes').toEqual([
          'a',
          'b'
        ])
        engine.select(['a'])
        expect(outline().stroke()).toBe(plain)
        expect(handled()).toEqual(['a'])
      })

      it('is never selected with baseplates: named together, they are what is selected', () => {
        engine.select([DRAWER_ID, 'a'])
        expect(engine.getSelectedIds()).toEqual(['a'])
        expect(outline().stroke()).not.toBe(SELECTED)
        engine.select([DRAWER_ID])
        engine.addToSelection(['b'])
        expect(engine.getSelectedIds()).toEqual(['b'])
        expect(outline().stroke()).not.toBe(SELECTED)
        engine.addToSelection([DRAWER_ID])
        expect(engine.getSelectedIds()).toEqual(['b'])
        engine.removeFromSelection(['b'])
        expect(engine.getSelectedIds()).toEqual([])
      })

      it('is deselected like anything else', () => {
        engine.select([DRAWER_ID])
        engine.removeFromSelection([DRAWER_ID])
        expect(engine.getSelectedIds()).toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)
        engine.select([DRAWER_ID])
        engine.clearSelection()
        expect(engine.getSelectedIds()).toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)
        expect(engine.getBaseplateMode()).toBe(true)
      })

      it('can’t be selected, and starts nothing, when there is no drawer', () => {
        engine.setDrawer(null)
        told.length = 0
        engine.select([DRAWER_ID])
        expect(engine.getSelectedIds()).toEqual([])
        expect(engine.getBaseplateMode()).toBe(false)
      })

      it('stays selected while it and the baseplates change', () => {
        engine.select([DRAWER_ID])
        engine.setDrawer({ ...drawer, width: 301 }, { transient: true })
        expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
        expect(outline().stroke(), 'the outline drawn anew').toBe(SELECTED)
        engine.setDrawer({ ...drawer, width: 302 })
        engine.updateBaseplate('a', { widthUnits: 5 })
        engine.addBaseplate(plate('c', { x: 840 }))
        engine.removeBaseplate('b')
        expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
        expect(outline().stroke()).toBe(SELECTED)
        expect(handled()).toEqual([])
      })

      it('is not selected once it is removed, which is told of once, before the removal', () => {
        engine.select([DRAWER_ID])
        const told: unknown[] = []
        engine.on('selectionChanged', ({ ids }) => told.push(['selection', ids]))
        engine.on('drawerChanged', () => told.push(['drawer', engine.getSelectedIds()]))
        engine.setDrawer(null)
        expect(told).toEqual([
          ['selection', []],
          ['drawer', []]
        ])
        expect(engine.getSelectedIds()).toEqual([])
        expect(engine.getBaseplateMode(), 'and the work goes on').toBe(true)
        engine.setDrawer(drawer)
        expect(engine.getSelectedIds(), 'nor when one is added again').toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)
      })

      it('is not selected after a snapshot is loaded, as undo does, and the work goes on', () => {
        engine.select([DRAWER_ID])
        // The same drawer, so its outline is not drawn anew.
        engine.loadSnapshot(engine.toSnapshot())
        expect(engine.getSelectedIds()).toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)
        expect(engine.getBaseplateMode()).toBe(true)
      })

      it('is not selected once the work ends, however it ends', () => {
        engine.select([DRAWER_ID])
        engine.setBaseplateMode(false)
        expect(engine.getSelectedIds()).toEqual([])
        engine.setBaseplateMode(true)
        expect(engine.getSelectedIds()).toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)

        engine.select([DRAWER_ID])
        engine.select(['bin'])
        expect(engine.getSelectedIds()).toEqual(['bin'])
        engine.setBaseplateMode(true)
        expect(engine.getSelectedIds()).toEqual([])
        expect(outline().stroke()).not.toBe(SELECTED)
      })

      it('is not in the file, selected or not', () => {
        const unselected = engine.toSnapshot()
        engine.select([DRAWER_ID])
        expect(engine.toSnapshot()).toEqual(unselected)
        expect(JSON.stringify(engine.toSnapshot())).not.toContain(DRAWER_ID)
      })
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

    it('says whether it is on', () => {
      expect(engine.getBaseplateMode()).toBe(true)
      engine.setBaseplateMode(false)
      expect(engine.getBaseplateMode()).toBe(false)
      engine.setBaseplateMode(false)
      expect(engine.getBaseplateMode()).toBe(false)
      engine.setBaseplateMode(true)
      expect(engine.getBaseplateMode()).toBe(true)
    })

    it('tells of each change once, with the selection cleared and the new answer given', () => {
      const told: unknown[] = []
      engine.on('selectionChanged', ({ ids }) => told.push(['selection', ids]))
      engine.on('baseplateModeChanged', ({ on }) =>
        told.push({ on, answer: engine.getBaseplateMode(), selected: engine.getSelectedIds() })
      )
      engine.select(['a'])
      told.length = 0

      engine.setBaseplateMode(true)
      expect(told, 'asking for what it is already is no change').toEqual([])
      expect(engine.getSelectedIds(), 'and keeps the selection').toEqual(['a'])

      engine.setBaseplateMode(false)
      expect(told).toEqual([['selection', []], { on: false, answer: false, selected: [] }])
      engine.setBaseplateMode(false)
      expect(told).toHaveLength(2)

      engine.select(['bin'])
      told.length = 0
      engine.setBaseplateMode(true)
      expect(told).toEqual([['selection', []], { on: true, answer: true, selected: [] }])
    })

    it('neither changes nor tells of it once the engine is disposed', () => {
      const told = vi.fn()
      engine.on('baseplateModeChanged', told)
      engine.dispose()
      engine.setBaseplateMode(false)
      expect(told).not.toHaveBeenCalled()
      expect(engine.getBaseplateMode()).toBe(true)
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

    it('moves one to the grid, and leaves the bin on it when contents stay', () => {
      engine.setMoveContents(false)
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

    describe('off the grid', () => {
      const place = (id: string): number[] => {
        const { x, y } = engine.getBaseplate(id)!
        return [x, y]
      }

      it('snaps the corner of its cells to the grid where that is, whatever its padding', () => {
        engine.setGridOrigin({ x: 3, y: -16 })
        engine.updateBaseplate('a', { padding: { left: 5, right: 0, front: 11, back: 0 } })
        drag('a', 45, 0)
        // Grid lines are at 3 + 42n across and 26 + 42n down.
        expect(place('a')).toEqual([45, 68])
      })

      it('goes to the nearest corner of the grid, however little it is dragged', () => {
        engine.updateBaseplate('a', { x: 7, y: 80 })
        drag('a', 1, 1)
        expect(place('a')).toEqual([0, 84])
      })

      it('shows it on the grid while it is dragged', () => {
        engine.updateBaseplate('a', { x: 7 })
        node('a').fire('dragstart')
        node('a').position({ x: node('a').x() + 30, y: node('a').y() })
        node('a').fire('dragmove')
        // Its middle, 63 from its corner.
        expect(node('a').x()).toBe(42 + 63)
      })

      it('stays where it is until it is dragged', () => {
        engine.updateBaseplate('a', { x: 7 })
        engine.setGridOrigin({ x: 3, y: -16 })
        const saved = engine.toSnapshot()
        engine.loadSnapshot(saved)
        drag('b', 42, 0)
        expect(place('a')).toEqual([7, 84])
      })

      it('goes by the one under the pointer, and the others keep their distance from it', () => {
        engine.updateBaseplate('a', { x: 7 })
        engine.updateBaseplate('b', { x: 430 })
        engine.select(['a', 'b'])
        drag('b', 45, 0)
        expect([place('a')[0], place('b')[0]]).toEqual([39, 462])
        drag('a', 1, 0)
        expect([place('a')[0], place('b')[0]]).toEqual([42, 465])
      })

      it('brings the bins on it along, so they stay in its cells', () => {
        engine.updateBaseplate('a', { x: 7 })
        engine.loadSnapshot({
          ...engine.toSnapshot(),
          groups: engine.toSnapshot().groups.map((group) => ({ ...group, x: group.x + 7 }))
        })
        drag('a', 45, 0)
        expect(place('a')).toEqual([42, 84])
        expect(engine.getGroup('bin')).toMatchObject({ x: 42, y: 84 })
      })
    })

    it('calls a drag off when an undo changes the layout under it', () => {
      const before = engine.toSnapshot()
      const letGo = hold('a', 210)
      engine.loadSnapshot(before)
      changes = []
      letGo()
      expect(node('a').position()).toEqual({ x: 63, y: 42 })
      expect(engine.toSnapshot()).toEqual(before)
      expect(changes).toEqual([])
    })

    describe('with the bins on it', () => {
      /** A pocket in the bin, 5 from its center, and a pattern of it. */
      const pocket: LayoutShape = { ...loose, id: 'pocket', x: 47, y: 42 }
      const pattern: LayoutPattern = {
        id: 'row',
        sourceId: 'pocket',
        groupId: 'bin',
        axes: [
          {
            direction: { x: 1, y: 0 },
            count: 2,
            spacing: { mode: 'pitch', value: 12, measure: 'center' }
          }
        ]
      }
      const place = (id: string): number[] => {
        const { x, y } = engine.getGroup(id)!
        return [x, y]
      }
      let groupsMoved: string[]
      let refused: string[][]

      beforeEach(() => {
        engine.createGroup({ ...bin, id: 'other', x: 420 })
        engine.addShape(pocket)
        engine.addToGroup('pocket', 'bin')
        expect(engine.addPattern(pattern)).toBe(true)
        changes = []
        groupsMoved = []
        refused = []
        engine.on('groupMoved', ({ id }) => groupsMoved.push(id))
        engine.on('baseplateMoveRefused', ({ groupIds }) => refused.push(groupIds))
      })

      it('moves them as one change, with all that is in them, and nothing else', () => {
        engine.select(['a'])
        const before = engine.toSnapshot()
        const revision = engine.getRevision()
        drag('a', 50, -30)
        expect(engine.getRevision()).toBe(revision + 1)
        expect(changes).toEqual([['a']])
        expect(groupsMoved).toEqual(['bin'])
        expect(engine.toSnapshot()).toEqual({
          ...before,
          baseplates: [{ ...before.baseplates[0], x: 42, y: 42 }, ...before.baseplates.slice(1)],
          groups: before.groups.map((g) => (g.id === 'bin' ? { ...g, x: 42, y: 42 } : g))
        })
        expect(engine.getSelectedIds()).toEqual(['a'])
      })

      it('shows them on their way, and keeps the layout as it was until the drop', () => {
        const before = engine.toSnapshot()
        const at = node('bin').position()
        node('a').fire('dragstart')
        node('a').position({ x: node('a').x() + 90, y: node('a').y() })
        node('a').fire('dragmove')
        expect(node('bin').position()).toEqual({ x: at.x + 84, y: at.y })
        // A save now holds the baseplate and its bin in one place, not each in another.
        expect(engine.toSnapshot()).toEqual(before)
        node('a').fire('dragend')
        expect(place('bin')).toEqual([84, 84])
      })

      it('decides what is on it when the drag starts, not on the way or at the end', () => {
        // Over the other bin and past it, where that one is not picked up.
        engine.removeBaseplate('b')
        node('a').fire('dragstart')
        for (const dx of [420, 840]) {
          node('a').position({ x: 63 + dx, y: 42 })
          node('a').fire('dragmove')
        }
        node('a').fire('dragend')
        expect([place('bin')[0], place('other')[0]]).toEqual([840, 420])
      })

      it('moves the bins of several baseplates together, into places others leave', () => {
        engine.select(['a', 'b'])
        drag('a', 420, 0)
        expect([place('bin')[0], place('other')[0]]).toEqual([420, 840])
        expect(refused).toEqual([])
      })

      it('puts everything back when a bin would land on another, and says which', () => {
        const before = engine.toSnapshot()
        const at = [node('a').position(), node('bin').position()]
        drag('a', 420 - 42, 0)
        expect(engine.toSnapshot()).toEqual(before)
        expect([node('a').position(), node('bin').position()]).toEqual(at)
        expect(refused).toEqual([['bin']])
        expect(changes).toEqual([])
        expect(groupsMoved).toEqual([])
      })

      describe('marking the bins in a refused move', () => {
        const RED = '#ef4444'
        /** What is marked red, with how strongly it shows through its layer. */
        const marks = (): unknown[] =>
          Konva.stages
            .at(-1)!
            .find<Konva.Rect>((n: Konva.Node) => n instanceof Konva.Rect && n.stroke() === RED)
            .map((n) => ({
              ...n.getClientRect({ skipStroke: true, relativeTo: n.getStage()! }),
              opacity: n.getAbsoluteOpacity()
            }))
        const refuse = (): void => drag('a', 420 - 42, 0)

        beforeEach(() => vi.useFakeTimers())
        afterEach(() => vi.useRealTimers())

        it('shows them at full strength over the dimmed bins, then takes the mark away', () => {
          engine.setBaseplateMode(true)
          expect(node('bin').getAbsoluteOpacity()).toBeLessThan(0.5)
          refuse()
          expect(marks()).toEqual([{ x: 0, y: 0, width: 84, height: 84, opacity: 1 }])
          // A second one replaces the first.
          vi.advanceTimersByTime(300)
          refuse()
          expect(marks()).toHaveLength(1)
          vi.runAllTimers()
          expect(marks()).toEqual([])
        })

        it('leaves no mark when the mode is left or another drag starts', () => {
          engine.setBaseplateMode(true)
          refuse()
          node('a').fire('dragstart')
          expect(marks()).toEqual([])
          node('a').fire('dragend')
          refuse()
          engine.setBaseplateMode(false)
          expect(marks()).toEqual([])
        })

        it('does nothing more once the canvas is gone', () => {
          refuse()
          engine.dispose()
          expect(vi.getTimerCount()).toBe(0)
        })
      })

      it('moves bins that lay on each other already', () => {
        const file = engine.toSnapshot()
        engine.loadSnapshot({ ...file, groups: [...file.groups, { ...bin, id: 'twin' }] })
        drag('a', 42, 0)
        expect([place('bin')[0], place('twin')[0]]).toEqual([42, 42])
      })

      it('stops where the baseplate has to, and does not tear them apart', () => {
        drag('a', 1e7, 0)
        expect(place('bin')[0]).toBe(engine.getBaseplate('a')!.x)
      })

      it('does not count a drag that ends where it began', () => {
        const before = engine.toSnapshot()
        drag('a', 10, 10)
        expect(engine.toSnapshot()).toEqual(before)
        expect([...changes, ...groupsMoved]).toEqual([])
      })

      it('leaves them where they are when it is resized or deleted', () => {
        const before = engine.toSnapshot().groups
        resize('a', 0.65, (-126 * 0.35) / 2)
        expect(engine.getBaseplate('a')!.widthUnits).toBe(2)
        expect(engine.toSnapshot().groups).toEqual(before)
        engine.removeBaseplate('a')
        expect(engine.toSnapshot().groups).toEqual(before)
      })

      describe('while they are dragged', () => {
        let start: LayoutSnapshot
        let binAt: Konva.Vector2d
        let letGo: () => void

        beforeEach(() => {
          start = engine.toSnapshot()
          binAt = node('bin').position()
          engine.select(['a'])
          letGo = hold('a', 210)
          expect(node('bin').position()).toEqual({ x: binAt.x + 210, y: binAt.y })
        })

        it('puts everything back when the drag is called off, and stays selected', () => {
          engine.callOffDrag()
          expect(node('bin').position()).toEqual(binAt)
          expect(node('a').position()).toEqual({ x: 63, y: 42 })
          expect(engine.getSelectedIds()).toEqual(['a'])
          letGo()
          expect(engine.toSnapshot()).toEqual(start)
          expect(changes).toEqual([])
          // The next drag is one like any other.
          drag('a', 42, 0)
          expect(place('bin')[0]).toBe(42)
        })

        it('leaves the bins where they were when the baseplate is deleted', () => {
          engine.removeBaseplate('a')
          expect(node('bin').position()).toEqual(binAt)
          expect(engine.toSnapshot()).toEqual({ ...start, baseplates: start.baseplates.slice(1) })
        })

        it('puts the rest back when one of the bins is deleted', () => {
          engine.removeGroup('bin')
          letGo()
          expect(engine.getAllBaseplates()).toEqual(start.baseplates)
          expect(changes).toEqual([])
        })

        it('puts everything back when the mode is left', () => {
          engine.setBaseplateMode(false)
          expect(node('bin').position()).toEqual(binAt)
          letGo()
          expect(engine.toSnapshot()).toEqual(start)
        })

        it('shows the layout an undo brings back', () => {
          engine.loadSnapshot(start)
          expect(node('bin').position()).toEqual(binAt)
          letGo()
          expect(engine.toSnapshot()).toEqual(start)
        })
      })
    })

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

    describe('once a drag or resize is over', () => {
      /** What `callOffDrag` would put back. */
      const recorded = (): number => (engine as KonvaEngine)['gesture'].nodes.size

      it.each<[string, () => void]>([
        ['moved', () => drag('a', 42, 0)],
        ['refused', () => drag('a', 420 - 42, 0)],
        ['let go of where it was', () => drag('a', 5, 5)],
        ['called off', () => (hold('a', 84), engine.callOffDrag())],
        ['resized', () => holdRightHandle('a', 30)(42)],
        ['clicked on a handle', () => holdRightHandle('a', 0)(0)]
      ])('has nothing left to put back: %s', (_, gesture) => {
        engine.createGroup({ ...bin, id: 'other', x: 420 })
        gesture()
        expect(recorded()).toBe(0)
        const [after, at] = [engine.toSnapshot(), [node('a').getAttrs(), node('bin').getAttrs()]]
        const kept = structuredClone(at)
        engine.callOffDrag()
        expect(engine.toSnapshot()).toEqual(after)
        expect([node('a').getAttrs(), node('bin').getAttrs()]).toEqual(kept)
      })

      it('keeps what it did when that is called off while it is reported', () => {
        for (const event of ['baseplatesChanged', 'groupMoved'] as const) {
          engine.on(event, () => engine.callOffDrag())
        }
        drag('a', 42, 0)
        expect([engine.getBaseplate('a')!.x, engine.getGroup('bin')!.x]).toEqual([42, 42])
        expect([node('a').x(), node('bin').x()]).toEqual([63 + 42, 42 + 42])
      })

      it('keeps it when the next drag is called off', () => {
        drag('a', 42, 0)
        const after = engine.toSnapshot()
        const letGo = hold('b', 84)
        engine.callOffDrag()
        letGo()
        expect(engine.toSnapshot()).toEqual(after)
        expect([node('a').x(), node('bin').x()]).toEqual([63 + 42, 42 + 42])
      })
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

      it('goes back to its size when the drag is called off, and stays selected', () => {
        const release = holdRightHandle('a', 30)
        engine.callOffDrag()
        release(42)
        expect(engine.getBaseplate('a')).toEqual(plate('a'))
        expect(engine.getSelectedIds()).toEqual(['a'])
        expect(node('a').getAttrs()).toMatchObject({ scaleX: 1, opacity: 1 })
        expect(changes).toEqual([])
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
