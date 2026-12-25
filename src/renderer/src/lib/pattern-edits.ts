/**
 * Making and changing patterns through the engine (spec 015, delivery step 3), each as one
 * undo step. The dialog's preview and each step of an adjustment are transient: drawn, but
 * not recorded, so Cancel leaves the history as it was and a scrub records once.
 */
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutGroup, LayoutPattern } from '@/layout-engine/types'
import {
  PATTERN_LIMITS,
  indexPatterns,
  layoutInstanceCount,
  sourceChain,
  type PatternLayout
} from '../../../shared/patterns'
import { looseInItsGroup } from './item-group-commands'
import type { PocketOptions } from './pocket-reach'
import { notifyPocketLimit } from './project-notices'
import { patternLimitHint } from './pattern-settings'
import { patternWarnings, type PatternWarning } from './pattern-warnings'

/** A pattern needs at least one axis with more than one copy. */
export const NO_COPIES_TEXT = 'Add a copy along X or Y.'

/** The engine's layout, as the pattern functions read it. */
export function enginePatternLayout(engine: LayoutEngine): PatternLayout {
  return {
    shapes: engine.getAllShapes(),
    groups: engine.getAllGroups(),
    patterns: engine.getPatterns()
  }
}

/** How the engine's patterns are expanded: by the grid, and by each shape's box on the canvas. */
export function engineExpandOptions(engine: LayoutEngine): PocketOptions {
  return {
    baseUnit: engine.getGridConfig().size,
    tolerance: engine.getTolerance(),
    shapeExtent: (id) => {
      const box = engine.getShapeBounds(id)
      return box ? { width: box.maxX - box.minX, height: box.maxY - box.minY } : ZERO
    }
  }
}

const ZERO = { width: 0, height: 0 }

/** A pocket a change adds, and the bin it goes in: none for a loose one. */
export interface AddedPocket {
  id: string
  groupId: string | null
}

/**
 * Whether adding these pockets, new bins and patterns would take the layout past its pocket
 * limit, every pattern copy counted: a pocket in a bin that is patterned itself counts once
 * for each copy of the bin. Says so when it would, and nothing is to be added.
 */
export function refusesNewPockets(
  engine: LayoutEngine,
  pockets: readonly AddedPocket[],
  bins: readonly LayoutGroup[] = [],
  patterns: readonly LayoutPattern[] = []
): boolean {
  if (pockets.length === 0) return false
  const layout = enginePatternLayout(engine)
  const after = {
    ...layout,
    shapes: [...layout.shapes, ...pockets.map((pocket) => ({ ...pocket, type: 'pocket' }))],
    groups: [...layout.groups, ...bins],
    patterns: [...layout.patterns, ...patterns]
  }
  return refusesPocketCount(engine, after, 'added')
}

/**
 * Whether a change that leaves the layout as `after` takes it past its pocket limit, every
 * pattern copy counted. A change that lowers the count, or leaves it, is never refused. Says
 * so when it is refused, as `refused`.
 */
export function refusesPocketCount(
  engine: LayoutEngine,
  after: PatternLayout,
  refused: 'added' | 'split'
): boolean {
  const count = layoutInstanceCount(after)
  if (count <= PATTERN_LIMITS.layout) return false
  if (count <= layoutInstanceCount(enginePatternLayout(engine))) return false
  notifyPocketLimit(PATTERN_LIMITS.layout, refused)
  return true
}

/**
 * Why a pattern can't be made or kept as it is: no axes, or a limit it would pass. Null when
 * it can.
 */
export function patternProblem(engine: LayoutEngine, pattern: LayoutPattern): string | null {
  if (pattern.axes.length === 0) return NO_COPIES_TEXT
  return patternLimitHint(enginePatternLayout(engine), pattern)
}

/**
 * Show a pattern on the canvas without recording it, in place of the preview with its id.
 * Null, or a pattern that can't be made, takes the preview away. Returns why it can't be.
 */
