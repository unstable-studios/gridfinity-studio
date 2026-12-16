/**
 * Linear patterns (spec 015): working out a pattern's copies from its source and its axes.
 *
 * A pattern repeats one item, its source: a shape, a bin, or another pattern. Copies are
 * never stored, so everything here is worked out from the layout. The canvas, the bake loop,
 * the validator and the edit checks all count and place copies with these functions, so they
 * agree.
 *
 * Positions follow the stored frame (Y down); spacing is along the axes in the frame shown to
 * the person (Y up), so an offset along +Y moves a copy toward smaller stored y.
 */
import type { LayoutPatternData, PatternAxis } from './types/project'

/** What a pattern is allowed to hold, so drawing and baking it stays responsive. */
export const PATTERN_LIMITS = {
  /** Patterns in one source chain, the outermost included. */
  depth: 4,
  /** Copies one outermost pattern holds, its levels multiplied. */
  instances: 10_000,
  /** Pockets in the whole layout, every copy counted (`layoutInstanceCount`). */
  layout: 50_000
} as const

/** The parts of a layout patterns are worked out from. Both snapshot types fit it. */
export interface PatternLayout {
  shapes: readonly { id: string; groupId: string | null }[]
  groups: readonly { id: string; width: number; height: number }[]
  patterns: readonly LayoutPatternData[]
}

/** The shape or bin at the end of a pattern's source chain. */
export type PatternRoot = { kind: 'shape'; id: string } | { kind: 'bin'; id: string }

interface LayoutIndex {
  patterns: Map<string, LayoutPatternData>
  shapes: Map<string, { id: string; groupId: string | null }>
  bins: Map<string, { id: string; width: number; height: number }>
}

function indexLayout(layout: PatternLayout, patterns = layout.patterns): LayoutIndex {
  return {
    patterns: new Map(patterns.map((pattern) => [pattern.id, pattern])),
    shapes: new Map(layout.shapes.map((shape) => [shape.id, shape])),
    bins: new Map(layout.groups.map((bin) => [bin.id, bin]))
  }
}

interface Chain {
  /** The pattern itself first, then each pattern it repeats, ending with the innermost. */
  patterns: LayoutPatternData[]
  /** Null when the chain loops back on itself or ends at an id that names nothing. */
  root: PatternRoot | null
}

function chainIn(pattern: LayoutPatternData, index: LayoutIndex): Chain {
  const patterns: LayoutPatternData[] = []
  const seen = new Set<string>()
  let at: LayoutPatternData | undefined = pattern
  while (at) {
    if (seen.has(at.id)) return { patterns, root: null }
    seen.add(at.id)
    patterns.push(at)
    const sourceId: string = at.sourceId
    if (index.shapes.has(sourceId)) return { patterns, root: { kind: 'shape', id: sourceId } }
    if (index.bins.has(sourceId)) return { patterns, root: { kind: 'bin', id: sourceId } }
    at = index.patterns.get(sourceId)
  }
  return { patterns, root: null }
}

/**
 * A pattern's source chain: the pattern, the pattern it repeats, and so on, down to the shape
 * or bin at the end. `root` is null for a chain that loops or names nothing.
 */
export function sourceChain(pattern: LayoutPatternData, layout: PatternLayout): Chain {
  return chainIn(pattern, indexLayout(layout))
}

/** The source chain of every pattern in the layout, by pattern id. */
export function patternChains(layout: PatternLayout): Map<string, Chain> {
  const index = indexLayout(layout)
  return new Map(layout.patterns.map((pattern) => [pattern.id, chainIn(pattern, index)]))
}

/**
 * The patterns a layout keeps when it is opened (`repairLayout` steps 1 and 2): the first
 * pattern for each source, and only those whose chain ends at a shape or a bin.
 */
export function livePatterns(layout: PatternLayout): LayoutPatternData[] {
  const sources = new Set<string>()
  const unique = layout.patterns.filter((pattern) => {
    if (sources.has(pattern.sourceId)) return false
    sources.add(pattern.sourceId)
    return true
  })
  const index = indexLayout(layout, unique)
  return unique.filter((pattern) => chainIn(pattern, index).root !== null)
}

/** Copies along one axis, the source included. An array has one per value. */
export function axisCount(axis: PatternAxis): number {
  return axis.spacing.mode === 'array' ? axis.spacing.values.length : axis.count
}

/** Copies one level of a pattern makes of its source, the source included. */
export function levelCopies(pattern: LayoutPatternData): number {
  return pattern.axes.reduce((copies, axis) => copies * axisCount(axis), 1)
}

