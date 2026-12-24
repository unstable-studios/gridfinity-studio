/**
 * Pure-function tests for `findContainingBinGroup`, `findBestBinForShape` and `binsOnBaseplates`.
 *
 * They consume plain layout data directly (no engine), so these tests
 * exercise the math in isolation from any engine state. The lower-left
 * corner convention is the shared invariant under test:
 *   - group.x = leftmost world x
 *   - group.y = bottommost world y (largest screen-y)
 *   - bin spans x ∈ [x, x+width], y ∈ [y-height, y]
 */
import { describe, it, expect } from 'vitest'
import type { LayoutBaseplate, LayoutGroup } from '../types'
import {
  binsOnBaseplates,
  findContainingBinGroup,
  findBestBinForShape,
  groupContainsPoint,
  type ShapeAABB
} from '../containment'

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeBin(id: string, x: number, y: number, width: number, height: number): LayoutGroup {
  return {
    id,
    x,
    y,
    width,
    height,
    rotation: 0,
    childIds: [],
    style: { fill: '#fff', stroke: '#000', strokeWidth: 1 },
    metadata: {
      widthUnits: 1,
      depthUnits: 1,
      heightUnits: 6,
      hasLip: true
    }
  }
}

/** A non-bin group — no BinMetadata. findContainingBinGroup must ignore these. */
function makeNonBinGroup(id: string, x: number, y: number, width = 100, height = 100): LayoutGroup {
  return {
    id,
    x,
    y,
    width,
    height,
    rotation: 0,
    childIds: [],
    style: { fill: '#fff', stroke: '#000', strokeWidth: 1 }
  }
}

function aabb(minX: number, minY: number, maxX: number, maxY: number): ShapeAABB {
  return { minX, minY, maxX, maxY }
}

// A 100×100 bin with lower-left at (0, 100) → spans x ∈ [0,100], y ∈ [0,100]
const BIN_A = makeBin('bin-a', 0, 100, 100, 100)

// A 100×100 bin with lower-left at (200, 100) → spans x ∈ [200,300], y ∈ [0,100]
// Adjacent to BIN_A horizontally with a gap.
const BIN_B = makeBin('bin-b', 200, 100, 100, 100)

// ─── findContainingBinGroup ─────────────────────────────────────────────────

describe('findContainingBinGroup', () => {
  it('returns null for empty groups list', () => {
    expect(findContainingBinGroup([], 50, 50)).toBeNull()
  })

  it('returns the bin when point is strictly inside', () => {
    expect(findContainingBinGroup([BIN_A], 50, 50)?.id).toBe('bin-a')
  })

  it('treats edges as inside (inclusive AABB)', () => {
    // All four corners of BIN_A
    expect(findContainingBinGroup([BIN_A], 0, 0)?.id).toBe('bin-a') // top-left
    expect(findContainingBinGroup([BIN_A], 100, 0)?.id).toBe('bin-a') // top-right
    expect(findContainingBinGroup([BIN_A], 0, 100)?.id).toBe('bin-a') // bottom-left
    expect(findContainingBinGroup([BIN_A], 100, 100)?.id).toBe('bin-a') // bottom-right
  })

  it('returns null when point is outside all four sides', () => {
    expect(findContainingBinGroup([BIN_A], -1, 50)).toBeNull() // left of left edge
    expect(findContainingBinGroup([BIN_A], 101, 50)).toBeNull() // right of right edge
    expect(findContainingBinGroup([BIN_A], 50, -1)).toBeNull() // above top edge (smaller screen-y)
    expect(findContainingBinGroup([BIN_A], 50, 101)).toBeNull() // below bottom edge
  })

  it('ignores groups that are not bins (missing BinMetadata)', () => {
    const nonBin = makeNonBinGroup('no-meta', 0, 100)
    expect(findContainingBinGroup([nonBin], 50, 50)).toBeNull()
  })

  it('finds the correct bin when multiple non-overlapping bins exist', () => {
    expect(findContainingBinGroup([BIN_A, BIN_B], 50, 50)?.id).toBe('bin-a')
    expect(findContainingBinGroup([BIN_A, BIN_B], 250, 50)?.id).toBe('bin-b')
    expect(findContainingBinGroup([BIN_A, BIN_B], 150, 50)).toBeNull() // gap between
  })

  it('breaks ties between overlapping bins by closest center', () => {
    // Two bins overlap (collision detection should normally prevent this, but
    // the function is defensive). Point near BIN_X's center should pick X.
    const binX = makeBin('x', 0, 100, 100, 100) // center (50, 50)
    const binY = makeBin('y', 50, 100, 100, 100) // center (100, 50)
    // Point (40, 50) is inside both, closer to binX center
    expect(findContainingBinGroup([binX, binY], 40, 50)?.id).toBe('x')
    // Point (110, 50) is inside both (binX.x+width=100, binY.x+width=150),
    // closer to binY center (100, 50)
    expect(findContainingBinGroup([binX, binY], 110, 50)?.id).toBe('y')
  })
})

