import { describe, it, expect } from 'vitest'
import {
  binAround,
  binsOverlap,
  boxGap,
  clusterBoxes,
  planWrap,
  wallMargin,
  type BinBox,
  type PlannedBin,
  type WrapItem
} from '../wrap-in-bins'
import type { ShapeAABB } from '@/layout-engine/containment'

const UNIT = 42
const OPTIONS = { unit: UNIT, origin: { x: 0, y: 0 }, tolerance: 0.5, maxGap: UNIT }

/** A box from its left and top edges and its size. Screen y grows downward. */
const box = (left: number, top: number, width: number, height = width): ShapeAABB => ({
  minX: left,
  minY: top,
  maxX: left + width,
  maxY: top + height
})
const item = (bounds: ShapeAABB, clearance = 0.25): WrapItem => ({ bounds, clearance })

/** The bin a plan made, as a box in the lower-left convention. */
const asBox = (bin: PlannedBin): BinBox => ({
  x: bin.x,
  y: bin.y,
  width: bin.widthUnits * UNIT,
  height: bin.depthUnits * UNIT
})

/** Whether `inner`, moved by the bin's offset, stays `margin` inside `bin`. */
const holds = (bin: PlannedBin, inner: ShapeAABB, margin: number): boolean =>
  inner.minX + bin.dx >= bin.x + margin - 1e-9 &&
  inner.maxX + bin.dx <= bin.x + bin.widthUnits * UNIT - margin + 1e-9 &&
  inner.maxY + bin.dy <= bin.y - margin + 1e-9 &&
  inner.minY + bin.dy >= bin.y - bin.depthUnits * UNIT + margin - 1e-9

describe('boxGap', () => {
  it('is 0 for boxes that overlap or touch', () => {
    expect(boxGap(box(0, 0, 10), box(5, 5, 10))).toBe(0)
    expect(boxGap(box(0, 0, 10), box(10, 0, 10))).toBe(0)
  })

  it('is the distance on the axis the boxes are further apart', () => {
    expect(boxGap(box(0, 0, 10), box(30, 0, 10))).toBe(20)
    expect(boxGap(box(0, 0, 10), box(15, 40, 10))).toBe(30)
  })
})

describe('clusterBoxes', () => {
  it('puts boxes closer than the gap together', () => {
    expect(clusterBoxes([box(0, 0, 10), box(20, 0, 10)], 42)).toEqual([[0, 1]])
  })

  it('keeps boxes the gap or more apart separate', () => {
    expect(clusterBoxes([box(0, 0, 10), box(52, 0, 10)], 42)).toEqual([[0], [1]])
  })

  it('joins boxes through the ones between them', () => {
    const chain = [box(0, 0, 10), box(200, 0, 10), box(40, 0, 10), box(80, 0, 10)]
    expect(clusterBoxes(chain, 42)).toEqual([[0, 2, 3], [1]])
  })

  it('returns nothing for no boxes', () => {
    expect(clusterBoxes([], 42)).toEqual([])
  })
})

describe('wallMargin', () => {
  it('clears the rounded corner, the lip and the wall with the pocket clearance', () => {
    expect(wallMargin(0.5, 0.25)).toBeCloseTo(0.5 + 3.75)
    expect(wallMargin(0.5, 4)).toBeCloseTo(0.5 + 0.95 + 4)
  })
})

