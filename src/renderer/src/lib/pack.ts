/**
 * Packing rectangles into a region, for auto-arrange: bins on the grid, and pockets in a bin.
 *
 * Frame: x to the right and y up from the region's lower-left corner, in whatever unit the
 * caller uses (grid units for bins, mm for pockets). Items go in tallest first, each at the
 * lowest place it fits and then the leftmost (bottom-left fill), so items of one height form
 * rows. Every item is kept `gap` from every other and from the obstacles, and inside the
 * region.
 */

export interface PackItem {
  id: string
  width: number
  height: number
  /** Never turned, though others may be. */
  isFixed?: boolean
}

/** A rectangle in the frame, by its lower-left corner. */
export interface PackRect {
  x: number
  y: number
  width: number
  height: number
}

/** Sizes closer than this are equal: positions are sums of sizes and gaps. */
const NEAR = 1e-6

/** Where the first of `sorted` that is `least` or more is, by halving. */
function firstAt(sorted: readonly number[], least: number): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle] >= least) high = middle
    else low = middle + 1
  }
  return low
}

/**
 * Cells of a whole-number frame that are taken, for obstacles by the thousand: however many
 * rectangles are added, a place is checked against its own rows only, and only those with taken
 * cells. Cells left of or below the frame are left out, as nothing is packed there.
 */
export class TakenCells {
  /** By row, the runs of taken cells as [from, to), in order and apart. */
  private rows = new Map<number, Array<[number, number]>>()
  /** The rows with any, from the bottom up. */
  private rowsTaken: number[]
  /** Where the taken cells end: the right of each run, and the top of each row's rectangles. */
  readonly rights: number[]
  readonly tops: number[]

  constructor(rects: Iterable<PackRect>) {
    const tops = new Set<number>()
    for (const rect of rects) {
      const from = Math.max(0, rect.x)
      const to = rect.x + rect.width
      const top = rect.y + rect.height
      if (to <= from || top <= 0) continue
      tops.add(top)
      for (let y = Math.max(0, rect.y); y < top; y++) {
        const row = this.rows.get(y)
        if (row) row.push([from, to])
        else this.rows.set(y, [[from, to]])
      }
    }
    const rights = new Set<number>()
    for (const [y, runs] of this.rows) {
      const merged: Array<[number, number]> = []
      for (const [from, to] of runs.sort((a, b) => a[0] - b[0])) {
        const last = merged[merged.length - 1]
        if (last && from <= last[1]) last[1] = Math.max(last[1], to)
        else merged.push([from, to])
      }
      this.rows.set(y, merged)
      for (const [, to] of merged) rights.add(to)
    }
    this.rowsTaken = [...this.rows.keys()].sort((a, b) => a - b)
    this.rights = [...rights]
    this.tops = [...tops]
  }

  /** How far right `rect` must start to clear a run it is on, or null when it is on none. */
  blockedUntil(rect: PackRect): number | null {
    const [bottom, top] = [Math.floor(rect.y + NEAR), rect.y + rect.height - NEAR]
    const { rowsTaken } = this
    for (let i = firstAt(rowsTaken, bottom); i < rowsTaken.length && rowsTaken[i] < top; i++) {
      const runs = this.rows.get(rowsTaken[i])!
      // The first run ending past the left of `rect`.
      let low = 0
      let high = runs.length
      while (low < high) {
        const middle = (low + high) >> 1
        if (runs[middle][1] > rect.x + NEAR) high = middle
        else low = middle + 1
      }
      const run = runs[low]
      if (run && run[0] < rect.x + rect.width - NEAR) return run[1]
    }
    return null
  }
}

export interface PackOptions {
  /** The region's size. `Infinity` for no limit on that side. */
  width: number
  height: number
  /** Space kept between items, and between an item and an obstacle. */
  gap?: number
  /** Items may be turned a quarter turn, swapping width and height. */
  allowRotation?: boolean
  /** Places items keep clear of, such as bins that are not being arranged. */
  obstacles?: readonly PackRect[]
  /** More places to keep clear of, by whole cells. `gap` is not kept from them. */
  cells?: TakenCells
}

/** Where an item went: its lower-left corner, and whether it was turned. */
export interface Packed {
  id: string
  x: number
  y: number
  turned: boolean
}

export interface PackResult {
  placed: Packed[]
  /** Items with no room left, in the order they were given. */
  unplaced: string[]
  /** The width and height the placed items take up, from the region's corner. */
  width: number
  height: number
}

/** The ways an item may go in: as it is, and turned a quarter turn if it may be. */
function sizesOf(
  { width, height, isFixed }: PackItem,
  allowRotation: boolean
): Array<{ width: number; height: number; turned: boolean }> {
  const asIs = { width, height, turned: false }
  return allowRotation && !isFixed && width !== height
    ? [asIs, { width: height, height: width, turned: true }]
    : [asIs]
}

