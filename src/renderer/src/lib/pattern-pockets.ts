/**
 * The shapes a bin is cut with, pattern copies included (spec 015, delivery step 4). The
 * converter (`bin-params.ts`) and the geometry worker never see a pattern: each copy of a
 * pocket pattern, nested levels expanded, reaches them as a plain shape.
 */
import type { LayoutPattern, LayoutShape } from '@/layout-engine/types'
import {
  expandPattern,
  livePatterns,
  outermostPatterns,
  patternRoot,
  type ExpandOptions,
  type PatternLayout
} from '../../../shared/patterns'

/** A layout with the shapes in full, as the bake loop reads it from the engine. */
export interface PocketLayout extends PatternLayout {
  shapes: readonly LayoutShape[]
  patterns: readonly LayoutPattern[]
}

/**
 * The shapes in a bin, then a copy of each patterned one for every other place its outermost
 * pattern puts it. A copy is its source moved by the copy's offset, under an id of its own.
 * Copies that reach past the bin's wall are cut as a shape drawn there is: the cut takes away
 * only what is bin.
 */
export function binPocketShapes(
  binId: string,
  layout: PocketLayout,
  options: ExpandOptions
): LayoutShape[] {
  const inBin = layout.shapes.filter((shape) => shape.groupId === binId)
  if (layout.patterns.length === 0) return inBin
  const byId = new Map(inBin.map((shape) => [shape.id, shape]))
  const live = { ...layout, patterns: livePatterns(layout) }
  const copies: LayoutShape[] = []
  for (const pattern of outermostPatterns(live)) {
    const root = patternRoot(pattern, live)
    const source = root?.kind === 'shape' ? byId.get(root.id) : undefined
    if (!source) continue
    for (const instance of expandPattern(pattern, live, options)) {
      // The copy whose index is all zeros is the source, already in the bin.
      if (instance.index.every((place) => place === 0)) continue
      copies.push({
        ...source,
        id: `${source.id}@${instance.index.join('.')}`,
        x: source.x + instance.dx,
        y: source.y + instance.dy
      })
    }
  }
  return [...inBin, ...copies]
}
