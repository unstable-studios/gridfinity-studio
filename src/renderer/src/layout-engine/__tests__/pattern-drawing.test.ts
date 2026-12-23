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
import { KonvaEngine } from '../konva-engine'
import { PATTERN_COPY, type KonvaPatternRenderer } from '../konva-pattern-renderer'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '../types'
import { moveIntoBin, takeOutOfBins } from '@/lib/menu-actions'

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
      const at = (): Array<{
        id: string
        minX: number
        minY: number
        maxX: number
        maxY: number
      }> => [{ id: 's', ...engine.getShapeBounds('s')! }]
      moveIntoBin(engine, at(), engine.getGroup('next')!)
      expect(binOf('s')).toBe('next')
      // Its source in the middle of the bin, 258, and its copies with it.
      expect(engine.getShapeBounds('s')!.minX).toBeCloseTo(248)
      expect(copies()).toContain('288,42')

      takeOutOfBins(engine, at(), engine.getAllGroups())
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
    source.fire('dragstart')
    source.position({ x: 312, y: 42 })
    other.position({ x: 312, y: 242 })
    source.fire('dragmove')
    source.fire('dragend')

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
    source.fire('dragstart')
    source.position({ x: -200, y: 0 })
    source.fire('dragmove')
    expect(other.x()).toBe(342)
    source.fire('dragend')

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
