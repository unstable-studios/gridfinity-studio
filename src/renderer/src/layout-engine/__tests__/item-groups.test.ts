/**
 * @vitest-environment jsdom
 *
 * Item groups on the canvas (spec 016): selecting, entering, moving and turning one, and the
 * bin its pockets are in. Drags are Konva's own, driven by the mouse.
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
import Konva from 'konva'
import { KonvaEngine, LOOSE_POCKET_STYLE } from '../konva-engine'
import type { KonvaPatternRenderer } from '../konva-pattern-renderer'
import type { KonvaGroupRenderer } from '../konva-group-renderer'
import type { LayoutGroup, LayoutPattern, LayoutShape, LayoutSnapshot } from '../types'
import { addBin } from '@/lib/new-bin'
import { joinBins, planJoin } from '@/lib/join-bins'
import { removeItems } from '@/lib/remove-items'
import { SHAPE_STYLE } from '@/lib/shape-style'
import { splitBin } from '@/lib/split-bin'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'

const U = 42

/** A 2 by 2 bin with its left edge at `x`, covering y 0..84. */
const bin = (id: string, x: number, metadata: Record<string, unknown> = {}): LayoutGroup => ({
  id,
  x,
  y: 2 * U,
  width: 2 * U,
  height: 2 * U,
  rotation: 0,
  childIds: [],
  style: { fill: 'transparent', stroke: '#60a5fa', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: id, ...metadata }
})

/** A 10 mm square pocket with its center at (x, y) on the canvas. */
const socket = (id: string, x: number, y = U): LayoutShape => ({
  ...SHAPE_STYLE,
  id,
  type: 'rect',
  x,
  y,
  width: 10,
  height: 10,
  groupId: null
})

