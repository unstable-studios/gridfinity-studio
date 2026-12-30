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
import { hollowFloorZ } from './hollow-room'
import { storedName } from './item-name'
import { MIN_POCKET_DEPTH, shapeRoom, storedPocketDepth } from './pocket-depth'
import { NO_HOLES, STANDARD_FLOOR_Z, autoPocketDepth, holesUnder } from './pocket-holes'
import type { HolesUnder } from './pocket-holes'

/**
 * - `thin-floor`: less than the standard floor is left on top of the base, or of a hole.
 * - `no-room`: the bin has no room above a hole, so the pocket is only as deep as the least.
 * - `opens-hole`: the pocket reaches a magnet or screw hole under it.
 * - `cuts-base`: the pocket reaches into the base, which is open between its feet.
 * - `no-floor`: the pocket goes out through the bottom.
 */
export type FloorIssue = 'thin-floor' | 'no-room' | 'opens-hole' | 'cuts-base' | 'no-floor'

/** Every issue, the worst first. */
export const FLOOR_ISSUES = [
  'no-floor',
  'cuts-base',
  'opens-hole',
  'no-room',
  'thin-floor'
] as const satisfies readonly FloorIssue[]

interface BinHeight {
  heightUnits: number
  unitHeight: number
}

/** The deepest a bin allows is rounded to 0.1 mm, which can take this much off the floor. */
const ROUNDED_OFF = 0.05 + 1e-6

export function floorIssue(
  { heightUnits, unitHeight }: BinHeight,
  depth: number,
  { floorZ, opens }: HolesUnder = NO_HOLES
): FloorIssue | null {
  const bottom = heightUnits * unitHeight - depth
  if (bottom >= floorZ - ROUNDED_OFF) return null
  if (bottom <= 1e-6) return 'no-floor'
  if (bottom < BASE_PROFILE_HEIGHT) return 'cuts-base'
  if (opens) return 'opens-hole'
  return floorZ > STANDARD_FLOOR_Z && depth <= MIN_POCKET_DEPTH ? 'no-room' : 'thin-floor'
}

/** What the issue means for the printed bin, as a sentence with no subject. */
export function floorIssueText(issue: FloorIssue, count = 1): string {
  const plural = count !== 1
  if (issue === 'thin-floor') {
    return `${plural ? 'leave' : 'leaves'} a floor thinner than ${FLOOR_THICKNESS} mm`
  }
  if (issue === 'no-room') {
    const deep = `only ${MIN_POCKET_DEPTH} mm deep over`
    return plural ? `go ${deep} holes` : `goes ${deep} a hole`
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
  return floorIssue(bin, max, { floorZ, opens: false })
    ? 'Make the bin taller.'
    : `Max depth ${max.toFixed(1)} mm.`
}

/**
 * One warning per kind of issue in a bin, naming the pockets. The bin is named if it has a name.
 * The depth to use instead leaves the floor at `fixFloorZ` or higher.
 */
export function floorWarnings(
  bin: BinHeight & { name?: string },
  pockets: ReadonlyArray<{ name?: string; depth: number; under?: HolesUnder }>,
  fixFloorZ = STANDARD_FLOOR_Z
): string[] {
  const where = bin.name ? `${bin.name}: ` : ''
  // The copies of a pattern share a name.
  const byIssue = new Map<FloorIssue, { names: Set<string>; floorZ: number }>()
  for (const { name = 'A shape', depth, under = NO_HOLES } of pockets) {
    const issue = floorIssue(bin, depth, under)
    if (!issue) continue
    const found = byIssue.get(issue) ?? { names: new Set(), floorZ: fixFloorZ }
    found.names.add(name)
    // The depth given has to suit every pocket named.
    found.floorZ = Math.max(found.floorZ, under.floorZ)
    byIssue.set(issue, found)
  }
  return FLOOR_ISSUES.flatMap((issue) => {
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
  if (bin.metadata.hollow === true) return []
  const height = { heightUnits: bin.metadata.heightUnits, unitHeight: config.unitHeight }
  const highest = hollowFloorZ({ ...config, ...height })
  const pockets = shapes.flatMap((shape) => {
    const stored = storedPocketDepth(shape.metadata)
    // Most pockets are clear of every hole, and only for the rest is the outline read.
    const least = stored ?? autoPocketDepth(height, highest)
    if (floorIssue(height, least, { floorZ: highest, opens: false }) === null) return []
    const room = shapeRoom(bin, shape, config)
    if (!room) return []
    const depth = stored ?? autoPocketDepth(height, room.autoFloorZ)
    return [{ name: storedName(shape.metadata), depth, under: room.under }]
  })
  const name = named ? storedName(bin.metadata) : undefined
  return floorWarnings({ ...height, name }, pockets, tooLargeToBuild(bin.metadata) ? highest : undefined) // prettier-ignore
}

/** The warnings for `pockets` as they are cut in a bin. */
export function binPocketWarnings(bin: CSGBinParams, pockets: readonly PocketSpec[]): string[] {
  const all = { floorZ: hollowFloorZ(bin), opens: false }
  const deep = pockets.filter(({ depth }) => floorIssue(bin, depth, all) !== null)
  return floorWarnings(
    bin,
    deep.map((pocket) => ({ ...pocket, under: holesUnder(pocket, bin) }))
  )
}

/** Said in Preview when copies in a pattern, or pockets that overlap, differ in depth for a hole. */
export function unevenWarning(bin: { name?: string }): string {
  const where = bin.name ? `${bin.name}: ` : ''
  return `${where}Some pockets are shallower than others, to clear the holes under them.`
}

/** "Slot", "Slot and Cup", or "Slot, Cup, Tray and 2 more". `others` have no name to list. */
export function listed(names: string[], others = 0): string {
  const more = Math.max(0, names.length - 3) + others
  const shown = more > 0 ? [...names.slice(0, 3), `${more} more`] : names
  if (shown.length === 1) return shown[0]
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}
