import { describe, expect, it } from 'vitest'
import { binPocketShapes, uncutCopyWarnings, type PocketLayout } from '../pattern-pockets'
import type { PocketOptions } from '../pocket-reach'
import { buildBinParams } from '../bin-params'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { BinMetadata, LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import type { PatternAxis } from '../../../../shared/types/project'

const config = DEFAULT_GRIDFINITY_CONFIG

const bin = (id: string): LayoutGroup & { metadata: BinMetadata } =>
  ({
    id,
    x: 0,
    y: 0,
    width: 126,
    height: 84,
    rotation: 0,
    childIds: [],
    metadata: { widthUnits: 3, depthUnits: 2, heightUnits: 4, hasLip: false }
  }) as unknown as LayoutGroup & { metadata: BinMetadata }

const pocket = (id: string, groupId: string | null, x = 0, y = 0): LayoutShape =>
  ({
    id,
    type: 'rect',
    x,
    y,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '',
    stroke: '',
    strokeWidth: 1,
    groupId,
    metadata: { name: `Pocket ${id}` }
  }) as LayoutShape

const along = (x: number, y: number, count: number, value: number, gap = false): PatternAxis => ({
  direction: { x, y },
  count,
  spacing: { mode: 'pitch', value, measure: gap ? 'gap' : 'center' }
})

const pattern = (id: string, sourceId: string, axes: PatternAxis[]): LayoutPattern => ({
  id,
  sourceId,
  groupId: 'bin',
  axes
})

const options: PocketOptions = {
  baseUnit: 42,
  tolerance: 0.25,
  shapeExtent: () => ({ width: 10, height: 10 })
}

const layout = (shapes: LayoutShape[], patterns: LayoutPattern[]): PocketLayout => ({
  shapes,
  groups: [bin('bin'), bin('other')],
  patterns
})

/** The pockets the converter makes for the bin, as [posX, posY] pairs, sorted. */
function pocketPlaces(shapes: LayoutShape[]): [number, number][] {
  return (
    buildBinParams(bin('bin'), shapes, config)
      // `+ 0` reads a flipped -0 as 0.
      .pockets.map((p): [number, number] => [p.posX + 0, p.posY + 0])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  )
}

describe('binPocketShapes', () => {
  it('cuts a 3x2 pattern as six pockets, X to the right and Y to the back', () => {
    const shapes = binPocketShapes(
      'bin',
      layout(
        [pocket('s', 'bin', -20, 10)],
        [pattern('p', 's', [along(1, 0, 3, 20), along(0, 1, 2, 15)])]
      ),
      options
    )
    // Stored Y is down and the converter's Y is up: the source at y 10 is at the front.
    expect(pocketPlaces(shapes)).toEqual([
      [-20, -10],
      [-20, 5],
      [0, -10],
      [0, 5],
      [20, -10],
      [20, 5]
    ])
  })

  it('cuts every copy of a nested pattern: each copy of the inner one, at each outer place', () => {
    const shapes = binPocketShapes(
      'bin',
      layout(
        [pocket('s', 'bin')],
        [
          pattern('inner', 's', [along(1, 0, 2, 20)]),
          pattern('outer', 'inner', [along(0, 1, 3, 15)])
        ]
      ),
      options
    )
    expect(pocketPlaces(shapes)).toEqual([
      [0, 0],
      [0, 15],
      [0, 30],
      [20, 0],
      [20, 15],
      [20, 30]
    ])
  })

  it('measures a gap from the box around what the level repeats', () => {
    // The inner pair spans 30 mm (two 10 mm pockets 20 apart), so a 5 mm gap is a 35 mm step.
    const shapes = binPocketShapes(
      'bin',
      layout(
        [pocket('s', 'bin')],
        [
          pattern('inner', 's', [along(1, 0, 2, 20)]),
          pattern('outer', 'inner', [along(1, 0, 2, 5, true)])
        ]
      ),
      options
    )
    expect(pocketPlaces(shapes).map(([x]) => x)).toEqual([0, 20, 35, 55])
  })

  it('gives every copy its own id and the source its name, depth and clearance', () => {
    const source = { ...pocket('s', 'bin'), metadata: { pocket: { depth: 6, clearance: 0.5 } } }
    const shapes = binPocketShapes(
      'bin',
      layout([source], [pattern('p', 's', [along(1, 0, 4, 12)])]),
      options
    )
    expect(new Set(shapes.map((s) => s.id)).size).toBe(4)
    expect(shapes[0]).toBe(source)
    const named = binPocketShapes(
      'bin',
      layout([pocket('s', 'bin')], [pattern('p', 's', [along(1, 0, 2, 12)])]),
      options
    )
    // A warning about a copy names it as one.
    expect(buildBinParams(bin('bin'), named, config).pockets.map((p) => p.name)).toEqual([
      'Pocket s',
      'Pocket s copy'
    ])
    const pockets = buildBinParams(bin('bin'), shapes, config).pockets
    expect(pockets.map((p) => [p.depth, p.clearance])).toEqual(Array(4).fill([6, 0.5]))
  })

  it('cuts a copy that reaches past the wall, and leaves out one wholly outside the bin', () => {
    // From the center the bin reaches 63 mm: the copy at 60 crosses the wall, the one at 90
    // is past it.
    const shapes = binPocketShapes(
      'bin',
      layout([pocket('s', 'bin')], [pattern('p', 's', [along(1, 0, 4, 30)])]),
      options
    )
    expect(pocketPlaces(shapes).map(([x]) => x)).toEqual([0, 30, 60])
  })

  it('leaves out the source too when it is wholly outside the bin', () => {
    const shapes = binPocketShapes(
      'bin',
      layout([pocket('s', 'bin', -90)], [pattern('p', 's', [along(1, 0, 3, 60)])]),
      options
    )
    expect(pocketPlaces(shapes).map(([x]) => x)).toEqual([-30, 30])
  })

  it('keeps one just outside the bin whose edge or clearance still reaches in', () => {
    // Flush with the bin's right edge at 63, and one 20 mm on.
    const cut = (pocketConfig: Record<string, unknown>, tolerance = 0.25): number =>
      binPocketShapes(
        'bin',
        layout(
          [{ ...pocket('s', 'bin', 68), metadata: { pocket: pocketConfig } }],
          [pattern('p', 's', [along(1, 0, 2, 20)])]
        ),
        { ...options, tolerance }
      ).length
    expect(cut({ clearance: 0 })).toBe(0)
    expect(cut({ clearance: 0, edge: { style: 'chamfer', size: 10 } })).toBe(1)
    expect(cut({ clearance: 0, edge: { style: 'fillet', size: 21 } })).toBe(2)
    // The bin's solid starts its tolerance inside that edge.
    expect(cut({ clearance: 0.25 })).toBe(0)
    expect(cut({ clearance: 0.5 })).toBe(1)
    expect(cut({}, 0.1)).toBe(1)
  })

  it('goes by what a turned pocket draws, which its position is not the middle of', () => {
    // A right triangle turned 45°, as on the canvas: 35/√2 up from its position and 5/√2 down.
    const triangle = {
      ...pocket('s', 'bin'),
      type: 'polygon',
      rotation: 45,
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 0, y: 40 }
      ]
    } as unknown as LayoutShape
    const size = { width: 70 / Math.SQRT2, height: 40 / Math.SQRT2 }
    const cut = (y: number): number =>
      binPocketShapes(
        'bin',
        layout([{ ...triangle, y }], [pattern('p', 's', [along(1, 0, 2, 5)])]),
        { ...options, shapeExtent: () => size }
      ).length
    // The bin's front edge is at 42: at 60 the top of it still reaches in, at 67 it does not.
    expect(cut(60)).toBe(2)
    expect(cut(67)).toBe(0)
    // Its back edge is at -42: at -50 all of it is past it, though half its height is not.
    expect(cut(-50)).toBe(0)
  })

  it('leaves out patterns of pockets in other bins, and leaves a bin without patterns as is', () => {
    const shapes = [pocket('s', 'bin'), pocket('t', 'other')]
    const patterned = layout(shapes, [
      { ...pattern('p', 't', [along(1, 0, 3, 20)]), groupId: 'other' }
    ])
    expect(binPocketShapes('bin', patterned, options).map((s) => s.id)).toEqual(['s'])
    expect(binPocketShapes('other', patterned, options)).toHaveLength(3)
  })

  it('cuts each copy of a turned pocket turned the same, spaced by its turned box', () => {
    // A 10 by 4 pocket turned a quarter: its box is 4 wide, so a 2 mm gap makes a 6 mm pitch.
    const turned = { ...pocket('s', 'bin'), width: 10, height: 4, rotation: 90 } as LayoutShape
    const shapes = binPocketShapes(
      'bin',
      layout([turned], [pattern('p', 's', [along(1, 0, 3, 2, true)])]),
      { ...options, shapeExtent: () => ({ width: 4, height: 10 }) }
    )
    expect(shapes.map((s) => [s.x, s.rotation])).toEqual([
      [0, 90],
      [6, 90],
      [12, 90]
    ])
  })

  it('cuts nothing more for a pattern whose source is gone', () => {
    const shapes = binPocketShapes(
      'bin',
      layout([pocket('s', 'bin')], [pattern('p', 'missing', [along(1, 0, 3, 20)])]),
      options
    )
    expect(shapes.map((s) => s.id)).toEqual(['s'])
  })
})

