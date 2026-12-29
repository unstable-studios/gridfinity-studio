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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Konva from 'konva'
import { wholeBlocks } from '../item-blocks'
import { KonvaEngine } from '../konva-engine'
import { PATTERN_COPY, type KonvaPatternRenderer } from '../konva-pattern-renderer'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '../types'
import { positionAdjuster, shownPositions, type PositionView } from '@/lib/position-adjuster'
import { binForCopies, binsUnderCopies, movedBox } from '../containment'
import { axisCount, expandPattern } from '../../../../shared/patterns'
import {
  engineExpandOptions,
  enginePatternLayout,
  enginePatternWarnings
} from '@/lib/pattern-edits'
import { moveIntoBin, takeOutOfBins } from '@/lib/menu-actions'
import { binFrame, largestClearance } from '../arrange-target'

const TOLERANCE = 0.25

/**
 * How the Konva adapter draws patterns and drags them. The copies are Konva internals, so
 * these tests read the adapter's nodes.
 */

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  mainLayer: Konva.Layer
  transformer: Konva.Transformer
  patternRenderer: KonvaPatternRenderer
  rendererMap: Map<string, { konvaGroup: Konva.Group }>
}

function socket(id: string, x: number, y = 0): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y,
    width: 20,
    height: 20,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null
  } as LayoutShape
}

/** A 2 by 2 bin covering x 300..384 and y 0..84. */
function bin(): LayoutGroup {
  return {
    id: 'bin',
    x: 300,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin 1' }
  }
}

function pattern(id: string, sourceId: string, along: 'x' | 'y', count = 3): LayoutPattern {
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: along === 'x' ? { x: 1, y: 0 } : { x: 0, y: 1 },
        count,
        spacing: { mode: 'pitch', value: 30, measure: 'center' }
      }
    ]
  }
}

