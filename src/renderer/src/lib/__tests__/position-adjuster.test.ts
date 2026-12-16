import { describe, expect, it } from 'vitest'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { positionAdjuster, shownPosition } from '../position-adjuster'
import type { PositionView } from '../position-adjuster'

type PositionEngine = Parameters<typeof positionAdjuster>[0]

/** Loose shapes in a map; each change that would be an undo step is noted, by batch. */
function fakeEngine(shapes: LayoutShape[]): { engine: PositionEngine; steps: string[][] } {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]))
  const steps: string[][] = []
  let open: string[] | null = null
  const note = (ids: string[]): void => {
    if (open) open.push(...ids)
    else steps.push(ids)
  }
  const engine: PositionEngine = {
    getShape: (id) => byId.get(id),
    getGroup: () => undefined,
    getShapeBounds: () => undefined,
    updateShape: (id, patch, options) => {
      byId.set(id, { ...byId.get(id)!, ...patch } as LayoutShape)
      if (!options?.transient) note([id])
    },
    translateShapes: (moves) => {
      for (const { id, dx, dy } of moves) {
        const shape = byId.get(id)!
        byId.set(id, { ...shape, x: shape.x + dx, y: shape.y + dy })
      }
      note(moves.map((move) => move.id))
    },
    batch: (fn: () => void) => {
      open = []
      fn()
      if (open.length > 0) steps.push(open)
      open = null
    }
  } satisfies Pick<LayoutEngine, keyof PositionEngine>
  return { engine, steps }
}

const loose = (id: string, x: number, y: number): LayoutShape => ({
  id,
  type: 'rect',
  x,
  y,
  width: 10,
  height: 10,
  rotation: 0,
  fill: '#000',
  stroke: '#000',
  strokeWidth: 1,
  groupId: null
})

const view = (): PositionView => ({ frame: 'canvas', point: 'center' })

describe('positionAdjuster', () => {
  it('puts every shape at a typed X, as one undo step', () => {
    const { engine, steps } = fakeEngine([loose('a', 10, 0), loose('b', 50, 30)])
    const adjuster = positionAdjuster(engine, view)
    adjuster.adjust(['a', 'b'], 'x', 25, 'typed')
    adjuster.commit('x')
    expect(shownPosition(engine, engine.getShape('a')!, view()).x).toBe(25)
    expect(shownPosition(engine, engine.getShape('b')!, view()).x).toBe(25)
    expect(shownPosition(engine, engine.getShape('b')!, view()).y, 'Y untouched').toBe(-30)
    expect(steps).toEqual([['a', 'b']])
  })

  it('moves every shape by the same step, so they keep their spacing', () => {
    const { engine } = fakeEngine([loose('a', 10, 0), loose('b', 50, 30)])
    const adjuster = positionAdjuster(engine, view)
    // Y is shown upward: a step from the first shape's 0 to 3 moves both 3 mm up.
    for (const y of [1, 2, 3]) adjuster.adjust(['a', 'b'], 'y', y, 'stepped')
    adjuster.commit('y')
    expect(engine.getShape('a')).toMatchObject({ x: 10, y: -3 })
    expect(engine.getShape('b')).toMatchObject({ x: 50, y: 27 })
  })

  it('records the move with translateShapes, so a shape can change bin at the end', () => {
    const { engine } = fakeEngine([loose('a', 10, 0)])
    const moves: unknown[] = []
    const translate = engine.translateShapes
    engine.translateShapes = (m) => {
      moves.push(...m)
      translate(m)
    }
    const adjuster = positionAdjuster(engine, view)
    adjuster.adjust(['a'], 'x', 12)
    adjuster.adjust(['a'], 'x', 14)
    expect(moves, 'nothing is recorded mid-adjustment').toEqual([])
    adjuster.commit('x')
    expect(moves).toEqual([{ id: 'a', dx: 4, dy: 0 }])
  })

  it('keeps Y open when X ends late, so Y is one undo step', () => {
    const { engine, steps } = fakeEngine([loose('a', 10, 0)])
    const adjuster = positionAdjuster(engine, view)
    adjuster.adjust(['a'], 'x', 12)
    // Y starts before X's end comes: X is recorded then.
    adjuster.adjust(['a'], 'y', 1)
    adjuster.commit('x')
    adjuster.adjust(['a'], 'y', 2)
    adjuster.commit('y')
    expect(steps, 'one step for X, one for the whole of Y').toEqual([['a'], ['a']])
    expect(engine.getShape('a')).toMatchObject({ x: 12, y: -2 })
  })

  it('records nothing for an adjustment that ends where it began', () => {
    const { engine, steps } = fakeEngine([loose('a', 10, 0)])
    const adjuster = positionAdjuster(engine, view)
    adjuster.adjust(['a'], 'x', 12)
    adjuster.adjust(['a'], 'x', 10)
    adjuster.commit('x')
    expect(steps).toEqual([])
  })
})