describe('findContainingBinGroup where bins overlap', () => {
  const center = (bin: LayoutGroup): [number, number] => [
    bin.x + bin.width / 2,
    bin.y - bin.height / 2
  ]

  it('gives every point to the bin whose center is nearest, however little nearer', () => {
    const bins = [makeBin('x', 0, 100, 100, 100), makeBin('y', 50, 120, 100, 100)]
    const wrong: number[][] = []
    // All of the overlap, and a thousandth of a millimeter to each side of the line between.
    for (let x = 50; x <= 100; x += 0.5) {
      const line = 60 - ((x - 75) * 50) / 20
      for (const y of [20, 35.3, 50, 71.1, 100, line - 0.001, line + 0.001]) {
        if (y < 20 || y > 100) continue
        const [toX, toY] = bins.map((bin) => {
          const [cx, cy] = center(bin)
          return Math.hypot(x - cx, y - cy)
        })
        if (Math.abs(toX - toY) < 1e-5) continue
        if (findContainingBinGroup(bins, x, y)?.id !== (toX < toY ? 'x' : 'y')) wrong.push([x, y])
      }
    }
    expect(wrong).toEqual([])
  })

  it('gives a point as near to both to the first', () => {
    const bins = [makeBin('x', 0, 100, 100, 100), makeBin('y', 50, 100, 100, 100)]
    expect(findContainingBinGroup(bins, 75, 50)?.id).toBe('x')
    expect(findContainingBinGroup([...bins].reverse(), 75, 50)?.id).toBe('y')
  })
})

// ─── findBestBinForShape ────────────────────────────────────────────────────