export function showPatternPreview(
  engine: LayoutEngine,
  id: string,
  pattern: LayoutPattern | null
): string | null {
  const problem = pattern && patternProblem(engine, pattern)
  if (!pattern || problem) {
    engine.removePattern(id, { transient: true })
    return problem
  }
  if (engine.getPattern(id)) engine.updatePattern(id, pattern, { transient: true })
  else engine.addPattern(pattern, { transient: true })
  return null
}

/** Take the preview away and put the selection back as it was before the dialog. */
export function cancelPatternPreview(engine: LayoutEngine, id: string, selection: string[]): void {
  engine.removePattern(id, { transient: true })
  if (selection.length > 0) engine.select(selection)
  else engine.clearSelection()
}

/**
 * Make the pattern, in place of its preview, as one undo step ("Add pattern"), and select it.
 * Returns false, with the preview gone and nothing recorded, when it can't be made.
 */
export function createPattern(engine: LayoutEngine, pattern: LayoutPattern): boolean {
  engine.removePattern(pattern.id, { transient: true })
  if (patternProblem(engine, pattern)) return false
  if (!engine.addPattern(pattern)) return false
  engine.select([pattern.id])
  return true
}

export interface PatternAdjuster {
  /**
   * One step of a change, drawn at once and recorded by `commit`. Refused, with the reason,
   * when the pattern would have no copies or pass a limit.
   */
  adjust(id: string, patch: Partial<Omit<LayoutPattern, 'id'>>): string | null
  /** Record the change since the first step as one undo step ("Change pattern"). */
  commit(): void
  /** A change made in one go: `adjust` and `commit`. */
  change(id: string, patch: Partial<Omit<LayoutPattern, 'id'>>): string | null
}

/** Changes to patterns in the properties panel, each recorded once, when it ends. */
export function patternAdjuster(engine: LayoutEngine): PatternAdjuster {
  let start: { id: string; json: string } | null = null

  const commit = (): void => {
    const begun = start
    start = null
    const current = begun && engine.getPattern(begun.id)
    // Ending where it began is not a change.
    if (!begun || !current || JSON.stringify(current) === begun.json) return
    engine.updatePattern(begun.id, current)
  }

  const adjust = (id: string, patch: Partial<Omit<LayoutPattern, 'id'>>): string | null => {
    if (start && start.id !== id) commit()
    const current = engine.getPattern(id)
    if (!current) return null
    const problem = patternProblem(engine, { ...current, ...patch, id })
    if (problem) return problem
    start ??= { id, json: JSON.stringify(current) }
    engine.updatePattern(id, patch, { transient: true })
    return null
  }

  return {
    adjust,
    commit,
    change: (id, patch) => {
      const problem = adjust(id, patch)
      commit()
      return problem
    }
  }
}

/** The warnings on each pattern of pockets on the canvas, by pattern id, for those that have any. */
export function enginePatternWarnings(engine: LayoutEngine): Map<string, PatternWarning[]> {
  const layout = enginePatternLayout(engine)
  const options = engineExpandOptions(engine)
  const index = indexPatterns(layout)
  const outside = looseInItsGroup(engine)
  const found = new Map<string, PatternWarning[]>()
  for (const pattern of layout.patterns) {
    const root = sourceChain(pattern, layout, index).root
    const box = root?.kind === 'shape' ? engine.getShapeBounds(root.id) : undefined
    if (!box) continue
    const bin = pattern.groupId ? (engine.getGroup(pattern.groupId) ?? null) : null
    const warnings = patternWarnings(pattern, layout, options, box, bin, index)
    if (warnings.length === 0) continue
    const isOutside = outside.has(root!.id)
    found.set(
      pattern.id,
      warnings.map((warning) => (warning === 'no-bin' && isOutside ? 'not-in-groups-bin' : warning))
    )
  }
  return found
}