describe('uncutCopyWarnings', () => {
  const named = { ...bin('bin'), metadata: { ...bin('bin').metadata, name: 'Bin 1' } }
  const warnings = (shapes: LayoutShape[], patterns: LayoutPattern[]): string[] =>
    uncutCopyWarnings('bin', { ...layout(shapes, patterns), groups: [named] }, options)

  it('counts exactly the copies that are left out', () => {
    // The bin reaches 63 mm from its center: the copy at 60 crosses the wall and is cut.
    const row = (count: number): LayoutPattern => pattern('p', 's', [along(1, 0, count, 30)])
    const shapes = [pocket('s', 'bin')]
    expect(warnings(shapes, [row(3)])).toEqual([])
    expect(warnings(shapes, [row(4)])).toEqual([
      'Bin 1: 1 copy of Pocket s is outside the bin, so it isn’t cut.'
    ])
    expect(warnings(shapes, [row(1003)])).toEqual([
      'Bin 1: 1,000 copies of Pocket s are outside the bin, so they aren’t cut.'
    ])
  })

  it('counts the source too, says it once for each pattern, and passes over other bins', () => {
    const shapes = [pocket('s', 'bin', -90), pocket('t', 'bin'), pocket('u', 'other', 200)]
    const patterns = [
      pattern('p', 's', [along(1, 0, 3, 60)]),
      pattern('q', 't', [along(1, 0, 2, 100)]),
      { ...pattern('r', 'u', [along(1, 0, 2, 100)]), groupId: 'other' }
    ]
    expect(warnings(shapes, patterns)).toEqual([
      'Bin 1: 1 copy of Pocket s is outside the bin, so it isn’t cut.',
      'Bin 1: 1 copy of Pocket t is outside the bin, so it isn’t cut.'
    ])
  })
})
