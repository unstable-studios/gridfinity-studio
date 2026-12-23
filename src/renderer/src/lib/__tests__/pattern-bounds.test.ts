import { describe, expect, it } from 'vitest'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutPattern } from '@/layout-engine/types'
import { looseBoxes, patternsOfShape, wholeShapeBounds } from '../pattern-bounds'
import { planAutoArrange } from '../auto-arrange'

/** Just what these functions read: 10 mm squares by their lower-left corner, y down. */
function engineWith(
  shapes: { id: string; x: number; y: number; groupId: string | null }[],
  patterns: LayoutPattern[]
): LayoutEngine {
  return {
    getAllShapes: () => shapes,
    getAllGroups: () => [],
    getPatterns: () => patterns,
    getGridConfig: () => ({ size: 42 }),
    getTolerance: () => 0.25,
    getShapeBounds: (id: string) => {
      const shape = shapes.find((s) => s.id === id)
      return shape && { minX: shape.x, minY: shape.y - 10, maxX: shape.x + 10, maxY: shape.y }
    }
  } as unknown as LayoutEngine
}

const along = (id: string, sourceId: string, x: number, y: number, count: number, pitch: number) =>
  ({
    id,
    sourceId,
    groupId: null,
    axes: [
      { direction: { x, y }, count, spacing: { mode: 'pitch', value: pitch, measure: 'center' } }
    ]
  }) satisfies LayoutPattern

describe('patterned pockets as a whole', () => {
  const engine = engineWith(
    [
      { id: 'a', x: 0, y: 0, groupId: null },
      { id: 'plain', x: 300, y: 0, groupId: null },
      { id: 'held', x: 600, y: 0, groupId: 'bin' }
    ],
    [
      along('row', 'a', 1, 0, 3, 50),
      along('up', 'row', 0, 1, 2, 60),
      along('in', 'held', 1, 0, 2, 20)
    ]
  )

  it('gives the box around every copy, nested levels included', () => {
    const boxes = wholeShapeBounds(engine, ['a', 'plain', 'gone'])
    expect(boxes.get('a')).toEqual({ minX: 0, minY: -70, maxX: 110, maxY: 0 })
    expect(boxes.get('plain')).toEqual({ minX: 300, minY: -10, maxX: 310, maxY: 0 })
    expect(boxes.has('gone')).toBe(false)
  })

  it('finds every level that repeats a shape', () => {
    expect(patternsOfShape(engine, 'a').map((p) => p.id)).toEqual(['up', 'row'])
    expect(patternsOfShape(engine, 'plain')).toEqual([])
  })

  it('lists every loose shape and copy, and none in a bin', () => {
    const lefts = looseBoxes(engine).map((b) => [b.minX, b.maxY])
    expect(lefts).toHaveLength(7)
    expect(lefts).toEqual(
      expect.arrayContaining([
        [0, 0],
        [50, 0],
        [100, 0],
        [0, -60],
        [50, -60],
        [100, -60],
        [300, 0]
      ])
    )
  })

  it('keeps auto-arranged bins clear of every loose copy', () => {
    // Copies in cells 1 and 3 of the bottom row; the source is far off to the left.
    const loose = engineWith(
      [{ id: 'a', x: -200, y: -10, groupId: null }],
      [
        {
          ...along('p', 'a', 1, 0, 3, 1),
          axes: [
            {
              direction: { x: 1, y: 0 },
              count: 3,
              spacing: { mode: 'array', values: [0, 252, 336], measure: 'offset' }
            }
          ]
        }
      ]
    )
    const bins = ['b', 'c'].map((id, i) => ({
      id,
      x: i * 420,
      y: 0,
      width: 42,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: '', stroke: '', strokeWidth: 1 },
      metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
    }))
    const into = { kind: 'size', width: 5 * 42, depth: 42 } as const
    const plan = planAutoArrange(bins, ['b', 'c'], into, false, 42, 0, looseBoxes(loose))
    expect(plan.placements.map((p) => p.x / 42)).toEqual([0, 2])
  })
})
