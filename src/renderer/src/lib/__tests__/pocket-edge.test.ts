import { describe, expect, it } from 'vitest'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { edgeAdjuster, storedPocketEdge, withPocketEdge } from '../pocket-edge'
import type { PocketEdge } from '../../../../shared/types/project'

/** Setting the edge around the top of pockets, and what each change adds to the undo history. */

const chamfer = (size: number): PocketEdge => ({ style: 'chamfer', size })

const pocket = (id: string, edge?: PocketEdge): LayoutShape => ({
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
  metadata: { name: id, pocket: { depth: 5, clearance: 0.4, ...(edge && { edge }) } }
})

/** Shapes in a map, with the ids of every change that would be an undo step. */
function fakeEngine(shapes: LayoutShape[]): {
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>
  steps: string[][]
  edge: (id: string) => PocketEdge | null
} {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const steps: string[][] = []
  let open: string[] | null = null
  return {
    steps,
    edge: (id) => storedPocketEdge(byId.get(id)!.metadata),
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

describe('withPocketEdge', () => {
  it('sets an edge and keeps everything else', () => {
    expect(withPocketEdge(pocket('Slot').metadata, chamfer(2))).toEqual({
      name: 'Slot',
      pocket: { depth: 5, clearance: 0.4, edge: chamfer(2) }
    })
    expect(withPocketEdge(undefined, chamfer(1))).toEqual({
      pocket: { clearance: 0.25, edge: chamfer(1) }
    })
  })

  it('leaves nothing behind for a sharp edge', () => {
    const metadata = pocket('Slot', chamfer(2)).metadata
    expect(withPocketEdge(metadata, null)).toEqual(pocket('Slot').metadata)
  })
})

describe('edgeAdjuster', () => {
  it('gives several pockets a style in one undo step, each keeping its size', () => {
    const { engine, steps, edge } = fakeEngine([pocket('a'), pocket('b', chamfer(3))])
    const edges = edgeAdjuster(engine)
    edges.setStyle(['a', 'b'], 'fillet')
    expect([edge('a'), edge('b')]).toEqual([
      { style: 'fillet', size: 1 },
      { style: 'fillet', size: 3 }
    ])
    edges.setStyle(['a', 'b'], 'sharp')
    expect([edge('a'), edge('b')]).toEqual([null, null])
    expect(steps).toEqual([
      ['a', 'b'],
      ['a', 'b']
    ])
  })

  it('adds no step for a style the pockets have', () => {
    const { engine, steps } = fakeEngine([pocket('a'), pocket('b', chamfer(3))])
    const edges = edgeAdjuster(engine)
    edges.setStyle(['a'], 'sharp')
    edges.setStyle(['b'], 'chamfer')
    expect(steps).toEqual([])
  })

  it('makes one step of a size typed or stepped, however many times it changed', () => {
    const { engine, steps, edge } = fakeEngine([pocket('a', chamfer(1)), pocket('b', chamfer(3))])
    const edges = edgeAdjuster(engine)
    edges.adjustSize(['a', 'b'], 1.1, 'stepped')
    edges.adjustSize(['a', 'b'], 1.3, 'stepped')
    edges.commit()
    // Stepping moves each from its own size.
    expect([edge('a'), edge('b')]).toEqual([chamfer(1.3), chamfer(3.3)])
    edges.adjustSize(['a', 'b'], 2, 'typed')
    edges.commit()
    expect([edge('a'), edge('b')]).toEqual([chamfer(2), chamfer(2)])
    expect(steps).toEqual([
      ['a', 'b'],
      ['a', 'b']
    ])
  })

  it('adds no step for a size that ends where it began, and stays in its limits', () => {
    const { engine, steps, edge } = fakeEngine([pocket('a', chamfer(1))])
    const edges = edgeAdjuster(engine)
    edges.adjustSize(['a'], 5, 'typed')
    edges.adjustSize(['a'], 1, 'typed')
    edges.commit()
    expect(steps).toEqual([])
    edges.adjustSize(['a'], 50, 'typed')
    expect(edge('a')).toEqual(chamfer(10))
  })
})
