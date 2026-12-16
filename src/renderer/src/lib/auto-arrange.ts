/**
 * Auto-arrange: packing bins on the grid with no gaps (#576). The bins being arranged are
 * the selected ones, or all of them when none are selected. They go into the smallest
 * rectangle, or into a set size such as the print bed or a drawer, from the lower-left
 * corner of where they are now. Other bins stay where they are and are kept clear of. Bins
 * that don't fit are left where they are.
 */
import type { GroupPlacement, LayoutGroup } from '@/layout-engine/types'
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
export function binsToArrange(groups: readonly LayoutGroup[], selectedIds: readonly string[]) {
  const bins = groups.filter(isBinGroup)
  const selected = bins.filter((bin) => selectedIds.includes(bin.id))
  return selected.length > 0 ? selected : bins
}

/** How many grid units fit in `mm`, allowing for a size typed as a whole number of units. */
function unitsIn(mm: number, unit: number): number {
  return Math.floor(mm / unit + 1e-6)
}

/**
 * Where each bin goes. `unit` is the grid size in mm. A bin's position is its lower-left
 * corner with y down, so the packing frame (y up) starts at the lowest left edge.
 */
export function planAutoArrange(
  groups: readonly LayoutGroup[],
  binIds: readonly string[],
  into: ArrangeInto,
  allowRotation: boolean,
  unit: number
): ArrangePlan {
  const bins = groups.filter((group) => binIds.includes(group.id))
  if (bins.length === 0) return { placements: [], left: [] }
  const originX = Math.min(...bins.map((bin) => bin.x))
  const originY = Math.max(...bins.map((bin) => bin.y))

  // A group in the frame, grown to whole grid cells so packed bins stay on the grid.
  const inFrame = (group: LayoutGroup): PackRect => {
    const left = (group.x - originX) / unit
    const bottom = (originY - group.y) / unit
    const x = Math.floor(left + 1e-6)
    const y = Math.floor(bottom + 1e-6)
    return {
      x,
      y,
      width: Math.ceil(left + group.width / unit - 1e-6) - x,
      height: Math.ceil(bottom + group.height / unit - 1e-6) - y
    }
  }
  const others = groups.filter((group) => !binIds.includes(group.id)).map(inFrame)
  const items: PackItem[] = bins.map((bin) => ({
    id: bin.id,
    width: Math.round(bin.width / unit),
    height: Math.round(bin.height / unit)
  }))

  // Bins left out stay where they are, so the rest are packed again clear of them, until
  // no more are left out.
  const left = new Set<string>()
  let result: PackResult
  for (;;) {
    const obstacles = [...others, ...bins.filter((bin) => left.has(bin.id)).map(inFrame)]
    const packing = items.filter((item) => !left.has(item.id))
    result =
      into.kind === 'smallest'
        ? packSmallest(packing, { allowRotation, obstacles })
        : pack(packing, {
            width: unitsIn(into.width, unit),
            height: unitsIn(into.depth, unit),
            allowRotation,
            obstacles
          })
    if (result.unplaced.length === 0) break
    for (const id of result.unplaced) left.add(id)
  }

  return {
    placements: result.placed.map(({ id, x, y, turned }) => ({
      id,
      x: originX + x * unit,
      y: originY - y * unit,
      turn: turned
    })),
    left: bins.filter((bin) => left.has(bin.id))
  }
}
