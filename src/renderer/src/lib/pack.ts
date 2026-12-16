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
  /** Never turned, even with `allowRotation`. */
  upright?: boolean
}

/** Whether an item may be turned a quarter turn. */
const turns = (item: PackItem, allowRotation: boolean): boolean => allowRotation && !item.upright

/** A rectangle in the frame, by its lower-left corner. */
export interface PackRect {
  x: number
  y: number
  width: number
  height: number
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

/** Sizes closer than this are equal: positions are sums of sizes and gaps. */
const NEAR = 1e-6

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
  region: { width: number; height: number }
): PackRect | null {
  for (const y of ys) {
    if (y + size.height > region.height + NEAR) break
    for (const x of xs) {
      if (x + size.width > region.width + NEAR) break
      const rect = { x, y, width: size.width, height: size.height }
      if (taken.every((other) => apart(rect, other, gap))) return rect
    }
  }
  return null
}

/** Tallest first, then widest; with rotation, by the longer side, then the shorter. */
function packingOrder(items: readonly PackItem[], allowRotation: boolean): PackItem[] {
  const key = (item: PackItem): [number, number] =>
    turns(item, allowRotation)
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
  const taken: PackRect[] = [...obstacles]
  const placed: Packed[] = []
  const left = new Set<string>()

  for (const item of packingOrder(items, allowRotation)) {
    // Every place an item can rest against: the region's edges, or another item's far side.
    // Lowest first, then leftmost, so the first place that fits is the best for its size.
    const xs = candidates(taken.map((r) => r.x + r.width + gap))
    const ys = candidates(taken.map((r) => r.y + r.height + gap))
    const sizes: Array<{ width: number; height: number; turned: boolean }> = [
      { width: item.width, height: item.height, turned: false }
    ]
    if (turns(item, allowRotation) && item.width !== item.height) {
      sizes.push({ width: item.height, height: item.width, turned: true })
    }
    let best: (PackRect & { turned: boolean }) | null = null
    for (const size of sizes) {
      const found = firstFit(xs, ys, size, taken, gap, options)
      if (
        found &&
        (!best || found.y < best.y - NEAR || (found.y <= best.y + NEAR && found.x < best.x - NEAR))
      ) {
        best = { ...found, turned: size.turned }
      }
    }
    if (!best) {
      left.add(item.id)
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
  const narrowest = Math.max(
    ...items.map((item) =>
      turns(item, allowRotation) ? Math.min(item.width, item.height) : item.width
    )
  )
  const widest =
    items.reduce(
      (sum, item) =>
        sum + (turns(item, allowRotation) ? Math.max(item.width, item.height) : item.width),
      0
    ) +
    gap * (items.length - 1)
  let best: PackResult | null = null
  const score = (r: PackResult): [number, number, number] => [
    r.width * r.height,
    Math.max(r.width, r.height) / Math.max(NEAR, Math.min(r.width, r.height)),
    r.width
  ]
  const area = items.reduce((sum, item) => sum + item.width * item.height, 0)
  for (let width = narrowest; width <= widest + NEAR; width += 1) {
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
    const sizes = [{ width: item.width, height: item.height, turned: false }]
    if (turns(item, allowRotation) && item.width !== item.height) {
      sizes.push({ width: item.height, height: item.width, turned: true })
    }
    let placed = false
    for (const size of sizes) {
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
