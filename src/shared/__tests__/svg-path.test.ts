import { describe, expect, it } from 'vitest'
import {
  MAX_PATH_COMMANDS,
  filledArea,
  flattenPath,
  formatPath,
  parsePath,
  transformPath,
  type PathPoint
} from '../svg-path'

const TOLERANCE = 0.005

/** The path's outlines, for a path that can be read. */
function outlines(data: string, tolerance = TOLERANCE): PathPoint[][] {
  const path = parsePath(data)
  if (!path) throw new Error(`could not read ${data}`)
  return flattenPath(path, tolerance, 100_000)!
}

/** The corners of a path of straight lines, as [x, y]. */
const corners = (data: string): number[][] => outlines(data)[0].map(({ x, y }) => [x, y])

describe('parsePath', () => {
  it('reads absolute and relative lines alike', () => {
    const square = [
      [10, 10],
      [30, 10],
      [30, 20],
      [10, 20]
    ]
    expect(corners('M10 10 L30 10 L30 20 L10 20 Z')).toEqual(square)
    expect(corners('m10,10l20,0l0,10l-20,0z')).toEqual(square)
    expect(corners('M10 10H30V20H10Z')).toEqual(square)
    expect(corners('m10 10h20v10h-20z')).toEqual(square)
    // More points after a move are lines, and one sign or point can end a number.
    expect(corners('m10 10 20 0 0 10-20 0')).toEqual(square)
    expect(corners('M1e1.1e2L30 10 30 20 10 20')).toEqual(square)
  })

  it('starts again from where the last outline began after a Z', () => {
    expect(formatPath(parsePath('M1 2h3v3z l5 5 0 5z')!)).toBe('M1 2L4 2L4 5ZM1 2L6 7L6 12Z')
  })

  it('mirrors the last handle in S and T, only after a curve of the same kind', () => {
    expect(formatPath(parsePath('M0 0C0 5 5 10 10 10S20 5 20 0')!)).toBe(
      'M0 0C0 5 5 10 10 10C15 10 20 5 20 0'
    )
    expect(formatPath(parsePath('M0 0S5 10 10 10')!)).toBe('M0 0C0 0 5 10 10 10')
    expect(formatPath(parsePath('M0 0Q3 6 6 0T12 0')!)).toBe('M0 0C2 4 4 4 6 0C8 -4 10 -4 12 0')
    expect(formatPath(parsePath('M0 0L6 0T12 0')!)).toBe('M0 0L6 0C6 0 8 0 12 0')
  })

  it('reads arcs, with flags run together and radii that are too small', () => {
    // Half a circle of radius 10 around (10, 0), then back.
    for (const { x, y } of outlines('M0 0a10 10 0 0120 0a10 10 0 01-20 0z')[0]) {
      expect(Math.hypot(x - 10, y)).toBeCloseTo(10, 2)
    }
    // Radii of 1 can't reach: they grow to 10.
    const grown = outlines('M0 0A1 1 0 0 1 20 0')[0]
    expect(Math.min(...grown.map((p) => p.y))).toBeCloseTo(-10, 2)
    // The large arc of the two, turned the other way.
    const large = outlines('M0 0A10 10 0 1 0 10 10')[0]
    expect(Math.max(...large.map((p) => p.y))).toBeCloseTo(20, 2)
    expect(formatPath(parsePath('M0 0A0 5 0 0 1 9 9')!)).toBe('M0 0L9 9')
    expect(formatPath(parsePath('M0 0A5 5 0 0 1 0 0')!)).toBe('M0 0')
  })

  it('refuses what is not path data', () => {
    for (const data of ['L1 1', 'M1', 'M0 0 L1', 'M0 0 X', 'M0 0A1 1 0 2 0 5 5', 'M0 0L1e999 0']) {
      expect(parsePath(data), data).toBeNull()
    }
    expect(parsePath('M0 0L2e6 0')).toBeNull()
    expect(parsePath('M0 0C9e6 0 1 1 2 2')).toBeNull()
    expect(parsePath('')).toEqual([])
    expect(parsePath('  ')).toEqual([])
  })

  it('stops at the most commands a path can have, however long the text', () => {
    expect(parsePath(`M0 0${'h1'.repeat(MAX_PATH_COMMANDS - 1)}`)).toHaveLength(MAX_PATH_COMMANDS)
    expect(parsePath(`M0 0${'h1'.repeat(MAX_PATH_COMMANDS)}`)).toBeNull()
    const started = performance.now()
    expect(parsePath(`M0 0${'h1'.repeat(2_000_000)}`)).toBeNull()
    expect(parsePath(`M0 0L${'1'.repeat(2_000_000)}`)).toBeNull()
    expect(parsePath(`M0 0${' '.repeat(2_000_000)}X`)).toBeNull()
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe('flattenPath', () => {
  it('keeps every curve within the tolerance', () => {
    // A quarter circle of radius 50, whose cubic is within 0.02 mm of it on its own.
    const k = 50 * 0.5522847498
    const quarter = `M50 0C50 ${k} ${k} 50 0 50`
    const exact = (t: number): PathPoint => {
      const s = 1 - t
      const at = (a: number, b: number, c: number, d: number): number =>
        s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d
      return { x: at(50, 50, k, 0), y: at(0, k, 50, 50) }
    }
    for (const tolerance of [0.5, 0.05, 0.005]) {
      const points = outlines(quarter, tolerance)[0]
      let worst = 0
      for (let i = 0; i <= 5000; i++) {
        const p = exact(i / 5000)
        let nearest = Infinity
        for (let j = 1; j < points.length; j++) {
          const [a, b] = [points[j - 1], points[j]]
          const along =
            ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) /
            ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)
          const t = Math.min(1, Math.max(0, along))
          nearest = Math.min(
            nearest,
            Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y))
          )
        }
        worst = Math.max(worst, nearest)
      }
      expect(worst).toBeLessThanOrEqual(tolerance)
      // And not with many times the points it takes.
      expect(worst).toBeGreaterThan(tolerance / 10)
    }
  })

  it('gives up past the most points asked for', () => {
    const path = parsePath('M0 0C0 1e6 1e6 1e6 1e6 0')!
    expect(flattenPath(path, TOLERANCE, 100)).toBeNull()
    expect(flattenPath(path, TOLERANCE, 100_000)).not.toBeNull()
  })

  it('has one outline for each part, without the point that closes it', () => {
    const [outer, inner] = outlines('M0 0H10V10H0V0Z M2 2H8V8H2Z')
    expect(outer).toHaveLength(4)
    expect(inner).toHaveLength(4)
  })
})

