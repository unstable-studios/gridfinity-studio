/**
 * Finds pockets cut deeper than their bin has room for: a set depth is kept when the bin is
 * made lower, and over a magnet or screw hole.
 *
 * Like the wall warnings, it warns and never changes a depth or stops an export.
 */
import { tooLargeToBuild } from '../../../shared/bin-limits'
import { BASE_PROFILE_HEIGHT, FLOOR_THICKNESS } from '../../../shared/gridfinity-dimensions'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { buildBinParams } from './bin-params'
import { hollowFloorZ } from './hollow-room'
import { storedPocketDepth } from './pocket-depth'
import { STANDARD_FLOOR_Z, autoPocketDepth, pocketFloorZ } from './pocket-holes'

/**
 * - `thin-floor`: less than the standard floor is left on top of the base, or of a hole.
 * - `opens-hole`: the pocket reaches a magnet or screw hole under it.
 * - `cuts-base`: the pocket reaches into the base, which is open between its feet.
 * - `no-floor`: the pocket goes out through the bottom.
 */
export type FloorIssue = 'thin-floor' | 'opens-hole' | 'cuts-base' | 'no-floor'

interface BinHeight {
  heightUnits: number
  unitHeight: number
}

/** The deepest a bin allows is rounded to 0.1 mm, which can take this much off the floor. */
const ROUNDED_OFF = 0.05 + 1e-6

/** `floorZ` is the lowest the pocket's floor can be, higher over a deep hole (`pocketFloorZ`). */
export function floorIssue(
  { heightUnits, unitHeight }: BinHeight,
  depth: number,
  floorZ = STANDARD_FLOOR_Z
): FloorIssue | null {
  const bottom = heightUnits * unitHeight - depth
  if (bottom >= floorZ - ROUNDED_OFF) return null
  if (bottom <= 1e-6) return 'no-floor'
  if (bottom < BASE_PROFILE_HEIGHT) return 'cuts-base'
  const overHole = floorZ > STANDARD_FLOOR_Z
  return overHole && bottom <= floorZ - FLOOR_THICKNESS + 1e-6 ? 'opens-hole' : 'thin-floor'
}

/** What the issue means for the printed bin, as a sentence with no subject. */
export function floorIssueText(issue: FloorIssue, count = 1): string {
  const plural = count !== 1
  if (issue === 'thin-floor') {
    return `${plural ? 'leave' : 'leaves'} a floor thinner than ${FLOOR_THICKNESS} mm`
  }
  if (issue === 'opens-hole') {
    return plural ? 'open into holes under them' : 'opens into a hole under it'
  }
  const cut = plural ? 'cut' : 'cuts'
  return issue === 'cuts-base' ? `${cut} into the base` : `${cut} through the bottom`
}

/** What to do about it. Even the least depth is too much for a bin hardly taller than its base. */
export function floorFix(bin: BinHeight, floorZ = STANDARD_FLOOR_Z): string {
  const max = autoPocketDepth(bin, floorZ)
  return floorIssue(bin, max, floorZ) ? 'Make the bin taller.' : `Max depth ${max.toFixed(1)} mm.`
}

/**
 * One warning per kind of issue in a bin, naming the pockets. The bin is named if it has a name.
 * The depth to use instead leaves the floor at `fixFloorZ` or higher.
 */
export function floorWarnings(
  bin: BinHeight & { name?: string },
  pockets: ReadonlyArray<{ name?: string; depth: number; floorZ?: number }>,
  fixFloorZ = STANDARD_FLOOR_Z
): string[] {
  const where = bin.name ? `${bin.name}: ` : ''
  // The copies of a pattern share a name.
  const byIssue = new Map<FloorIssue, { names: Set<string>; floorZ: number }>()
  for (const { name = 'A shape', depth, floorZ = STANDARD_FLOOR_Z } of pockets) {
    const issue = floorIssue(bin, depth, floorZ)
    if (!issue) continue
    const found = byIssue.get(issue) ?? { names: new Set(), floorZ: fixFloorZ }
    found.names.add(name)
    // The depth given has to suit every pocket named.
    found.floorZ = Math.max(found.floorZ, floorZ)
    byIssue.set(issue, found)
  }
  return (['no-floor', 'cuts-base', 'opens-hole', 'thin-floor'] as const).flatMap((issue) => {
    const found = byIssue.get(issue)
    if (!found) return []
    const names = [...found.names]
    const text = floorIssueText(issue, names.length)
    return [`${where}${listed(names)} ${text}. ${floorFix(bin, found.floorZ)}`]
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
  const highest = hollowFloorZ({ ...config, ...height })
  const auto = autoPocketDepth(height, highest)
  const deep = shapes.filter(
    (shape) => floorIssue(height, storedPocketDepth(shape.metadata) ?? auto, highest) !== null
  )
  if (bin.metadata.hollow === true || deep.length === 0) return []
  const params = buildBinParams(bin, deep, config)
  return binPocketWarnings({ ...params, name: named ? params.name : undefined }, params.pockets)
}

/** The warnings for `pockets` as they are cut in a bin. */
export function binPocketWarnings(bin: CSGBinParams, pockets: readonly PocketSpec[]): string[] {
  // Which pockets are over a hole is not known in a bin too large to build: nothing is said
  // about holes, and the depth to use instead clears them all.
  const highest = hollowFloorZ(bin)
  if (tooLargeToBuild(bin)) return floorWarnings(bin, pockets, highest)
  const deep = pockets.filter(({ depth }) => floorIssue(bin, depth, highest) !== null)
  return floorWarnings(
    bin,
    deep.map((pocket) => ({ ...pocket, floorZ: pocketFloorZ(pocket, bin) }))
  )
}

/** "Slot", "Slot and Cup", or "Slot, Cup, Tray and 2 more". */
function listed(names: string[]): string {
  const shown = names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names
  if (shown.length === 1) return shown[0]
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}