describe('binAround', () => {
  it('makes a 1×1 bin on the grid around a small shape', () => {
    expect(binAround([item(box(10, -20, 10))], [0], OPTIONS)).toEqual({
      x: 0,
      y: 0,
      width: UNIT,
      height: UNIT
    })
  })

  it('goes by a grid that has moved', () => {
    const options = { ...OPTIONS, origin: { x: 15, y: -40 } }
    // From 20 to 30 across and -60 to -50 down, in the cell from 15 and up from -40.
    expect(binAround([item(box(20, -60, 10))], [0], options)).toEqual({
      x: 15,
      y: -40,
      width: UNIT,
      height: UNIT
    })
  })

  it('grows a unit when the shape sits across a grid line', () => {
    // 30 mm wide, but across the line at x = 42: no single square holds it with its margin.
    const bin = binAround([item(box(30, -20, 30, 10))], [0], OPTIONS)
    expect(bin.width).toBe(2 * UNIT)
    expect(bin.x).toBe(0)
  })

  it('keeps every shape clear of the wall', () => {
    const items = [item(box(5, -90, 20)), item(box(60, -40, 25, 30), 1)]
    const bin = binAround(items, [0, 1], OPTIONS)
    const margin = wallMargin(0.5, 1)
    for (const { bounds } of items) {
      expect(bounds.minX).toBeGreaterThanOrEqual(bin.x + margin)
      expect(bounds.maxX).toBeLessThanOrEqual(bin.x + bin.width - margin)
      expect(bounds.maxY).toBeLessThanOrEqual(bin.y - margin)
      expect(bounds.minY).toBeGreaterThanOrEqual(bin.y - bin.height + margin)
    }
    expect(bin.x % UNIT).toBe(0)
    expect(bin.y % UNIT).toBe(0)
  })
})

