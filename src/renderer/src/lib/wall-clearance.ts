/**
 * Finds pockets that come too close to a bin's outer wall.
 *
 * A pocket may cross the wall on purpose, for an open-sided tray, so this is a warning and
 * never stops a bake or an export.
 */
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { insetOfOutline } from './bin-inset'
import type { BinOutline } from './bin-inset'
import { buildBinParams } from './bin-params'
import { LIP_INSET, WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'

/**
 * - `thin-wall`: less than the standard wall is left between the pocket and the outside.
 * - `cuts-lip`: the wall is thick enough, but the pocket cuts into the stacking lip.
 */
export type WallIssue = 'thin-wall' | 'cuts-lip'

/** Rounding errors in an outline should not turn a pocket drawn on the line into a warning. */
const EPSILON = 1e-4

/**
 * The material left between a pocket and the outside of its bin at the closest point, in mm.
 * The pocket is cut larger than drawn, by its clearance.
 */
export function wallLeft(bin: BinOutline, pocket: PocketSpec): number {
  return insetOfOutline(bin, pocket) - Math.max(0, pocket.clearance)
}

/**
 * The least distance, in mm, a pocket's drawn outline keeps from the bin's outline for neither
 * issue to apply: the standard wall plus the pocket's clearance, and with a lip, the lip's
 * widest reach. It holds along the bin's straight sides; its rounded corners take more.
 */
export function safeInset(hasLip: boolean, clearance: number): number {
  const wall = WALL_THICKNESS + Math.max(0, clearance)
  return hasLip ? Math.max(wall, LIP_INSET) : wall
}

export function pocketWallIssue(bin: BinOutline, pocket: PocketSpec): WallIssue | null {
  if (wallLeft(bin, pocket) < WALL_THICKNESS - EPSILON) return 'thin-wall'
  // The lip is judged by the outline as drawn, so a pocket drawn on the lip's guide line is
  // accepted. Its clearance then shaves only the lip's thin lower edge.
  if (bin.hasLip && insetOfOutline(bin, pocket) < LIP_INSET - EPSILON) return 'cuts-lip'
  return null
}

/** The issue for one shape as it is laid out in its bin, or null when it has none. */
export function shapeWallIssue(
  bin: LayoutGroup & { metadata: BinMetadata },
  shape: LayoutShape,
  config: GridfinityConfig
): WallIssue | null {
  const params = buildBinParams(bin, [shape], config)
  const pocket = params.pockets[0]
  return pocket ? pocketWallIssue(params, pocket) : null
}

/** What the issue means for the printed bin, as a sentence with no subject. */
export function wallIssueText(issue: WallIssue, count = 1): string {
  const plural = count !== 1
  if (issue === 'thin-wall') {
    return `${plural ? 'leave' : 'leaves'} a wall thinner than ${WALL_THICKNESS} mm`
  }
  return `${plural ? 'cut' : 'cuts'} into the stacking lip`
}

/**
 * One warning per kind of issue in a bin, naming the shape when there is only one. Pockets
 * in `skipped` were not cut at all, so they have no wall to warn about.
 */
export function wallWarnings(params: CSGBinParams, skipped: number[] = []): string[] {
  const where = params.name ? `${params.name}: ` : ''
  const warnings: string[] = []
  // A pattern can make thousands of pockets.
  const notCut = new Set(skipped)
  for (const issue of ['thin-wall', 'cuts-lip'] as const) {
    const found = params.pockets.filter(
      (pocket, index) => !notCut.has(index) && pocketWallIssue(params, pocket) === issue
    )
    if (found.length === 0) continue
    const subject = found.length === 1 ? (found[0].name ?? 'A shape') : `${found.length} shapes`
    warnings.push(`${where}${subject} ${wallIssueText(issue, found.length)}.`)
  }
  return warnings
}
