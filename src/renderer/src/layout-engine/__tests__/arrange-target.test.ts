import { describe, expect, it } from 'vitest'
import { arrangeTarget } from '../arrange-target'
import { distributeAcrossMoves } from '../arrange'
import type { LayoutEngine } from '../interface'
import type { LayoutGroup, RectShape } from '../types'

const bin = (hasLip: boolean): LayoutGroup => ({
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 42,
  rotation: 0,
  childIds: ['a', 'b'],
  style: { fill: '', stroke: '', strokeWidth: 1, cornerRadius: 4 },
  metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip, name: 'Bin 1' }
})

const pocket = (id: string, x: number, clearance?: number): RectShape => ({
  id,
  type: 'rect',
  x,
  y: 63,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '',
  stroke: '',
  strokeWidth: 1,
  groupId: 'bin',
  metadata: clearance === undefined ? {} : { pocket: { clearance } }
})

/** Just what `arrangeTarget` reads, for one bin and its pockets, in world coordinates. */
function engineWith(group: LayoutGroup, shapes: RectShape[]): LayoutEngine {
  return {
    getGroup: (id: string) => (id === group.id ? group : undefined),
    getShape: (id: string) => shapes.find((s) => s.id === id),
    getPatterns: () => [],
    getAllShapes: () => shapes,
    getAllGroups: () => [group],
    getShapeBounds: (id: string) => {
      const s = shapes.find((shape) => shape.id === id)
      if (!s) return undefined
      return {
        minX: s.x - s.width / 2,
        minY: s.y - s.height / 2,
        maxX: s.x + s.width / 2,
        maxY: s.y + s.height / 2
      }
    }
  } as unknown as LayoutEngine
}

describe('arrangeTarget in a bin', () => {
  it('keeps the wall and the pockets’ clearance clear, without a lip', () => {
    const engine = engineWith(bin(false), [pocket('a', 20), pocket('b', 40, 0.5)])
    const target = arrangeTarget(engine, ['bin'], 0.25)!
    // Tolerance 0.25, wall 0.95, and the larger clearance, 0.5.
    expect(target.frame!.minX).toBeCloseTo(1.7, 6)
    expect(target.frame!.maxX).toBeCloseTo(84 - 1.7, 6)
    expect(target.frame!.minY).toBeCloseTo(42 + 1.7, 6)
    expect(target.frame!.maxY).toBeCloseTo(84 - 1.7, 6)
  })

  it('keeps the stacking lip clear when the bin has one', () => {
    const engine = engineWith(bin(true), [pocket('a', 20), pocket('b', 40)])
    const target = arrangeTarget(engine, ['bin'], 0.25)!
    expect(target.frame!.minX).toBeCloseTo(0.25 + 2.85, 6)
  })

  it('distributes the pockets with equal gaps inside that margin', () => {
    const engine = engineWith(bin(true), [pocket('a', 20), pocket('b', 40)])
    const target = arrangeTarget(engine, ['bin'], 0.25)!
    const moves = distributeAcrossMoves(target.boxes, 'horizontal', target.frame!)
    const a = 15 + moves.find((m) => m.id === 'a')!.dx
    const b = 35 + moves.find((m) => m.id === 'b')!.dx
    const inset = 3.1
    const gap = (84 - 2 * inset - 20) / 3
    expect(a).toBeCloseTo(inset + gap, 6)
    expect(b).toBeCloseTo(inset + 2 * gap + 10, 6)
  })

  it('measures one pocket against the same inside, to center it', () => {
    const engine = engineWith(bin(false), [pocket('a', 20)])
    const target = arrangeTarget(engine, ['a'], 0.25)!
    expect(target.kind).toBe('shapeInBin')
    expect((target.frame!.minX + target.frame!.maxX) / 2).toBeCloseTo(42, 6)
  })
})