describe('drawing and dragging patterns', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  const internals = (): EngineInternals => engine as unknown as EngineInternals

  /** Where every drawn copy is, in world space, sorted. */
  const copies = (): string[] =>
    internals()
      .mainLayer.find(`.${PATTERN_COPY}`)
      .map((node) => {
        const at = node.getAbsolutePosition(internals().mainLayer)
        return `${Math.round(at.x)},${Math.round(at.y)}`
      })
      .sort()
  /** Drag the groups of these patterns by the same offset and let go, as Konva does. */
  const drag = (ids: string[], dx: number, dy: number): void => {
    const groups = ids.map((id) => internals().patternRenderer.node(id)!)
    for (const group of groups) group.fire('dragstart')
    for (const group of groups) group.position({ x: group.x() + dx, y: group.y() + dy })
    for (const group of groups) group.fire('dragend')
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('draws one copy at each place, the source hidden behind the first', () => {
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))

    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
    expect(internals().konvaMap.get('s')!.visible()).toBe(false)
  })

  it('draws a nested pattern as every copy of every copy, up being up', () => {
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('inner', 's', 'x'))
    engine.addPattern(pattern('outer', 'inner', 'y', 2))

    expect(copies()).toEqual(['0,-30', '0,0', '30,-30', '30,0', '60,-30', '60,0'])
  })

  it('shows the source while it is selected, and hides it again after', () => {
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))
    const source = internals().konvaMap.get('s')!

    engine.select(['s'])
    expect(source.visible()).toBe(true)

    engine.clearSelection()
    expect(source.visible()).toBe(false)
  })

  it('shows a source again once no pattern repeats it', () => {
    engine.addShape(socket('a', 0))
    engine.addShape(socket('b', 0, 100))
    engine.addPattern(pattern('p', 'a', 'x'))

    engine.updatePattern('p', { sourceId: 'b' })

    expect(internals().konvaMap.get('a')!.visible()).toBe(true)
    expect(internals().konvaMap.get('b')!.visible()).toBe(false)
  })

  it('moves the source by as much as the pattern is dragged', () => {
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))

    drag(['p'], 10, 40)

    expect(engine.getShape('s')).toMatchObject({ x: 10, y: 40 })
    expect(copies()).toEqual(['10,40', '40,40', '70,40'])
  })

  it('moves every pattern dragged together', () => {
    engine.addShape(socket('a', 0))
    engine.addShape(socket('b', 0, 100))
    engine.addPattern(pattern('p', 'a', 'x'))
    engine.addPattern(pattern('q', 'b', 'x'))
    engine.select(['p', 'q'])

    drag(['p', 'q'], 10, 0)

    expect(engine.getShape('a')!.x).toBe(10)
    expect(engine.getShape('b')!.x).toBe(10)
  })

  it('drops a pattern into the bin under its center, every level with it', () => {
    engine.createGroup(bin())
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))

    // The pattern's center goes from x 30 to x 342, inside the bin. The source lands at 312.
    drag(['p'], 312, 42)

    expect(engine.getShape('s')!.groupId).toBe('bin')
    expect(engine.getPattern('p')!.groupId).toBe('bin')
    expect(copies()).toEqual(['312,42', '342,42', '372,42'])
  })

  describe('a pattern wider than its bin, dropped with its source outside it', () => {
    const binOf = (id: string): string | null => engine.getShape(id)!.groupId

    beforeEach(() => {
      engine.createGroup(bin())
      engine.addShape(socket('s', 0))
      engine.addPattern(pattern('p', 's', 'x', 5))
      // Copies at 282 to 402: their middle, 342, is the bin's. The source is left of it.
      drag(['p'], 282, 42)
      expect(binOf('s')).toBe('bin')
    })

    it('stays in the bin when it is nudged', () => {
      engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])
      expect(binOf('s')).toBe('bin')
      expect(engine.getPattern('p')!.groupId).toBe('bin')
      expect(copies()).toContain('283,42')
    })

    it('stays in the bin when the bin is made wider or deeper', () => {
      engine.updateGroup('bin', { width: 126 })
      expect(binOf('s')).toBe('bin')
      engine.updateGroup('bin', { height: 126 })
      expect(binOf('s')).toBe('bin')
    })

    it('stays in the bin when its source is dragged or resized on its own', () => {
      engine.select(['s'])
      const node = internals().konvaMap.get('s')!
      node.fire('dragstart')
      node.x(node.x() + 5)
      node.fire('dragmove')
      node.fire('dragend')
      expect(binOf('s')).toBe('bin')

      const { transformer } = internals()
      transformer.fire('transformstart')
      node.scaleX(0.5)
      transformer.fire('transformend')
      expect(engine.getShape('s')).toMatchObject({ width: 10, groupId: 'bin' })
    })

    it('is not taken by a bin that only its source is over', () => {
      engine.createGroup({ ...bin(), id: 'next', x: 216 })
      engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])
      expect(binOf('s')).toBe('bin')
    })

    it('moves to the bin chosen in the menu, though its middle stays in the old one', () => {
      engine.createGroup({ ...bin(), id: 'next', x: 216 })
      moveIntoBin(engine, wholeBlocks(engine, ['s']), engine.getGroup('next')!, TOLERANCE)
      expect(binOf('s')).toBe('next')
      // They don't fit. Its source is inside the left wall, at 216, and its copies go right.
      const next = engine.getGroup('next')!
      const { minX } = binFrame(next, largestClearance(engine, ['s']), TOLERANCE)
      expect(minX).toBeGreaterThan(217)
      expect(engine.getShapeBounds('s')!.minX).toBeCloseTo(minX)
      expect(copies()).toContain(`${Math.round(minX + 40)},42`)

      takeOutOfBins(engine, wholeBlocks(engine, ['s']), engine.getAllGroups())
      expect(binOf('s')).toBeNull()
      expect(engine.getPattern('p')!.groupId).toBeNull()
    })

    it('leaves the bin once its middle is out of it too', () => {
      engine.translateShapes([{ id: 's', dx: -50, dy: 0 }])
      expect(binOf('s')).toBeNull()
    })

    it('leaves a bin made too small to hold its middle', () => {
      // The bin's right edge comes in to 342, and the middle of the copies is at 352.
      engine.translateShapes([{ id: 's', dx: 10, dy: 0 }])
      engine.updateGroup('bin', { width: 42 })
      expect(binOf('s')).toBeNull()
    })
  })

  describe('a pattern whose middle is over a bin none of its copies touch', () => {
    const binOf = (id: string): string | null => engine.getShape(id)!.groupId

    // The bin at 300 to 384 and one left of it. Copies at 312 and 422: their middle, 367, is in
    // the first, and stays there as the source goes left into the other.
    beforeEach(() => {
      engine.createGroup(bin())
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      engine.addShape(socket('s', 312, 42))
      engine.addToGroup('s', 'bin')
    })

    const spaced = (spacing: LayoutPattern['axes'][0]['spacing']): LayoutPattern => ({
      ...pattern('p', 's', 'x', 2),
      axes: [{ direction: { x: 1, y: 0 }, count: 2, spacing }]
    })
    const spacings = [
      ['evenly spaced', { mode: 'pitch', value: 110, measure: 'center' }],
      ['placed by a list', { mode: 'array', values: [0, 110], measure: 'offset' }],
      ['placed by a list of gaps', { mode: 'array', values: [0, 90], measure: 'gap' }]
    ] as const

    it.each(spacings)('goes to the bin its source is over: %s', (_, spacing) => {
      const made = spaced(spacing as unknown as LayoutPattern['axes'][0]['spacing'])
      const start = engine.toSnapshot()

      engine.addPattern(made)
      engine.translateShapes([{ id: 's', dx: -25, dy: 0 }])
      expect(binOf('s'), 'nudged').toBe('left')
      engine.translateShapes([{ id: 's', dx: -1, dy: 0 }])
      expect(binOf('s'), 'nudged again').toBe('left')

      engine.loadSnapshot(start)
      engine.addPattern(made)
      drag(['p'], -25, 0)
      expect(binOf('s'), 'the pattern dragged').toBe('left')

      engine.loadSnapshot(start)
      engine.addPattern(made)
      engine.select(['s'])
      const node = internals().konvaMap.get('s')!
      node.fire('dragstart')
      node.x(node.x() - 25)
      node.fire('dragmove')
      node.fire('dragend')
      expect(binOf('s'), 'its source dragged').toBe('left')
    })
  })

  it('goes by where the copies are after its source is resized, not before', () => {
    engine.createGroup(bin())
    engine.createGroup({ ...bin(), id: 'left', x: 216 })
    engine.addShape(socket('s', 0))
    // 10 mm apart, so a narrower source draws the copies together.
    engine.addPattern({
      ...pattern('p', 's', 'x'),
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 5,
          spacing: { mode: 'pitch', value: 10, measure: 'gap' }
        }
      ]
    })
    // Copies at 250 to 370, their middle at 310.
    drag(['p'], 250, 42)
    expect(engine.getShape('s')!.groupId).toBe('bin')

    engine.select(['s'])
    const { transformer } = internals()
    transformer.fire('transformstart')
    internals().konvaMap.get('s')!.scaleX(0.1)
    transformer.fire('transformend')
    // Copies at 250 to 298 now, all short of the bin at 300.
    expect(engine.getShape('s')).toMatchObject({ width: 2, groupId: 'left' })
    engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])
    expect(engine.getShape('s')!.groupId).toBe('left')
  })

  describe('a pattern whose source is outside its bin', () => {
    const inBin = (): Array<string | null> => [
      engine.getShape('s')!.groupId,
      engine.getPattern('p')!.groupId
    ]
    const spaced = (value: number): Pick<LayoutPattern, 'axes'> => ({
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 3,
          spacing: { mode: 'pitch', value, measure: 'center' }
        }
      ]
    })

    // The bin at 300 to 384. Copies at 280, 310 and 340: only the last two cut it.
    beforeEach(() => {
      engine.createGroup(bin())
      engine.addShape(socket('s', 0))
      engine.addPattern({ ...pattern('p', 's', 'x'), ...spaced(30) })
      drag(['p'], 280, 42)
      expect(inBin()).toEqual(['bin', 'bin'])
    })

    it('stays in the bin, marked, when no other bin is under its copies', () => {
      const [start] = [engine.getShape('s')!]
      for (const change of [
        () => engine.updatePattern('p', spaced(120)),
        () => engine.updatePattern('p', { axes: [{ ...spaced(5).axes[0], count: 2 }] }),
        () => {
          engine.updatePattern('p', { axes: [{ ...spaced(25).axes[0], count: 2 }] })
          // Copies at 280 and 305: 8 wide they still cut, and moved together they don't.
          engine.updatePattern('p', { axes: [{ ...spaced(10).axes[0], count: 2 }] })
          engine.updateShape('s', { width: 8 } as Partial<LayoutShape>)
        }
      ]) {
        change()
        expect(inBin()).toEqual(['bin', 'bin'])
        expect(enginePatternWarnings(engine).get('p')).toContain('outside-bin')
        engine.updatePattern('p', spaced(30))
        engine.updateShape('s', { width: 20 } as Partial<LayoutShape>)
        expect(engine.getShape('s')).toEqual(start)
      }
    })

    it('stays in the bin when its handles make it too narrow to reach it', () => {
      engine.updateShape('s', { width: 44 } as Partial<LayoutShape>)
      engine.updatePattern('p', spaced(120))
      // 44 wide, the copies at 280 and 400 reach in from each side. Half that, none does.
      engine.select(['s'])
      internals().transformer.fire('transformstart')
      internals().konvaMap.get('s')!.scaleX(0.5)
      internals().transformer.fire('transformend')
      expect(engine.getShape('s')).toMatchObject({ width: 22, groupId: 'bin' })
    })

    it('goes to another bin in the change that takes its copies off its own', () => {
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      const seen: Array<string | null> = []
      engine.on('patternsChanged', () => seen.push(engine.getShape('s')!.groupId))
      const revision = engine.getRevision()
      engine.updatePattern('p', spaced(120))
      const { minX, maxX } = engine.getShapeBounds('s')!
      expect((minX + maxX) / 2, 'it stays in place').toBeCloseTo(280)
      expect(seen, 'the first event has the new bin').toEqual(['left'])
      expect(engine.getRevision()).toBe(revision + 1)
    })

    it('keeps the bin a copy still cuts, whichever bin it was in before', () => {
      // Copies at 280, 480 and 680: one is over bin b. At 130 apart, 410 is over no bin, and
      // 540 is still over b.
      engine.createGroup({ ...bin(), id: 'b', x: 468 })
      engine.updatePattern('p', spaced(200))
      expect(inBin()).toEqual(['b', 'b'])
      engine.updatePattern('p', spaced(130))
      expect(inBin()).toEqual(['b', 'b'])
    })

    it('goes to a bin that only an outer copy is over, the one with the most copies first', () => {
      const start = engine.toSnapshot()
      // Copies at 280, 410, 540, 670, 800 and 930: none over the bin, their middle at 605.
      const binWith = (...others: Array<[string, number, number]>): string | null => {
        engine.loadSnapshot(start)
        for (const [id, x, units] of others) {
          engine.createGroup({ ...bin(), id, x, width: 42 * units })
        }
        engine.updatePattern('p', { axes: [{ ...spaced(130).axes[0], count: 6 }] })
        return engine.getShape('s')!.groupId
      }
      expect(binWith(['outer', 930, 1])).toBe('outer')
      expect(binWith(['one', 510, 1], ['two', 804, 4])).toBe('two')
      expect(binWith(['right', 930, 1], ['left', 510, 1]), 'the leftmost of equals').toBe('left')
      expect(binWith(['two', 804, 4], ['middle', 594, 2]), 'the one in the middle').toBe('middle')
    })

    it('stays in the bin when its handles leave its pocket over a hollow one', () => {
      // Copies at 290, 350 and on, 60 apart: the second cuts the bin, whatever the size.
      const left = { ...bin(), id: 'left', x: 216 }
      engine.createGroup({ ...left, metadata: { ...left.metadata, hollow: true } })
      for (const spacing of [60, 120]) {
        engine.updatePattern('p', { axes: [{ ...spaced(spacing).axes[0], count: 5 }] })
        engine.select(['s'])
        internals().transformer.fire('transformstart')
        internals().konvaMap.get('s')!.scaleX(0.9)
        internals().transformer.fire('transformend')
        expect(inBin()).toEqual(['bin', 'bin'])
      }
      expect(engine.getShape('s'), 'and is resized').toMatchObject({ width: 20 * 0.9 * 0.9 })
    })

    it('can be loose once its pattern is removed, when it is over no bin', () => {
      const start = engine.toSnapshot()
      engine.removePattern('p')
      expect(engine.getShape('s')!.groupId).toBeNull()

      engine.loadSnapshot(start)
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      engine.removePattern('p')
      expect(engine.getShape('s')!.groupId).toBe('left')
    })

    it('goes to the bin its source is over, or the one under the middle of its copies', () => {
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      engine.updatePattern('p', spaced(120))
      expect(inBin()).toEqual(['left', 'left'])

      // Copies at 280, 455 and 630. The middle one is over a bin of its own.
      engine.createGroup({ ...bin(), id: 'right', x: 426 })
      engine.addToGroup('s', 'bin')
      engine.updatePattern('p', spaced(175))
      expect(inBin()).toEqual(['right', 'right'])
    })

    it('keeps its bin until an adjustment is finished', () => {
      engine.updatePattern('p', spaced(120), { transient: true })
      expect(inBin()).toEqual(['bin', 'bin'])
      engine.updatePattern('p', spaced(30), { transient: true })
      engine.updatePattern('p', spaced(30))
      expect(inBin()).toEqual(['bin', 'bin'])
    })

    it('stays in the bin, with no notice, when the other bin is hollow', () => {
      const left = { ...bin(), id: 'left', x: 216 }
      engine.createGroup({ ...left, metadata: { ...left.metadata, hollow: true } })
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      engine.updatePattern('p', spaced(120))
      expect(inBin()).toEqual(['bin', 'bin'])
      expect(refused).not.toHaveBeenCalled()
    })

    it('stays as a file has it until it is changed itself', () => {
      const file = engine.toSnapshot()
      Object.assign(file.patterns[0], spaced(120))
      engine.loadSnapshot(file)
      // Another bin is under its source: it goes there only when what decides that changes.
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      engine.addShape(socket('other', 0, 200))
      engine.updateShape('other', { width: 12 } as Partial<LayoutShape>)
      engine.updateShape('s', { metadata: { name: 'Socket', pocket: { depth: 5 } } })
      engine.updateShape('s', { fill: '#ffffff' })
      engine.updatePattern('p', { name: 'Row' })
      expect(inBin()).toEqual(['bin', 'bin'])
      engine.updatePattern('p', spaced(121))
      expect(inBin()).toEqual(['left', 'left'])
    })

    it('stays in the bin when the bin is rotated, though a file has it in the wrong one', () => {
      const file = engine.toSnapshot()
      Object.assign(file.patterns[0], spaced(120))
      engine.loadSnapshot(file)
      // Turned, its source is above or below the bin, over one of these.
      engine.createGroup({ ...bin(), id: 'above', y: 0 })
      engine.createGroup({ ...bin(), id: 'below', y: 168 })
      engine.placeGroups([{ id: 'bin', x: 300, y: 84, turn: true }])
      expect(inBin()).toEqual(['bin', 'bin'])
    })
  })

  describe('moving a pattern’s source that is over no bin', () => {
    const binOf = (): string | null => engine.getShape('s')!.groupId
    const spaced = (value: number): Pick<LayoutPattern, 'axes'> => ({
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 3,
          spacing: { mode: 'pitch', value, measure: 'center' }
        }
      ]
    })
    const dragSource = (dx: number): void => {
      engine.select(['s'])
      const node = internals().konvaMap.get('s')!
      node.fire('dragstart')
      node.x(node.x() + dx)
      node.fire('dragmove')
      node.fire('dragend')
    }

    // Copies at 290, 340 and 390, in bin b: a spacing of 110 took them there from the bin at
    // 300 to 384, and one is still over it. Their middle is over the first bin.
    beforeEach(() => {
      engine.createGroup(bin())
      engine.createGroup({ ...bin(), id: 'b', x: 384 })
      engine.addShape({ ...socket('s', 290, 42), width: 10, height: 10 } as LayoutShape)
      engine.addPattern({ ...pattern('p', 's', 'x'), ...spaced(50) })
      engine.addToGroup('s', 'bin')
      engine.updatePattern('p', spaced(110))
      engine.updatePattern('p', spaced(50))
      expect(binOf()).toBe('b')
    })

    it.each([
      ['nudged', () => engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])],
      ['dragged', () => dragSource(1)],
      ['dragged with its copies', () => drag(['p'], 1, 0)],
      [
        'given a position',
        () => {
          const view = (): PositionView => ({ frame: 'canvas', point: 'center' })
          const adjuster = positionAdjuster(engine, view)
          const s = { id: 's', shapeIds: ['s'], isGroup: false }
          const { x } = shownPositions(engine, [s], view())[0].shown
          adjuster.adjust([s], 'x', x + 1, 'typed')
          adjuster.commit('x')
        }
      ]
    ])('goes to the bin under the middle of its copies: %s', (_, move) => {
      move()
      expect(engine.getShapeBounds('s')!.minX).toBeCloseTo(286)
      expect(binOf()).toBe('bin')
    })

    it('leaves its bin, as a pocket with no pattern does, once its middle is off every bin', () => {
      engine.addShape(socket('plain', 310, 42))
      engine.addToGroup('plain', 'bin')
      // The plain pocket still reaches 9 mm into the bin, and the last copy is still over it.
      engine.translateShapes([
        { id: 'plain', dx: -11, dy: 0 },
        { id: 's', dx: -45, dy: 0 }
      ])
      expect(engine.getShape('plain')!.groupId).toBeNull()
      expect(binOf()).toBeNull()
    })

    it('goes to the bin under the middle of its copies though it is over a hollow one', () => {
      const left = { ...bin(), id: 'left', x: 216 }
      engine.createGroup({ ...left, metadata: { ...left.metadata, hollow: true } })
      engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])
      expect(binOf()).toBe('bin')
    })

    it('is taken out of its bin and past a hollow one, copies to its left included', () => {
      const refused = vi.fn()
      engine.on('shapesRefused', refused)
      engine.removeGroup('bin')
      engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
      // The bins end at 468. The last copy, 220 to the left of the source, is 10 past that.
      const [axis] = spaced(110).axes
      engine.updatePattern('p', { axes: [{ ...axis, direction: { x: -1, y: 0 } }] })
      expect(binOf()).toBe('b')
      takeOutOfBins(engine, wholeBlocks(engine, ['s']), engine.getAllGroups())
      expect(binOf()).toBeNull()
      expect(engine.getShapeBounds('s')!.minX).toBeCloseTo(698)
      expect(refused).not.toHaveBeenCalled()
    })
  })

  it('is loose after a move only when its middle and its source are off every bin with room', () => {
    let seed = 1
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below
    const hollow = { ...bin().metadata, hollow: true }
    engine.createGroup(bin())
    engine.createGroup({ ...bin(), id: 'left', x: 216 })
    engine.createGroup({ ...bin(), id: 'right', x: 384 })
    engine.createGroup({ ...bin(), id: 'hollow', x: 468, metadata: hollow })
    engine.addShape(socket('s', 342, 42))
    engine.addToGroup('s', 'bin')
    engine.addPattern(pattern('p', 's', 'x'))
    const moves = [
      (dx: number) => engine.translateShapes([{ id: 's', dx, dy: 0 }]),
      (dx: number) => drag(['p'], dx, 0),
      (dx: number) => {
        engine.select(['s'])
        const node = internals().konvaMap.get('s')!
        node.fire('dragstart')
        node.x(node.x() + dx)
        node.fire('dragend')
      }
    ]
    let loose = 0
    for (let round = 0; round < 60; round++) {
      const [axis] = pattern('p', 's', 'x', 2 + random(4)).axes
      const direction = { x: random(2) ? 1 : -1, y: 0 }
      const spacing = { mode: 'pitch', value: 30 + random(120), measure: 'center' } as const
      engine.updatePattern('p', { axes: [{ ...axis, direction, spacing }] })
      const from = engine.getShapeBounds('s')!.minX
      const move = random(moves.length)
      moves[move](random(3) ? random(5) - 2 : random(201) - 100)

      const box = engine.getShapeBounds('s')!
      // A move that was refused put a loose pocket back as it was.
      const moved = Math.abs(box.minX - from) > 1e-6
      if (moved && engine.getShape('s')!.groupId === null) {
        loose++
        const copies = expandPattern(
          engine.getPattern('p')!,
          enginePatternLayout(engine),
          engineExpandOptions(engine)
        ).map(({ dx, dy }) => movedBox(box, dx, dy))
        const solid = engine.getAllGroups().filter((group) => group.id !== 'hollow')
        expect(binForCopies(solid, copies), `round ${round}, move ${move}`).toBeNull()
      }
      // Back near the bins, loose or not.
      if (box.minX < 150 || box.minX > 600) drag(['p'], 342 - box.minX, 0)
    }
    expect(loose, 'the check ran').toBeGreaterThan(3)
  })

  it('ends in the same bin whether or not the file was reopened before a change', () => {
    let seed = 5
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below
    const binOf = (): string | null => engine.getShape('s')!.groupId
    engine.createGroup(bin())
    engine.createGroup({ ...bin(), id: 'left', x: 216 })
    engine.createGroup({ ...bin(), id: 'right', x: 384 })
    engine.addShape(socket('s', 342, 42))
    engine.addToGroup('s', 'bin')
    engine.addPattern(pattern('p', 's', 'x'))
    const randomChange = (): (() => void) => {
      const [axis] = pattern('p', 's', 'x', 2 + random(2)).axes
      const direction = { x: random(2) ? 1 : -1, y: 0 }
      const spacing = { mode: 'pitch', value: 30 + random(120), measure: 'center' } as const
      const width = 4 + random(60)
      return random(4)
        ? () => void engine.updatePattern('p', { axes: [{ ...axis, direction, spacing }] })
        : () => engine.updateShape('s', { width } as Partial<LayoutShape>)
    }
    let changedBins = 0
    for (let round = 0; round < 15; round++) {
      // Dropped by its middle in the middle bin, then changed twice.
      const from = internals()
        .patternRenderer.node('p')!
        .getClientRect({ relativeTo: internals().mainLayer })
      drag(['p'], 342 - from.x - from.width / 2, 0)
      const before = binOf()
      randomChange()()
      if (binOf() !== before) changedBins++
      const saved = JSON.stringify(engine.toSnapshot())
      const change = randomChange()
      change()
      const open = binOf()
      engine.loadSnapshot(JSON.parse(saved))
      change()
      expect(binOf(), `round ${round}`).toBe(open)
      if (before) expect(open, `round ${round}`).not.toBeNull()
    }
    expect(changedBins, 'the check ran').toBeGreaterThan(1)
  })

  it('never belongs to a bin its copies miss while another would take it', () => {
    let seed = 1
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below
    const drawnCopies = (): Konva.Node[] => internals().mainLayer.find(`.${PATTERN_COPY}`)
    let inBins = 0
    for (let round = 0; round < 20; round++) {
      const snapshot = engine.toSnapshot()
      engine.loadSnapshot({ ...snapshot, shapes: [], groups: [], patterns: [] })
      engine.createGroup(bin())
      engine.createGroup({ ...bin(), id: 'left', x: 216 })
      engine.createGroup({ ...bin(), id: 'apart', x: 426 })
      engine.addShape(socket('s', 220 + random(290), 10 + random(60)))
      const value = 10 + random(150)
      // Two copies leave the most room between them for a bin that neither is over.
      const count = 2 + random(2)
      const listed = [0, value, value + 1 + random(150)].slice(0, count)
      engine.addPattern({
        ...pattern('p', 's', 'x'),
        axes: [
          {
            direction: { x: random(2) ? 1 : -1, y: 0 },
            count,
            spacing: random(2)
              ? { mode: 'pitch', value, measure: random(2) ? 'center' : 'gap' }
              : { mode: 'array', values: listed, measure: 'offset' }
          }
        ]
      })
      if (random(2)) engine.addPattern(pattern('q', 'p', 'y', 2))
      const outer = engine.getPattern('q') ? 'q' : 'p'
      // Dropped by its middle at the middle of a bin, which can leave the source outside it.
      const center = (): void => {
        const from = internals()
          .patternRenderer.node(outer)!
          .getClientRect({ relativeTo: internals().mainLayer })
        drag([outer], 342 - from.x - from.width / 2, 42 - from.y - from.height / 2)
      }
      const act = [
        () => engine.translateShapes([{ id: 's', dx: random(101) - 50, dy: random(41) - 20 }]),
        () => drag([outer], random(201) - 100, random(41) - 20),
        () => {
          engine.select(['s'])
          const node = internals().konvaMap.get('s')!
          node.fire('dragstart')
          node.x(node.x() + random(101) - 50)
          node.fire('dragend')
        },
        () => {
          engine.select(['s'])
          internals().transformer.fire('transformstart')
          internals()
            .konvaMap.get('s')!
            .scaleX(0.5 + random(20) / 10)
          internals().transformer.fire('transformend')
        },
        () => {
          const id = ['bin', 'left', 'apart'][random(3)]
          engine.updateGroup(id, { width: 42 * (1 + random(3)) })
        },
        () => {
          const [axis] = engine.getPattern('p')!.axes
          const spacing = { mode: 'pitch', value: 10 + random(150), measure: 'center' } as const
          engine.updatePattern('p', { axes: [{ ...axis, count: axisCount(axis), spacing }] })
        },
        () => {
          const [axis] = engine.getPattern('p')!.axes
          const spacing = { mode: 'pitch', value: 40 + random(60), measure: 'gap' } as const
          engine.updatePattern('p', { axes: [{ ...axis, count: 2 + random(4), spacing }] })
        },
        () => engine.updateShape('s', { width: 4 + random(40) } as Partial<LayoutShape>)
      ]
      const changes = new Set([3, 5, 6, 7])
      for (let step = 0; step < 6; step++) {
        if (random(2)) center()
        const which = random(act.length)
        const held = engine.getShape('s')!.groupId
        act[which]()
        const shape = engine.getShape('s') as Extract<LayoutShape, { type: 'rect' }>
        const where = `round ${round}, step ${step}, action ${which}`
        // Changing the pattern or its pocket's size never leaves it in no bin.
        if (held && changes.has(which)) expect(shape.groupId, where).not.toBeNull()
        if (!shape.groupId) continue
        inBins++
        const holder = engine.getGroup(shape.groupId)!
        const touching = drawnCopies().some((node) => {
          const at = node.getAbsolutePosition(internals().mainLayer)
          return (
            at.x + shape.width / 2 > holder.x &&
            at.x - shape.width / 2 < holder.x + holder.width &&
            at.y + shape.height / 2 > holder.y - holder.height &&
            at.y - shape.height / 2 < holder.y
          )
        })
        // It is only kept in a bin it doesn't cut when no other bin would take it.
        if (changes.has(which) && !touching) {
          const boxes = expandPattern(
            engine.getPattern(outer)!,
            enginePatternLayout(engine),
            engineExpandOptions(engine)
          ).map(({ dx, dy }) => movedBox(engine.getShapeBounds('s')!, dx, dy))
          expect(binsUnderCopies(engine.getAllGroups(), boxes), where).toEqual([])
          center()
          continue
        }
        expect(touching, where).toBe(true)
      }
    }
    expect(inBins, 'the check ran').toBeGreaterThan(40)
  })

  it('unlocks a pattern dropped by its middle: a source wholly outside the bin comes loose', () => {
    engine.createGroup(bin())
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x', 5))
    // Copies at 282 to 402, the first and the last wholly outside the bin at 300 to 384.
    drag(['p'], 282, 42)
    const before = copies()
    const ids = engine.unlockPattern('p')
    expect(ids).toHaveLength(5)
    expect(ids.map((id) => engine.getShape(id)!.groupId)).toEqual([null, 'bin', 'bin', 'bin', null])
    const middles = ids.map((id) => {
      const { minX, maxX, minY, maxY } = engine.getShapeBounds(id)!
      return `${Math.round((minX + maxX) / 2)},${Math.round((minY + maxY) / 2)}`
    })
    expect(middles.sort()).toEqual(before)
    // Pockets of their own now: each goes by its own center.
    engine.translateShapes([{ id: ids[1], dx: -20, dy: 0 }])
    expect(engine.getShape(ids[1])!.groupId).toBeNull()
  })

  it('moves a loose pocket already in the middle of a bin into it from the menu', () => {
    engine.createGroup(bin())
    engine.addShape(socket('s', 342, 42))
    expect(engine.getShape('s')!.groupId).toBeNull()
    const { minX } = engine.getShapeBounds('s')!
    moveIntoBin(engine, wholeBlocks(engine, ['s']), engine.getGroup('bin')!, TOLERANCE)
    expect(engine.getShape('s')!.groupId).toBe('bin')
    expect(engine.getShapeBounds('s')!.minX).toBeCloseTo(minX)
  })

  it('keeps a pattern in the bin its source is in, though its middle is outside it', () => {
    engine.createGroup(bin())
    engine.addShape(socket('s', 370, 42))
    engine.addToGroup('s', 'bin')
    engine.addPattern(pattern('p', 's', 'x', 5))
    engine.translateShapes([{ id: 's', dx: 1, dy: 0 }])
    engine.updateGroup('bin', { height: 126 })
    expect(engine.getShape('s')!.groupId).toBe('bin')
  })

  it('refuses a pattern dropped on a hollow bin, and puts it back where it was', () => {
    engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))
    const refused: Array<Array<string | null>> = []
    const reassigned: string[] = []
    engine.on('shapesRefused', ({ groupId, shapeIds }) => refused.push([groupId, ...shapeIds]))
    engine.on('shapeReassigned', ({ shapeId }) => reassigned.push(shapeId))

    drag(['p'], 312, 42)

    expect(refused).toEqual([['bin', 's']])
    expect(reassigned).toEqual([])
    expect(engine.getShape('s')).toMatchObject({ x: 0, y: 0, groupId: null })
    expect(engine.getPattern('p')!.groupId).toBeNull()
    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
  })

  it('puts the copies back with a source whose drag onto a hollow bin is refused', () => {
    engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))

    const node = internals().konvaMap.get('s')!
    node.fire('dragstart')
    node.position({ x: 312, y: 42 })
    node.fire('dragmove')
    node.fire('dragend')

    expect(engine.getShape('s')).toMatchObject({ x: 0, y: 0, groupId: null })
    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
    // The copies' group is where its source says it rests, so the next drag starts right.
    const group = internals().patternRenderer.node('p')!
    expect({ x: group.x(), y: group.y() }).toEqual(internals().patternRenderer.restingOffset('p'))
  })

  it('puts the copies back with a source in a selection whose drag is refused', () => {
    engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
    engine.addShape(socket('s', 0))
    engine.addShape(socket('t', 0, 200))
    engine.addPattern(pattern('p', 's', 'x'))
    engine.select(['s', 't'])

    const source = internals().konvaMap.get('s')!
    const other = internals().konvaMap.get('t')!
    source.startDrag()
    source.position({ x: 312, y: 42 })
    other.position({ x: 312, y: 242 })
    source.fire('dragmove')
    source.stopDrag()

    expect(engine.getShape('s')).toMatchObject({ x: 0, y: 0, groupId: null })
    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
  })

  it('puts the copies back with a source dragged with a bin that would overlap another', () => {
    engine.createGroup(bin())
    engine.createGroup({ ...bin(), id: 'other', x: 500 })
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))
    engine.select(['s', 'other'])

    // 200 to the left, which takes the selected bin onto the first one.
    const source = internals().konvaMap.get('s')!
    const other = internals().rendererMap.get('other')!.konvaGroup
    source.startDrag()
    source.position({ x: -200, y: 0 })
    source.fire('dragmove')
    expect(other.x()).toBe(342)
    source.stopDrag()

    expect(engine.getShape('s')).toMatchObject({ x: 0, y: 0 })
    expect(engine.getGroup('other')!.x).toBe(500)
    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
  })

  it('puts back a pocket dragged into a patterned bin that would pass the pocket limit', () => {
    engine.createGroup(bin())
    // Five pockets in a bin patterned 10,000 times: 50,000, the most a layout holds.
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      engine.addShape(socket(id, 342, 42))
      engine.addToGroup(id, 'bin')
    }
    const binPattern: LayoutPattern = {
      id: 'bins',
      sourceId: 'bin',
      groupId: null,
      axes: [0, 1].map((y) => ({
        direction: { x: 1 - y, y },
        count: 100,
        spacing: { mode: 'pitch' as const, value: 3, measure: 'center' as const }
      }))
    }
    expect(engine.addPattern(binPattern)).toBe(true)
    engine.addShape(socket('t', 0))
    const refused: number[] = []
    engine.on('pocketLimitRefused', ({ max }) => refused.push(max))

    const node = internals().konvaMap.get('t')!
    node.fire('dragstart')
    node.position({ x: 330, y: 30 })
    node.fire('dragend')

    expect(refused).toEqual([50_000])
    expect(engine.getShape('t')).toMatchObject({ x: 0, y: 0, groupId: null })
  })

  it('selects a pattern with a band over a copy, not over the gap between copies', () => {
    engine.addShape(socket('s', 0))
    engine.addPattern(pattern('p', 's', 'x'))
    // The copies are 20 wide and 30 apart: 10 between each.
    const first = engine.getShapeBounds('s')!
    const band = (x: number) => ({ x, y: first.minY, width: 6, height: first.maxY - first.minY })

    expect(engine.objectsInRect(band(first.maxX + 2))).toEqual([])
    expect(engine.objectsInRect(band(first.maxX + 12))).toEqual([{ type: 'pattern', id: 'p' }])
  })

  it('keeps the source loose when the copies start and end over a hollow bin', () => {
    engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
    // The source is left of the bin; the copies' center, at 320, is over it.
    engine.addShape(socket('s', 290, 42))
    engine.addPattern(pattern('p', 's', 'x'))
    const changed: string[] = []
    const reassigned: string[] = []
    engine.on('groupChanged', ({ groupId }) => changed.push(groupId))
    engine.on('shapeReassigned', ({ shapeId }) => reassigned.push(shapeId))

    drag(['p'], 5, 0)

    expect(engine.getShape('s')).toMatchObject({ x: 295, y: 42, groupId: null })
    expect(engine.getGroup('bin')!.childIds).toEqual([])
    expect(changed).toEqual([])
    expect(reassigned).toEqual([])
  })

  it('refuses a selection dragged with a pattern onto a hollow bin, all of it', () => {
    engine.createGroup({ ...bin(), metadata: { ...bin().metadata, hollow: true } })
    engine.addShape(socket('s', 0))
    engine.addShape(socket('t', 0, 200))
    engine.addPattern(pattern('p', 's', 'x'))
    engine.select(['p', 't'])
    const refused: Array<Array<string | null>> = []
    engine.on('shapesRefused', ({ groupId, shapeIds }) => refused.push([groupId, ...shapeIds]))

    const group = internals().patternRenderer.node('p')!
    const other = internals().konvaMap.get('t')!
    group.fire('dragstart')
    group.position({ x: group.x() + 312, y: group.y() + 42 })
    other.position({ x: other.x() + 312, y: other.y() + 42 })
    group.fire('dragend')

    expect(refused).toEqual([['bin', 's']])
    expect(engine.getShape('s')).toMatchObject({ x: 0, y: 0, groupId: null })
    expect(engine.getShape('t')).toMatchObject({ x: 0, y: 200 })
    expect(copies()).toEqual(['0,0', '30,0', '60,0'])
  })

  it('leaves the copies alone while another pocket is scrubbed, and redraws for the source', () => {
    engine.addShape(socket('s', 0))
    engine.addShape(socket('other', 0, 200))
    engine.addPattern(pattern('p', 's', 'x'))
    const sync = vi.spyOn(internals().patternRenderer, 'sync')

    engine.updateShape('other', { width: 30 }, { transient: true })
    engine.translateShapes([{ id: 'other', dx: 10, dy: 0 }])
    expect(sync).not.toHaveBeenCalled()

    engine.updateShape('s', { width: 25 }, { transient: true })
    expect(sync).toHaveBeenCalledTimes(1)
  })

  it('takes the copies out of a bin that is removed, with their source', () => {
    engine.createGroup(bin())
    engine.addShape(socket('s', 312, 42))
    engine.addToGroup('s', 'bin')
    engine.addPattern(pattern('p', 's', 'x'))

    engine.removeGroup('bin')

    expect(engine.getPattern('p')!.groupId).toBeNull()
    const { minX, minY } = engine.getShapeBounds('s')!
    const [x, y] = [Math.round(minX + 10), Math.round(minY + 10)]
    expect(copies()).toEqual([`${x},${y}`, `${x + 30},${y}`, `${x + 60},${y}`].sort())
  })
})
