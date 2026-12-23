/**
 * What becomes of a pocket's patterns when its bin is split (`specs/017-split-unit/spec.md`,
 * #676). A pattern whose copies all lie in one piece stays a pattern there. Any other is
 * unlocked, as **Unlock pattern** does. Of a pattern of patterns, only the levels that run
 * across pieces are.
 */
import { movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { patternLevels, type ExpandOptions, type PatternLevel } from '../../../shared/patterns'
import type { PatternAxis } from '../../../shared/types/project'
import { grownBox } from './pocket-reach'
import { isOutside, unlockedItems } from './unlock-pattern'

/** A pocket of the bin being split, with the patterns that still repeat it, innermost first. */
export interface SplitPocket {
  /** Stored from the center of the bin being split, or on the canvas when it is in no bin. */
  shape: LayoutShape
  patterns: LayoutPattern[]
  /** The piece every copy that cuts the bin is in. Null when that is yet to be worked out. */
  piece: number | null
}

export interface SplitPattern {
  pockets: SplitPocket[]
  /** The patterns that were unlocked, outermost first. */
  unlocked: LayoutPattern[]
}

interface PatternedPocket {
  source: LayoutShape
  /** The patterns that repeat it, innermost first. */
  patterns: LayoutPattern[]
  /** The box around it on the canvas. */
  box: ShapeAABB
  /** How far around that it cuts (`pocketReach`). */
  reach: number
  bin: LayoutGroup
  baseUnit: number
  /** The piece the source lies wholly in when it is moved this far, or null for none. */
  pieceAt: (dx: number, dy: number) => number | null
  newId: () => string
}

/** The piece a copy is in: null when it crosses a cut, undefined when it is outside the bin. */
type Owner = number | null | undefined

/** Whether these copies are not all in one piece. Those outside the bin cut nothing. */
function runsAcross(owners: readonly Owner[]): boolean {
  const pieces = new Set(owners.filter((owner) => owner !== undefined))
  return pieces.size > 1 || pieces.has(null)
}

/** Sort out the patterns of one pocket of a bin that is being split. */
export function splitPattern({
  source,
  patterns,
  box,
  reach,
  bin,
  baseUnit,
  pieceAt,
  newId
}: PatternedPocket): SplitPattern {
  const extent = { width: box.maxX - box.minX, height: box.maxY - box.minY }
  const options: ExpandOptions = { baseUnit, shapeExtent: () => extent }
  const cuts = grownBox(box, reach)
  const pockets: SplitPocket[] = []
  const unlocked = new Set<LayoutPattern>()

  const addLoose = (shape: LayoutShape, repeating: LayoutPattern[]): void => {
    const loose = repeating.map((pattern) => ({ ...pattern, groupId: null }))
    pockets.push({ shape, patterns: loose, piece: null })
  }

  /** `levels` repeat `shape`, innermost first. `originals` are the ones they come from. */
  const settle = (
    shape: LayoutShape,
    levels: LayoutPattern[],
    originals: LayoutPattern[]
  ): void => {
    const from = { dx: shape.x - source.x, dy: shape.y - source.y }
    const layout = { shapes: [shape], groups: [bin], patterns: levels }
    const outer = levels.at(-1)
    const expanded = outer ? patternLevels(outer, layout, options) : []
    const owners = copyOffsets(expanded).map(({ dx, dy }): Owner => {
      const at = { dx: from.dx + dx, dy: from.dy + dy }
      return isOutside(cuts, at.dx, at.dy, bin) ? undefined : pieceAt(at.dx, at.dy)
    })
    if (levels.length === 0 || !runsAcross(owners)) {
      const piece = owners.find((owner) => owner !== undefined) ?? null
      pockets.push({ shape, patterns: levels, piece: levels.length === 0 ? null : piece })
      return
    }

    // The outermost level that runs across pieces goes. The levels around it stay around each
    // of its copies: offsets add up, so the order the levels are in changes no copy's place.
    const across = expanded.map((_, level) => levelRunsAcross(owners, expanded, level))
    const gone = across.includes(true) ? across.lastIndexOf(true) : levels.length - 1
    unlocked.add(originals[gone])
    const ordered = gone === levels.length - 1 ? levels : withLevelOutermost(expanded, gone)
    const kept = originals.filter((_, level) => level !== gone)
    const moved = movedBox(cuts, from.dx, from.dy)
    const inPlace = { shapes: [shape], groups: [bin], patterns: ordered }
    const items = unlockedItems(ordered[levels.length - 1], inPlace, options, () => moved, newId)
    if (!items) return
    if (items.sourceLoose) {
      const x = bin.x + bin.width / 2 + shape.x
      const y = bin.y - bin.height / 2 + shape.y
      addLoose({ ...shape, x, y, groupId: null }, ordered.slice(0, -1))
    } else {
      settle(shape, ordered.slice(0, -1), kept)
    }
    items.shapes.forEach((copy, i) => {
      const repeating = items.patterns.slice(i * kept.length, (i + 1) * kept.length)
      if (copy.groupId === null) addLoose(copy, repeating)
      else settle(copy, repeating, kept)
    })
  }

  settle(source, patterns, patterns)
  return { pockets, unlocked: patterns.filter((pattern) => unlocked.has(pattern)).reverse() }
}

/** Where every copy is from the source: the innermost level's copies are counted fastest. */
function copyOffsets(levels: readonly PatternLevel[]): { dx: number; dy: number }[] {
  return levels.reduce(
    (inner, { offsets }) =>
      offsets.flatMap(({ dx, dy }) => inner.map((at) => ({ dx: at.dx + dx, dy: at.dy + dy }))),
    [{ dx: 0, dy: 0 }]
  )
}

/** Whether any of the sets of copies one level makes runs across pieces. */
function levelRunsAcross(
  owners: readonly Owner[],
  levels: readonly PatternLevel[],
  level: number
): boolean {
  const { length } = levels[level].offsets
  const stride = levels.slice(0, level).reduce((copies, { offsets }) => copies * offsets.length, 1)
  return owners.some((_, at) => {
    if (Math.floor(at / stride) % length !== 0) return false
    return runsAcross(Array.from({ length }, (__, copy) => owners[at + copy * stride]))
  })
}

/** The patterns of these levels with the one at `level` around all the others. */
function withLevelOutermost(levels: readonly PatternLevel[], level: number): LayoutPattern[] {
  const { sourceId } = levels[0].pattern
  // What a gap is measured from changes with the order, so gaps become distances.
  const patterns = levels.map((each, i) => (i < level ? each.pattern : withoutGaps(each)))
  const ordered = [...patterns.filter((_, i) => i !== level), patterns[level]]
  return ordered.map((pattern, i) => ({
    ...pattern,
    sourceId: i === 0 ? sourceId : ordered[i - 1].id
  }))
}

/**
 * A level's pattern with each gap between copies given as the distance they are apart, in
 * units of `scale` mm. Its copies stay where they are when what it repeats changes in size.
 */
export function withoutGaps({ pattern, offsets }: PatternLevel, scale = 1): LayoutPattern {
  let stride = 1
  const axes = pattern.axes.map((axis): PatternAxis => {
    const { spacing } = axis
    const count = spacing.mode === 'array' ? spacing.values.length : axis.count
    const step = stride
    stride *= count
    if (spacing.measure !== 'gap' || count < 2) return axis
    const at = (copy: number): number => {
      const { dx, dy } = offsets[copy * step]
      return Math.hypot(dx, dy) / scale
    }
    return spacing.mode === 'array'
      ? {
          ...axis,
          spacing: { mode: 'array', measure: 'offset', values: spacing.values.map((_, i) => at(i)) }
        }
      : { ...axis, spacing: { mode: 'pitch', measure: 'center', value: at(1) } }
  })
  return { ...pattern, axes }
}
