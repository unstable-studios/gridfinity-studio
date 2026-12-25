/**
 * Auto-arrange: packing bins side by side on the grid (#576). The bins being arranged are
 * the selected ones, or all of them when none are selected. They go into the smallest
 * rectangle, or into a set size such as the print bed or a drawer, from the lower-left
 * corner of where they are now. Other bins stay where they are and are kept clear of. Bins
 * that don't fit are left where they are. A group of bins (spec 016) is packed as one, and isn't
 * turned.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { GroupPlacement, LayoutGroup } from '@/layout-engine/types'
import { isBinGroup } from '@/layout-engine/types'
import { TakenCells, pack, packSmallest } from './pack'
import type { PackItem, PackRect, PackResult } from './pack'

/** What the bins are packed into: the smallest rectangle, or a size in mm. */
export type ArrangeInto = { kind: 'smallest' } | { kind: 'size'; width: number; depth: number }

export interface ArrangePlan {
  placements: GroupPlacement[]
  /** Bins with no room in the size, left where they are. */
  left: LayoutGroup[]
  /** The groups of bins among those that are larger than the size, so ones with no room in any. */
  groupsTooLarge: string[]
}

/** Which item group a bin is in, or null. */
type ItemGroupOf = (binId: string) => string | null

const NO_GROUPS: ItemGroupOf = () => null

/**
 * The bins to arrange: the selected bins, with the others of their groups, or every bin when no
 * bin is selected.
 */
export function binsToArrange(
  groups: readonly LayoutGroup[],
  selectedIds: readonly string[],
  itemGroupOf: ItemGroupOf = NO_GROUPS
): LayoutGroup[] {
  const bins = groups.filter(isBinGroup)
  const selected = bins.filter((bin) => selectedIds.includes(bin.id))
  if (selected.length === 0) return bins
  const itemGroups = new Set(selected.flatMap(({ id }) => itemGroupOf(id) ?? []))
  return bins.filter((bin) => selected.includes(bin) || itemGroups.has(itemGroupOf(bin.id) ?? ''))
}

/** What is packed as one: a bin, or a group of them, with the box around it. */
interface Block {
  id: string
  bins: LayoutGroup[]
  x: number
  y: number
  width: number
  height: number
}

function blocksOf(bins: readonly LayoutGroup[], itemGroupOf: ItemGroupOf): Block[] {
  const byGroup = new Map<string, LayoutGroup[]>()
  for (const bin of bins) {
    const key = itemGroupOf(bin.id) ?? bin.id
    byGroup.set(key, [...(byGroup.get(key) ?? []), bin])
  }
  return [...byGroup].map(([id, members]) => {
    const x = Math.min(...members.map((bin) => bin.x))
    const y = Math.max(...members.map((bin) => bin.y))
    const right = Math.max(...members.map((bin) => bin.x + bin.width))
    const top = Math.min(...members.map((bin) => bin.y - bin.height))
    return { id, bins: members, x, y, width: right - x, height: y - top }
  })
}

const NEAR = 1e-6

/** The tallest shape that is counted by the cell, in grid units. */
const MAX_ROWS = 1000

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
 * the boxes around shapes in no bin and their pattern copies (`looseBoxes`): bins are kept
 * clear of them, since a bin packed over one would seem to hold it but not cut it. `grid` is a
 * corner of the grid. The bins of a group keep their places in it.
 */
