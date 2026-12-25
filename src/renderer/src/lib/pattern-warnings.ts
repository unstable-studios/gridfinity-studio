/**
 * Warnings on a pattern of pockets (spec 015, Warnings): one in no bin, copies that reach
 * outside their bin, and copies that overlap each other. None is refused; the sidebar marks the
 * pattern.
 */
import {
  expandPattern,
  type ExpandOptions,
  type PatternIndex,
  type PatternLayout
} from '../../../shared/patterns'
import type { LayoutPatternData } from '../../../shared/types/project'
import { LOOSE_POCKET_TEXT, OUTSIDE_GROUPS_BIN_TEXT } from './loose-pockets'

/** A box on the canvas, in world units with Y down, as `getShapeBounds` gives it. */
export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** A bin's outline: `x`, `y` is its lower-left corner, with Y down. */
export interface BinOutline {
  x: number
  y: number
  width: number
  height: number
}

/** `not-in-groups-bin` is `no-bin` for one whose item group is in a bin (spec 016). */
export type PatternWarning = 'no-bin' | 'not-in-groups-bin' | 'outside-bin' | 'overlap'

/** Copies closer than this are touching, not overlapping, in mm. */
const NEAR = 1e-6

/**
 * What is wrong with a pattern's copies, if anything: `no-bin` when it is in none, so nothing
 * is cut, `outside-bin` when a copy reaches past its bin's outline, `overlap` when two copies' boxes overlap. `rootBox` is the box around
 * the pattern's root source on the canvas, and `bin` the bin the pattern is in, if any. Give
 * the layout's `index` when checking many patterns.
 */
export function patternWarnings(
  pattern: LayoutPatternData,
  layout: PatternLayout,
  options: ExpandOptions,
  rootBox: Box,
  bin: BinOutline | null,
  index?: PatternIndex
): PatternWarning[] {
  const copies = expandPattern(pattern, layout, options, index)
  const warnings: PatternWarning[] = []
  if (!bin) warnings.push('no-bin')
  else if (copies.some((copy) => outside(rootBox, copy, bin))) warnings.push('outside-bin')
  if (overlaps(rootBox, copies)) warnings.push('overlap')
  return warnings
}

function outside(box: Box, copy: { dx: number; dy: number }, bin: BinOutline): boolean {
  return (
    box.minX + copy.dx < bin.x - NEAR ||
    box.maxX + copy.dx > bin.x + bin.width + NEAR ||
    box.minY + copy.dy < bin.y - bin.height - NEAR ||
    box.maxY + copy.dy > bin.y + NEAR
  )
}

/**
 * Whether any two copies of a box overlap. Every copy is the same box moved, so two overlap
 * when they are less than its width apart across and less than its height apart down. Copies
 * are sorted into cells the box's size, so only neighbors are compared.
 */
export function overlaps(box: Box, copies: { dx: number; dy: number }[]): boolean {
  const width = box.maxX - box.minX
  const height = box.maxY - box.minY
  if (width <= NEAR || height <= NEAR) return false
  const cells = new Map<string, { dx: number; dy: number }[]>()
  for (const copy of copies) {
    const cx = Math.floor(copy.dx / width)
    const cy = Math.floor(copy.dy / height)
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const other of cells.get(`${i},${j}`) ?? []) {
          if (
            Math.abs(other.dx - copy.dx) < width - NEAR &&
            Math.abs(other.dy - copy.dy) < height - NEAR
          ) {
            return true
          }
        }
      }
    }
    const key = `${cx},${cy}`
    const cell = cells.get(key)
    if (cell) cell.push(copy)
    else cells.set(key, [copy])
  }
  return false
}

/** A warning as the sidebar says it. */
export function patternWarningText(warning: PatternWarning): string {
  return PATTERN_WARNING_TEXT[warning]
}

const PATTERN_WARNING_TEXT: Record<PatternWarning, string> = {
  'no-bin': LOOSE_POCKET_TEXT,
  'not-in-groups-bin': OUTSIDE_GROUPS_BIN_TEXT,
  'outside-bin': 'Copies reach outside the bin.',
  overlap: 'Copies overlap.'
}
