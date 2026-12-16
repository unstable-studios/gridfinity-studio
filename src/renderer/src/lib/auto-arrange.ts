/**
 * Auto-arrange: packing bins side by side on the grid (#576). The bins being arranged are
 * the selected ones, or all of them when none are selected. They go into the smallest
 * rectangle, or into a set size such as the print bed or a drawer, from the lower-left
 * corner of where they are now. Other bins stay where they are and are kept clear of. Bins
 * that don't fit are left where they are.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { GroupPlacement, LayoutGroup, LayoutPattern } from '@/layout-engine/types'
import { isBinGroup } from '@/layout-engine/types'
import { pack, packSmallest } from './pack'
import type { PackItem, PackRect, PackResult } from './pack'

/** What the bins are packed into: the smallest rectangle, or a size in mm. */
export type ArrangeInto = { kind: 'smallest' } | { kind: 'size'; width: number; depth: number }

export interface ArrangePlan {
  placements: GroupPlacement[]
  /** Bins with no room in the size, left where they are. */
  left: LayoutGroup[]
}

/** The bins to arrange: the selected bins, or every bin when no bin is selected. */
export function binsToArrange(
  groups: readonly LayoutGroup[],
  selectedIds: readonly string[]
): LayoutGroup[] {
  const bins = groups.filter(isBinGroup)
  const selected = bins.filter((bin) => selectedIds.includes(bin.id))
  return selected.length > 0 ? selected : bins
}

const NEAR = 1e-6

/**
 * How many grid units side by side fit in `mm`. A bin is made `tolerance` smaller than its
 * cells on each side, so bins packed edge to edge stand that far in from the outer cells.
 */
export function unitsIn(mm: number, unit: number, tolerance: number): number {
  return Math.floor((mm + 2 * tolerance) / unit + NEAR)
}

/**
 * Where each bin goes. `unit` is the grid size and `tolerance` the clearance a bin has on
 * each side, in mm. A bin's position is its lower-left corner with y down, so the packing
 * frame (y up) starts at the grid line at or below the lowest left edge. `looseShapes` are
 * the boxes around shapes in no bin: bins are kept clear of them, since a bin packed over
 * one would seem to hold it but not cut it. `uprightIds` are bins never turned, even with
 * `allowRotation`: a bin whose pockets are patterned, as turning it would turn its pockets
 * but not the pattern's axes, so the copies would run off the bin.
 */
export function planAutoArrange(
  groups: readonly LayoutGroup[],
  binIds: readonly string[],
  into: ArrangeInto,
  allowRotation: boolean,
  unit: number,
  tolerance = 0,
  looseShapes: readonly ShapeAABB[] = [],
  uprightIds: readonly string[] = []
): ArrangePlan {
  const bins = groups.filter((group) => binIds.includes(group.id))
  if (bins.length === 0) return { placements: [], left: [] }
  // On grid lines, so every packed bin is on the grid even if one was off it.
  const originX = Math.floor(Math.min(...bins.map((bin) => bin.x)) / unit + NEAR) * unit
  const originY = Math.ceil(Math.max(...bins.map((bin) => bin.y)) / unit - NEAR) * unit

  // A box in the frame, by its lower-left corner (y down), grown to whole grid cells.
  const inFrame = (group: { x: number; y: number; width: number; height: number }): PackRect => {
    const left = (group.x - originX) / unit
    const bottom = (originY - group.y) / unit
    const x = Math.floor(left + NEAR)
    const y = Math.floor(bottom + NEAR)
    return {
      x,
      y,
      width: Math.ceil(left + group.width / unit - NEAR) - x,
      height: Math.ceil(bottom + group.height / unit - NEAR) - y
    }
  }
  const others = [
    ...groups.filter((group) => !binIds.includes(group.id)).map(inFrame),
    ...looseShapes.map((box) =>
      inFrame({ x: box.minX, y: box.maxY, width: box.maxX - box.minX, height: box.maxY - box.minY })
    )
  ]
  // Whole cells, as `inFrame` counts them: a joined bin can be off the grid's size.
  const itemOf = (bin: LayoutGroup): PackItem => ({
    id: bin.id,
    width: Math.ceil(bin.width / unit - NEAR),
    height: Math.ceil(bin.height / unit - NEAR),
    upright: uprightIds.includes(bin.id)
  })
  const region =
    into.kind === 'smallest'
      ? null
      : {
          width: unitsIn(into.width, unit, tolerance),
          height: unitsIn(into.depth, unit, tolerance)
        }

  /**
   * Pack `packing` clear of `obstacles`. Bins left out stay where they are, so the rest are
   * packed again clear of them, until no more are left out.
   */
  const packAll = (
    packing: LayoutGroup[],
    obstacles: PackRect[]
  ): { placed: PackResult['placed']; left: LayoutGroup[] } => {
    const left = new Set<string>()
    for (;;) {
      const keptOut = packing.filter((bin) => left.has(bin.id)).map(inFrame)
      const items = packing.filter((bin) => !left.has(bin.id)).map(itemOf)
      const options = { allowRotation, obstacles: [...obstacles, ...keptOut] }
      const result = region ? pack(items, { ...options, ...region }) : packSmallest(items, options)
      if (result.unplaced.length === 0) {
        return { placed: result.placed, left: packing.filter((bin) => left.has(bin.id)) }
      }
      for (const id of result.unplaced) left.add(id)
    }
  }

  let plan = packAll(bins, others)
  if (region && plan.left.length > 0) {
    // A bin left out inside the region stands in the way of the rest, and which ones are left
    // out follows their order, not their places. Packing the bins already inside first, then
    // the rest around them, may leave out only bins that are outside it.
    const inside = (bin: LayoutGroup): boolean => {
      const r = inFrame(bin)
      return r.x < region.width && r.y < region.height
    }
    const first = packAll(bins.filter(inside), others)
    const firstRects = first.placed.map(({ id, x, y, turned }) => {
      const { width, height } = itemOf(bins.find((bin) => bin.id === id)!)
      return turned ? { x, y, width: height, height: width } : { x, y, width, height }
    })
    const rest = packAll(
      bins.filter((bin) => !inside(bin)),
      [...others, ...first.left.map(inFrame), ...firstRects]
    )
    if (first.left.length + rest.left.length < plan.left.length) {
      plan = { placed: [...first.placed, ...rest.placed], left: [...first.left, ...rest.left] }
    }
  }

  return {
    placements: plan.placed.map(({ id, x, y, turned }) => ({
      id,
      x: originX + x * unit,
      y: originY - y * unit,
      turn: turned
    })),
    left: bins.filter((bin) => plan.left.includes(bin))
  }
}

/** The bins that hold a pocket pattern, which auto-arrange never turns (see `planAutoArrange`). */
export function binsWithPocketPatterns(patterns: readonly LayoutPattern[]): string[] {
  return [...new Set(patterns.flatMap((pattern) => (pattern.groupId ? [pattern.groupId] : [])))]
}
