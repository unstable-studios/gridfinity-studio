import { describe, expect, it } from 'vitest'
import type { PathPoint } from '../../../../shared/svg-path'
import { NearPoints } from '../box-tree'
import { nestOutlines, type PaintedOutline } from '../nest-outlines'
import { cutOut } from './read-svg'

/** Points that count how often they are read. */
function counted(): { reads: () => number; point: (x: number, y: number) => PathPoint } {
  let reads = 0
  const point = (x: number, y: number): PathPoint => ({
    get x() {
      reads++
      return x
    },
    get y() {
      reads++
      return y
    }
  })
  return { reads: () => reads, point }
}

/** Places spread evenly over a disc, in no order. */
const spread = (i: number, count: number, radius: number): [number, number] => {
  const from = radius * Math.sqrt(i / count)
  return [from * Math.cos(i * 2.4), from * Math.sin(i * 2.4)]
}

describe('NearPoints', () => {
  it('finds what measuring every point does', () => {
    const points = Array.from({ length: 300 }, (_, i) => {
      const [x, y] = spread(i, 300, 1)
      return { x, y }
    })
    // Some in one place, and some that are not looked for.
    points.push({ ...points[7] }, { ...points[7] })
    const indexes = points.map((_, i) => i).filter((i) => i % 5 !== 0)
    const near = new NearPoints(points, indexes)
    for (const [i, from] of points.entries()) {
      for (const reach of [0.05, Infinity]) {
        const best = indexes
          .filter((other) => other !== i && other % 3 !== 0)
          .map((index) => ({
            index,
            distance: Math.hypot(points[index].x - from.x, points[index].y - from.y)
          }))
          .filter(({ distance }) => distance <= reach)
          .sort((a, b) => a.distance - b.distance || a.index - b.index)[0]
        expect(near.nearest(i, reach, (other) => other % 3 === 0)).toEqual(best ?? null)
      }
    }
  })

  it('reads few of them for each, however close together they all are', () => {
    const readsEach = (count: number): number => {
      const { reads, point } = counted()
      const points = Array.from({ length: count }, (_, i) => point(...spread(i, count, 0.1)))
      const near = new NearPoints(points, [...points.keys()])
      for (const i of points.keys()) near.nearest(i, 0.05)
      return reads() / count
    }
    // Four times the points would be four times the reads each, were every one measured.
    expect(readsEach(8_000)).toBeLessThan(readsEach(2_000) * 1.5)
  })
})

describe('nestOutlines', () => {
  it('reads little of a long outline for each one inside it', () => {
    const readsEach = (count: number): number => {
      const { reads, point } = counted()
      const outline = (corners: PathPoint[], width: number, height: number): PaintedOutline => {
        const { x, y } = corners[0]
        const box = { minX: x, minY: y, maxX: x + width, maxY: y + height }
        return {
          corners: [corners],
          fillRule: 'evenodd',
          paint: 'none',
          whiteness: 0,
          isClear: false,
          lined: true,
          veils: [],
          clips: [],
          area: width * height,
          box
        }
      }
      // A comb, and a triangle over each of its teeth.
      const comb = [point(0, 0)]
      for (let i = 0; i < count; i++) {
        comb.push(point(i, 50), point(i, 90), point(i + 0.5, 90), point(i + 0.5, 50))
      }
      comb.push(point(count, 0))
      const triangles = Array.from({ length: count }, (_, i) =>
        outline([point(i + 0.2, 9), point(i + 0.6, 9), point(i + 0.6, 9.4)], 0.4, 0.4)
      )
      const before = reads()
      const { nested } = nestOutlines([outline(comb, count, 90), ...triangles], cutOut)
      expect(nested).toHaveLength(1)
      expect(nested[0].holes).toHaveLength(count)
      return (reads() - before) / count
    }
    expect(readsEach(800)).toBeLessThan(readsEach(200) * 1.5)
  })
})
