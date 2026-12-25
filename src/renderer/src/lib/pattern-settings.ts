/**
 * The Pattern command and its settings (spec 015, delivery step 3): what Pattern repeats for
 * a selection, the X and Y fields of the dialog and the properties panel, and the limits a
 * new or changed pattern is checked against.
 */
import {
  PATTERN_LIMITS,
  axisOffsets,
  expandPattern,
  outermostPatterns,
  patternLimitBreaches,
  sourceChain,
  type ExpandOptions,
  type Extent,
  type PatternLayout,
  type PatternLimitBreach
} from '../../../shared/patterns'
import type { LayoutPatternData, PatternAxis, PatternSpacing } from '../../../shared/types/project'

export type PatternMeasure = 'center' | 'gap'
export type ListMeasure = 'offset' | 'gap'

/** Copies placed one by one, a value in mm for each. The first is the source's, always 0. */
export interface ListSpacing {
  values: number[]
  measure: ListMeasure
}

/** One axis as the fields show it: copies along it, and the pitch between them in mm. */
export interface AxisSettings {
  /** For a list, its number of rows. */
  count: number
  spacing: number
  measure: PatternMeasure
  /** Set when the copies run left or down, as a quarter turn of their bin can leave them. */
  reversed?: true
  /** Set when a list places the copies, in place of `spacing` and `measure`. */
  list?: ListSpacing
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

/** The smallest value a row of a list after the first takes: an offset must leave the source. */
export function minListValue(measure: ListMeasure): number {
  return measure === 'offset' ? 0.1 : 0
}

const round1 = (value: number): number => Math.round(value * 10) / 10
/** Without the rounding errors sums of mm collect. */
const tidy = (value: number): number => Math.round(value * 1e6) / 1e6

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
      spacing: spacingOf(settings[name])
    }))
}

function spacingOf({ spacing, measure, list }: AxisSettings): PatternSpacing {
  if (list) return { mode: 'array', values: [...list.values], measure: list.measure }
  return { mode: 'pitch', value: spacing, measure }
}

/**
 * The settings a pattern's axes show as, or null when they can't be shown as X and Y fields:
 * an axis along another direction, or two along X or along Y. An axis the pattern leaves out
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
    if (!name || shown.has(name)) return null
    shown.add(name)
    const { count, spacing } = axis
    settings[name] = {
      ...(spacing.mode === 'pitch'
        ? { count, spacing: spacing.value, measure: spacing.measure }
        : withList(settings[name], spacing.values, spacing.measure)),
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

/** An axis placed by this list, its count the number of rows. */
function withList(axis: AxisSettings, values: number[], measure: ListMeasure): AxisSettings {
  return { ...axis, count: values.length, list: { values, measure } }
}

/** An axis with evenly spaced copies placed by a list instead, each where it was. */
export function toList(axis: AxisSettings): AxisSettings {
  if (axis.list) return axis
  const center = axis.measure === 'center'
  const values = Array.from({ length: axis.count }, (_, i) =>
    i === 0 ? 0 : center ? tidy(i * axis.spacing) : axis.spacing
  )
  return withList(axis, values, center ? 'offset' : 'gap')
}

/** An axis placed by a list spaced evenly instead: every copy as far apart as the first two. */
export function toPitch(axis: AxisSettings): AxisSettings {
  if (!axis.list) return axis
  const { list, ...even } = axis
  if (list.values.length < 2) return even
  return { ...even, spacing: list.values[1], measure: list.measure === 'offset' ? 'center' : 'gap' }
}

/**
 * A list switched to the other measure, its values changed so the copies stay where they are,
 * as `switchMeasure` does. A gap can't be below 0, so a copy that overlaps the one before it,
 * or comes before it, moves to its edge. `length` is the source's, along the axis.
 */
export function switchListMeasure(
  axis: AxisSettings,
  measure: ListMeasure,
  length: number
): AxisSettings {
  const { list } = axis
  if (!list || list.measure === measure) return axis
  const offsets = axisOffsets(
    { direction: DIRECTIONS.x, count: axis.count, spacing: spacingOf(axis) },
    length
  )
  let edge = length
  const values = offsets.map((offset, i) => {
    if (i === 0) return 0
    if (measure === 'offset') return Math.max(minListValue('offset'), tidy(offset))
    const gap = Math.max(0, tidy(offset - edge))
    edge += gap + length
    return gap
  })
  return withList(axis, values, measure)
}

/** A list with the value of row `at`, counted from 0, changed. */
export function setListValue(axis: AxisSettings, at: number, value: number): AxisSettings {
  if (!axis.list) return axis
  const values = axis.list.values.map((own, i) => (i === at ? value : own))
  return withList(axis, values, axis.list.measure)
}

/** A list with one more copy at the end, as far from the last as that is from the one before. */
export function addListCopy(axis: AxisSettings, length: number): AxisSettings {
  if (!axis.list) return axis
  const { values, measure } = axis.list
  const last = values[values.length - 1]
  if (measure === 'gap') {
    return withList(axis, [...values, values.length > 1 ? last : DEFAULT_GAP], measure)
  }
  const step = values.length > 1 ? last - values[values.length - 2] : 0
  return withList(
    axis,
    [...values, tidy(last + (step > 0 ? step : round1(length + DEFAULT_GAP)))],
    measure
  )
}

/** A list without row `at`. The first row is the source and stays. */
export function removeListCopy(axis: AxisSettings, at: number): AxisSettings {
  if (!axis.list || at === 0) return axis
  return withList(
    axis,
    axis.list.values.filter((_, i) => i !== at),
    axis.list.measure
  )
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
export const PATTERN_IN_GROUP_TEXT = 'Double-click a pocket in the group to pattern it.'
export const NO_BIN_PATTERNS_TEXT = 'Select a pocket. Bins can’t be patterned yet.'
export const NO_DIVIDER_PATTERNS_TEXT = 'Dividers can’t be patterned yet.'

/** The hint for a limit a pattern would pass. */
export function limitText(breach: PatternLimitBreach): string {
  const max = breach.max.toLocaleString('en-US')
  if (breach.limit === 'depth') return `Patterns nest at most ${max} levels deep.`
  if (breach.limit === 'instances')
    return `A pattern holds at most ${max} copies. Use fewer copies.`
  return `A layout holds at most ${max} pockets. Use fewer copies.`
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

export const SELECT_PATTERN_TEXT = 'Select one pattern.'
export const UNLOCK_OUTER_TEXT = 'Unlock the outer pattern first.'

/** Why the selection can't be unlocked: it must be one pattern, in no other. Null when it can. */
export function unlockProblem(
  patterns: readonly LayoutPatternData[],
  selectedIds: string[]
): string | null {
  const [id] = selectedIds
  if (selectedIds.length !== 1 || !patterns.some((pattern) => pattern.id === id)) {
    return SELECT_PATTERN_TEXT
  }
  return patterns.some((pattern) => pattern.sourceId === id) ? UNLOCK_OUTER_TEXT : null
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
