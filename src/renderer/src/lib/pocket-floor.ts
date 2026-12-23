/**
 * Finds pockets cut deeper than their bin has room for: a set depth is kept when the bin is
 * made lower.
 *
 * Like the wall warnings, it warns and never changes a depth or stops an export.
 */
import { BASE_PROFILE_HEIGHT, FLOOR_THICKNESS } from '../../../shared/gridfinity-dimensions'
import { computeDefaultPocketDepth } from '../../../shared/types/project'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { buildBinParams } from './bin-params'
import { storedPocketDepth } from './pocket-depth'

/**
 * - `thin-floor`: less than the standard floor is left on top of the base.
 * - `cuts-base`: the pocket reaches into the base, which is open between its feet.
 * - `no-floor`: the pocket goes out through the bottom.
 */
export type FloorIssue = 'thin-floor' | 'cuts-base' | 'no-floor'

interface BinHeight {
  heightUnits: number
  unitHeight: number
}

/** The deepest a bin allows is rounded to 0.1 mm, which can take this much off the floor. */
const ROUNDED_OFF = 0.05 + 1e-6

export function floorIssue(
  { heightUnits, unitHeight }: BinHeight,
  depth: number
): FloorIssue | null {
  const bottom = heightUnits * unitHeight - depth
  if (bottom >= BASE_PROFILE_HEIGHT + FLOOR_THICKNESS - ROUNDED_OFF) return null
  if (bottom <= 1e-6) return 'no-floor'
  return bottom < BASE_PROFILE_HEIGHT ? 'cuts-base' : 'thin-floor'
}

/** What the issue means for the printed bin, as a sentence with no subject. */
export function floorIssueText(issue: FloorIssue, count = 1): string {
  const plural = count !== 1
  if (issue === 'thin-floor') {
    return `${plural ? 'leave' : 'leaves'} a floor thinner than ${FLOOR_THICKNESS} mm`
  }
  const cut = plural ? 'cut' : 'cuts'
  return issue === 'cuts-base' ? `${cut} into the base` : `${cut} through the bottom`
}

/** What to do about it. Even the least depth is too much for a bin hardly taller than its base. */
export function floorFix(bin: BinHeight): string {
  const max = computeDefaultPocketDepth(bin.heightUnits, bin.unitHeight)
  return floorIssue(bin, max) ? 'Make the bin taller.' : `Max depth ${max.toFixed(1)} mm.`
}

/** One warning per kind of issue in a bin, naming the pockets. The bin is named if it has a name. */
export function floorWarnings(
  bin: BinHeight & { name?: string },
  pockets: ReadonlyArray<{ name?: string; depth: number }>
): string[] {
  const where = bin.name ? `${bin.name}: ` : ''
  // The copies of a pattern share a name.
  const names = new Map<FloorIssue, Set<string>>()
  for (const { name = 'A shape', depth } of pockets) {
    const issue = floorIssue(bin, depth)
    if (issue) names.set(issue, (names.get(issue) ?? new Set()).add(name))
  }
  return (['no-floor', 'cuts-base', 'thin-floor'] as const).flatMap((issue) => {
    const found = [...(names.get(issue) ?? [])]
    if (found.length === 0) return []
    return [`${where}${listed(found)} ${floorIssueText(issue, found.length)}. ${floorFix(bin)}`]
  })
}

/** The warnings for a bin as it is laid out: those Preview gives for it, its name left out if not `named`. */
export function binFloorWarnings(
  bin: LayoutGroup & { metadata: BinMetadata },
  shapes: LayoutShape[],
  config: GridfinityConfig,
  named: boolean
): string[] {
  // Most pockets are fine, and only those that are not need to be worked out as cut.
  const height = { heightUnits: bin.metadata.heightUnits, unitHeight: config.unitHeight }
  const auto = computeDefaultPocketDepth(height.heightUnits, height.unitHeight)
  const deep = shapes.filter(
    (shape) => floorIssue(height, storedPocketDepth(shape.metadata) ?? auto) !== null
  )
  if (bin.metadata.hollow === true || deep.length === 0) return []
  const { name, pockets } = buildBinParams(bin, deep, config)
  return floorWarnings({ ...height, name: named ? name : undefined }, pockets)
}

/** "Slot", "Slot and Cup", or "Slot, Cup, Tray and 2 more". */
function listed(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names
  if (shown.length === 1) return shown[0]
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}
