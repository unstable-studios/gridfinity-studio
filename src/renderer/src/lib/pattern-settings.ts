/**
 * The Pattern command and its settings (spec 015, delivery step 3): what Pattern repeats for
 * a selection, the X and Y fields of the dialog and the properties panel, and the limits a
 * new or changed pattern is checked against.
 */
import {
  PATTERN_LIMITS,
  expandPattern,
  outermostPatterns,
  patternLimitBreaches,
  sourceChain,
  type ExpandOptions,
  type Extent,
  type PatternLayout,
  type PatternLimitBreach
} from '../../../shared/patterns'
import type { LayoutPatternData, PatternAxis } from '../../../shared/types/project'

export type PatternMeasure = 'center' | 'gap'

/** One axis as the fields show it: copies along it, and the pitch between them in mm. */
export interface AxisSettings {
  count: number
  spacing: number
  measure: PatternMeasure
  /** Set when the copies run left or down, as a quarter turn of their bin can leave them. */
  reversed?: true
}

/** X along +X (right) and Y along +Y (up), in the frame shown to the person. */
export interface PatternSettings {
  x: AxisSettings
  y: AxisSettings
}

export type AxisName = keyof PatternSettings

const DIRECTIONS: Record<AxisName, { x: number; y: number }> = {
  x: { x: 1, y: 0 },
  y: { x: 0, y: 1 }
}

/** The same axis, run the other way. `0 -` keeps a zero +0. */
const opposite = ({ x, y }: { x: number; y: number }): { x: number; y: number } => ({
  x: 0 - x,
  y: 0 - y
})

const sameDirection = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  a.x === b.x && a.y === b.y

/** The space left between copies by the default spacing, in mm. */
const DEFAULT_GAP = 5

/** The smallest spacing a measure takes: a center pitch must move each copy off the last. */
export function minSpacing(measure: PatternMeasure): number {
  return measure === 'center' ? 0.1 : 0
}

const round1 = (value: number): number => Math.round(value * 10) / 10

/** A source's length along an axis. */
function along(extent: Extent, axis: AxisName): number {
  return axis === 'x' ? extent.width : extent.height
}

/** New settings for a source this big: two copies along X, 5 mm apart. */
export function defaultPatternSettings(extent: Extent): PatternSettings {
  const axis = (name: AxisName, count: number): AxisSettings => ({
    count,
    spacing: round1(along(extent, name) + DEFAULT_GAP),
    measure: 'center'
  })
  return { x: axis('x', 2), y: axis('y', 1) }
}

/**
 * The axes for these settings. An axis with one copy is left out, so a pattern with both
 * counts at 1 has no axes and can't be made.
 */
export function axesFromSettings(settings: PatternSettings): PatternAxis[] {
  return (['x', 'y'] as const)
    .filter((name) => settings[name].count > 1)
    .map((name) => ({
      direction: settings[name].reversed ? opposite(DIRECTIONS[name]) : { ...DIRECTIONS[name] },
      count: settings[name].count,
      spacing: { mode: 'pitch', value: settings[name].spacing, measure: settings[name].measure }
    }))
}

/**
 * The settings a pattern's axes show as, or null when they can't be shown as X and Y pitch
 * fields: an array axis, one along another direction, or two along X or along Y. An axis the pattern leaves out
 * shows one copy, spaced for a source of `extent`.
 */
export function settingsFromAxes(axes: PatternAxis[], extent: Extent): PatternSettings | null {
  const settings = defaultPatternSettings(extent)
  settings.x.count = 1
  const shown = new Set<AxisName>()
  for (const axis of axes) {
    const name = (['x', 'y'] as const).find(
      (candidate) =>
        sameDirection(axis.direction, DIRECTIONS[candidate]) ||
        sameDirection(axis.direction, opposite(DIRECTIONS[candidate]))
    )
    if (!name || shown.has(name) || axis.spacing.mode !== 'pitch') return null
    shown.add(name)
    settings[name] = {
      count: axis.count,
      spacing: axis.spacing.value,
      measure: axis.spacing.measure,
      ...(sameDirection(axis.direction, DIRECTIONS[name]) ? {} : { reversed: true as const })
    }
  }
  return settings
}

/**
 * An axis switched to the other measure, its value changed so the copies stay where they
 * are: a gap is the center pitch less the source's length along the axis.
 */
