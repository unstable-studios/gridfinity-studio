import { describe, it, expect } from 'vitest'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { depthAdjuster, storedPocketDepth, withPocketDepth } from '../pocket-depth'

describe('withPocketDepth', () => {
  it('sets a depth and keeps everything else', () => {
    expect(withPocketDepth({ name: 'Slot', pocket: { clearance: 0.4, depth: 3 } }, 7.5)).toEqual({
      name: 'Slot',
      pocket: { clearance: 0.4, depth: 7.5 }
    })
  })

  it('keeps the edge around the top', () => {
    const edge = { style: 'chamfer', size: 1 }
    const metadata = { pocket: { clearance: 0.4, depth: 3, edge } }
    expect(withPocketDepth(metadata, 5)).toEqual({ pocket: { clearance: 0.4, depth: 5, edge } })
    expect(withPocketDepth(metadata, null)).toEqual({ pocket: { clearance: 0.4, edge } })
  })

  it('drops the depth for a pocket as deep as its bin allows', () => {
    expect(withPocketDepth({ pocket: { clearance: 0.4, depth: 3 } }, null)).toEqual({
      pocket: { clearance: 0.4 }
    })
  })

  it('gives a shape with no pocket settings the usual clearance', () => {
    expect(withPocketDepth(undefined, 5)).toEqual({ pocket: { clearance: 0.25, depth: 5 } })
    expect(withPocketDepth({ name: 'Slot' }, null)).toEqual({
      name: 'Slot',
      pocket: { clearance: 0.25 }
    })
  })
})

/** Shapes in a map, with every change that would be an undo step noted by batch. */
function fakeEngine(shapes: LayoutShape[]): {
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>
  steps: string[][]
} {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const steps: string[][] = []
  let open: string[] | null = null
  return {
    steps,
    engine: {
      getShape: (id) => byId.get(id),
      updateShape: (id, patch, options) => {
        byId.set(id, { ...byId.get(id)!, ...patch } as LayoutShape)
        if (options?.transient) return
        if (open) open.push(id)
        else steps.push([id])
      },
      batch: (fn) => {
        open = []
        fn()
        if (open.length > 0) steps.push(open)
        open = null
      }
    }
  }
}

const pocket = (id: string, depth?: number): LayoutShape => ({
  id,
  type: 'rect',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '#000',
  stroke: '#000',
  strokeWidth: 1,
  groupId: 'bin',
  metadata: { pocket: { clearance: 0.25, ...(depth === undefined ? {} : { depth }) } }
})

describe('depthAdjuster', () => {
  const deepest = (shape: LayoutShape): number => (shape.id === 'b' ? 12 : 20)

  it('gives a typed depth to every pocket as one undo step', () => {
    const { engine, steps } = fakeEngine([pocket('a', 4), pocket('b', 9)])
    const adjuster = depthAdjuster(engine, deepest, deepest)
    adjuster.adjust(['a', 'b'], 6, 'typed')
    adjuster.commit()
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBe(6)
    expect(storedPocketDepth(engine.getShape('b')!.metadata)).toBe(6)
    expect(steps).toEqual([['a', 'b']])
  })

  it('moves each pocket by the same step and keeps each within its own bin', () => {
    const { engine } = fakeEngine([pocket('a', 4), pocket('b', 9)])
    const adjuster = depthAdjuster(engine, deepest, deepest)
    // A scrub from the first pocket's 4 mm to 8 mm: b would go to 13, past its bin's 12.
    for (const depth of [5, 6, 7, 8]) adjuster.adjust(['a', 'b'], depth, 'stepped')
    adjuster.commit()
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBe(8)
    expect(storedPocketDepth(engine.getShape('b')!.metadata)).toBe(12)
  })

  it('records nothing for an adjustment that ends where it began', () => {
    const { engine, steps } = fakeEngine([pocket('a', 4)])
    const adjuster = depthAdjuster(engine, deepest, deepest)
    adjuster.adjust(['a'], 5)
    adjuster.adjust(['a'], 4)
    adjuster.commit()
    expect(steps).toEqual([])
  })

  it('turns Auto off for every pocket at its own deepest, as one undo step', () => {
    const { engine, steps } = fakeEngine([pocket('a'), pocket('b'), pocket('c', 3)])
    depthAdjuster(engine, deepest, deepest).setAuto(['a', 'b', 'c'], false)
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBe(20)
    expect(storedPocketDepth(engine.getShape('b')!.metadata)).toBe(12)
    expect(storedPocketDepth(engine.getShape('c')!.metadata), 'a set depth is kept').toBe(3)
    expect(steps).toEqual([['a', 'b']])
  })

  it('starts from the depth on Auto, less over a hole, and lets a deeper one be set', () => {
    const { engine } = fakeEngine([pocket('a')])
    const adjuster = depthAdjuster(engine, deepest, () => 19)
    adjuster.setAuto(['a'], false)
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBe(19)
    adjuster.adjust(['a'], 25, 'typed')
    adjuster.commit()
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBe(20)
  })

  it('turns Auto on for every pocket as one undo step', () => {
    const { engine, steps } = fakeEngine([pocket('a', 4), pocket('b', 9)])
    depthAdjuster(engine, deepest, deepest).setAuto(['a', 'b'], true)
    expect(storedPocketDepth(engine.getShape('a')!.metadata)).toBeNull()
    expect(storedPocketDepth(engine.getShape('b')!.metadata)).toBeNull()
    expect(steps).toEqual([['a', 'b']])
  })
})
