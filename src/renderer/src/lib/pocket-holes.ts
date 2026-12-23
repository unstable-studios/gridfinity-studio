/**
 * How deep a pocket can go where its bin has magnet or screw holes under it.
 */
import { tooLargeToBuild } from '../../../shared/bin-limits'
import { FLOOR_THICKNESS, MAGNET_HOLE_OFFSET } from '../../../shared/gridfinity-dimensions'
import { computeDefaultPocketDepth } from '../../../shared/types/project'
import type { PocketEdge } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'
import { pocketOutlines } from './bin-csg-builder'
import { edgeProfile } from './edge-band'
import { hollowFloorZ } from './hollow-room'

type BinWithHoles = Pick<
  CSGBinParams,
  'widthUnits' | 'depthUnits' | 'heightUnits' | 'baseUnit' | 'unitHeight' | 'magnetHoles' | 'screwHoles' // prettier-ignore
>

/** An overlap of less than this is rounding, in mm. */
const NEAR = 1e-4

/** The top of the floor in a bin with no hole that reaches past its base. */
export const STANDARD_FLOOR_Z = hollowFloorZ({
  heightUnits: 0,
  unitHeight: 0,
  magnetHoles: { enabled: false, depth: 0 },
  screwHoles: { enabled: false, depth: 0 }
})

/** What the holes under a pocket mean for it. */
export interface HolesUnder {
  /** The lowest the pocket's floor can be: at least the standard floor above each hole. */
  floorZ: number
  /** Whether the pocket is cut into one of them. */
  opens: boolean
}

export const NO_HOLES: HolesUnder = { floorZ: STANDARD_FLOOR_Z, opens: false }

/** Whether a hole reaches high enough to raise the floor above it. */
const raisesFloor = (hole: BinWithHoles['screwHoles']): boolean =>
  hole.enabled && hole.depth + FLOOR_THICKNESS > STANDARD_FLOOR_Z

/**
 * The lowest a pocket's floor can be: as in a hollow bin, but raised only over the holes that
 * the pocket is over, going by its outline as it is cut. In a bin too large to build, which can
 * have holes without number, it is not worked out: the floor is one that clears them all.
 */
export function holesUnder(pocket: PocketSpec, bin: BinWithHoles): HolesUnder {
  const highest = hollowFloorZ(bin)
  if (highest <= STANDARD_FLOOR_Z || tooLargeToBuild(bin)) return { ...NO_HOLES, floorZ: highest }
  const outlines = pocketOutlines(pocket)
  if (!outlines) return NO_HOLES
  let opens = false
  const under = (hole: BinWithHoles['screwHoles']): BinWithHoles['screwHoles'] => {
    const enabled = raisesFloor(hole) && isOver(pocket, outlines, hole, bin)
    if (enabled && pocket.zTop - pocket.depth <= hole.depth + 1e-6) opens = true
    return { ...hole, enabled }
  }
  const [magnetHoles, screwHoles] = [under(bin.magnetHoles), under(bin.screwHoles)]
  return { floorZ: hollowFloorZ({ ...bin, magnetHoles, screwHoles }), opens }
}

/**
 * Tells whether an edge of a size around a pocket's top leaves the standard floor above the
 * holes beside the pocket, or all there is in a bin with less. Null when any size does. Holes
 * that the pocket itself is over are left to its depth: an edge ends above the pocket's floor.
 */
export function edgeClearsHoles(
  pocket: PocketSpec,
  bin: BinWithHoles
): ((size: number) => boolean) | null {
  const { edge, zTop } = pocket
  if (!edge || hollowFloorZ(bin) <= STANDARD_FLOOR_Z || tooLargeToBuild(bin)) return null
  const outlines = pocketOutlines(pocket)
  if (!outlines) return null
  const beside = [bin.magnetHoles, bin.screwHoles].filter(
    (hole) => raisesFloor(hole) && !isOver(pocket, outlines, hole, bin)
  )
  if (beside.length === 0) return null
  return (size) =>
    beside.every((hole) => {
      const below = Math.max(0, zTop - hole.depth - FLOOR_THICKNESS)
      return !isOver(pocket, outlines, hole, bin, edgeReach({ ...edge, size }, below))
    })
}

/** Whether a pocket as it is cut, grown by `more`, is over any hole of a kind. */
function isOver(
  pocket: PocketSpec,
  outlines: Outlines,
  hole: BinWithHoles['screwHoles'],
  bin: BinWithHoles,
  more = 0
): boolean {
  const reach = hole.diameter / 2 + Math.max(0, pocket.clearance) + more - NEAR
  return overAnyHole(outlines, reach, bin, pocket.fillRule === 'evenodd').over
}

/** How far out from the pocket's walls an edge is cut deeper than `below` from the top. */
function edgeReach(edge: PocketEdge, below: number): number {
  if (below >= edge.size) return 0
  const face = edgeProfile(edge)
  const next = face.findIndex((step) => step.below <= below)
  const [from, to] = [face[next - 1], face[next]]
  return from.out + ((from.below - below) / (from.below - to.below)) * (to.out - from.out)
}