export function planAutoArrange(
  groups: readonly LayoutGroup[],
  binIds: readonly string[],
  into: ArrangeInto,
  allowRotation: boolean,
  unit: number,
  tolerance = 0,
  looseShapes: readonly ShapeAABB[] = [],
  grid: { x: number; y: number } = { x: 0, y: 0 },
  itemGroupOf: ItemGroupOf = NO_GROUPS
): ArrangePlan {
  const bins = groups.filter((group) => binIds.includes(group.id))
  if (bins.length === 0) return { placements: [], left: [], groupsTooLarge: [] }
  // On grid lines, so every packed bin is on the grid even if one was off it.
  const lowest = Math.max(...bins.map((bin) => bin.y))
  const leftmost = Math.min(...bins.map((bin) => bin.x))
  const originX = grid.x + Math.floor((leftmost - grid.x) / unit + NEAR) * unit
  const originY = grid.y + Math.ceil((lowest - grid.y) / unit - NEAR) * unit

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
  const shapes = looseShapes.map((box) =>
    inFrame({ x: box.minX, y: box.maxY, width: box.maxX - box.minX, height: box.maxY - box.minY })
  )
  // As cells, not one by one: a pattern can have thousands of copies. A shape taller than any
  // bin is kept whole, as cells are held row by row.
  const cells = new TakenCells(shapes.filter((rect) => rect.height <= MAX_ROWS))
  const others = [
    ...groups.filter((group) => !binIds.includes(group.id)).map(inFrame),
    ...shapes.filter((rect) => rect.height > MAX_ROWS)
  ]
  // Whole cells, as `inFrame` counts them: a joined bin can be off the grid's size.
  const itemOf = (block: Block): PackItem => ({
    id: block.id,
    width: Math.ceil(block.width / unit - NEAR),
    height: Math.ceil(block.height / unit - NEAR),
    isFixed: block.bins.length > 1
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
    packing: Block[],
    obstacles: PackRect[]
  ): { placed: PackResult['placed']; left: Block[] } => {
    const left = new Set<string>()
    for (;;) {
      const keptOut = packing.filter(({ id }) => left.has(id)).map(inFrame)
      const items = packing.filter(({ id }) => !left.has(id)).map(itemOf)
      const options = { allowRotation, obstacles: [...obstacles, ...keptOut], cells }
      const result = region ? pack(items, { ...options, ...region }) : packSmallest(items, options)
      if (result.unplaced.length === 0) {
        return { placed: result.placed, left: packing.filter(({ id }) => left.has(id)) }
      }
      for (const id of result.unplaced) left.add(id)
    }
  }

  const blocks = blocksOf(bins, itemGroupOf)
  let plan = packAll(blocks, others)
  if (region && plan.left.length > 0) {
    // A bin left out inside the region stands in the way of the rest, and which ones are left
    // out follows their order, not their places. Packing the bins already inside first, then
    // the rest around them, may leave out only bins that are outside it.
    const inside = (block: Block): boolean => {
      const r = inFrame(block)
      return r.x < region.width && r.y < region.height
    }
    const first = packAll(blocks.filter(inside), others)
    const firstRects = first.placed.map(({ id, x, y, turned }) => {
      const { width, height } = itemOf(blocks.find((block) => block.id === id)!)
      return turned ? { x, y, width: height, height: width } : { x, y, width, height }
    })
    const rest = packAll(
      blocks.filter((block) => !inside(block)),
      [...others, ...first.left.map(inFrame), ...firstRects]
    )
    if (first.left.length + rest.left.length < plan.left.length) {
      plan = { placed: [...first.placed, ...rest.placed], left: [...first.left, ...rest.left] }
    }
  }

  return {
    placements: plan.placed.flatMap(({ id, x, y, turned }) => {
      const block = blocks.find((other) => other.id === id)!
      return block.bins.map((bin) => ({
        id: bin.id,
        x: originX + x * unit + (bin.x - block.x),
        y: originY - y * unit + (bin.y - block.y),
        turn: turned
      }))
    }),
    left: bins.filter((bin) => plan.left.some((block) => block.bins.includes(bin))),
    groupsTooLarge: plan.left.flatMap((block) => {
      const { width, height, isFixed } = itemOf(block)
      const isTooLarge =
        isFixed && region !== null && (width > region.width || height > region.height)
      return isTooLarge ? [block.id] : []
    })
  }
}