describe('planWrap', () => {
  it('puts shapes that are close together in one bin', () => {
    const items = [item(box(10, -30, 10)), item(box(25, -30, 10))]
    const bins = planWrap(items, [], OPTIONS)
    expect(bins).toHaveLength(1)
    expect(bins[0].members).toEqual([0, 1])
    expect(bins[0]).toMatchObject({ widthUnits: 1, depthUnits: 1, dx: 0, dy: 0 })
  })

  it('leaves out shapes that would need a bin past the size limit', () => {
    const items = [item(box(10, -30, 10)), item(box(300, -100, 101 * UNIT, 20))]
    expect(planWrap(items, [], OPTIONS).map((bin) => bin.members)).toEqual([[0]])
    // So large that one more grid unit changes nothing.
    expect(planWrap([item(box(1e300, 0, 1e290, 10))], [], OPTIONS)).toEqual([])
  })

  it('keeps a bin that has to move off the shapes that were left out', () => {
    // A bin is in the way of the small shape. Free cells nearest to it are under the long one.
    const small = item(box(10, -30, 10))
    const long = item(box(75, -40, 101 * UNIT, 30))
    const [bin, ...rest] = planWrap(
      [small, long],
      [{ x: 0, y: 0, width: UNIT, height: UNIT }],
      OPTIONS
    )
    expect(rest).toEqual([])
    expect(bin.members).toEqual([0])
    expect(binsOverlap(asBox(bin), { x: 75, y: -10, width: 101 * UNIT, height: 30 })).toBe(false)
  })

  it('finds a place clear of a bin that reaches farther than it looks', () => {
    const side = 1_000_000 * UNIT
    const huge = { x: -side / 2, y: side / 2, width: side, height: side }
    const [bin] = planWrap([item(box(10, -30, 10))], [huge], OPTIONS)
    expect(binsOverlap(asBox(bin), huge)).toBe(false)
  })

  it('gives shapes far apart a bin each, sized to them', () => {
    const items = [
      item(box(10, -30, 10)),
      item(box(300, -100, 60, 20)),
      item(box(15, -32, 8)),
      item(box(330, -60, 10))
    ]
    const bins = planWrap(items, [], OPTIONS)
    expect(bins.map((bin) => bin.members)).toEqual([
      [0, 2],
      [1, 3]
    ])
    expect(bins[0]).toMatchObject({ widthUnits: 1, depthUnits: 1 })
    expect(bins[1]).toMatchObject({ widthUnits: 2, depthUnits: 2 })
    expect(binsOverlap(asBox(bins[0]), asBox(bins[1]))).toBe(false)
    for (const bin of bins) {
      for (const member of bin.members) {
        expect(holds(bin, items[member].bounds, wallMargin(0.5, 0.25))).toBe(true)
      }
    }
  })

  it('shares a bin between clusters whose bins would overlap', () => {
    // 15 mm apart, more than the gap, but each needs a bin that reaches over the other.
    const items = [item(box(0, -30, 30)), item(box(45, -30, 15))]
    const bins = planWrap(items, [], { ...OPTIONS, maxGap: 10 })
    expect(bins).toHaveLength(1)
    expect(bins[0].members).toEqual([0, 1])
  })

  it('moves a bin that would land on an existing one, with its shapes, to the nearest free place', () => {
    const existing: BinBox[] = [{ x: 0, y: 0, width: 2 * UNIT, height: 2 * UNIT }]
    // A loose shape at the bin's corner: its own bin would overlap.
    const items = [item(box(70, -20, 10))]
    const [bin] = planWrap(items, existing, OPTIONS)
    expect(binsOverlap(asBox(bin), existing[0])).toBe(false)
    expect(Math.abs(bin.dx) + Math.abs(bin.dy)).toBe(UNIT)
    expect(holds(bin, items[0].bounds, wallMargin(0.5, 0.25))).toBe(true)
  })

  it('moves to the place nearest in a straight line, not the first ring with room', () => {
    // Every place within three units is taken but the one diagonally three down and right,
    // about 4.2 units away. Four units right is nearer.
    const existing: BinBox[] = [
      { x: -3 * UNIT, y: 2 * UNIT, width: 7 * UNIT, height: 6 * UNIT },
      { x: -3 * UNIT, y: 3 * UNIT, width: 6 * UNIT, height: UNIT }
    ]
    const [bin] = planWrap([item(box(10, -30, 10))], existing, OPTIONS)
    expect(bin).toMatchObject({ dx: 4 * UNIT, dy: 0, x: 4 * UNIT, y: 0 })
  })

  it('keeps new bins off each other when one has to move', () => {
    const existing: BinBox[] = [{ x: 42, y: 0, width: UNIT, height: UNIT }]
    const items = [item(box(10, -30, 10)), item(box(52, -30, 10)), item(box(200, -30, 10))]
    const bins = planWrap(items, existing, { ...OPTIONS, maxGap: 5 })
    const all = [...existing, ...bins.map(asBox)]
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) expect(binsOverlap(all[i], all[j])).toBe(false)
    }
    expect(bins.flatMap((bin) => bin.members).sort()).toEqual([0, 1, 2])
  })

  it('moves only the bin that has to, not one that fits where it is', () => {
    const existing: BinBox[] = [{ x: 0, y: 0, width: 2 * UNIT, height: UNIT }]
    // A's bin lands on the existing one. B's fits, just right of where A's would be.
    const items = [item(box(70, -30, 10)), item(box(140, -30, 10))]
    const [a, b] = planWrap(items, existing, { ...OPTIONS, maxGap: 5 })
    expect(b).toMatchObject({ members: [1], dx: 0, dy: 0 })
    expect(a.members).toEqual([0])
    expect(a).toMatchObject({ dx: 0, dy: UNIT })
    const all = [...existing, asBox(a), asBox(b)]
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) expect(binsOverlap(all[i], all[j])).toBe(false)
    }
  })

  it('keeps a moved bin off loose shapes that are not being put in bins', () => {
    const existing: BinBox[] = [{ x: 0, y: 0, width: 2 * UNIT, height: UNIT }]
    const shape = item(box(70, -30, 10))
    // With nothing else around, the bin moves one unit right.
    expect(planWrap([shape], existing, OPTIONS)[0]).toMatchObject({ dx: UNIT, dy: 0 })
    // A loose shape there sends it one unit down instead.
    const [bin] = planWrap([shape], existing, OPTIONS, [box(130, -30, 10)])
    expect(bin).toMatchObject({ dx: 0, dy: UNIT })
    expect(binsOverlap(asBox(bin), { x: 130, y: -20, width: 10, height: 10 })).toBe(false)
  })

  it('makes no bins for no shapes', () => {
    expect(planWrap([], [], OPTIONS)).toEqual([])
  })
})