/** The depth of a pocket on Auto, whose floor can be no lower than `floorZ`. */
export function autoPocketDepth(
  { heightUnits, unitHeight }: Pick<BinWithHoles, 'heightUnits' | 'unitHeight'>,
  floorZ: number
): number {
  const standard = computeDefaultPocketDepth(heightUnits, unitHeight)
  if (floorZ <= STANDARD_FLOOR_Z) return standard
  // Down to a tenth of a mm, so the floor over the hole is never thinner than the standard one.
  const room = Math.floor((heightUnits * unitHeight - floorZ + 1e-6) * 10) / 10
  return Math.max(0.1, Math.min(standard, room))
}

/** Where the bin's holes are along one side of it, from `low` to `high`, in order. */
function holeCenters(units: number, baseUnit: number, low: number, high: number): number[] {
  const found: number[] = []
  const cell = (at: number): number => at / baseUnit + units / 2
  const first = Math.max(0, Math.floor(cell(low)))
  for (let i = first; i < Math.min(units, cell(high)); i++) {
    const edge = baseUnit * (i - units / 2)
    for (const at of [edge + MAGNET_HOLE_OFFSET, edge + baseUnit - MAGNET_HOLE_OFFSET]) {
      if (at > low && at < high) found.push(at)
    }
  }
  return found.sort((a, b) => a - b)
}

type Outlines = ReadonlyArray<ReadonlyArray<readonly [number, number]>>

/**
 * Whether any hole's center is inside the area the outlines enclose, or closer to it than
 * `reach`: growing an outline by its clearance brings it to a hole as growing the hole would.
 *
 * An outline can have 100,000 points and a bin 4,096 holes, so they are not all compared. The
 * holes are taken in rows, the way that makes the fewest, and a side of the outline is compared
 * only with the holes of a row that it comes close to. Which holes are inside comes from where
 * the sides cross each row. `steps` counts the comparisons.
 */
export function overAnyHole(
  outlines: Outlines,
  reach: number,
  bin: Pick<BinWithHoles, 'widthUnits' | 'depthUnits' | 'baseUnit'>,
  evenOdd: boolean
): { over: boolean; steps: number } {
  const low = [Infinity, Infinity]
  const high = [-Infinity, -Infinity]
  for (const outline of outlines) {
    for (const point of outline) {
      for (const axis of [0, 1]) {
        low[axis] = Math.min(low[axis], point[axis])
        high[axis] = Math.max(high[axis], point[axis])
      }
    }
  }
  const [xs, ys] = [bin.widthUnits, bin.depthUnits].map((units, axis) =>
    holeCenters(units, bin.baseUnit, low[axis] - reach, high[axis] + reach)
  )
  if (xs.length === 0 || ys.length === 0) return { over: false, steps: 0 }
  // `r` is the axis across the rows, and `h` the one along them.
  const [r, h] = ys.length <= xs.length ? [1, 0] : [0, 1]
  const [rows, holes] = r === 1 ? [ys, xs] : [xs, ys]
  const width = holes.length + 1
  /** For each row, how the crossings past the first n holes, and no more, add up. */
  const crossings = new Int32Array(rows.length * width)
  let steps = 0

  for (const outline of outlines) {
    let a = outline[outline.length - 1]
    for (const b of outline) {
      const [dr, dh] = [b[r] - a[r], b[h] - a[h]]
      const length = dr * dr + dh * dh
      const end = Math.max(a[r], b[r]) + reach
      for (let row = countBelow(rows, Math.min(a[r], b[r]) - reach); rows[row] <= end; row++) {
        steps++
        const at = rows[row]
        if (a[r] > at !== b[r] > at) {
          const crossing = a[h] + ((at - a[r]) / dr) * dh
          crossings[row * width + countBelow(holes, crossing)] += evenOdd || dr > 0 ? 1 : -1
        }
        // The part of the side that is within reach of the row, and the holes beside it.
        const ends = [at - reach, at + reach].map((edge) => {
          const along = dr === 0 ? (edge < at ? 0 : 1) : (edge - a[r]) / dr
          return a[h] + Math.min(1, Math.max(0, along)) * dh
        })
        const last = Math.max(...ends) + reach + NEAR
        for (let i = countBelow(holes, Math.min(...ends) - reach - NEAR); holes[i] <= last; i++) {
          steps++
          const along = length > 0 ? ((at - a[r]) * dr + (holes[i] - a[h]) * dh) / length : 0
          const nearest = Math.min(1, Math.max(0, along))
          const [offR, offH] = [a[r] + dr * nearest - at, a[h] + dh * nearest - holes[i]]
          if (Math.hypot(offR, offH) < reach) return { over: true, steps }
        }
      }
      a = b
    }
  }

  for (let row = 0; row < rows.length; row++) {
    let around = 0
    for (let i = holes.length - 1; i >= 0; i--) {
      steps++
      around += crossings[row * width + i + 1]
      if (evenOdd ? around % 2 !== 0 : around !== 0) return { over: true, steps }
    }
  }
  return { over: false, steps }
}

/** How many of the values, in order, are less than `limit`. */
function countBelow(values: readonly number[], limit: number): number {
  let [from, to] = [0, values.length]
  while (from < to) {
    const middle = (from + to) >> 1
    if (values[middle] < limit) from = middle + 1
    else to = middle
  }
  return from
}