function apart(a: PackRect, b: PackRect, gap: number): boolean {
  return (
    a.x + a.width + gap <= b.x + NEAR ||
    b.x + b.width + gap <= a.x + NEAR ||
    a.y + a.height + gap <= b.y + NEAR ||
    b.y + b.height + gap <= a.y + NEAR
  )
}

/** 0 and the given places at or past it, each once, in increasing order. */
function candidates(places: number[]): number[] {
  const sorted = [0, ...places.filter((p) => p >= -NEAR)].sort((a, b) => a - b)
  return sorted.filter((p, i) => i === 0 || p - sorted[i - 1] > NEAR)
}

/** The lowest, then leftmost, place among the candidates where a `size` box fits. */
function firstFit(
  xs: number[],
  ys: number[],
  size: { width: number; height: number },
  taken: readonly PackRect[],
  gap: number,
  region: { width: number; height: number },
  cells?: TakenCells
): PackRect | null {
  for (const y of ys) {
    if (y + size.height > region.height + NEAR) break
    // What this row can touch. A place left of the far side of a rectangle it overlaps is no
    // better, so the search goes on from there.
    const beside = taken.filter(
      (other) => y + size.height + gap > other.y + NEAR && other.y + other.height + gap > y + NEAR
    )
    let from = 0
    for (const x of xs) {
      if (x + size.width > region.width + NEAR) break
      if (x < from - NEAR) continue
      const rect = { x, y, width: size.width, height: size.height }
      const until = cells?.blockedUntil(rect) ?? null
      if (until !== null) {
        from = until
        continue
      }
      const blocking = beside.find((other) => !apart(rect, other, gap))
      if (!blocking) return rect
      from = blocking.x + blocking.width + gap
    }
  }
  return null
}

/** Tallest first, then widest; with rotation, by the longer side, then the shorter. */
function packingOrder(items: readonly PackItem[], allowRotation: boolean): PackItem[] {
  const key = (item: PackItem): [number, number] =>
    allowRotation
      ? [Math.max(item.width, item.height), Math.min(item.width, item.height)]
      : [item.height, item.width]
  return [...items].sort((a, b) => {
    const [a1, a2] = key(a)
    const [b1, b2] = key(b)
    return b1 - a1 || b2 - a2
  })
}

/** Pack `items` into the region. Items that don't fit are left out and listed. */
export function pack(items: readonly PackItem[], options: PackOptions): PackResult {
  const gap = options.gap ?? 0
  const allowRotation = options.allowRotation ?? false
  const obstacles = options.obstacles ?? []
  const cells = options.cells
  const taken: PackRect[] = [...obstacles]
  const placed: Packed[] = []
  const left = new Set<string>()
  // Sizes that had no room. Places are only ever taken, so they have none later either.
  const noRoom = new Set<string>()

  for (const item of packingOrder(items, allowRotation)) {
    const sizeKey = `${item.width}x${item.height}${item.isFixed ? ' fixed' : ''}`
    if (noRoom.has(sizeKey)) {
      left.add(item.id)
      continue
    }
    // Every place an item can rest against: the region's edges, or another item's far side.
    // Lowest first, then leftmost, so the first place that fits is the best for its size.
    const xs = candidates([...(cells?.rights ?? []), ...taken.map((r) => r.x + r.width + gap)])
    const ys = candidates([...(cells?.tops ?? []), ...taken.map((r) => r.y + r.height + gap)])
    let best: (PackRect & { turned: boolean }) | null = null
    for (const size of sizesOf(item, allowRotation)) {
      const found = firstFit(xs, ys, size, taken, gap, options, cells)
      if (
        found &&
        (!best || found.y < best.y - NEAR || (found.y <= best.y + NEAR && found.x < best.x - NEAR))
      ) {
        best = { ...found, turned: size.turned }
      }
    }
    if (!best) {
      left.add(item.id)
      noRoom.add(sizeKey)
      continue
    }
    taken.push(best)
    placed.push({ id: item.id, x: best.x, y: best.y, turned: best.turned })
  }

  const fitted = placed.map(({ id, x, y, turned }) => {
    const item = items.find((candidate) => candidate.id === id)!
    return turned
      ? { x, y, width: item.height, height: item.width }
      : { x, y, width: item.width, height: item.height }
  })
  return {
    placed,
    unplaced: items.filter((item) => left.has(item.id)).map((item) => item.id),
    width: Math.max(0, ...fitted.map((r) => r.x + r.width)),
    height: Math.max(0, ...fitted.map((r) => r.y + r.height))
  }
}

/** About how many widths `packSmallest` tries at most. */
const MAX_WIDTHS = 10_000

/**
 * Pack `items` into the smallest rectangle that holds them all, for items whose sizes are
 * whole numbers (grid units). Each width from the widest item to all of them side by side is
 * tried; the smallest area wins, then the squarer, then the narrower.
 */