export function switchMeasure(
  axis: AxisSettings,
  measure: PatternMeasure,
  length: number
): AxisSettings {
  if (axis.measure === measure) return axis
  const spacing = measure === 'gap' ? axis.spacing - length : axis.spacing + length
  return { ...axis, measure, spacing: Math.max(minSpacing(measure), round1(spacing)) }
}

/** The size of the box around every copy an item has: a shape's own box, or a pattern's. */
export function sourceExtent(
  sourceId: string,
  layout: PatternLayout,
  options: ExpandOptions
): Extent {
  const pattern = layout.patterns.find((candidate) => candidate.id === sourceId)
  if (!pattern) return options.shapeExtent(sourceId)
  const root = sourceChain(pattern, layout).root
  if (!root || root.kind !== 'shape') return { width: 0, height: 0 }
  const box = options.shapeExtent(root.id)
  const copies = expandPattern(pattern, layout, options)
  const dxs = copies.map((copy) => copy.dx)
  const dys = copies.map((copy) => copy.dy)
  return {
    width: box.width + Math.max(...dxs) - Math.min(...dxs),
    height: box.height + Math.max(...dys) - Math.min(...dys)
  }
}

/** What Pattern does for a selection: which item it repeats, or why it can't. */
export type PatternTarget = { ok: true; sourceId: string } | { ok: false; reason: string }

export const SELECT_ONE_TEXT = 'Select one pocket or pattern.'
export const NO_BIN_PATTERNS_TEXT = 'Select a pocket. Bins can’t be patterned yet.'
export const NO_DIVIDER_PATTERNS_TEXT = 'Dividers can’t be patterned yet.'

/** The hint for a limit a pattern would pass. */
export function limitText(breach: PatternLimitBreach): string {
  const max = breach.max.toLocaleString('en-US')
  if (breach.limit === 'depth') return `Patterns nest at most ${max} levels deep.`
  if (breach.limit === 'instances') return `A pattern holds at most ${max} copies. Lower a count.`
  return `A layout holds at most ${max} pockets. Lower a count.`
}

/**
 * What Pattern repeats when these items are selected. One pocket or one pattern: a pocket or
 * level that is already in a pattern patterns the outermost pattern, the one a click
 * selects. Bins and dividers can't be patterned yet.
 */
export function patternTarget(
  layout: Omit<PatternLayout, 'shapes'> & {
    shapes: readonly { id: string; groupId: string | null; type: string }[]
  },
  selectedIds: string[]
): PatternTarget {
  if (selectedIds.length !== 1) return { ok: false, reason: SELECT_ONE_TEXT }
  const [id] = selectedIds
  if (layout.groups.some((group) => group.id === id)) {
    return { ok: false, reason: NO_BIN_PATTERNS_TEXT }
  }
  if (layout.shapes.some((shape) => shape.id === id && shape.type === 'divider')) {
    return { ok: false, reason: NO_DIVIDER_PATTERNS_TEXT }
  }
  const isShape = layout.shapes.some((shape) => shape.id === id)
  const isPattern = layout.patterns.some((pattern) => pattern.id === id)
  if (!isShape && !isPattern) return { ok: false, reason: SELECT_ONE_TEXT }
  for (const outer of outermostPatterns(layout)) {
    const chain = sourceChain(outer, layout)
    if (!chain.root) continue
    if (chain.root.id !== id && !chain.patterns.some((level) => level.id === id)) continue
    if (chain.root.kind === 'bin') return { ok: false, reason: NO_BIN_PATTERNS_TEXT }
    if (chain.patterns.length >= PATTERN_LIMITS.depth) {
      return {
        ok: false,
        reason: limitText({
          limit: 'depth',
          patternId: outer.id,
          value: chain.patterns.length + 1,
          max: PATTERN_LIMITS.depth
        })
      }
    }
    return { ok: true, sourceId: outer.id }
  }
  return { ok: true, sourceId: id }
}

/**
 * The hint for the first limit the layout would pass with `pattern` added, or put in place
 * of the pattern with its id. Null when it stays within them all.
 */
export function patternLimitHint(layout: PatternLayout, pattern: LayoutPatternData): string | null {
  const others = layout.patterns.filter((candidate) => candidate.id !== pattern.id)
  const [breach] = patternLimitBreaches({ ...layout, patterns: [...others, pattern] })
  return breach ? limitText(breach) : null
}
