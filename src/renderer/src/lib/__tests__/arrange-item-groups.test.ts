/**
 * @vitest-environment jsdom
 *
 * Arranging, placing and moving a group of pockets as one (spec 016), on the engine itself.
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
import { arrangeTarget, binFrame } from '@/layout-engine/arrange-target'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import { wholeBlocks } from '@/layout-engine/item-blocks'
import { REFERENCE_POINTS } from '@/layout-engine/position-frame'
import type { ReferencePoint } from '@/layout-engine/position-frame'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { shapeCopies } from '@/lib/pattern-bounds'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import {
  arrangeCommands,
  COPIES_DONT_FIT_TEXT,
  LEAVES_BIN_TEXT,
  POCKETS_DONT_FIT_TEXT,
  runArrangeCommand
} from '../arrange-commands'
import { arrangeBinPockets, planPocketRows } from '../arrange-pockets'
import { binsMissed, moveIntoBin, takeOutOfBins } from '../menu-actions'
import { wholeShapeBounds } from '../pattern-bounds'
import { positionAdjuster, shownPositions } from '../position-adjuster'
import { SHAPE_STYLE } from '../shape-style'
import { planWrapSelection, shapesInBins, wrapSelection } from '../wrap-in-bins'

const U = 42
const TOLERANCE = 0.25

/** A bin of `w` by 2 units with its left edge at `x`, covering y 0..84. */
const bin = (id: string, x: number, w = 2): LayoutGroup => ({
  id,
  x,
  y: 2 * U,
  width: w * U,
  height: 2 * U,
  rotation: 0,
  childIds: [],
  style: { fill: 'transparent', stroke: '#60a5fa', strokeWidth: 1 },
  metadata: { widthUnits: w, depthUnits: 2, heightUnits: 3, hasLip: false, name: id }
})

/** A pocket with its center at (x, y) on the canvas. */
const pocket = (id: string, x: number, y = U, width = 10, height = 10): LayoutShape => ({
  ...SHAPE_STYLE,
  id,
  type: 'rect',
  x,
  y,
  width,
  height,
  groupId: null,
  metadata: { name: id, pocket: { clearance: 0 } }
})

/** Three copies along X, 15 mm apart. */
const row = (id: string, sourceId: string): LayoutPattern => ({
  id,
  sourceId,
  groupId: null,
  axes: [
    {
      direction: { x: 1, y: 0 },
      count: 3,
      spacing: { mode: 'pitch', value: 15, measure: 'center' }
    }
  ]
})