export function packSmallest(
  items: readonly PackItem[],
  options: Omit<PackOptions, 'width' | 'height'>
): PackResult {
  const gap = options.gap ?? 0
  const allowRotation = options.allowRotation ?? false
  if (items.length === 0) return { placed: [], unplaced: [], width: 0, height: 0 }
  const widths = items.map((item) => sizesOf(item, allowRotation).map(({ width }) => width))
  const narrowest = Math.max(...widths.map((ways) => Math.min(...ways)))
  const widest = widths.reduce((sum, ways) => sum + Math.max(...ways), 0) + gap * (items.length - 1)
  let best: PackResult | null = null
  const score = (r: PackResult): [number, number, number] => [
    r.width * r.height,
    Math.max(r.width, r.height) / Math.max(NEAR, Math.min(r.width, r.height)),
    r.width
  ]
  const area = items.reduce((sum, item) => sum + item.width * item.height, 0)
  // Every width, unless there are more than anyone's bins would give.
  const step = Math.max(1, Math.floor((widest - narrowest) / MAX_WIDTHS))
  for (let width = narrowest; width <= widest + NEAR; width += step) {
    // Whole-number sizes: this width needs at least this height, so it can't beat a smaller
    // area found already.
    if (best && width * Math.ceil(area / width - NEAR) > best.width * best.height + NEAR) continue
    const result = pack(items, { ...options, width, height: Infinity })
    if (result.unplaced.length > 0) continue
    if (!best) {
      best = result
      continue
    }
    const [a1, a2, a3] = score(result)
    const [b1, b2, b3] = score(best)
    if (
      a1 < b1 - NEAR ||
      (Math.abs(a1 - b1) <= NEAR && (a2 < b2 - NEAR || (a2 === b2 && a3 < b3)))
    ) {
      best = result
    }
  }
  return best ?? pack(items, { ...options, width: Infinity, height: Infinity })
}

interface Row {
  items: Array<{ id: string; width: number; height: number; turned: boolean }>
  /** The items' widths added up. */
  width: number
  height: number
}

/**
 * Pack `items` into rows with equal gaps, for pockets in a bin. Items go in in the same
 * order as `pack`, tallest first, each into the first row it fits, or a new row above.
 * Then the space left is shared out: in each row the gaps between items and at its two ends
 * are equal, and so are the gaps between rows and at the top and bottom. Each item is
 * centered in its row's height. `gap` is the least gap between two items or two rows; the
 * region's edges need none, so when equal gaps would be less than `gap`, the items are `gap`
 * apart and what is left is shared between the two ends. `obstacles` are not used. Items
 * that don't fit are listed, in the order given.
 */
export function packRows(
  items: readonly PackItem[],
  options: Omit<PackOptions, 'obstacles'>
): PackResult {
  const gap = options.gap ?? 0
  const allowRotation = options.allowRotation ?? false
  const rows: Row[] = []
  const left = new Set<string>()
  // A row of these widths, with the least gap between them.
  const rowFits = (width: number, count: number): boolean =>
    width + gap * (count - 1) <= options.width + NEAR
  const rowsFit = (heights: number[]): boolean =>
    heights.reduce((sum, h) => sum + h, 0) + gap * (heights.length - 1) <= options.height + NEAR
  /** Where the first of `count` sizes adding up to `used` goes in `size`, and the gap after each. */
  const spacing = (size: number, used: number, count: number): { start: number; step: number } => {
    const even = (size - used) / (count + 1)
    if (even >= gap || count < 2) return { start: even, step: even }
    return { start: (size - used - gap * (count - 1)) / 2, step: gap }
  }

  for (const item of packingOrder(items, allowRotation)) {
    let placed = false
    for (const size of sizesOf(item, allowRotation)) {
      // An existing row, which may grow taller if the rows still fit.
      const row = rows.find(
        (r) =>
          rowFits(r.width + size.width, r.items.length + 1) &&
          rowsFit(
            rows.map((other) => (other === r ? Math.max(r.height, size.height) : other.height))
          )
      )
      if (row) {
        row.items.push({ id: item.id, ...size })
        row.width += size.width
        row.height = Math.max(row.height, size.height)
        placed = true
        break
      }
      if (rowFits(size.width, 1) && rowsFit([...rows.map((r) => r.height), size.height])) {
        rows.push({ items: [{ id: item.id, ...size }], width: size.width, height: size.height })
        placed = true
        break
      }
    }
    if (!placed) left.add(item.id)
  }

  const placed: Packed[] = []
  let width = 0
  let height = 0
  const ys = spacing(
    options.height,
    rows.reduce((sum, r) => sum + r.height, 0),
    rows.length
  )
  let y = ys.start
  for (const row of rows) {
    const xs = spacing(options.width, row.width, row.items.length)
    let x = xs.start
    for (const it of row.items) {
      const itemY = y + (row.height - it.height) / 2
      placed.push({ id: it.id, x, y: itemY, turned: it.turned })
      width = Math.max(width, x + it.width)
      height = Math.max(height, itemY + it.height)
      x += it.width + xs.step
    }
    y += row.height + ys.step
  }
  return {
    placed,
    unplaced: items.filter((item) => left.has(item.id)).map((item) => item.id),
    width,
    height
  }
}