/**
 * The patterns no other pattern repeats: the ones a click on the canvas selects. Counts every
 * pattern in the layout, so it is only right on a repaired layout (see `livePatterns`).
 */
export function outermostPatterns(layout: PatternLayout): LayoutPatternData[] {
  const repeated = new Set(layout.patterns.map((pattern) => pattern.sourceId))
  return layout.patterns.filter((pattern) => !repeated.has(pattern.id))
}

/** The shape or bin a pattern repeats in the end, or null when its chain is broken. */
export function patternRoot(pattern: LayoutPatternData, layout: PatternLayout): PatternRoot | null {
  return sourceChain(pattern, layout).root
}

/**
 * Every copy a pattern holds, its nested levels multiplied and the source counted once.
 * 0 for a pattern whose chain is broken.
 */
export function patternInstanceCount(pattern: LayoutPatternData, layout: PatternLayout): number {
  const chain = sourceChain(pattern, layout)
  if (!chain.root) return 0
  return chain.patterns.reduce((count, level) => count * levelCopies(level), 1)
}

/**
 * How many pockets the layout cuts, counting every copy (spec 015, Nesting):
 * - an outermost pattern of pockets counts its full expansion, its source once among them;
 * - every other pocket counts once, in a bin or loose on the canvas;
 * - a bin's pockets count once for each copy of the bin in a pattern of bins.
 * Only the patterns kept on open count (`livePatterns`), so the count is the same before and
 * after repair. An array axis counts its values, not its `count`.
 */
export function layoutInstanceCount(layout: PatternLayout): number {
  return countPockets(layout, livePatterns(layout))
}

function countPockets(layout: PatternLayout, live: LayoutPatternData[]): number {
  const index = indexLayout(layout, live)
  const roots = new Set<string>()
  const pocketsIn = new Map<string | null, number>()
  const binCopies = new Map<string, number>()
  const add = (bin: string | null, count: number): void => {
    pocketsIn.set(bin, (pocketsIn.get(bin) ?? 0) + count)
  }

  const repeated = new Set(live.map((pattern) => pattern.sourceId))
  for (const pattern of live) {
    const chain = chainIn(pattern, index)
    if (!chain.root) continue
    roots.add(chain.root.id)
    if (repeated.has(pattern.id)) continue
    const count = chain.patterns.reduce((total, level) => total * levelCopies(level), 1)
    if (chain.root.kind === 'bin') binCopies.set(chain.root.id, count)
    else add(index.shapes.get(chain.root.id)?.groupId ?? null, count)
  }
  for (const shape of layout.shapes) {
    if (!roots.has(shape.id)) add(shape.groupId, 1)
  }

  let total = 0
  for (const [bin, pockets] of pocketsIn) {
    total += pockets * (bin === null ? 1 : (binCopies.get(bin) ?? 1))
  }
  return total
}

/** A limit in `PATTERN_LIMITS` that a layout goes past. */
export type PatternLimitBreach =
  | { limit: 'depth'; patternId: string; value: number; max: number }
  | { limit: 'instances'; patternId: string; value: number; max: number }
  | { limit: 'layout'; value: number; max: number }

/**
 * Every limit the layout goes past: source chains deeper than `PATTERN_LIMITS.depth`,
 * outermost patterns holding more than `instances` copies, and more than `layout` pockets in
 * all. Empty when the layout is within them. Patterns dropped on open are left out.
 */
export function patternLimitBreaches(layout: PatternLayout): PatternLimitBreach[] {
  const live = livePatterns(layout)
  const index = indexLayout(layout, live)
  const breaches: PatternLimitBreach[] = []
  const repeated = new Set(live.map((pattern) => pattern.sourceId))
  for (const pattern of live) {
    if (repeated.has(pattern.id)) continue
    const chain = chainIn(pattern, index)
    const depth = chain.patterns.length
    if (depth > PATTERN_LIMITS.depth) {
      breaches.push({
        limit: 'depth',
        patternId: pattern.id,
        value: depth,
        max: PATTERN_LIMITS.depth
      })
    }
    const count = chain.patterns.reduce((total, level) => total * levelCopies(level), 1)
    if (count > PATTERN_LIMITS.instances) {
      breaches.push({
        limit: 'instances',
        patternId: pattern.id,
        value: count,
        max: PATTERN_LIMITS.instances
      })
    }
  }
  const total = countPockets(layout, live)
  if (total > PATTERN_LIMITS.layout) {
    breaches.push({ limit: 'layout', value: total, max: PATTERN_LIMITS.layout })
  }
  return breaches
}

