/**
 * What a right-click menu is about, from the selection it acts on. The canvas selects what
 * is under the pointer before the menu opens, so the selection says what was clicked.
 */
import { offGrid } from '@/layout-engine/input-math'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, GridConfig, LayoutGroup } from '@/layout-engine/types'
import { binOverlaps } from './draw-bin'
import type { DrawnBin } from './draw-bin'

export type Bin = LayoutGroup & { metadata: BinMetadata }

export type MenuTarget =
  /** Nothing selected: a right-click on empty canvas. */
  | { kind: 'none' }
  /** One bin, and nothing else. */
  | { kind: 'bin'; bin: Bin }
  /** Shapes only. */
  | { kind: 'shapes' }
  /** Several bins, or bins and shapes together. */
  | { kind: 'mixed' }

export function menuTarget(groups: LayoutGroup[], selectedIds: string[]): MenuTarget {
  if (selectedIds.length === 0) return { kind: 'none' }
  const selected = new Set(selectedIds)
  const bins = groups.filter((group) => selected.has(group.id)).filter(isBinGroup)
  if (bins.length === 0) return { kind: 'shapes' }
  if (bins.length === 1 && selectedIds.length === 1) return { kind: 'bin', bin: bins[0] }
  return { kind: 'mixed' }
}

/**
 * Where an empty bin the size of `bin` goes when added beside it: touching its right edge,
 * and if that is taken its left, top or bottom. Null when all four are taken. Beside a bin that
 * is off the grid, the new one goes on the grid, less than a unit away.
 */
export function placeBeside(
  bin: Bin,
  groups: LayoutGroup[],
  grid: Pick<GridConfig, 'size' | 'origin'>
): DrawnBin | null {
  const { width, height } = bin
  const { widthUnits, depthUnits } = bin.metadata
  const { dx, dy } = offGrid(bin, grid)
  const x = bin.x + dx
  const y = bin.y + dy
  /** One more unit out on a side where the grid is short of the bin's edge. */
  const clear = (short: boolean): number => (short ? grid.size : 0)
  const places = [
    { x: x + width + clear(dx < 0), y },
    { x: x - width - clear(dx > 0), y },
    { x, y: y - height - clear(dy > 0) },
    { x, y: y + height + clear(dy < 0) }
  ]
  const beside = places.map((place) => ({ ...place, width, height, widthUnits, depthUnits }))
  return beside.find((place) => !binOverlaps(groups, place)) ?? null
}