describe('a group of pockets as one', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = createLayoutEngine()
    engine.mount(container)
    engine.createGroup(bin('left', 0))
    engine.createGroup(bin('right', 4 * U))
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  /** Add pockets, each in the bin it is over. */
  const add = (...shapes: LayoutShape[]): void => {
    for (const shape of shapes) {
      engine.addShape(shape)
      const under = engine.getAllGroups().find((g) => shape.x > g.x && shape.x < g.x + g.width)
      if (under && shape.y < 2 * U) engine.addToGroup(shape.id, under.id)
    }
  }
  const group = (...ids: string[]): string => engine.groupItems(ids)!
  /** The center of a pocket on the canvas. */
  const at = (id: string): number[] => {
    const { minX, maxX, minY, maxY } = engine.getShapeBounds(id)!
    return [(minX + maxX) / 2, (minY + maxY) / 2].map((mm) => Math.round(mm * 1000) / 1000)
  }
  const binOf = (...ids: string[]): Array<string | null> =>
    ids.map((id) => engine.getShape(id)!.groupId)
  const target = (...ids: string[]): ReturnType<typeof arrangeTarget> =>
    arrangeTarget(engine, ids, TOLERANCE)
  const run = (command: string, ...ids: string[]): void =>
    runArrangeCommand(engine, ids, command, TOLERANCE)

  describe('align and distribute', () => {
    beforeEach(() => add(pocket('a', 20, 20), pocket('b', 30, 40), pocket('c', 70, 60)))

    it('line up a selected group by the box around it', () => {
      group('a', 'b')
      run('align-right', 'a', 'b', 'c')
      expect([at('a'), at('b'), at('c')]).toEqual([
        [60, 20],
        [70, 40],
        [70, 60]
      ])
    })

    it('count a selected group as one of the three it takes to distribute', () => {
      group('a', 'b')
      expect(target('a', 'b', 'c')!.canDistribute).toBe(false)
      add(pocket('d', 78, 10))
      expect(target('a', 'b', 'c', 'd')!.canDistribute).toBe(true)
      // The gap on each side of c is the same, from 35 to 73.
      run('distribute-horizontal', 'a', 'b', 'c', 'd')
      expect([at('a')[0], at('b')[0], at('c')[0], at('d')[0]]).toEqual([20, 30, 54, 78])
    })

    it('line up the members themselves in a group that is entered', () => {
      group('a', 'b')
      engine.selectIds(['a', 'b'])
      engine.stepIn('a')
      engine.selectIds(['a', 'b'])
      run('align-left', 'a', 'b')
      expect([at('a'), at('b')]).toEqual([
        [20, 20],
        [20, 40]
      ])
    })

    it('line up some members on their own', () => {
      group('a', 'b', 'c')
      run('align-left', 'b', 'c')
      expect([at('a')[0], at('b')[0], at('c')[0]]).toEqual([20, 30, 30])
    })

    it('center one group in its bin, by its copies too', () => {
      add(pocket('p1', 20, 70))
      engine.addPattern(row('p', 'p1'))
      group('a', 'p')
      // From 15 to 55, with the copies.
      const centered = target('a', 'p')!
      expect(centered.kind).toBe('shapeInBin')
      expect(centered.patterned).toBe(true)
      run('align-centerX', 'a', 'p')
      expect([at('a')[0], at('p1')[0]]).toEqual([27, 27])
    })

    it('offer nothing for a pattern on its own, only for its source', () => {
      add(pocket('p1', 20, 70))
      engine.addPattern(row('p', 'p1'))
      expect(target('p')).toBeNull()
      expect(target('p1')).not.toBeNull()
    })

    it('offer nothing for one group in no bin', () => {
      add(pocket('x', 20, 200), pocket('y', 40, 200))
      group('x', 'y')
      expect(target('x', 'y')).toBeNull()
    })
  })

  describe('with a member outside its bin', () => {
    const why = (id: string, ...ids: string[]): string | undefined =>
      arrangeCommands(target(...ids)).find((command) => command.id === id)!.disabledReason

    it('stays in its bin when it is centered, wherever its middle is', () => {
      // The middle of the two is in no bin, and then in the hollow one below.
      add(pocket('a', 20, 20), pocket('out', 20, 200))
      group('a', 'out')
      run('align-centerX', 'left')
      expect([at('a'), at('out')]).toEqual([
        [42, 20],
        [42, 200]
      ])
      expect(binOf('a', 'out')).toEqual(['left', null])
      const below = { ...bin('below', 0), y: 4 * U }
      engine.createGroup({ ...below, metadata: { ...below.metadata, hollow: true } })
      engine.translateShapes([{ id: 'out', dx: -10, dy: 0 }])
      run('align-centerX', 'a', 'out')
      expect([at('a')[0], at('out')[0]]).toEqual([47, 37])
      expect(binOf('a', 'out')).toEqual(['left', null])
    })

    it('stays in its bin when it is distributed there', () => {
      add(pocket('a', 20, 20), pocket('out', 20, 150), pocket('c', 70, 60))
      group('a', 'out')
      engine.createGroup({ ...bin('below', 0), y: 4 * U })
      run('distribute-horizontal', 'left')
      expect(at('a')[0]).not.toBe(20)
      expect(binOf('a', 'out', 'c')).toEqual(['left', null, 'left'])
    })

    it('can’t be centered when that takes a pocket out of the bin, and says so', () => {
      add(pocket('a', 20), pocket('out', 120), pocket('c', 70))
      group('a', 'out')
      // From 15 to 125 it is wider than the bin, and a stays in it: at 42 - 50.
      expect(why('align-centerX', 'left')).toBe(LEAVES_BIN_TEXT.centerX)
      expect(why('align-centerX', 'a', 'out')).toBe(LEAVES_BIN_TEXT.centerX)
      expect(why('align-centerY', 'left')).toBeUndefined()
      run('align-centerX', 'left')
      expect(at('a')[0]).toBe(20)
      engine.ungroupItems(['a'])
      expect(why('align-centerX', 'left')).toBeUndefined()
    })

    it('says which way it was centered when that takes a pocket out of the bin', () => {
      // One above the other: from 15 to 125 it is deeper than the bin, and a goes to 42 - 50.
      add(pocket('a', U, 20), pocket('out', U, 120))
      group('a', 'out')
      expect(binOf('a', 'out')).toEqual(['left', null])
      expect(why('align-centerY', 'left')).toBe(LEAVES_BIN_TEXT.centerY)
      expect(why('align-centerY', 'a', 'out')).toBe(LEAVES_BIN_TEXT.centerY)
      expect(why('align-centerX', 'left')).toBeUndefined()
      // Each button's reason names its own way, and no other.
      expect(LEAVES_BIN_TEXT.centerX).toMatch(/^Centered left to right, /)
      expect(LEAVES_BIN_TEXT.centerY).toMatch(/^Centered front to back, /)
      expect(LEAVES_BIN_TEXT.centerX.replace('left to right', 'front to back')).toBe(
        LEAVES_BIN_TEXT.centerY
      )
    })

    it('can be centered though it is wider than the bin, while what is cut stays in it', () => {
      add(pocket('a', 30), pocket('p1', 40, 60), pocket('out', 110))
      engine.addPattern(row('p', 'p1'))
      group('a', 'p', 'out')
      expect(why('align-centerX', 'left')).toBeUndefined()
      run('align-centerX', 'left')
      expect([at('a')[0], at('p1')[0], at('out')[0]]).toEqual([2, 12, 82])
      expect(binOf('a', 'p1')).toEqual(['left', 'left'])
    })

    it('can’t be centered when that takes one copy of a pattern out of the bin', () => {
      // From 15 to 125, so all of it goes 28 to the left, and the first of the copies is at -8.
      add(pocket('p1', 20), pocket('out', 120, 60))
      engine.addPattern(row('p', 'p1'))
      group('p', 'out')
      expect(binOf('p1', 'out')).toEqual(['left', null])
      expect(why('align-centerX', 'left')).toBe(LEAVES_BIN_TEXT.centerX)
      expect(why('align-centerX', 'p', 'out')).toBe(LEAVES_BIN_TEXT.centerX)
      expect(why('align-centerY', 'left')).toBeUndefined()
    })

    it('can be centered when a copy that was outside the bin already stays there', () => {
      // The copies are at -2, 13 and 28, and go 17 to the right, to 45.
      add(pocket('p1', 13), pocket('b', 60, 60))
      const pattern = row('p', 'p1')
      engine.addPattern(pattern)
      group('p', 'b')
      engine.translateShapes([{ id: 'p1', dx: -15, dy: 0 }])
      expect(binOf('p1', 'b')).toEqual(['left', 'left'])
      expect(why('align-centerX', 'left')).toBeUndefined()
    })

    it('can’t be spaced side by side when the group is too wide, whatever its pockets’ width', () => {
      // The bin's two pockets are 10 wide each. The group is 110, from 15 to 125.
      add(pocket('a', 20), pocket('out', 120), pocket('c', 70, 60))
      group('a', 'out')
      expect(binOf('a', 'out', 'c')).toEqual(['left', null, 'left'])
      expect(why('distribute-horizontal', 'left')).toBe(POCKETS_DONT_FIT_TEXT.horizontal)
      expect(why('distribute-vertical', 'left')).toBeUndefined()
      // A smaller group turns it back on, with every pocket as wide as it was.
      engine.translateShapes([{ id: 'out', dx: -60, dy: 0 }])
      expect(why('distribute-horizontal', 'left')).toBeUndefined()
    })

    it('can’t be centered with a pattern wider than the bin', () => {
      add(pocket('a', 40), pocket('p1', 10, 60))
      const pattern = row('p', 'p1')
      const [axis] = pattern.axes
      engine.addPattern({ ...pattern, axes: [{ ...axis, count: 7 }] })
      group('a', 'p')
      expect(why('align-centerX', 'left')).toBe(COPIES_DONT_FIT_TEXT.centerX)
    })
  })

  describe('with its bin selected', () => {
    it('is centered with its member outside the bin', () => {
      add(pocket('a', 30), pocket('out', 95))
      group('a', 'out')
      expect(binOf('a', 'out')).toEqual(['left', null])
      expect(target('left')!.canDistribute).toBe(false)
      run('align-centerX', 'left')
      expect([at('a')[0], at('out')[0]]).toEqual([9.5, 74.5])
      expect(binOf('a', 'out')).toEqual(['left', 'left'])
    })

    it('goes in the rows as one', () => {
      add(pocket('a', 20, 20), pocket('b', 35, 30), pocket('c', 60, 60), pocket('d', 65, 65))
      group('a', 'b')
      expect(arrangeBinPockets(engine, 'left', true, TOLERANCE)!.left).toEqual([])
      const [ax, ay] = at('a')
      const [bx, by] = at('b')
      expect(bx - ax).toBeCloseTo(15)
      expect(by - ay).toBeCloseTo(10)
      expect(binOf('a', 'b', 'c', 'd')).toEqual(['left', 'left', 'left', 'left'])
      // The box around the group keeps clear of the others.
      const box = { minX: ax - 5, maxX: bx + 5, minY: ay - 5, maxY: by + 5 }
      for (const id of ['c', 'd']) {
        const other = engine.getShapeBounds(id)!
        const isClear =
          other.minX >= box.maxX ||
          other.maxX <= box.minX ||
          other.minY >= box.maxY ||
          other.maxY <= box.minY
        expect(isClear, id).toBe(true)
      }
    })

    it('goes beside the bin as one when it has no room, with its name', () => {
      add(pocket('a', 10), pocket('c', 40), pocket('out', 110))
      const id = group('a', 'out')
      engine.renameItemGroup(id, 'Sockets')
      // From 5 to 115 it is wider than the bin, and its middle is in it.
      engine.translateShapes([{ id: 'out', dx: -30, dy: 0 }])
      engine.updateShape('out', { width: 50 })
      expect(binOf('a', 'out')).toEqual(['left', 'left'])
      const result = arrangeBinPockets(engine, 'left', false, TOLERANCE)!
      expect(result.left).toEqual(['Sockets'])
      expect(binOf('a', 'c', 'out')).toEqual([null, 'left', null])
      expect(at('out')[0] - at('a')[0]).toBe(70)
      expect(engine.getShapeBounds('a')!.minX).toBeGreaterThan(2 * U)
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'out'])
    })

    it('leaves the place of its member outside to a pocket with no room', () => {
      add(pocket('a', 60), pocket('tall', 30, U, 10, 100), pocket('out', 95))
      group('a', 'out')
      expect(arrangeBinPockets(engine, 'left', false, TOLERANCE)!.left).toEqual(['tall'])
      expect(binOf('a', 'out')).toEqual(['left', 'left'])
      expect(engine.getShapeBounds('tall')!.minX).toBeGreaterThan(84)
      expect(engine.getShapeBounds('tall')!.minX).toBeLessThan(90)
    })

    it('is not turned to fit', () => {
      const frame = { minX: 0, minY: 0, maxX: 20, maxY: 60 }
      const wide = { id: 'wide', minX: 0, minY: 0, maxX: 50, maxY: 10 }
      expect(planPocketRows([wide], frame, 1, true).placements).toMatchObject([{ turned: true }])
      expect(planPocketRows([{ ...wide, isGroup: true }], frame, 1, true).left).toEqual(['wide'])
      // One that can be turned still fits after one of the same size that can't.
      const plan = planPocketRows([{ ...wide, id: 'g', isGroup: true }, wide], frame, 1, true)
      expect([plan.left, plan.placements.map(({ id }) => id)]).toEqual([['g'], ['wide']])
    })
  })

  describe('moving to a bin and out of it', () => {
    it('takes the whole group, whichever members are selected', () => {
      add(pocket('a', 20, 20), pocket('b', 30, 40))
      const id = group('a', 'b')
      moveIntoBin(engine, wholeBlocks(engine, ['b']), engine.getGroup('right')!, TOLERANCE)
      // The middle of the bin is at 210, 42.
      expect([at('a'), at('b')]).toEqual([
        [205, 32],
        [215, 52]
      ])
      expect(binOf('a', 'b')).toEqual(['right', 'right'])
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'b'])

      takeOutOfBins(engine, wholeBlocks(engine, ['a']), engine.getAllGroups())
      expect(binOf('a', 'b')).toEqual([null, null])
      expect(engine.getShapeBounds('a')!.minX).toBeGreaterThan(6 * U)
      expect(at('b')[0] - at('a')[0]).toBe(10)
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'b'])
    })

    it('keeps a group together when it goes with others that are far from it', () => {
      add(pocket('a', 20, 20), pocket('b', 30, 40), pocket('far', 20, 400))
      group('a', 'b')
      moveIntoBin(engine, wholeBlocks(engine, ['a', 'far']), engine.getGroup('right')!, TOLERANCE)
      expect([at('a'), at('b'), at('far')]).toEqual([
        [205, 32],
        [215, 52],
        [210, 42]
      ])
    })

    it('takes it to the bin that is named, also when some of it stays over the old one', () => {
      // Centered in the right bin, a is still over the left one.
      add(pocket('a', 60), pocket('b', 160), pocket('c', 320))
      group('a', 'b', 'c')
      expect(binOf('a', 'b', 'c')).toEqual(['left', null, null])
      moveIntoBin(engine, wholeBlocks(engine, ['a']), engine.getGroup('right')!, TOLERANCE)
      expect([at('a')[0], at('b')[0], at('c')[0]]).toEqual([80, 180, 340])
      expect(binOf('a', 'b', 'c')).toEqual([null, 'right', null])
    })

    it('takes it to the bin that is named when it is in the middle of it already', () => {
      add(pocket('a', 70), pocket('c', 350))
      engine.addShape(pocket('b', 210))
      group('a', 'b', 'c')
      expect(binOf('a', 'b', 'c')).toEqual(['left', null, null])
      moveIntoBin(engine, wholeBlocks(engine, ['a']), engine.getGroup('right')!, TOLERANCE)
      expect(at('b')[0]).toBe(210)
      expect(binOf('a', 'b', 'c')).toEqual([null, 'right', null])
    })

    it('is not for a bin that none of it would be cut in', () => {
      add(pocket('a', 20), pocket('out', 320))
      const missed = (...ids: string[]): string[] => [
        ...binsMissed(engine, wholeBlocks(engine, ids), engine.getAllGroups(), TOLERANCE)
      ]
      // On their own both go to the middle.
      expect(missed('a', 'out')).toEqual([])
      group('a', 'out')
      expect(missed('a')).toEqual(['left', 'right'])
      // 150 to each side of the middle, and one more near it.
      engine.addShape(pocket('b', 160, 60))
      expect(missed('a', 'b')).toEqual(['left', 'right'])
      engine.groupItems(['a', 'b'])
      expect(missed('a')).toEqual([])
    })

    it('keeps pockets without copies as they are arranged up to the size of the bin', () => {
      // 83 wide together, in a bin of 84 with less than 82 between its walls.
      add(pocket('a', 6, 20), pocket('b', 79, 20))
      const right = engine.getGroup('right')!
      const { minX, maxX } = binFrame(right, 0, TOLERANCE)
      expect(maxX - minX).toBeLessThan(82)
      moveIntoBin(engine, wholeBlocks(engine, ['a', 'b']), right, TOLERANCE)
      expect([at('a'), at('b')]).toEqual([
        [173.5, 42],
        [246.5, 42]
      ])
    })

    describe('for a pocket with copies', () => {
      /** Repeat the pocket `p1`: `p` holds it, `q` repeats `p`, and `r` repeats `q`. */
      const repeat = (levels: number, way: 1 | -1, spacing: number): void => {
        const [axis] = row('p', 'p1').axes
        const along = (x: number, y: number, count: number, value: number): typeof axis => ({
          ...axis,
          direction: { x, y },
          count,
          spacing: { mode: 'pitch', value, measure: 'center' }
        })
        add(pocket('p1', 20, 20))
        const all = [
          { ...row('p', 'p1'), axes: [along(way, 0, 3, spacing)] },
          { ...row('q', 'p'), axes: [along(0, way, 2, spacing)] },
          { ...row('r', 'q'), axes: [along(way, 0, 2, spacing * 2.6)] }
        ]
        for (const pattern of all.slice(0, levels)) engine.addPattern(pattern)
      }
      /** The box around the pocket and all its copies. */
      const whole = (): { minX: number; maxX: number; minY: number; maxY: number } =>
        wholeShapeBounds(engine, ['p1']).get('p1')!
      const bins = (): Array<string | null> => [
        ...binOf('p1'),
        ...engine.getPatterns().map((pattern) => pattern.groupId)
      ]
      const routes = ([1, 2, 3] as const).flatMap((levels) =>
        ([1, -1] as const).flatMap((way) =>
          ['p1', ...['p', 'q', 'r'].slice(0, levels)].map((id) => [levels, way, id] as const)
        )
      )

      it.each([1, -1] as const)('keeps the pocket in the middle of copies both ways: %i', (way) => {
        const [axis] = row('p', 'p1').axes
        const along = (x: number, count: number, value: number): (typeof axis)[] => [
          { ...axis, direction: { x, y: 0 }, count, spacing: { mode: 'pitch', value, measure: 'center' } } // prettier-ignore
        ]
        add(pocket('p1', 20, 20))
        engine.addPattern({ ...row('p', 'p1'), axes: along(-way, 3, 15) })
        engine.addPattern({ ...row('q', 'p'), axes: along(way, 2, 200) })
        moveIntoBin(engine, wholeBlocks(engine, ['p1']), engine.getGroup('right')!, TOLERANCE)
        // By the middle of them all, the pocket would be at a wall and the only one in the bin.
        expect(at('p1')).toEqual([210, 42])
        expect(binOf('p1')).toEqual(['right'])
      })

      it.each(routes)('takes all of them: levels %i, way %i, by %s', (levels, way, id) => {
        repeat(levels, way, 15)
        add(pocket('other', 60, 70))
        moveIntoBin(engine, wholeBlocks(engine, [id]), engine.getGroup('right')!, TOLERANCE)
        let { minX, maxX, minY, maxY } = whole()
        // In the middle of the bin, which covers 168 to 252 and 0 to 84, and so inside it.
        expect((minX + maxX) / 2).toBeCloseTo(210, 6)
        expect((minY + maxY) / 2).toBeCloseTo(42, 6)
        expect([minX >= 168, maxX <= 252]).toEqual([true, true])
        expect(new Set(bins())).toEqual(new Set(['right']))

        const height = at('p1')[1]
        takeOutOfBins(engine, wholeBlocks(engine, [id]), engine.getAllGroups())
        ;({ minX, maxX, minY, maxY } = whole())
        expect(minX, 'the first of them, 10 past the last bin').toBeCloseTo(262, 6)
        expect(at('p1')[1]).toBe(height)
        expect(new Set(bins())).toEqual(new Set([null]))
        expect([at('other'), ...binOf('other')]).toEqual([[60, 70], 'left'])
      })

      it.each(routes)(
        'keeps the pocket in the bin when they don’t fit: levels %i, way %i, by %s',
        (levels, way, id) => {
          repeat(levels, way, 60)
          const right = engine.getGroup('right')!
          const revision = engine.getRevision()
          moveIntoBin(engine, wholeBlocks(engine, [id]), right, TOLERANCE)
          expect(engine.getRevision(), 'one change').toBe(revision + 1)
          // Against the inside of the wall that its copies go away from.
          const inside = binFrame(right, 0, TOLERANCE)
          expect(inside.minX).toBeGreaterThan(169)
          const { minX, maxX } = engine.getShapeBounds('p1')!
          if (way === 1) expect(minX).toBeCloseTo(inside.minX, 6)
          else expect(maxX).toBeCloseTo(inside.maxX, 6)
          expect(new Set(bins())).toEqual(new Set(['right']))
        }
      )

      it('leaves room for the clearance beside the wall', () => {
        repeat(1, 1, 60)
        engine.updateShape('p1', { metadata: { name: 'p1', pocket: { clearance: 0.5 } } })
        const right = engine.getGroup('right')!
        moveIntoBin(engine, wholeBlocks(engine, ['p']), right, TOLERANCE)
        const { minX } = binFrame(right, 0.5, TOLERANCE)
        expect(minX).toBeGreaterThan(binFrame(right, 0, TOLERANCE).minX)
        expect(engine.getShapeBounds('p1')!.minX).toBeCloseTo(minX, 6)
      })

      it('goes by a pocket as it is turned', () => {
        repeat(1, 1, 60)
        engine.updateShape('p1', { width: 30, rotation: 90 })
        const right = engine.getGroup('right')!
        moveIntoBin(engine, wholeBlocks(engine, ['p']), right, TOLERANCE)
        const { minX, maxX } = engine.getShapeBounds('p1')!
        expect(maxX - minX).toBeCloseTo(10, 6)
        expect(minX).toBeCloseTo(binFrame(right, 0, TOLERANCE).minX, 6)
      })

      it('keeps pockets as they are arranged when only their copies don’t fit', () => {
        repeat(1, 1, 60)
        add(pocket('p2', 20, 50))
        engine.addPattern({ ...engine.getPattern('p')!, id: 'q', sourceId: 'p2' })
        const right = engine.getGroup('right')!
        moveIntoBin(engine, wholeBlocks(engine, ['p', 'q']), right, TOLERANCE)
        const [first, second] = [at('p1'), at('p2')]
        expect([first[1], second[1]]).toEqual([27, 57])
        // Both against the inside of the wall, 5 to their centers.
        expect(first[0]).toBeCloseTo(binFrame(right, 0, TOLERANCE).minX + 5, 3)
        expect(first[0]).toBe(second[0])
        expect(binOf('p1', 'p2')).toEqual(['right', 'right'])
      })

      it('takes one with another pocket as they are arranged when all of it fits', () => {
        repeat(1, 1, 15)
        add(pocket('other', 20, 50))
        const right = engine.getGroup('right')!
        moveIntoBin(engine, wholeBlocks(engine, ['p', 'other']), right, TOLERANCE)
        // Together they cover 15 to 55 and 15 to 55.
        expect([at('p1'), at('other')]).toEqual([
          [195, 27],
          [195, 57]
        ])
        takeOutOfBins(engine, wholeBlocks(engine, ['p', 'other']), engine.getAllGroups())
        expect([at('p1'), at('other')]).toEqual([
          [267, 27],
          [267, 57]
        ])
      })

      it('puts each in the middle on its own when they don’t fit together', () => {
        repeat(1, 1, 15)
        // The pockets alone are 90 wide together.
        engine.addShape(pocket('other', 100, 20))
        engine.translateShapes([{ id: 'p1', dx: 0, dy: 1 }])
        const right = engine.getGroup('right')!
        moveIntoBin(engine, wholeBlocks(engine, ['p', 'other']), right, TOLERANCE)
        expect([at('p1'), at('other')]).toEqual([
          [195, 42],
          [210, 42]
        ])
      })
    })

    it('takes a pocket out that is as far to the right as it would go', () => {
      // The last bin ends at 252, and the pocket starts 10 past it. In a bin, its place is from the
      // middle of the bin.
      engine.addShape({ ...pocket('far', 267 - U, 20 - U), groupId: 'left' })
      expect([at('far'), binOf('far')]).toEqual([[267, 20], ['left']])
      takeOutOfBins(engine, wholeBlocks(engine, ['far']), engine.getAllGroups())
      expect([at('far'), binOf('far')]).toEqual([[267, 20], [null]])
    })

    it('takes a group with a pattern out by the first of its copies', () => {
      add(pocket('a', 20, 20), pocket('p1', 60, 60))
      const pattern = row('p', 'p1')
      const [axis] = pattern.axes
      // Its copies go left, to 30.
      engine.addPattern({ ...pattern, axes: [{ ...axis, direction: { x: -1, y: 0 } }] })
      group('a', 'p')
      takeOutOfBins(engine, wholeBlocks(engine, ['p']), engine.getAllGroups())
      expect(binOf('a', 'p1')).toEqual([null, null])
      expect(at('p1')[0] - at('a')[0]).toBe(40)
    })
  })

  describe('putting it in a new bin', () => {
    const config = DEFAULT_GRIDFINITY_CONFIG

    it('takes one bin for all of it, however far apart its members are', () => {
      add(pocket('a', 20, 300), pocket('b', 220, 300))
      expect(planWrapSelection(engine, ['a', 'b'], config)!.bins).toHaveLength(2)
      const id = group('a', 'b')
      const plan = wrapSelection(engine, ['a'], config)!
      expect(plan.bins).toHaveLength(1)
      expect(shapesInBins(plan, plan.bins)).toBe(2)
      const [added] = engine.getSelectedIds()
      expect(binOf('a', 'b')).toEqual([added, added])
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['a', 'b'])
    })

    it('moves all of it to where there is room for the bin', () => {
      // Its bin would be on the two that are there.
      add(pocket('a', 90, 20), pocket('b', 150, 20))
      group('a', 'b')
      const plan = wrapSelection(engine, ['b'], config)!
      expect(plan.bins[0].dx !== 0 || plan.bins[0].dy !== 0).toBe(true)
      const [added] = engine.getSelectedIds()
      expect(binOf('a', 'b')).toEqual([added, added])
      expect(at('b')[0] - at('a')[0]).toBeCloseTo(60)
    })

    it('is for the pocket of a pattern on its own, not for the pattern', () => {
      add(pocket('p1', 20, 300))
      engine.addPattern(row('p', 'p1'))
      expect(planWrapSelection(engine, ['p'], config)).toBeNull()
      expect(planWrapSelection(engine, ['p1'], config)!.bins).toHaveLength(1)
    })

    it('is not for a group that has a bin', () => {
      add(pocket('a', 30), pocket('out', 95))
      group('a', 'out')
      expect(planWrapSelection(engine, ['out'], config)).toBeNull()
    })
  })

  describe('X and Y', () => {
    const show = (
      ids: string[],
      frame: 'canvas' | 'bin' = 'canvas',
      point: ReferencePoint = 'center'
    ): ReturnType<typeof shownPositions>[number] =>
      shownPositions(engine, wholeBlocks(engine, ids), { frame, point })[0]
    const type = (ids: string[], axis: 'x' | 'y', value: number, frame: 'canvas' | 'bin'): void => {
      const adjuster = positionAdjuster(engine, () => ({ frame, point: 'center' }))
      adjuster.adjust(wholeBlocks(engine, ids), axis, value, 'typed')
      adjuster.commit(axis)
    }

    const near = (x: number, y: number): unknown => ({
      x: expect.closeTo(x, 6),
      y: expect.closeTo(y, 6)
    })

    beforeEach(() => {
      add(pocket('a', 20, 20), pocket('b', 40, 50))
      group('a', 'b')
    })

    it('are of the box around the group, Y up', () => {
      expect(show(['a', 'b']).shown).toEqual(near(30, -35))
      expect(show(['a', 'b'], 'canvas', 'bottom-left').shown).toEqual(near(15, -55))
      // The bin's lower left corner is at 0, 84.
      expect(show(['a', 'b'], 'bin').shown).toEqual(near(30, 49))
      expect(show(['a', 'b'], 'canvas').limits).toBeNull()
      // Until b, or a the other way, is the last to leave: past both edges of the bin.
      expect(show(['a', 'b'], 'bin').limits).toEqual({ min: near(-10, -15), max: near(94, 99) })
    })

    it('move all of it together', () => {
      type(['a', 'b'], 'x', 50, 'bin')
      expect([at('a'), at('b')]).toEqual([
        [40, 20],
        [60, 50]
      ])
      type(['a', 'b'], 'y', -40, 'canvas')
      expect([at('a'), at('b')]).toEqual([
        [40, 25],
        [60, 55]
      ])
      expect(binOf('a', 'b')).toEqual(['left', 'left'])
    })

    describe('of the bin, with its middle outside', () => {
      const step = (axis: 'x' | 'y', by: number): void => {
        const { shown, limits } = show(['c'], 'bin')
        const to = shown[axis] + by
        type(['c'], axis, Math.min(limits!.max[axis], Math.max(limits!.min[axis], to)), 'bin')
      }

      beforeEach(() => {
        add(pocket('c', 20, 20), pocket('out', 20, 200))
        group('c', 'out')
      })

      it('go as far as the pocket that is cut, and a step is a step', () => {
        // Its middle is at 110, below the bin, which ends at 84. c can go up by 20 and down by 64.
        const { shown, limits } = show(['c'], 'bin')
        expect(shown).toEqual(near(20, -26))
        expect(limits).toEqual({ min: near(0, -90), max: near(84, -6) })
        step('y', 1)
        expect([at('c')[1], at('out')[1]]).toEqual([19, 199])
        expect(binOf('c', 'out')).toEqual(['left', null])
        step('y', -10)
        expect([at('c')[1], at('out')[1]]).toEqual([29, 209])
        step('x', 1)
        expect(at('c')).toEqual([21, 29])
        step('y', -500)
        expect(at('c')[1]).toBe(84)
        expect(binOf('c', 'out')).toEqual(['left', null])
      })

      it.each(REFERENCE_POINTS)('go as far whichever point they are of: %s', (point) => {
        const { shown, limits } = show(['c'], 'bin', point)
        expect(limits!.min.y - shown.y).toBeCloseTo(-64, 6)
        expect(limits!.max.y - shown.y).toBeCloseTo(20, 6)
      })

      // `by` is the way that brings the middle closer to the bin.
      it.each([
        ['x', 'left', -300, 42, 1],
        ['x', 'right', 700, 42, -1],
        ['y', 'above', 42, -300, -1],
        ['y', 'below', 42, 400, 1]
      ] as const)('go back in %s to where they were, with the rest %s', (axis, _, x, y, by) => {
        add(pocket('mid', 42, 42))
        engine.addShape(pocket('rest', x, y))
        engine.groupItems(['mid', 'rest'])
        const start = [at('mid'), at('rest')]
        const { shown } = show(['mid'], 'bin')
        for (const to of [by * 5, by * -5, 0]) {
          type(['mid'], axis, shown[axis] + to, 'bin')
          expect(show(['mid'], 'bin').shown[axis]).toBeCloseTo(shown[axis] + to, 6)
          expect(binOf('mid', 'rest')).toEqual(['left', null])
        }
        expect([at('mid'), at('rest')]).toEqual(start)
        // Nothing else has moved.
        expect([at('a'), at('c')]).toEqual([
          [20, 20],
          [20, 20]
        ])
      })

      it('go as far as the last copy of a pattern that is cut', () => {
        // Copies at 60, 75 and 90, the last outside the bin, and the middle at 172.5.
        add(pocket('p1', 60, 60))
        engine.addPattern(row('p', 'p1'))
        engine.addShape(pocket('far', 285, 60))
        engine.groupItems(['p', 'far'])
        const { shown, limits } = show(['p'], 'bin')
        expect(shown.x).toBeCloseTo(172.5, 6)
        // Each is 10 wide. The first can go until its left edge is at the right wall, at 84, and
        // the second until its right edge is at the left one.
        expect(limits!.max.x - shown.x).toBeCloseTo(29, 2)
        expect(limits!.min.x - shown.x).toBeCloseTo(-80, 2)
      })

      it.each([
        ['x', 1],
        ['x', -1],
        ['y', 1],
        ['y', -1]
      ] as const)('keep one copy over the edge at the end of %s, way %i', (axis, way) => {
        const pattern = row('p', 'p1')
        const direction = axis === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 }
        add(pocket('p1', 42, 42))
        engine.addPattern({ ...pattern, axes: [{ ...pattern.axes[0], direction }] })
        // So far that the middle never gets to the bin.
        engine.addShape(pocket('far', 3000, 3000))
        engine.groupItems(['p', 'far'])
        for (let i = 0; i < 4; i++) {
          type(['p'], axis, show(['p'], 'bin').shown[axis] + way * 1000, 'bin')
          expect(binOf('p1', 'far')).toEqual(['left', null])
        }
        const [{ boxes }] = shapeCopies(engine, ['p1'])
        const over = boxes.map(({ minX, maxX, minY, maxY }) =>
          Math.min(maxX, 84 - minX, maxY, 84 - minY)
        )
        expect(over).toHaveLength(3)
        expect(Math.max(...over)).toBeCloseTo(0.001, 5)
      })

      it('do not count a pocket that only reaches over the edge', () => {
        // Its center is outside, so it leaves the bin as soon as it moves. The first copy of the
        // pattern is 1 over the edge.
        engine.addShape(pocket('p1', 88, 60))
        engine.addPattern(row('p', 'p1'))
        engine.addShape(pocket('wide', 100, 20, 40))
        engine.addToGroup('p1', 'left')
        engine.addToGroup('wide', 'left')
        engine.addShape(pocket('far', 313, 60))
        engine.groupItems(['p', 'wide', 'far'])
        const { shown, limits } = show(['p'], 'bin')
        expect(limits!.max.x - shown.x).toBeCloseTo(1, 2)
        type(['p'], 'x', 1000, 'bin')
        expect(binOf('p1')).toEqual(['left'])
      })

      it('go as far as the last copy that reaches the bin when no center is in it', () => {
        // The bin ends at 84. The copies are 10 wide, at 88, 103 and 118: the first is 1 over it.
        engine.addShape(pocket('p1', 88, 60))
        engine.addPattern(row('p', 'p1'))
        engine.addToGroup('p1', 'left')
        engine.addShape(pocket('far', 313, 60))
        engine.groupItems(['p', 'far'])
        expect(binOf('p1', 'far')).toEqual(['left', null])
        const { shown, limits } = show(['p'], 'bin')
        expect(shown.x).toBeCloseTo(200.5, 6)
        expect(limits!.max.x - shown.x).toBeCloseTo(1, 2)
        // At 195 the center of the first is in the bin.
        for (const to of [199, 200.5, 195, 200.5, 1000, 0]) {
          type(['p'], 'x', to, 'bin')
          if (to === 200.5) expect(at('p1')).toEqual([88, 60])
          expect(binOf('p1', 'far'), `at ${to}`).toEqual(['left', null])
        }
      })

      it.each(['x', 'y'] as const)('go on past 0 in %s with the middle on the edge', (axis) => {
        // The middle of these on the edge is at 0 or a rounding error from it.
        for (let i = 1; i < 60; i++) {
          const [near, far] = [i * 0.7 + 0.1, 0.3 * i + 7.7]
          engine.addShape(axis === 'x' ? pocket('m', near, 42) : pocket('m', 42, 84 - near))
          engine.addToGroup('m', 'left')
          engine.addShape(axis === 'x' ? pocket('n', -far, 42) : pocket('n', 42, 84 + far))
          engine.groupItems(['m', 'n'])
          type(['m'], axis, 0, 'bin')
          // The last is where the center of m is on the edge.
          const end = (near + far) / -2
          for (const to of [-1, 0, -1000]) {
            type(['m'], axis, to, 'bin')
            const { shown } = show(['m'], 'bin')
            expect(shown[axis], `${near} and ${-far}`).toBeCloseTo(Math.max(to, end), 6)
            expect(binOf('m', 'n')).toEqual(['left', null])
          }
          engine.removeShape('m')
          engine.removeShape('n')
        }
      })

      it('are no change when they stop where the group is', () => {
        const recorded = vi.spyOn(engine, 'translateShapes')
        for (let i = 1; i < 30; i++) {
          // Decimals, where the way there and back can be a rounding error off.
          type(['c'], 'y', -26 - i * 0.7, 'bin')
          expect(recorded, 'one change').toHaveBeenCalledTimes(1)
          type(['c'], 'y', show(['c'], 'bin').shown.y, 'bin')
          expect(recorded).toHaveBeenCalledTimes(1)
          // To the end of the range, and again, which is where it is.
          type(['c'], 'y', 1000, 'bin')
          recorded.mockClear()
          type(['c'], 'y', 1000, 'bin')
          expect(recorded).not.toHaveBeenCalled()
        }
      })

      it('go there and back in one scrub, with no change', () => {
        const recorded = vi.spyOn(engine, 'translateShapes')
        const { shown } = show(['c'], 'bin')
        const adjuster = positionAdjuster(engine, () => ({ frame: 'bin', point: 'center' }))
        for (const by of [3, -8, 0]) {
          adjuster.adjust(wholeBlocks(engine, ['c']), 'y', shown.y + by, 'stepped')
          expect(at('c')[1]).toBe(20 - by)
        }
        adjuster.commit('y')
        expect(recorded).not.toHaveBeenCalled()
      })

      it.each([
        ['down and left', -60, 200, { min: near(-60, -90), max: near(64, 34) }],
        ['up and right', 130, -200, { min: near(15, 90), max: near(139, 214) }]
      ] as const)('go as far as the last of those that are cut, with one %s', (_, x, y, range) => {
        engine.translateShapes([{ id: 'out', dx: x - 20, dy: y - 200 }])
        add(pocket('d', 60, 60))
        engine.groupItems(['c', 'out', 'd'])
        expect(binOf('c', 'd', 'out')).toEqual(['left', 'left', null])
        expect(show(['c'], 'bin').limits).toEqual(range)
      })

      it('end where nothing of it would be cut any more', () => {
        type(['c'], 'y', 40, 'bin')
        expect(at('c')[1]).toBe(0)
        expect(binOf('c', 'out')).toEqual(['left', null])
        // On the canvas it can go anywhere.
        type(['c'], 'y', -42, 'canvas')
        expect(binOf('c', 'out')).toEqual([null, null])
      })
    })

    it.each([
      ['a group', 'a'],
      ['a pocket', 'c']
    ])('are no change when typed again as shown in the other frame: %s', (_, id) => {
      add(pocket('c', 200))
      const recorded = vi.spyOn(engine, 'translateShapes')
      for (let i = 1; i < 30; i++) {
        // In the bin on the right, which starts at 168.
        type([id], 'x', Math.round(1900 + i * 7) / 10, 'canvas')
        expect(binOf(id)).toEqual(['right'])
        recorded.mockClear()
        const { x } = show([id], 'bin').shown
        type([id], 'x', Math.round(x * 10) / 10, 'bin')
        expect(recorded, `${x}`).not.toHaveBeenCalled()
      }
    })

    it('keep the last pocket that is cut in its bin when they are of the bin', () => {
      type(['a', 'b'], 'x', 500, 'bin')
      expect([at('a')[0], at('b')[0]]).toEqual([84, 104])
      expect(binOf('a', 'b')).toEqual(['left', null])
      // On the canvas it can go anywhere, here to the other bin.
      type(['a', 'b'], 'x', 210, 'canvas')
      expect(binOf('a', 'b')).toEqual(['right', 'right'])
    })

    it('can go back to a value they just had, with the middle outside the bin', () => {
      // The bin covers 0 to 84. The middle of the two, at 90, is 6 below it.
      add(pocket('c', 60, 70), pocket('out', 60, 110))
      group('c', 'out')
      expect(show(['c'], 'bin').shown.y).toBeCloseTo(-6, 6)
      type(['c'], 'y', 10, 'bin')
      expect(show(['c'], 'bin').shown.y).toBeCloseTo(10, 6)
      type(['c'], 'y', -6, 'bin')
      expect(show(['c'], 'bin').shown.y).toBeCloseTo(-6, 6)
      expect([at('c'), at('out')]).toEqual([
        [60, 70],
        [60, 110]
      ])
      expect(binOf('c', 'out')).toEqual(['left', null])
    })

    it('go into the bin and back in one scrub, with no change', () => {
      add(pocket('c', 60, 70), pocket('out', 60, 110))
      group('c', 'out')
      const recorded = vi.spyOn(engine, 'translateShapes')
      const adjuster = positionAdjuster(engine, () => ({ frame: 'bin', point: 'center' }))
      for (const to of [-3, 0, 4, 1, -2, -6]) {
        // The field stops at the limits as they are at each step.
        const { min, max } = show(['c'], 'bin').limits!
        expect(min.y, `before ${to}`).toBeLessThan(-6)
        const value = Math.min(max.y, Math.max(min.y, to))
        adjuster.adjust(wholeBlocks(engine, ['c']), 'y', value, 'stepped')
        expect(show(['c'], 'bin').shown.y).toBeCloseTo(to, 6)
      }
      adjuster.commit('y')
      expect([at('c')[1], at('out')[1]]).toEqual([70, 110])
      expect(recorded).not.toHaveBeenCalled()
    })

    it('take the middle of a group out of its bin, as far as the last pocket that is cut', () => {
      type(['a', 'b'], 'y', 90, 'bin')
      expect(show(['a', 'b'], 'bin').shown.y).toBeCloseTo(90, 6)
      expect(binOf('a', 'b')).toEqual([null, 'left'])
      // b is the lower one, and stops with its center on the upper edge.
      type(['a', 'b'], 'y', 1000, 'bin')
      expect([at('a')[1], at('b')[1]]).toEqual([-30, 0])
      expect(binOf('a', 'b')).toEqual([null, 'left'])
      // With both cut again, the other way it is a, on the lower edge.
      type(['a', 'b'], 'y', 49, 'bin')
      expect(binOf('a', 'b')).toEqual(['left', 'left'])
      type(['a', 'b'], 'y', -1000, 'bin')
      expect([at('a')[1], at('b')[1]]).toEqual([84, 114])
      expect(binOf('a', 'b')).toEqual(['left', null])
    })

    // Each goes to both ends of its range, and between them.
    it.each([
      ['x', 'inside the bin', 'a', [-10, 0, 50, 84, 94]],
      ['y', 'inside the bin', 'a', [-15, 0, 50, 84, 99]],
      ['x', 'partly outside', 'c', [20, 50, 84, 104]],
      ['y', 'partly outside', 'c', [-20, 0, 10, 64]]
    ] as const)('can go back in %s after any move, from %s', (axis, _, id, values) => {
      add(pocket('c', 20, 70), pocket('out', 60, 110))
      group('c', 'out')
      const start = show([id], 'bin').shown[axis]
      const places = ['a', 'b', 'c', 'out'].map(at)
      for (const to of values) {
        type([id], axis, to, 'bin')
        const { shown, limits } = show([id], 'bin')
        expect(shown[axis]).toBeCloseTo(to, 6)
        expect(limits!.min[axis], `from ${to}`).toBeLessThanOrEqual(start)
        expect(limits!.max[axis], `from ${to}`).toBeGreaterThanOrEqual(start)
        type([id], axis, start, 'bin')
        expect(['a', 'b', 'c', 'out'].map(at), `back from ${to}`).toEqual(places)
      }
    })

    it.each([
      ['outside, where it only goes closer', 200, 142.5, 142.5],
      ['in it, where it stays', -20, 47.5, 84]
    ])('go by the middle with no center in the bin: %s', (_, x, middle, max) => {
      // Over the right wall of the bin, which ends at 84, with its center outside.
      engine.addShape(pocket('wide', 100, 20, 40))
      engine.addToGroup('wide', 'left')
      engine.addShape(pocket('far', x, 20))
      engine.groupItems(['wide', 'far'])
      expect(binOf('wide', 'far')).toEqual(['left', null])
      const { shown, limits } = show(['wide'], 'bin')
      expect(shown.x).toBeCloseTo(middle, 6)
      expect([limits!.min.x, limits!.max.x]).toEqual([0, max])
    })
  })
})
