import {
  indexPatterns,
  outermostPatterns,
  sourceChain,
  type PatternLayout
} from '../../../shared/patterns'
import type { LayoutPatternData } from '../../../shared/types/project'

/**
 * The sidebar's pattern rows for each pocket that is the root source of a pattern: the
 * levels of its pattern, outermost first. The pocket's own row goes under the last of them.
 */
export function patternLevelsByRoot(layout: PatternLayout): Map<string, LayoutPatternData[]> {
  const byRoot = new Map<string, LayoutPatternData[]>()
  const index = indexPatterns(layout)
  for (const outer of outermostPatterns(layout)) {
    const chain = sourceChain(outer, layout, index)
    if (chain.root?.kind === 'shape') byRoot.set(chain.root.id, chain.patterns)
  }
  return byRoot
}

/** A pattern's row label: its name, or "Pattern". */
export function patternLabel(pattern: LayoutPatternData): string {
  return pattern.name?.trim() || 'Pattern'
}

/** How many copies a pattern lays out along each axis, as "3 × 2". */
export function patternCounts(pattern: LayoutPatternData): string {
  return pattern.axes.map((axis) => axis.count).join(' × ')
}