describe('findBestBinForShape', () => {
  it('returns null for empty groups list', () => {
    expect(findBestBinForShape([], aabb(0, 0, 10, 10))).toBeNull()
  })

  it('returns the bin when shape AABB is fully inside', () => {
    // Shape spans x ∈ [25,75], y ∈ [25,75] — entirely inside BIN_A
    expect(findBestBinForShape([BIN_A], aabb(25, 25, 75, 75))?.id).toBe('bin-a')
  })

  it('returns the bin when shape partially overlaps and centroid is inside', () => {
    // Shape spans x ∈ [50, 150], y ∈ [25,75] — extends past BIN_A's right edge.
    // Centroid is (100, 50) which sits exactly on the bin's right edge — inside
    // by inclusive containment.
    expect(findBestBinForShape([BIN_A], aabb(50, 25, 150, 75))?.id).toBe('bin-a')
  })

  it('returns the bin when shape partially overlaps even if centroid is outside', () => {
    // Regression: centroid-only matching missed shapes drawn on top of a bin
    // when their centroid landed a hair past an edge. Shape spans
    // x ∈ [80, 180], y ∈ [25,75] — centroid at (130, 50) is past BIN_A's right
    // edge, but the shape clearly overlaps the bin. Should still match by area.
    expect(findBestBinForShape([BIN_A], aabb(80, 25, 180, 75))?.id).toBe('bin-a')
  })

  it('returns null when shape AABB is fully outside all bins', () => {
    expect(findBestBinForShape([BIN_A], aabb(200, 200, 250, 250))).toBeNull()
  })

  it('returns null when AABB only touches the bin edge with zero overlap area', () => {
    // Shape's right edge (x=0) just touches BIN_A's left edge (x=0) but the
    // overlap area is zero (a line, not a region). Should not match.
    expect(findBestBinForShape([BIN_A], aabb(-50, 25, 0, 75))).toBeNull()
  })

  it('ignores non-bin groups', () => {
    const nonBin = makeNonBinGroup('no-meta', 0, 100)
    expect(findBestBinForShape([nonBin], aabb(25, 25, 75, 75))).toBeNull()
  })

  it('prefers the bin whose AABB contains the shape centroid over max overlap area', () => {
    // Shape spans x ∈ [80, 220], y ∈ [25,75]. Centroid (150, 50) is in the gap
    // between BIN_A (x ∈ [0,100]) and BIN_B (x ∈ [200,300]) — neither bin's
    // AABB contains the centroid. With BIN_A overlap area = 20×50 = 1000
    // and BIN_B overlap area = 20×50 = 1000, equal. Now bias the shape to
    // overlap more with BIN_A:
    const shape = aabb(50, 25, 220, 75)
    // BIN_A overlap: width = min(100, 220) - max(0, 50) = 50; area = 50×50 = 2500
    // BIN_B overlap: width = min(300, 220) - max(200, 50) = 20; area = 20×50 = 1000
    // Centroid (135, 50) — not in either bin → falls back to max-area, BIN_A.
    expect(findBestBinForShape([BIN_A, BIN_B], shape)?.id).toBe('bin-a')
  })

  it('uses centroid containment as the tiebreaker between overlap candidates', () => {
    // Three bins with binC in the gap between A and B. Shape's centroid lands
    // inside binC, and binC also has the most overlap area, so both signals
    // unambiguously point to binC over BIN_A.
    //   BIN_A:  x ∈ [0,100],   overlap with shape = 50×50 = 2500
    //   binC:   x ∈ [110,190], overlap with shape = 80×50 = 4000  ← winner
    //   BIN_B:  x ∈ [200,300], no overlap
    // Shape centroid (122.5, 50) lies inside binC's AABB.
    const binC = makeBin('c', 110, 100, 80, 100)
    const shape = aabb(50, 25, 195, 75)
    expect(findBestBinForShape([BIN_A, binC, BIN_B], shape)?.id).toBe('c')
  })

  it('breaks centroid-containment ties by distance to bin center', () => {
    // Two overlapping bins (defensive — collision normally prevents). Shape
    // centroid lands in the overlap region. Pick the bin whose center is
    // closer to the centroid.
    const binX = makeBin('x', 0, 100, 100, 100) // center (50, 50)
    const binY = makeBin('y', 50, 100, 100, 100) // center (100, 50)
    // Shape centered at (45, 50): closer to binX center
    const shape = aabb(40, 45, 50, 55)
    expect(findBestBinForShape([binX, binY], shape)?.id).toBe('x')
  })

  it('handles the zero-area shape (degenerate AABB)', () => {
    // A point-shape (minX === maxX, minY === maxY) inside a bin still has
    // zero area. With area > 0 required, it falls through to null even
    // though geometrically the point is inside the bin.
    expect(findBestBinForShape([BIN_A], aabb(50, 50, 50, 50))).toBeNull()
  })
})

describe('findContainingBinGroup at an edge', () => {
  const bin = makeBin('bin', 0, 84, 84, 84)

  it('counts a point a rounding error past the edge as inside', () => {
    expect(findContainingBinGroup([bin], 84 + 1e-9, 42)?.id).toBe('bin')
    expect(findContainingBinGroup([bin], -1e-9, 42)?.id).toBe('bin')
    expect(findContainingBinGroup([bin], 42, 84 + 1e-9)?.id).toBe('bin')
    expect(findContainingBinGroup([bin], 42, -1e-9)?.id).toBe('bin')
  })

  it('counts a point clearly past the edge as outside', () => {
    expect(findContainingBinGroup([bin], 84.01, 42)).toBeNull()
    expect(findContainingBinGroup([bin], 42, -0.01)).toBeNull()
  })
})