/** `count` copies `pitch` mm apart along X. */
const row = (id: string, sourceId: string, count = 3, pitch = 20): LayoutPattern => ({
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

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  rendererMap: Map<string, KonvaGroupRenderer>
  patternRenderer: KonvaPatternRenderer
  transformer: Konva.Transformer
  patternHit(outerId: string): { type: string; id: string }
}

describe('item groups on the canvas', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  /** The layout after each change, as the undo history records it. */
  let steps: string[]

  const internals = (): EngineInternals => engine as unknown as EngineInternals
  const node = (id: string): Konva.Node =>
    internals().konvaMap.get(id) ??
    internals().rendererMap.get(id)?.konvaGroup ??
    internals().patternRenderer.node(id)!

  let pointer = { x: 0, y: 0 }
  const mouse = (type: string): void => {
    window.dispatchEvent(new MouseEvent(type, { clientX: pointer.x, clientY: pointer.y }))
  }
  /** Move the pointer by this much on the canvas, in mm. */
  const moveBy = (dx: number, dy = 0): void => {
    const scale = Konva.stages.at(-1)!.scaleX()
    pointer = { x: pointer.x + dx * scale, y: pointer.y + dy * scale }
    mouse('mousemove')
  }
  const grab = (id: string): void => {
    pointer = node(id).getAbsolutePosition()
    Konva.stages.at(-1)!.setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
    node(id).startDrag()
  }
  const drag = (id: string, dx: number, dy = 0): void => {
    grab(id)
    moveBy(dx / 2, dy / 2)
    moveBy(dx / 2, dy / 2)
    mouse('mouseup')
  }
  const click = (id: string): void => engine.selectIds(engine.selectionFor(id))
  const doubleClick = (id: string): void => {
    click(id)
    engine.stepIn(id)
  }
  const shiftClick = (id: string): void => {
    const ids = engine.selectionFor(id)
    if (ids.every((each) => engine.getSelectedIds().includes(each))) engine.removeFromSelection(ids)
    else engine.addToSelection(ids)
  }

  const selected = (): string[] => engine.getSelectedIds().sort()
  const binOf = (id: string): string | null | undefined => engine.getShape(id)?.groupId
  const x = (id: string): number => {
    const { minX, maxX } = engine.getShapeBounds(id)!
    return Math.round((minX + maxX) / 2)
  }
  const isMarked = (id: string): boolean => {
    const shape = internals().konvaMap.get(id)!
    return shape.stroke() === LOOSE_POCKET_STYLE.stroke && shape.dash().length > 0
  }
  /** Whether a bin is lit up as the one a drop would put the shape in. */
  const isLit = (id: string): boolean =>
    (internals().rendererMap.get(id)! as unknown as { highlighted: boolean }).highlighted
  /** The members of the only group, or none. */
  const members = (): string[] => {
    const groups = engine.getItemGroups()
    expect(groups.length).toBeLessThan(2)
    return groups.flatMap(({ id }) => engine.getItemGroupMembers(id)).sort()
  }
  const undo = (): void => {
    steps.pop()
    engine.loadSnapshot(JSON.parse(steps.at(-1)!) as LayoutSnapshot)
  }

  /** Put pockets in the bin they are over, and forget the changes so far. */
  const start = (shapes: LayoutShape[], bins = [bin('left', 0), bin('right', 3 * U)]): void => {
    for (const group of bins) engine.createGroup(group)
    for (const shape of shapes) {
      engine.addShape(shape)
      const under = bins.find((b) => shape.x > b.x && shape.x < b.x + b.width)
      if (under) engine.addToGroup(shape.id, under.id)
    }
    steps.length = 0
    steps.push(JSON.stringify(engine.toSnapshot()))
  }
  const group = (...ids: string[]): string => {
    const id = engine.groupItems(ids)
    expect(id).not.toBeNull()
    return id!
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
    steps = []
    let seen = -1
    const record = (): void => {
      if (engine.getRevision() === seen) return
      seen = engine.getRevision()
      const now = JSON.stringify(engine.toSnapshot())
      if (now !== steps.at(-1)) steps.push(now)
    }
    for (const event of [
      'shapeMoved',
      'shapeResized',
      'shapeUpdated',
      'shapeCreated',
      'shapeDeleted',
      'groupMoved',
      'groupResized',
      'groupChanged',
      'patternsChanged',
      'itemGroupsChanged'
    ] as const) {
      engine.on(event, record)
    }
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  describe('grouping', () => {
    it('is one undo step, and so is taking a group apart', () => {
      start([socket('a', 20), socket('b', 50)])
      const changed = vi.fn()
      engine.on('itemGroupsChanged', changed)

      const id = group('a', 'b')

      expect(engine.getItemGroups()).toEqual([
        { id, name: 'Group 1', kind: 'pockets', parentId: null }
      ])
      expect(members()).toEqual(['a', 'b'])
      expect(engine.toSnapshot().shapes.map((shape) => shape.itemGroupId)).toEqual([id, id])
      expect(changed).toHaveBeenCalledTimes(1)
      expect(steps).toHaveLength(2)

      expect(engine.ungroupItems(['a']).sort()).toEqual(['a', 'b'])
      expect(engine.getItemGroups()).toEqual([])
      expect(engine.toSnapshot().shapes.some((shape) => 'itemGroupId' in shape)).toBe(false)
      expect(steps).toHaveLength(3)

      undo()
      expect(members()).toEqual(['a', 'b'])
      undo()
      expect(members()).toEqual([])
    })

    it('merges the group of a member, whole, and keeps the name of the only one', () => {
      start([socket('a', 10), socket('b', 30), socket('c', 50), socket('d', 70)])
      engine.renameItemGroup(group('a', 'b'), 'Sockets')

      group('b', 'c')
      expect(engine.getItemGroups().map(({ name }) => name)).toEqual(['Sockets'])
      expect(members()).toEqual(['a', 'b', 'c'])

      expect(engine.groupItems(['a'])).toBeNull()
      expect(members()).toEqual(['a', 'b', 'c'])
    })

    it('leaves what was put in a bin in the same change in it', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 70)])
      group('b', 'c')
      engine.addShape(socket('out', 20, 200))
      engine.batch(() => {
        engine.addToGroup('out', 'left')
        engine.groupItems(['a', 'out'])
      })
      expect([binOf('a'), binOf('out')]).toEqual(['left', 'left'])
    })

    it('leaves pockets where they are, loose ones too', () => {
      start([socket('a', 20), socket('b', 50)])
      engine.addShape(socket('loose', 70))
      group('a', 'loose')
      expect(binOf('a')).toBe('left')
      expect(binOf('loose')).toBeNull()
    })

    it('renames a group as one step', () => {
      start([socket('a', 20), socket('b', 50)])
      const id = group('a', 'b')
      engine.renameItemGroup(id, 'Sockets')
      expect(engine.getItemGroups()[0].name).toBe('Sockets')
      expect(steps).toHaveLength(3)
      engine.renameItemGroup(id, 'Sockets')
      expect(steps).toHaveLength(3)
    })
  })

  describe('selecting', () => {
    beforeEach(() => start([socket('a', 20), socket('b', 50), socket('c', 70)]))

    it('takes the whole group on a click, and one member after a double-click', () => {
      group('a', 'b')
      click('a')
      expect(selected()).toEqual(['a', 'b'])
      doubleClick('a')
      expect(selected()).toEqual(['a'])
      click('b')
      expect(selected()).toEqual(['b'])
      shiftClick('a')
      expect(selected()).toEqual(['a', 'b'])
    })

    it('goes back to the whole group on Esc, and only once', () => {
      group('a', 'b')
      doubleClick('a')
      expect(engine.stepOut()).toBe(true)
      expect(selected()).toEqual(['a', 'b'])
      expect(engine.stepOut()).toBe(false)
      click('a')
      expect(selected()).toEqual(['a', 'b'])
    })

    it.each([
      ['something else is selected', () => engine.select(['c'])],
      ['something else is added', () => engine.addToSelection(['c'])],
      ['nothing is selected', () => engine.clearSelection()]
    ])('leaves the group when %s', (_, leave) => {
      group('a', 'b')
      doubleClick('a')
      leave()
      click('a')
      expect(selected()).toEqual(['a', 'b'])
    })

    it('keeps the order of what is selected when it is added again', () => {
      engine.select(['right'])
      engine.addToSelection(['left', 'right'])
      expect(engine.getSelectedIds()).toEqual(['right', 'left'])
    })

    it('adds and takes out the whole group on Shift+click', () => {
      group('a', 'b')
      click('c')
      shiftClick('a')
      expect(selected()).toEqual(['a', 'b', 'c'])
      shiftClick('b')
      expect(selected()).toEqual(['c'])
    })

    it('takes whole groups with the selection box, from one member', () => {
      group('a', 'b')
      const hits = engine.objectsInRect({ x: 15, y: 37, width: 10, height: 10 })
      expect(hits).toContainEqual({ type: 'shape', id: 'b' })
      expect(new Set(hits.map(({ id }) => id)).size).toBe(hits.length)
    })

    it('goes into the pattern of a member with the next double-click, and out again', () => {
      engine.addPattern(row('p', 'a', 2, 5))
      group('p', 'b')
      click('a')
      expect(selected()).toEqual(['b', 'p'])
      doubleClick('p')
      expect(selected()).toEqual(['p'])
      doubleClick('p')
      expect(selected()).toEqual(['a'])
      expect(engine.stepOut()).toBe(true)
      expect(selected()).toEqual(['p'])
      expect(engine.stepOut()).toBe(true)
      expect(selected()).toEqual(['b', 'p'])
    })
  })

  describe('a member selected in the sidebar', () => {
    beforeEach(() => {
      start([socket('a', 20), socket('b', 50), socket('c', 70)])
      group('a', 'b')
      engine.select(['a'])
    })

    it('takes the whole group along when it is dragged', () => {
      drag('a', 5)
      expect([x('a'), x('b'), x('c')]).toEqual([25, 55, 70])
    })

    it('goes along when another member is dragged', () => {
      drag('b', 5)
      expect([x('a'), x('b')]).toEqual([25, 55])
    })

    it('takes the whole group along with something outside it', () => {
      shiftClick('c')
      expect(selected()).toEqual(['a', 'c'])
      drag('c', 5)
      expect([x('a'), x('b'), x('c')]).toEqual([25, 55, 75])
    })

    it('gives way to the whole group on a click and on Esc', () => {
      click('a')
      expect(selected()).toEqual(['a', 'b'])
      engine.select(['a'])
      shiftClick('a')
      expect(selected()).toEqual(['a', 'b'])
      engine.select(['a'])
      expect(engine.stepOut()).toBe(true)
      expect(selected()).toEqual(['a', 'b'])
    })

    it('that is the pocket of a pattern shows where the drag takes it, and gives way to it', () => {
      engine.addPattern(row('p', 'a', 2, 5))
      engine.select(['a'])
      const { x: from } = node('a').getAbsolutePosition()
      grab('b')
      moveBy(20)
      const scale = Konva.stages.at(-1)!.scaleX()
      expect(node('a').getAbsolutePosition().x - from).toBeCloseTo(20 * scale)
      mouse('mouseup')
      expect([x('a'), x('b')]).toEqual([40, 70])

      shiftClick('p')
      expect(selected()).toEqual(['b', 'p'])
    })

    it('that is the pocket of a pattern takes no click meant for the group', () => {
      engine.addPattern(row('p', 'a', 2, 5))
      engine.select(['a'])
      // The pocket would be another item to the second click, and no double-click.
      expect(internals().patternHit('p')).toEqual({ type: 'pattern', id: 'p' })
      doubleClick('p')
      doubleClick('p')
      expect(internals().patternHit('p')).toEqual({ type: 'shape', id: 'a' })
    })

    it('moves once with its bin when both are selected with one outside', () => {
      engine.addShape(socket('out', 105))
      engine.groupItems(['a', 'out'])
      engine.select(['left', 'out'])
      drag('left', 0, U)
      const y = (id: string): number => Math.round(engine.getShapeBounds(id)!.minY)
      expect([y('a'), y('b'), y('out')]).toEqual([U - 5 + U, U - 5 + U, U - 5 + U])
    })

    it('takes the rest of its group along when its bin is selected with it', () => {
      start([socket('a', 20)])
      engine.addShape(socket('b', 300))
      group('a', 'b')
      for (const grabbed of ['left', 'a']) {
        engine.select(['left', 'a'])
        drag(grabbed, -U)
      }
      expect([x('a'), x('b')]).toEqual([20 - 2 * U, 300 - 2 * U])
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
    })

    describe('with its bin, which it has left since', () => {
      const wide = { ...bin('left', 0, { widthUnits: 3 }), width: 3 * U }
      const bins = [wide, bin('right', 5 * U)]
      const leave: Record<string, () => void> = {
        'as the bin was made narrower': () => engine.updateGroup('left', { width: 2 * U }),
        'as the bin was made narrower during a drag': () => {
          grab('left')
          moveBy(0, U)
          engine.updateGroup('left', { width: 2 * U })
        },
        'as it was taken out': () => engine.removeFromGroup('a'),
        'as it was moved': () => engine.translateShapes([{ id: 'a', dx: 40, dy: 0 }]),
        'as it was put in another bin': () => engine.addToGroup('a', 'right')
      }

      it.each(Object.keys(leave))('stays where it is, in no group, %s', (how) => {
        start([socket('a', 105)], bins)
        engine.select(['left', 'a'])
        leave[how]()
        const [at, inBin] = [x('a'), binOf('a')]
        expect(inBin).not.toBe('left')
        drag('left', 3 * U, 4 * U)
        expect(engine.getGroup('left')!.x).toBe(3 * U)
        expect([x('a'), binOf('a')]).toEqual([at, inBin])
      })

      it('stays where it is with its group when all of that has', () => {
        start([socket('a', 105), socket('b', 95)], bins)
        group('a', 'b')
        engine.select(['left', 'a', 'b'])
        engine.updateGroup('left', { width: 2 * U })
        drag('left', 3 * U)
        expect([x('a'), x('b')]).toEqual([105, 95])
        expect([binOf('a'), binOf('b')]).toEqual([null, null])
      })

      it.each([
        [['left', 'a'], 105],
        [['left', 'a', 'b'], 105 + U]
      ])('goes with its group only for a member still in the bin: %j', (ids, at) => {
        start([socket('a', 105), socket('b', 20)], bins)
        group('a', 'b')
        engine.select(ids)
        engine.updateGroup('left', { width: 2 * U })
        drag('left', U)
        expect([x('a'), x('b')]).toEqual([at, 20 + U])
        expect([binOf('a'), binOf('b')]).toEqual([null, 'left'])
      })
    })

    // With a pattern in the layout, everything is drawn again after the change. The app draws
    // the artwork of a bin again when its size changes.
    describe.each([
      [false, false],
      [false, true],
      [true, false],
      [true, true]
    ])(
      'with a bin that has taken it in since (a pattern: %s, artwork: %s)',
      (drawn, artwork) => {
        it.each(['left', 'a'])('goes once, dragged by %s, and so does its group', (grabbed) => {
          start(
            [socket('a', 105), socket('b', 140), socket('c', 20), socket('d', 110)],
            [bin('left', 0), bin('right', 5 * U)]
          )
          if (drawn) engine.addPattern(row('p', 'd', 2, 5))
          for (const grouped of [false, true]) {
            if (grouped) group('a', 'b')
            engine.updateGroup('left', { width: 2 * U })
            expect(binOf('a')).toBeNull()
            engine.select(['left', 'a'])
            engine.updateGroup('left', { width: 3 * U })
            if (artwork) engine.setGroupDecorations('left', [])
            expect(binOf('a')).toBe('left')
            const [a, b, c] = [x('a'), x('b'), x('c')]
            drag(grabbed, 0, 2 * U)
            drag(grabbed, 0, -2 * U)
            drag(grabbed, U)
            expect([x('a'), x('b'), x('c')]).toEqual([a + U, grouped ? b + U : b, c + U])
            expect(binOf('a')).toBe('left')
            drag('left', -U)
          }
        })
      }
    )

    it('that is the pocket of a pattern moves the pattern and the group once', () => {
      engine.addPattern(row('p', 'a', 2, 5))
      expect(members()).toEqual(['b', 'p'])
      engine.select(['a'])
      drag('a', 5)
      expect([x('a'), x('b')]).toEqual([25, 55])
      engine.select(['a'])
      drag('b', 5)
      expect([x('a'), x('b')]).toEqual([30, 60])
    })
  })

  describe('dragging', () => {
    it('moves every member, selected or not, as one step', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 70)])
      group('a', 'b')
      drag('a', 5)
      expect([x('a'), x('b'), x('c')]).toEqual([25, 55, 70])
      expect(steps).toHaveLength(3)
      undo()
      expect([x('a'), x('b')]).toEqual([20, 50])
    })

    it('moves only what is selected once the group is entered', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      doubleClick('a')
      drag('a', 5)
      expect([x('a'), x('b')]).toEqual([25, 50])
      expect(members()).toEqual(['a', 'b'])
    })

    it('moves a patterned member with its copies', () => {
      start([socket('a', 10), socket('b', 60)])
      engine.addPattern(row('p', 'a', 2))
      group('p', 'b')
      drag('b', 5)
      expect([x('a'), x('b')]).toEqual([15, 65])
      drag('p', 5)
      expect([x('a'), x('b')]).toEqual([20, 70])
    })

    it('moves bins as one, with their pockets, and none when one would land on another', () => {
      start([socket('a', 20)], [bin('left', 0), bin('right', 3 * U), bin('wall', 8 * U)])
      group('left', 'right')
      drag('left', U)
      expect([engine.getGroup('left')!.x, engine.getGroup('right')!.x]).toEqual([U, 4 * U])
      expect(x('a')).toBe(20 + U)
      drag('left', 3 * U)
      expect([engine.getGroup('left')!.x, engine.getGroup('right')!.x]).toEqual([U, 4 * U])
    })

    it('puts the whole group back when its middle lands on a hollow bin', () => {
      start(
        [socket('a', 20), socket('b', 50)],
        [bin('left', 0), bin('right', 3 * U, { hollow: true })]
      )
      group('a', 'b')
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      drag('a', 100)
      expect(refused).toHaveBeenCalledTimes(1)
      expect(refused).toHaveBeenCalledWith({ groupId: 'right', shapeIds: ['a', 'b'], moved: true })
      expect([x('a'), x('b')]).toEqual([20, 50])
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
      expect(steps).toHaveLength(2)
    })

    it('marks a member that lands on a hollow bin, and refuses nothing', () => {
      start(
        [socket('a', 20), socket('b', 50)],
        [bin('left', 0), bin('right', 2 * U, { hollow: true })]
      )
      group('a', 'b')
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      // The middle, at 75, is still in the left bin.
      drag('a', 40)
      expect([x('a'), x('b')]).toEqual([60, 90])
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
      expect(isMarked('b')).toBe(true)
      // On its own too, while another member is in the bin.
      doubleClick('b')
      drag('b', 20)
      expect([x('b'), binOf('b')]).toEqual([110, null])
      expect(engine.getGroup('right')!.childIds).toEqual([])
      expect(refused).not.toHaveBeenCalled()
      expect(members()).toEqual(['a', 'b'])
    })

    it('is refused by a hollow bin under its middle with a pattern in it, and moved in place there', () => {
      const hollow = bin('right', 3 * U, { hollow: true })
      start([socket('b', -90)], [hollow])
      engine.addShape(socket('a', -60))
      engine.addPattern(row('p', 'a'))
      const id = group('b', 'p')
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      // From -95 to -15, with its middle at -55: to 145, in the hollow bin.
      drag('b', 200)
      expect(refused).toHaveBeenCalledWith({
        groupId: 'right',
        shapeIds: expect.arrayContaining(['a', 'b']) as string[],
        moved: true
      })
      expect([x('a'), x('b')]).toEqual([-60, -90])

      // One that is there already, as a file can have it, can be moved.
      refused.mockClear()
      engine.translateShapes([])
      const there = engine.toSnapshot()
      engine.loadSnapshot({
        ...there,
        shapes: there.shapes.map((shape) => ({ ...shape, x: shape.x + 200 }))
      })
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['b', 'p'])
      drag('b', 10)
      expect([x('a'), x('b')]).toEqual([150, 120])
      engine.translateShapes([
        { id: 'a', dx: 1, dy: 0 },
        { id: 'b', dx: 1, dy: 0 }
      ])
      expect([x('a'), x('b')]).toEqual([151, 121])
      expect(refused).not.toHaveBeenCalled()
    })

    it('leaves everything in place when the drag is called off', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      const before = JSON.stringify(engine.toSnapshot())
      grab('a')
      moveBy(200)
      expect(x('b')).toBe(250)
      engine.callOffDrag()
      expect(JSON.stringify(engine.toSnapshot())).toBe(before)
    })
  })

  describe('the bin of a group of pockets', () => {
    it('leaves a member dragged on its own onto another bin in none, until the group follows', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 60)])
      group('a', 'b', 'c')

      doubleClick('c')
      drag('c', 100)
      expect(x('c')).toBe(160)
      expect([binOf('a'), binOf('b'), binOf('c')]).toEqual(['left', 'left', null])
      expect(engine.getGroup('right')!.childIds).toEqual([])
      expect(isMarked('c')).toBe(true)
      expect(members()).toEqual(['a', 'b', 'c'])
      expect(steps).toHaveLength(3)

      // The group's middle, at 90, goes to 170. a, at 20, goes to 100, between the bins.
      engine.clearSelection()
      drag('a', 80)
      expect([x('a'), x('b'), x('c')]).toEqual([100, 130, 240])
      expect([binOf('a'), binOf('b'), binOf('c')]).toEqual([null, 'right', null])
      expect(engine.getGroup('right')!.childIds).toEqual(['b'])
      expect([isMarked('a'), isMarked('b'), isMarked('c')]).toEqual([true, false, true])
      expect(steps).toHaveLength(4)

      undo()
      expect([binOf('a'), binOf('b'), binOf('c')]).toEqual(['left', 'left', null])
      expect([x('a'), x('b'), x('c')]).toEqual([20, 50, 160])
      expect(members()).toEqual(['a', 'b', 'c'])
      undo()
      expect([binOf('a'), binOf('b'), binOf('c')]).toEqual(['left', 'left', 'left'])
      expect(x('c')).toBe(60)
      expect(isMarked('c')).toBe(false)
    })

    it('puts every member whose center is in it in the bin under the middle', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      drag('a', 3 * U)
      expect([binOf('a'), binOf('b')]).toEqual(['right', 'right'])
      expect(engine.getGroup('left')!.childIds).toEqual([])
    })

    it('never leaves a group in two bins, with a member over each', () => {
      start([socket('a', 20), socket('b', 80)])
      group('a', 'b')
      // a stays over the left bin, b goes over the right one, and the middle is at 101.
      drag('a', 51)
      expect([x('a'), x('b')]).toEqual([71, 131])
      expect([binOf('a'), binOf('b')]).toEqual([null, null])
      drag('a', 30)
      expect([x('a'), x('b')]).toEqual([101, 161])
      expect([binOf('a'), binOf('b')]).toEqual([null, 'right'])
      drag('a', -50)
      // The middle, at 81, is over the left bin.
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
    })

    it('goes by the middle when no member that stayed is in a bin', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      drag('a', 0, 200)
      expect([binOf('a'), binOf('b')]).toEqual([null, null])
      doubleClick('a')
      drag('a', 0, -200)
      // Over the bin, but the middle of the two is not.
      expect(binOf('a')).toBeNull()
      engine.translateShapes([{ id: 'b', dx: 0, dy: -200 }])
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
    })

    it('lights up only the bin the member dropped there would be in', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      doubleClick('a')
      grab('a')
      moveBy(3 * U)
      expect(isLit('right')).toBe(false)
      moveBy(-3 * U)
      expect(isLit('left')).toBe(true)
      mouse('mouseup')

      engine.ungroupItems(['a'])
      grab('a')
      moveBy(3 * U)
      expect(isLit('right')).toBe(true)
      mouse('mouseup')
    })

    it('lights up no other bin under a pattern dragged on its own', () => {
      start([socket('a', 20), socket('b', 70)])
      engine.addPattern(row('p', 'a', 2))
      group('p', 'b')
      doubleClick('p')
      grab('p')
      moveBy(3 * U)
      expect(isLit('right')).toBe(false)
      mouse('mouseup')
      expect(engine.getPattern('p')!.groupId).toBeNull()

      engine.ungroupItems(['p'])
      grab('p')
      moveBy(5)
      expect(isLit('right')).toBe(true)
      mouse('mouseup')
    })

    it('takes a pattern in when one of its copies reaches the bin', () => {
      start([socket('a', 20), socket('b', 50)])
      engine.addPattern(row('p', 'a', 3, 25))
      group('p', 'b')
      // a goes to -20, its copies to 5 and 30. The box around all goes from -25 to 35.
      drag('b', -40)
      expect([x('a'), x('b')]).toEqual([-20, 10])
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
      expect(engine.getPattern('p')!.groupId).toBe('left')
      expect(members()).toEqual(['b', 'p'])
    })

    it('takes a pattern in by the edge of a copy, as when it is dropped on its own', () => {
      start([socket('a', 13)])
      engine.addPattern(row('p', 'a', 3, 22))
      engine.addShape(socket('b', 120))
      group('p', 'b')
      // The centers of the copies go to -47, -25 and -3, and b to 60.
      drag('b', -60)
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
    })

    it('keeps a member that did not move in the bin, also when its center is not', () => {
      start([socket('a', 20), socket('b', 50)])
      engine.addShape(socket('edge', -3))
      engine.addToGroup('edge', 'left')
      group('a', 'b', 'edge')
      expect(binOf('edge')).toBe('left')
      doubleClick('b')
      drag('b', 5)
      expect(binOf('edge')).toBe('left')
    })

    it('is refused with its middle over a hollow bin and no member there', () => {
      start(
        [socket('a', 10), socket('b', 74)],
        [bin('left', 0), { ...bin('right', 3 * U, { hollow: true, widthUnits: 1 }), width: U }]
      )
      group('a', 'b')
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      // To 115 and 179, on both sides of the hollow bin from 126 to 168.
      drag('a', 105)
      expect(refused).toHaveBeenCalledWith({ groupId: 'right', shapeIds: ['a', 'b'], moved: true })
      expect([x('a'), x('b')]).toEqual([10, 74])
      // As are the arrange commands.
      engine.translateShapes([
        { id: 'a', dx: 105, dy: 0 },
        { id: 'b', dx: 105, dy: 0 }
      ])
      expect([x('a'), x('b')]).toEqual([10, 74])
    })

    it('lights up no hollow bin that a copy reaches, with its middle elsewhere', () => {
      start(
        [socket('a', 10)],
        [bin('left', 0), { ...bin('right', 3 * U, { hollow: true, widthUnits: 1 }), width: U }]
      )
      engine.addPattern(row('p', 'a', 3, 22))
      engine.addShape(socket('b', -60))
      group('p', 'b')
      doubleClick('p')
      grab('p')
      // The last copy goes to 124 and reaches 129, in the hollow bin from 126 to 168.
      moveBy(70)
      expect(isLit('right')).toBe(false)
      mouse('mouseup')
      expect(x('a')).toBe(80)
      expect(engine.getGroup('right')!.childIds).toEqual([])
    })

    it('leaves a loose group over a bin alone while another moves', () => {
      start([socket('a', 20), socket('b', 50)])
      engine.addShape(socket('c', 20, 60))
      engine.addShape(socket('d', 50, 60))
      group('c', 'd')
      group('a', 'b')
      drag('a', 5)
      expect([binOf('c'), binOf('d')]).toEqual([null, null])
      drag('c', 1)
      expect([binOf('c'), binOf('d')]).toEqual(['left', 'left'])
    })

    it('stays while a member nobody moved is in it, even one that isn’t over it', () => {
      start([socket('a', 20), socket('b', 50)])
      group('a', 'b')
      engine.updateShape('a', { x: -100 })
      expect(binOf('a')).toBe('left')
      engine.translateShapes([{ id: 'b', dx: 60, dy: 0 }])
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
    })

    it('stays while a member is in it when all of it is moved, but not in a drag', () => {
      /** a and b in the left bin at 20 and 50, and one far below them. */
      const wide = (): void => {
        start([socket('a', 20), socket('b', 50)])
        engine.addShape(socket('far', 20, 400))
        group('a', 'b', 'far')
      }
      const all = [
        { id: 'a', dx: 40, dy: 0 },
        { id: 'b', dx: 40, dy: 0 },
        { id: 'far', dx: 40, dy: 0 }
      ]
      const bins = (): Array<string | null | undefined> => ['a', 'b', 'far'].map(binOf)
      wide()
      engine.translateShapes(all)
      // b is at 90, out of it.
      expect(bins()).toEqual(['left', null, null])
      expect(['a', 'b', 'far'].map(isMarked)).toEqual([false, true, true])
      // None is left in it, and the middle is in none.
      engine.translateShapes(all)
      expect(bins()).toEqual([null, null, null])

      engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], itemGroups: [] })
      wide()
      engine.clearSelection()
      drag('a', 1)
      expect(bins()).toEqual([null, null, null])
    })

    it('stays with a copy of a pattern in it when all of it is moved', () => {
      start([socket('a', 20)])
      engine.addPattern(row('p', 'a', 3))
      engine.addShape(socket('far', 20, 400))
      group('p', 'far')
      const by = (dx: number): void =>
        engine.translateShapes(['a', 'far'].map((id) => ({ id, dx, dy: 0 })))
      // The last copy, at 5, is the only one in it, and then that is out too.
      by(-55)
      expect([binOf('a'), binOf('far')]).toEqual(['left', null])
      by(-10)
      expect([binOf('a'), binOf('far')]).toEqual([null, null])
    })

    it('is not refused by a hollow bin under its middle while a member is in its own', () => {
      start([socket('a', 40)], [bin('left', 0), bin('right', 3 * U, { hollow: true })])
      engine.addShape(socket('b', 200))
      group('a', 'b')
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      // The middle goes from 120, over neither bin, to 150.
      engine.translateShapes(['a', 'b'].map((id) => ({ id, dx: 30, dy: 0 })))
      expect(refused).not.toHaveBeenCalled()
      expect([x('a'), binOf('a'), binOf('b')]).toEqual([70, 'left', null])
      undo()
      drag('a', 30)
      expect(refused).toHaveBeenCalledTimes(1)
      expect([x('a'), binOf('a')]).toEqual([40, 'left'])
    })

    it('goes by the middle when all of it is resized out of its bin, polygons too', () => {
      start([socket('a', 70)])
      engine.addShape({
        ...SHAPE_STYLE,
        id: 'b',
        type: 'polygon',
        x: 40,
        y: U,
        points: [
          { x: -5, y: -5 },
          { x: 5, y: -5 },
          { x: 5, y: 5 },
          { x: -5, y: 5 }
        ],
        groupId: null
      })
      engine.addToGroup('b', 'left')
      group('a', 'b')
      click('a')
      const { transformer } = internals()
      transformer.fire('transformstart')
      node('a').x(node('a').x() + 130)
      node('b').x(node('b').x() + 50)
      transformer.fire('transformend')
      expect([x('a'), x('b')]).toEqual([200, 90])
      // The middle, at 145, is over the right bin.
      expect([binOf('a'), binOf('b')]).toEqual(['right', null])
    })

    it('stays as it is when its bin is moved, and when that is deleted', () => {
      start([socket('a', 20), socket('b', 50)])
      engine.addShape(socket('out', 60, 200))
      group('a', 'b', 'out')
      drag('left', 0, -2 * U)
      expect([binOf('a'), binOf('b'), binOf('out')]).toEqual(['left', 'left', null])
      expect(members()).toEqual(['a', 'b', 'out'])
      removeItems(engine, ['left'])
      // One is left, which is no group.
      expect(members()).toEqual([])
      expect(engine.getShape('out')).not.toHaveProperty('itemGroupId')
      undo()
      expect(members()).toEqual(['a', 'b', 'out'])
    })

    it('goes in a bin drawn or resized over its middle, and not over one member only', () => {
      start([socket('a', 20), socket('b', 50)], [])
      group('a', 'b')
      const defaults = { heightUnits: 3, hasLip: true }
      const small = { x: 0, y: 2 * U, widthUnits: 1, depthUnits: 2 }
      // Its middle, at 35, is in the new bin, and b, at 50, is not.
      const id = addBin(engine, small, U, defaults, { adoptShapes: true })
      expect([binOf('a'), binOf('b')]).toEqual([id, null])
      engine.updateGroup(id, { width: 2 * U })
      expect([binOf('a'), binOf('b')]).toEqual([id, id])
      expect(steps).toHaveLength(4)

      const other = { ...small, x: 5 * U }
      engine.addShape(socket('c', 5 * U + 10))
      engine.addShape(socket('d', 8 * U))
      group('c', 'd')
      addBin(engine, other, U, defaults, { adoptShapes: true })
      expect(binOf('c')).toBeNull()
    })

    describe('when that bin is made smaller', () => {
      const wide = { ...bin('left', 0, { widthUnits: 3 }), width: 3 * U }
      const bins = [wide, bin('right', 3 * U)]

      it('leaves what it lets go of in none, also a pattern with its middle over another', () => {
        start([socket('a', 10), socket('b', 100), socket('c', 114)], bins)
        engine.addPattern(row('p', 'c', 5, 30))
        group('a', 'b', 'p')
        engine.updateGroup('left', { width: U })
        expect([binOf('a'), binOf('b'), binOf('c')]).toEqual(['left', null, null])
        expect(isMarked('b')).toBe(true)
        expect(members()).toEqual(['a', 'b', 'p'])
      })

      it('keeps a pattern with a copy still in it', () => {
        start([socket('a', 10), socket('c', 86)], bins)
        engine.addPattern(row('p', 'c', 5, 30))
        group('a', 'p')
        // The first copy still reaches 81. The middle, at 146, is over the right bin.
        engine.updateGroup('left', { width: 2 * U })
        expect([binOf('a'), binOf('c')]).toEqual(['left', 'left'])
      })

      it('goes by its middle when that lets go of all of it', () => {
        start([socket('b', 94), socket('c', 114)], bins)
        engine.addPattern(row('p', 'c', 5, 30))
        group('b', 'p')
        engine.updateGroup('left', { width: 2 * U })
        expect([binOf('b'), binOf('c')]).toEqual([null, 'right'])
      })
    })

    it('is the only one a changed pattern in it can be in', () => {
      for (const grouped of [false, true]) {
        engine.loadSnapshot({
          ...engine.toSnapshot(),
          shapes: [],
          groups: [],
          patterns: [],
          itemGroups: []
        })
        start([socket('a', 20)])
        engine.addShape(socket('c', 110))
        engine.addToGroup('c', 'left')
        // Copies at 110, 80 and 50, two of them in the left bin.
        const pattern = row('p', 'c', 3, 30)
        const back = { ...pattern.axes[0], direction: { x: -1, y: 0 } }
        engine.addPattern({ ...pattern, axes: [back] })
        expect(binOf('c')).toBe('left')
        if (grouped) group('a', 'p')
        // To 110, 140 and 170, two of them in the right bin.
        engine.updatePattern('p', { axes: pattern.axes })
        expect(binOf('c')).toBe(grouped ? null : 'right')
      }
      expect(members()).toEqual(['a', 'p'])
    })

    describe.each(['pocket', 'pattern'])('with a %s in it and a member outside', (kind) => {
      /** a in the left bin, by itself or with a copy, and b far from it: their middle is in none. */
      const oneOutside = (): string => {
        start([socket('a', 20), socket('b', 50)])
        if (kind === 'pattern') engine.addPattern(row('p', 'a', 2))
        const member = kind === 'pattern' ? 'p' : 'a'
        group(member, 'b')
        // Out of the bin first: it stays behind when that is dragged away on its own.
        doubleClick('b')
        drag('b', 0, 300)
        engine.clearSelection()
        drag('left', -8 * U)
        expect([binOf('a'), binOf('b')]).toEqual(['left', null])
        return member
      }

      it('keeps its places when its bin and all of it are dragged together', () => {
        const member = oneOutside()
        const before = steps.length
        for (const grabbed of ['left', 'b']) {
          engine.select(['left', 'right', member, 'b'])
          drag(grabbed, U)
        }
        expect([x('a'), x('b')]).toEqual([20 - 6 * U, 50 + 2 * U])
        expect([binOf('a'), binOf('b')]).toEqual(['left', null])
        expect([isMarked('a'), isMarked('b')]).toEqual([false, true])
        expect(steps).toHaveLength(before + 2)
      })

      it.each([30, 15, -30])('keeps one just outside the wall there, dragged %i mm', (dx) => {
        start([socket('a', 20)])
        engine.addShape(socket('b', 94))
        engine.addShape(socket('c', 94, 200))
        engine.addShape(socket('d', 60, 300))
        if (kind === 'pattern') {
          // Its copies end just outside the wall too.
          engine.addPattern(row('p', 'b', 2))
          engine.addPattern(row('q', 'c', 2))
        }
        const [b, c] = kind === 'pattern' ? ['p', 'q'] : ['b', 'c']
        group('a', b)
        engine.select(['left', b, c, 'd'])
        const before = steps.length
        drag('left', dx)
        // The bin goes to the nearest place on the grid, and what is in a group with it.
        const snapped = Math.round(dx / U) * U
        expect([x('a'), x('b')]).toEqual([20 + snapped, 94 + snapped])
        expect([binOf('a'), binOf('b')]).toEqual(['left', null])
        expect([isMarked('a'), isMarked('b')]).toEqual([false, true])
        // What is in no group moves as far as the pointer.
        expect([x('c'), x('d')]).toEqual([94 + dx, 60 + dx])
        expect(steps).toHaveLength(before + 1)
        undo()
        expect([x('a'), x('b'), binOf('b')]).toEqual([20, 94, null])
      })

      /** a in the only bin, which was dragged on its own to under b, or a pattern of it. */
      const oneLooseOverIt = (): string => {
        start([socket('a', 20)], [bin('left', 0)])
        engine.addShape(socket('b', 50 + U))
        if (kind === 'pattern') engine.addPattern(row('p', 'b', 2))
        const member = kind === 'pattern' ? 'p' : 'b'
        group('a', member)
        engine.clearSelection()
        drag('left', U)
        expect([binOf('a'), binOf('b'), isMarked('b')]).toEqual(['left', null, true])
        return member
      }

      it('leaves a loose one over the bin loose when another is nudged', () => {
        const member = oneLooseOverIt()
        doubleClick('a')
        drag('a', 1)
        expect([binOf('a'), binOf('b'), isMarked('b')]).toEqual(['left', null, true])
        engine.translateShapes([{ id: 'a', dx: 1, dy: 0 }])
        expect([binOf('a'), binOf('b')]).toEqual(['left', null])
        // Moved itself, it goes in.
        doubleClick(member)
        drag(member, 1)
        expect([binOf('a'), binOf('b'), isMarked('b')]).toEqual(['left', 'left', false])
      })

      it('leaves a loose one over the bin loose when both are dragged', () => {
        const member = oneLooseOverIt()
        for (const grabbed of ['left', member]) {
          engine.select(['left', 'a', member])
          drag(grabbed, U)
          expect([binOf('a'), binOf('b'), isMarked('b')]).toEqual(['left', null, true])
        }
        expect([x('a'), x('b')]).toEqual([20 + 3 * U, 50 + 3 * U])
      })

      it('keeps its places when a baseplate carries its bin', () => {
        oneOutside()
        const at = { x: -8 * U, y: 2 * U }
        const padding = { left: 0, right: 0, front: 0, back: 0 }
        const size = { widthUnits: 2, depthUnits: 2, padding, features: [] }
        engine.addBaseplate({ id: 'plate', name: 'Baseplate 1', ...at, ...size })
        expect(engine.moveBaseplates(['plate'], -U, 0)).toBe(true)
        expect(engine.getGroup('left')!.x).toBe(-9 * U)
        expect([binOf('a'), binOf('b')]).toEqual(['left', null])
      })
    })

    describe('when the only member in a bin is moved or changed', () => {
      /** a, by itself or with a copy, in the left bin, and another member far off, in none. */
      const oneInside = (kind = 'pocket', far = 900): string => {
        start([socket('a', 20)])
        engine.addShape(socket('far', far))
        if (kind === 'pattern') engine.addPattern(row('p', 'a', 2))
        const member = kind === 'pattern' ? 'p' : 'a'
        group(member, 'far')
        doubleClick(member)
        return member
      }
      const byHandles = (id: string, attrs: Konva.NodeConfig): void => {
        engine.select([id])
        const { transformer } = internals()
        transformer.fire('transformstart')
        node(id).setAttrs(attrs)
        transformer.fire('transformend')
      }

      it.each(['pocket', 'pattern'])('keeps it there, for a %s dragged inside the bin', (kind) => {
        const member = oneInside(kind)
        grab(member)
        moveBy(1)
        expect(isLit('left')).toBe(true)
        mouse('mouseup')
        expect(x('a')).toBe(21)
        expect([binOf('a'), binOf('far')]).toEqual(['left', null])
        expect([isMarked('a'), isMarked('far')]).toEqual([false, true])
      })

      it.each<[string, () => void]>([
        ['resized', () => byHandles('a', { scaleX: 1.1, x: 21 - U })],
        ['turned', () => byHandles('a', { rotation: 10 })],
        ['moved by a number', () => engine.translateShapes([{ id: 'a', dx: 1, dy: 0 }])],
        ['given another size', () => engine.updateShape('a', { width: 11 })],
        ['given another angle', () => engine.updateShape('a', { rotation: 10 })]
      ])('keeps it there when it is %s', (_, change) => {
        oneInside()
        const before = steps.length
        change()
        expect(steps).toHaveLength(before + 1)
        expect([binOf('a'), binOf('far')]).toEqual(['left', null])
      })

      it('keeps it there for several moved together', () => {
        start([socket('a', 20), socket('b', 50)])
        engine.addShape(socket('far', 900))
        group('a', 'b', 'far')
        doubleClick('a')
        engine.select(['a', 'b'])
        drag('a', 40)
        // b went out of it, at 90.
        expect([binOf('a'), binOf('b'), binOf('far')]).toEqual(['left', null, null])
      })

      it('keeps it there with the middle of the group over a hollow bin', () => {
        oneInside('pocket', 190)
        engine.removeGroup('right')
        engine.createGroup(bin('right', 3 * U, { hollow: true }))
        const refused = vi.fn()
        engine.on('shapesRefused', refused)
        // From 105, over none, to 130.
        drag('a', 50)
        expect(refused).not.toHaveBeenCalled()
        expect([x('a'), binOf('a')]).toEqual([70, 'left'])
      })

      it('goes by the middle of the group once it is out of the bin', () => {
        oneInside()
        drag('a', 3 * U)
        // Over the right bin, which is not the middle's.
        expect([binOf('a'), binOf('far')]).toEqual([null, null])

        engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], itemGroups: [] })
        oneInside('pocket', 190)
        // Between the bins, with the middle at 150, in the right bin.
        drag('a', 90)
        expect([binOf('a'), binOf('far')]).toEqual([null, 'right'])
      })

      it('goes by the middle when the whole group is moved', () => {
        oneInside()
        click('far')
        engine.clearSelection()
        drag('a', 1)
        expect([x('a'), x('far')]).toEqual([21, 901])
        expect([binOf('a'), binOf('far')]).toEqual([null, null])
        expect(isMarked('a')).toBe(true)
      })
    })

    describe('dragged with a bin that is not its own', () => {
      /** An empty bin and one its group can be in, too far apart for a drag here to touch. */
      const bins = [bin('empty', 0), bin('other', 5 * U)]

      it('lands where it is let go of, short of the bin', () => {
        start([socket('a', 120), socket('b', 140)], bins)
        group('a', 'b')
        engine.select(['empty', 'a', 'b'])
        drag('empty', 64)
        expect(engine.getGroup('empty')!.x).toBe(2 * U)
        // With the bin, by 84, their middle and b would be in the other one.
        expect([x('a'), x('b')]).toEqual([184, 204])
        expect([binOf('a'), binOf('b')]).toEqual([null, null])
      })

      it('goes by its middle where it is let go of, also when the bin goes back', () => {
        start([socket('a', 5 * U + 10)], bins)
        engine.addShape(socket('b', 5 * U + 90))
        group('a', 'b')
        engine.select(['empty', 'a', 'b'])
        drag('empty', 15)
        expect(engine.getGroup('empty')!.x).toBe(0)
        expect([x('a'), x('b')]).toEqual([5 * U + 25, 5 * U + 105])
        expect([binOf('a'), binOf('b')]).toEqual(['other', null])
      })
    })

    it('leaves a loose pattern that grew into the bin loose when another member is nudged', () => {
      start([socket('a', 60)])
      engine.addShape(socket('b', -60))
      engine.addPattern(row('p', 'b', 2))
      group('a', 'p')
      engine.updatePattern('p', { axes: row('p', 'b', 5).axes })
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
      doubleClick('a')
      drag('a', 1)
      expect([binOf('a'), binOf('b')]).toEqual(['left', null])
      doubleClick('p')
      drag('p', 1)
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
    })

    describe('when a pattern in it changes', () => {
      const turned = { ...socket('c', 124), rotation: 45 } as LayoutShape
      const byHandle = (attrs: Konva.NodeConfig): void => {
        engine.select(['c'])
        const { transformer } = internals()
        transformer.fire('transformstart')
        node('c').setAttrs(attrs)
        transformer.fire('transformend')
      }
      /** Copies to the left of the pocket. */
      const back = (count: number, pitch: number): LayoutPattern['axes'] =>
        row('p', 'c', count, pitch).axes.map((axis) => ({ ...axis, direction: { x: -1, y: 0 } }))
      /** Changes that leave no copy over the left bin, and the one at 124 over the right. */
      const changes: Array<[string, LayoutShape, number, () => void]> = [
        ['size', socket('c', 124), 36, () => engine.updateShape('c', { width: 6 })],
        ['size with the handles', socket('c', 124), 36, () => byHandle({ scaleX: 0.6 })],
        ['angle', turned, 34, () => engine.updateShape('c', { rotation: 0 })],
        ['angle with the handles', turned, 34, () => byHandle({ rotation: 0 })],
        ['spacing', socket('c', 124), 36, () => engine.updatePattern('p', { axes: back(2, 20) })],
        ['count', socket('c', 124), 18, () => engine.updatePattern('p', { axes: back(2, 18) })]
      ]
      const patterned = (pocket: LayoutShape, pitch: number, count = 2): void => {
        start([socket('a', 20)])
        engine.addShape(pocket)
        engine.addToGroup('c', 'left')
        engine.addPattern({ ...row('p', 'c'), axes: back(count, pitch) })
        expect(binOf('c')).toBe('left')
      }

      it.each(changes)(
        'puts it in none beside a member in the bin: %s',
        (what, pocket, pitch, go) => {
          patterned(pocket, pitch, what === 'count' ? 3 : 2)
          group('a', 'p')
          go()
          expect([binOf('a'), binOf('c')]).toEqual(['left', null])
        }
      )

      it.each(changes)('goes as one on its own without another: %s', (what, pocket, pitch, go) => {
        patterned(pocket, pitch, what === 'count' ? 3 : 2)
        engine.addShape(socket('far', 900))
        group('far', 'p')
        go()
        expect([binOf('far'), binOf('c')]).toEqual([null, 'right'])
      })

      it('keeps the bin a copy is over, with the middle of the group in none', () => {
        patterned(turned, 34)
        engine.addShape(socket('far', 900))
        group('far', 'p')
        byHandle({ rotation: 40 })
        engine.updateShape('c', { height: 12 })
        engine.updatePattern('p', { axes: back(3, 34) })
        expect(binOf('c')).toBe('left')
      })
    })

    describe('over a hollow bin that no drop put it on', () => {
      const loose = (...ids: string[]): void => {
        expect(ids.map(binOf)).toEqual(ids.map(() => null))
        expect(ids.map(isMarked)).toEqual(ids.map(() => true))
      }

      it('is in none when its bin is made smaller and lets go of all of it', () => {
        const wide = { ...bin('left', 0, { widthUnits: 4 }), width: 4 * U }
        start([socket('a', 94), socket('b', 150)], [wide])
        engine.createGroup(bin('hollow', 5 * U, { hollow: true }))
        engine.addShape(socket('c', 380))
        group('a', 'b', 'c')
        // The middle of the three, at 237, is in the hollow bin.
        engine.updateGroup('left', { width: 2 * U })
        expect(engine.getGroup('left')!.width).toBe(2 * U)
        loose('a', 'b', 'c')
        expect([x('a'), x('b'), x('c')]).toEqual([94, 150, 380])
      })

      it('is in none when one is added or resized over it', () => {
        start([], [])
        engine.addShape(socket('a', 20))
        engine.addShape(socket('b', 50))
        group('a', 'b')
        engine.createGroup(bin('hollow', -2 * U, { hollow: true }))
        engine.updateGroup('hollow', { width: 4 * U })
        expect(engine.getGroup('hollow')!.width).toBe(4 * U)
        loose('a', 'b')
        engine.createGroup(bin('over', 0, { hollow: true }))
        for (const id of ['a', 'b']) engine.addToGroup(id, 'over')
        loose('a', 'b')
        expect(members()).toEqual(['a', 'b'])
      })
    })

    it('keeps its pockets in place when their bin is turned', () => {
      start([socket('a', 20), socket('b', 50)])
      // So far out that the middle of the group is not over the bin.
      engine.addShape(socket('out', 100, 300))
      group('a', 'b', 'out')
      engine.placeGroups([{ id: 'left', x: 0, y: 2 * U, turn: true }])
      expect([binOf('a'), binOf('b'), binOf('out')]).toEqual(['left', 'left', null])
    })
  })

  describe('its members', () => {
    it('turns with the handles about its middle, as one step', () => {
      start([socket('a', 20), socket('b', 60)])
      group('a', 'b')
      click('a')
      const { transformer } = internals()
      expect(transformer.rotateEnabled()).toBe(true)
      transformer.fire('transformstart')
      // Konva turns the nodes. A quarter turn about (40, 42) puts them one above the other.
      node('a').setAttrs({ x: 40 - U, y: 22 - U, rotation: 90 })
      node('b').setAttrs({ x: 40 - U, y: 62 - U, rotation: 90 })
      transformer.fire('transformend')
      expect([x('a'), x('b')]).toEqual([40, 40])
      expect([binOf('a'), binOf('b')]).toEqual(['left', 'left'])
      expect(members()).toEqual(['a', 'b'])
      expect(steps).toHaveLength(3)
    })

    it('has no turning handle with a pattern in it', () => {
      start([socket('a', 20), socket('b', 60)])
      engine.addPattern(row('p', 'a', 2))
      group('p', 'b')
      click('b')
      expect(internals().transformer.rotateEnabled()).toBe(false)
    })

    it('are the pattern made from a member, in its place, once it is made', () => {
      start([socket('a', 20), socket('b', 60)])
      const id = group('a', 'b')
      doubleClick('a')
      engine.addPattern(row('p', 'a', 2), { transient: true })
      expect(engine.getItemGroupOf('p')).toBe(id)
      // Another change while the preview shows.
      engine.addShape(socket('c', 300))
      // Saved now, the pattern is not in the file, so its pocket is still the member.
      const saved = engine.toSnapshot()
      expect(saved.patterns).toEqual([])
      expect(saved.shapes.find((shape) => shape.id === 'a')?.itemGroupId).toBe(id)
      engine.removePattern('p', { transient: true })
      expect(members()).toEqual(['a', 'b'])

      engine.addPattern(row('p', 'a', 2))
      expect(members()).toEqual(['b', 'p'])
      expect(engine.getShape('a')).not.toHaveProperty('itemGroupId')
      engine.select(['p'])
      // Still inside the group.
      expect(engine.selectionFor('b')).toEqual(['b'])

      engine.removePattern('p')
      expect(members()).toEqual(['a', 'b'])
    })

    it('are all the pockets of an unlocked pattern', () => {
      start([socket('a', 20), socket('b', 60)])
      engine.addPattern(row('p', 'a', 3, 10))
      group('p', 'b')
      const items = engine.unlockPattern('p')
      expect(items).toHaveLength(3)
      expect(members()).toEqual([...items, 'b'].sort())
      expect(engine.getShape('b')!.groupId).toBe('left')
    })

    it('are gone from it when deleted, and one left is no group', () => {
      start([socket('a', 20), socket('b', 40), socket('c', 60)])
      group('a', 'b', 'c')
      removeItems(engine, ['a'])
      expect(members()).toEqual(['b', 'c'])
      removeItems(engine, ['b'])
      expect(members()).toEqual([])
      expect(engine.getShape('c')).not.toHaveProperty('itemGroupId')
      expect(steps).toHaveLength(4)
    })
  })

  it('stays together when a baseplate takes some of its bins along', () => {
    start([], [bin('left', 0), bin('right', 3 * U)])
    engine.addBaseplate({
      id: 'plate',
      name: 'Baseplate 1',
      x: 0,
      y: 2 * U,
      widthUnits: 2,
      depthUnits: 2,
      padding: { left: 0, right: 0, front: 0, back: 0 },
      features: []
    })
    group('left', 'right')
    expect(engine.moveBaseplates(['plate'], 0, -3 * U)).toBe(true)
    expect([engine.getGroup('left')!.y, engine.getGroup('right')!.y]).toEqual([-U, 2 * U])
    expect(members()).toEqual(['left', 'right'])
  })

  describe('joining bins', () => {
    const join = (...ids: string[]): string => {
      const plan = planJoin(engine, ids, U)
      if (plan?.kind !== 'join') throw new Error('these bins should join')
      return joinBins(engine, plan)!
    }

    it('keeps the groups of pockets, and a member outside stays out', () => {
      start(
        [socket('a', 20), socket('b', 50), socket('c', 3 * U + 20)],
        [bin('left', 0), bin('right', 2 * U)]
      )
      engine.addShape(socket('out', 40, 300))
      const id = group('a', 'b', 'out')
      const joined = join('left', 'right')
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'b', 'out'])
      expect([binOf('a'), binOf('b'), binOf('c')]).toEqual([joined, joined, joined])
      expect(binOf('out')).toBeNull()
      expect(steps).toHaveLength(4)
    })

    it('takes no member of a group whose bin is another', () => {
      start(
        [socket('a', 20), socket('far', 5 * U + 20)],
        [bin('left', 0), bin('right', 3 * U), bin('other', 5 * U)]
      )
      engine.addShape(socket('stray', 100))
      group('far', 'stray')
      join('left', 'right')
      // Also with the middle of the two in the joined bin, at 165.
      expect(binOf('stray')).toBeNull()
      expect(binOf('far')).toBe('other')
      expect(members()).toEqual(['far', 'stray'])
    })

    it('takes a member of a group whose bin is one of them', () => {
      start([socket('a', 20)], [bin('left', 0), bin('right', 3 * U)])
      engine.addShape(socket('stray', 100))
      group('a', 'stray')
      const joined = join('left', 'right')
      expect([binOf('a'), binOf('stray')]).toEqual([joined, joined])
    })

    it('offers a hollow bin over a loose member of a group that is elsewhere', () => {
      const bins = [bin('left', 0, { hollow: true }), bin('right', 3 * U)]
      // The middle of the two is in the joined bin, at 165.
      start([socket('far', 5 * U + 20)], [...bins, bin('other', 5 * U)])
      engine.addShape(socket('stray', 100))
      const choices = (): string[] => {
        const plan = planJoin(engine, ['left', 'right'], U)
        return plan?.kind === 'join' ? plan.choices.map(({ key }) => key) : []
      }
      expect(choices()).not.toContain('hollow')
      const id = group('far', 'stray')
      expect(choices()).toContain('hollow')
      // One in no bin goes by its middle, here at 250 and then at 105.
      engine.ungroupItems([id, 'far'])
      engine.addShape(socket('away', 400))
      group('stray', 'away')
      expect(choices()).toContain('hollow')
      engine.translateShapes([{ id: 'away', dx: -290, dy: 0 }])
      expect(choices()).not.toContain('hollow')
    })

    it('puts the joined bin in the group of the first that was in one', () => {
      start([], [bin('left', 0), bin('right', 2 * U), bin('other', 5 * U)])
      group('right', 'other')
      const joined = join('left', 'right')
      expect(members()).toEqual([joined, 'other'].sort())
    })
  })

  describe('splitting a bin', () => {
    /** Split the 4 by 2 bin in the middle, at 84. */
    const split = (): string[] =>
      splitBin(engine, 'wide', { x: [2], y: [] }, DEFAULT_GRIDFINITY_CONFIG)
    const wide = { ...bin('wide', 0, { widthUnits: 4 }), width: 4 * U }
    /** The places on the canvas of what is in each group, by the bin it is in. */
    const byGroup = (): Array<{ id: string; name?: string; at: number[]; bins: unknown[] }> =>
      engine.getItemGroups().map(({ id, name }) => {
        const roots = engine
          .getItemGroupMembers(id)
          .map((member) => engine.getPattern(member)?.sourceId ?? member)
        return {
          id,
          name,
          at: roots.map(x).sort((p, q) => p - q),
          bins: [...new Set(roots.map((root) => binOf(root)))]
        }
      })

    it('leaves each piece a group of its own members, a cut pocket in both', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 60), socket('d', 120)], [wide])
      engine.addToGroup('d', 'wide')
      engine.addShape(socket('cut', 84))
      engine.addToGroup('cut', 'wide')
      engine.addShape(socket('out', 30, 300))
      const id = group('a', 'b', 'c', 'cut', 'd', 'out')
      engine.renameItemGroup(id, 'Sockets')
      const before = steps.length

      const [left, right] = split()

      // Half of the 10 mm pocket on each side of 84.
      const [kept, made] = byGroup()
      expect(kept).toMatchObject({ id, name: 'Sockets', at: [20, 30, 50, 60, 82] })
      expect(new Set(kept.bins)).toEqual(new Set([left, null]))
      expect(made).toMatchObject({ name: 'Sockets', at: [87, 120], bins: [right] })
      expect(steps).toHaveLength(before + 1)
      undo()
      expect(members()).toEqual(['a', 'b', 'c', 'cut', 'd', 'out'])
    })

    it('leaves one member on its own in no group', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 120)], [wide])
      group('a', 'b', 'c')
      split()
      expect(members()).toEqual(['a', 'b'])
      expect(engine.getShape('c')).not.toHaveProperty('itemGroupId')
    })

    it('keeps a pattern in one piece as a member, and the pockets of one that is unlocked', () => {
      start([socket('a', 10), socket('b', 50), socket('c', 60), socket('d', 150)], [wide])
      engine.addPattern(row('p', 'a', 2))
      engine.addPattern(row('q', 'c', 2, 40))
      const id = group('p', 'b', 'q', 'd')
      const [left, right] = split()
      const groups = byGroup()
      expect(groups).toHaveLength(2)
      expect(groups.find((each) => each.id === id)).toMatchObject({
        at: [10, 50, 60],
        bins: [left]
      })
      expect(engine.getItemGroupMembers(id)).toContain('p')
      expect(groups.find((each) => each.id !== id)).toMatchObject({ at: [100, 150], bins: [right] })
    })

    it('leaves the group with the piece that has the most of it', () => {
      start([socket('a', 20), socket('b', 50), socket('c', 100)], [wide])
      engine.addShape(socket('d', 120))
      engine.addShape(socket('e', 150))
      engine.addToGroup('d', 'wide')
      engine.addToGroup('e', 'wide')
      const id = group('a', 'b', 'c', 'd', 'e')
      const [left, right] = split()
      const groups = byGroup()
      expect(groups.find((each) => each.id === id)).toMatchObject({
        at: [100, 120, 150],
        bins: [right]
      })
      expect(groups.find((each) => each.id !== id)).toMatchObject({ at: [20, 50], bins: [left] })
    })

    it('makes a group of a pattern and a pocket in the smaller piece', () => {
      start([socket('a', 10), socket('b', 30), socket('c', 60), socket('d', 100)], [wide])
      engine.addPattern(row('r', 'd', 2))
      engine.addShape(socket('e', 150))
      engine.addToGroup('e', 'wide')
      const id = group('a', 'b', 'c', 'r', 'e')
      split()
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'b', 'c'])
      const other = engine.getItemGroups().find((each) => each.id !== id)!
      expect(engine.getItemGroupMembers(other.id).sort()).toEqual(['e', 'r'])
    })

    it('puts every piece in the group of bins the bin was in', () => {
      start([], [wide, bin('other', 6 * U)])
      const id = group('wide', 'other')
      const pieces = split()
      expect(engine.getItemGroupMembers(id).sort()).toEqual([...pieces, 'other'].sort())
    })
  })

  it('opens a layout with groups as it was, entered by none', () => {
    start([socket('a', 20), socket('b', 50)])
    group('a', 'b')
    doubleClick('a')
    const saved = engine.toSnapshot()
    engine.loadSnapshot(saved)
    expect(engine.toSnapshot()).toEqual(saved)
    expect(engine.selectionFor('a').sort()).toEqual(['a', 'b'])
  })
})