describe('transformPath', () => {
  it('moves every point, handles included', () => {
    const path = parsePath('M1 0C1 1 2 2 3 0Z')!
    // A quarter turn and a move: (x, y) goes to (-y + 10, x).
    expect(formatPath(transformPath(path, [0, 1, -1, 0, 10, 0]))).toBe('M10 1C9 1 8 2 10 3Z')
  })
})

describe('filledArea', () => {
  const area = (data: string, rule: 'nonzero' | 'evenodd' = 'nonzero'): number =>
    filledArea(outlines(data), rule)

  it('measures what the fill rule fills', () => {
    expect(area('M0 0H10V10H0Z')).toBeCloseTo(100)
    // A hole run the other way is one under both rules, and run the same way under one.
    expect(area('M0 0H10V10H0Z M2 2V8H8V2Z')).toBeCloseTo(64)
    expect(area('M0 0H10V10H0Z M2 2H8V8H2Z')).toBeCloseTo(100)
    expect(area('M0 0H10V10H0Z M2 2H8V8H2Z', 'evenodd')).toBeCloseTo(64)
    // A bow tie, whose two halves run opposite ways.
    expect(area('M0 0L10 10V0L0 10Z')).toBeCloseTo(50)
  })

  it('finds nothing in a line, or in a hole as large as what it is in', () => {
    expect(area('M0 0L10 10')).toBe(0)
    expect(area('M0 0L10 0L5 0')).toBe(0)
    expect(area('M0 0H10V10H0Z M0 0V10H10V0Z')).toBeCloseTo(0)
    expect(area('M5 5')).toBe(0)
    expect(filledArea([], 'nonzero')).toBe(0)
  })
})