// ─── Expansion ──────────────────────────────────────────────────────

/** A bounding box's size in the frame shown to the person. */
export interface Extent {
  width: number
  height: number
}

/** One copy of a pattern's root source. */
export interface PatternInstance {
  /**
   * The copy's place at each level, outermost first, each counted from 0 row by row (the
   * first axis fastest). All zeros is the source itself.
   */
  index: number[]
  /** How far the copy is from the root source, in the stored frame (Y down). */
  dx: number
  dy: number
}

export interface ExpandOptions {
  /** `gridfinity.baseUnit`: a pattern of bins is spaced in whole grid units. */
  baseUnit: number
  /** The size of a shape's bounding box, rotation included, for gap spacing. */
  shapeExtent: (shapeId: string) => Extent
}

/**
 * Where each copy of an axis sits along it, from the source, for a source `extent` long
 * along the axis. `scale` turns the stored values into mm: 1 for pockets, the base unit for
 * bins.
 */
export function axisOffsets(axis: PatternAxis, extent: number, scale = 1): number[] {
  const spacing = axis.spacing
  const offsets: number[] = []
  if (spacing.mode === 'pitch') {
    const step =
      spacing.measure === 'center' ? spacing.value * scale : extent + spacing.value * scale
    for (let i = 0; i < axis.count; i++) offsets.push(i * step)
    return offsets
  }
  let at = 0
  spacing.values.forEach((value, i) => {
    if (i === 0) at = 0
    else if (spacing.measure === 'offset') at = value * scale
    else at += extent + value * scale
    offsets.push(at)
  })
  return offsets
}

/** One level's copies: their place number and how far each is from the level's source. */
function levelOffsets(
  pattern: LayoutPatternData,
  extent: Extent,
  scale: number
): { copy: number; dx: number; dy: number }[] {
  const axes = pattern.axes.map((axis) => {
    const length = Math.hypot(axis.direction.x, axis.direction.y) || 1
    const ux = axis.direction.x / length
    const uy = axis.direction.y / length
    const along = Math.abs(ux) * extent.width + Math.abs(uy) * extent.height
    return { ux, uy, offsets: axisOffsets(axis, along, scale) }
  })
  const copies = axes.reduce((total, axis) => total * axis.offsets.length, 1)
  const result: { copy: number; dx: number; dy: number }[] = []
  for (let copy = 0; copy < copies; copy++) {
    let rest = copy
    let shownX = 0
    let shownY = 0
    for (const axis of axes) {
      const offset = axis.offsets[rest % axis.offsets.length]
      rest = Math.floor(rest / axis.offsets.length)
      shownX += axis.ux * offset
      shownY += axis.uy * offset
    }
    // Shown Y is up, stored Y is down. `0 -` keeps a zero offset +0.
    result.push({ copy, dx: shownX, dy: 0 - shownY })
  }
  return result
}

/**
 * Every copy of the pattern's root source, nested levels included: the copies of an inner
 * pattern are repeated as a set at each place of the pattern around it, and offsets add up.
 * The root source is the copy whose index is all zeros. A gap is measured from the box
 * around everything the level repeats. Empty for a pattern whose chain is broken.
 */
export function expandPattern(
  pattern: LayoutPatternData,
  layout: PatternLayout,
  options: ExpandOptions
): PatternInstance[] {
  const index = indexLayout(layout)
  const chain = chainIn(pattern, index)
  const root = chain.root
  if (!root) return []
  const bin = root.kind === 'bin' ? index.bins.get(root.id) : undefined
  const rootExtent = bin ? { width: bin.width, height: bin.height } : options.shapeExtent(root.id)
  const scale = bin ? options.baseUnit : 1

  let instances: PatternInstance[] = [{ index: [], dx: 0, dy: 0 }]
  let minX = 0
  let maxX = 0
  let minY = 0
  let maxY = 0
  for (const level of [...chain.patterns].reverse()) {
    const extent = {
      width: rootExtent.width + (maxX - minX),
      height: rootExtent.height + (maxY - minY)
    }
    const next: PatternInstance[] = []
    for (const offset of levelOffsets(level, extent, scale)) {
      for (const inner of instances) {
        next.push({
          index: [offset.copy, ...inner.index],
          dx: offset.dx + inner.dx,
          dy: offset.dy + inner.dy
        })
      }
    }
    instances = next
    for (const instance of instances) {
      minX = Math.min(minX, instance.dx)
      maxX = Math.max(maxX, instance.dx)
      minY = Math.min(minY, instance.dy)
      maxY = Math.max(maxY, instance.dy)
    }
  }
  return instances
}