describe('groupContainsPoint at an edge', () => {
  const bin = makeBin('bin', 0, 84, 84, 84)

  it('counts a point a rounding error past the edge as inside, and one clearly past it as not', () => {
    expect(groupContainsPoint(bin, 84 + 1e-9, 42)).toBe(true)
    expect(groupContainsPoint(bin, 42, 0)).toBe(true)
    expect(groupContainsPoint(bin, 84.01, 42)).toBe(false)
    expect(groupContainsPoint(bin, 42, 84.01)).toBe(false)
  })
})

// ─── binsOnBaseplates ────────────────────────────────────────────────────────

describe('binsOnBaseplates', () => {
  /** 4 × 2 cells of 50, from x 0 to 200 and y 0 to 100. */
  const plate = (id: string, overrides: Partial<LayoutBaseplate> = {}): LayoutBaseplate => ({
    id,
    x: 0,
    y: 100,
    widthUnits: 4,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: [],
    ...overrides
  })
  const on = (ids: string[], baseplates: LayoutBaseplate[], groups: LayoutGroup[]): string[] =>
    binsOnBaseplates(
      {
        baseplates,
        groups,
        gridConfig: { size: 50, enabled: true, visible: true, origin: { x: 0, y: 0 } }
      },
      ids
    )

  it('goes by the center of a bin, whatever hangs over the edge', () => {
    const bins = [
      makeBin('inside', 0, 100, 50, 50),
      makeBin('mostly', 100, 100, 150, 50),
      makeBin('barely', 180, 100, 100, 50),
      makeBin('larger', -100, 200, 400, 300),
      makeBin('away', 500, 100, 50, 50),
      makeNonBinGroup('not a bin', 0, 100, 50, 50)
    ]
    expect(on(['a'], [plate('a')], bins)).toEqual(['inside', 'mostly', 'larger'])
  })

  it('counts the padding as part of the baseplate', () => {
    const bins = [makeBin('bin', 180, 100, 100, 50)]
    const padding = { left: 0, right: 30, front: 0, back: 0 }
    expect(on(['a'], [plate('a', { padding })], bins)).toEqual(['bin'])
  })

  it('gives a bin on two baseplates to the one whose center is nearest, asked for or not', () => {
    // Centers at 100 and 200, and the bin's at 125.
    const plates = [plate('a'), plate('b', { x: 100 })]
    const bins = [makeBin('bin', 100, 100, 50, 100)]
    expect(on(['a'], plates, bins)).toEqual(['bin'])
    expect(on(['b'], plates, bins)).toEqual([])
    expect(on(['a', 'b'], plates, bins)).toEqual(['bin'])
  })

  it('gives a bin as near to both to one of them only', () => {
    const plates = [plate('a'), plate('b', { x: 200 })]
    const bins = [makeBin('across', 150, 100, 100, 100)]
    expect([...on(['a'], plates, bins), ...on(['b'], plates, bins)]).toEqual(['across'])
  })

  it.each([25.4, 37.3, 41.7, 42, 50.8])(
    'keeps a bin across a seam with the same baseplate wherever they are moved, at %s mm',
    (size) => {
      const plates = [plate('a', { y: 2 * size }), plate('b', { x: 4 * size, y: 2 * size })]
      const across = makeBin('across', 3 * size, 2 * size, 2 * size, 2 * size)
      const gridConfig = { size, enabled: true, visible: true, origin: { x: 0, y: 0 } }
      const owners = new Set<string>()
      for (let move = 0; move < 500; move++) {
        // Each is moved by adding to where it was, as a drag does, so rounding errors add up.
        const dx = (((move * 7) % 23) - 11) * size
        const dy = (((move * 5) % 17) - 8) * size
        for (const item of [...plates, across])
          Object.assign(item, { x: item.x + dx, y: item.y + dy })
        const layout = { baseplates: plates, groups: [across], gridConfig }
        owners.add(['a', 'b'].filter((id) => binsOnBaseplates(layout, [id]).length > 0).join())
      }
      expect([...owners]).toEqual(['a'])
    }
  )
})
