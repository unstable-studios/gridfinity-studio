/**
 * Finds pockets cut deeper than their bin has room for: a set depth is kept when the bin is
 * made lower, and over a magnet or screw hole.
 *
 * Like the wall warnings, it warns and never changes a depth or stops an export.
 */
import { tooLargeToBuild } from '../../../shared/bin-limits'
import {
  BASE_HEIGHT,
  BASE_PROFILE_HEIGHT,
  FLOOR_THICKNESS,
  LIP_HEIGHT
} from '../../../shared/gridfinity-dimensions'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { MIN_EDGE_SIZE, MIN_WALL_BELOW } from './fit-edges'
import { hollowFloorZ } from './hollow-room'
import { storedName } from './item-name'
import { MIN_POCKET_DEPTH, shapeRoom, storedPocketDepth } from './pocket-depth'
import { storedPocketEdge } from './pocket-edge'
import { NO_HOLES, STANDARD_FLOOR_Z, autoPocketDepth, holesUnder } from './pocket-holes'
import type { HolesUnder } from './pocket-holes'

/**
 * - `thin-floor`: less than the standard floor is left on top of the base, or of a hole.
 * - `no-room`: the bin has no room above a hole, so the pocket is only as deep as the least.
 * - `opens-hole`: the pocket reaches a magnet or screw hole under it.
 * - `cuts-base`: the pocket reaches into the base, which is open between its feet.
 * - `no-floor`: the pocket goes out through the bottom.
 * - `closed-top`: so does this one, and it stops below the bin's top, so it has no opening there.
 */
export type FloorIssue =
  'thin-floor' | 'no-room' | 'opens-hole' | 'cuts-base' | 'no-floor' | 'closed-top'

/** Every issue, the worst first. */
export const FLOOR_ISSUES = [
  'closed-top',
  'no-floor',
  'cuts-base',
  'opens-hole',
  'no-room',
  'thin-floor'
] as const satisfies readonly FloorIssue[]

interface BinHeight {
  heightUnits: number
  unitHeight: number
  hasLip: boolean
}

/**
 * Whether a pocket stops below the top of its bin. A bin is never lower than its base, and a
 * pocket is cut from the height set for the bin: through a lip, and 1 mm past either with an edge.
 * An edge that is left off for want of room counts too: only the worker knows which those are.
 */
function closedOnTop({ heightUnits, unitHeight, hasLip }: BinHeight, edge = false): boolean {
  const above = hasLip ? LIP_HEIGHT + 1 : edge ? 1 : 0
  return heightUnits * unitHeight + above < BASE_HEIGHT - 1e-6
}

/** The deepest a bin allows is rounded to 0.1 mm, which can take this much off the floor. */
const ROUNDED_OFF = 0.05 + 1e-6

export function floorIssue(
  bin: BinHeight,
  depth: number,
  { floorZ, opens }: HolesUnder = NO_HOLES,
  edge = false
): FloorIssue | null {
  const bottom = bin.heightUnits * bin.unitHeight - depth
  if (bottom >= floorZ - ROUNDED_OFF) return null
  if (bottom <= 1e-6) return closedOnTop(bin, edge) ? 'closed-top' : 'no-floor'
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
  if (issue === 'closed-top') return `${plural ? 'don’t' : 'doesn’t'} open at the top`
  const cut = plural ? 'cut' : 'cuts'
  return issue === 'cuts-base' ? `${cut} into the base` : `${cut} through the bottom`
}

/** The advice for a bin too low for any depth. */
export const TALLER = 'Make the bin taller.'

/**
 * What to do about it. Even the least depth is too much for a bin hardly taller than its base,
 * and no depth opens a pocket that stops below the top. An edge opens it only at a depth that
 * leaves the edge some room: without that the edge is left off. One that is left off for what is
 * beside the pocket counts as cut, as in `closedOnTop`.
 */
export function floorFix(bin: BinHeight, floorZ = STANDARD_FLOOR_Z, edge = false): string {
  const max = autoPocketDepth(bin, floorZ)
  const edged = edge && max >= MIN_EDGE_SIZE + MIN_WALL_BELOW - 1e-6
  return closedOnTop(bin, edged) || floorIssue(bin, max, { floorZ, opens: false })
    ? TALLER
    : `Max depth ${max.toFixed(1)} mm.`
}

/** A pocket to warn about. */
interface FloorPocket {
  id?: string
  name?: string
  /** The id of the shape it is a copy of, in a pattern. */
  copyOf?: string
  depth: number
  edge?: unknown
  under?: HolesUnder
}

/** A pocket with an issue, and the lowest its floor can be. */
interface FoundPocket {
  name: string
  issue: FloorIssue
  floorZ: number
  edge: boolean
}

/**
 * One warning per kind of issue in a bin, naming the pockets. The bin is named if it has a name.
 * A copy in a pattern is named only when `needsMore` than its source. The depth to use instead
 * leaves the floor at `fixFloorZ` or higher.
 */
export function floorWarnings(
  bin: BinHeight & { name?: string },
  pockets: readonly FloorPocket[],
  fixFloorZ = STANDARD_FLOOR_Z
): string[] {
  const where = bin.name ? `${bin.name}: ` : ''
  const sources: FoundPocket[] = []
  const sourceById = new Map<string, FoundPocket>()
  const copies: (FoundPocket & { of: string })[] = []
  for (const { id, name = 'A shape', copyOf, depth, edge, under = NO_HOLES } of pockets) {
    const issue = floorIssue(bin, depth, under, Boolean(edge))
    if (!issue) continue
    const floorZ = Math.max(fixFloorZ, under.floorZ)
    const found = { name, issue, floorZ, edge: Boolean(edge) }
    if (copyOf !== undefined) {
      copies.push({ ...found, of: copyOf })
      continue
    }
    sources.push(found)
    if (id !== undefined) sourceById.set(id, found)
  }
  const named = [
    ...sources,
    ...copies.filter((copy) => needsMore(bin, copy, sourceById.get(copy.of)))
  ]
  return FLOOR_ISSUES.flatMap((issue) => {
    const found = named.filter((pocket) => pocket.issue === issue)
    if (found.length === 0) return []
    const names = [...new Set(found.map(({ name }) => name))]
    // What to do has to suit every pocket named.
    const floorZ = found.reduce((most, pocket) => Math.max(most, pocket.floorZ), fixFloorZ)
    const fix = floorFix(bin, floorZ, found.every(({ edge }) => edge)) // prettier-ignore
    return [`${where}${listed(names)} ${floorIssueText(issue, names.length)}. ${fix}`]
  })
}

/**
 * Whether what is said about a copy's source isn't enough for the copy: nothing is said about
 * the source, or a hole under the copy makes its issue worse or leaves it room for less.
 */
function needsMore(bin: BinHeight, copy: FoundPocket, source: FoundPocket | undefined): boolean {
  if (!source || FLOOR_ISSUES.indexOf(copy.issue) < FLOOR_ISSUES.indexOf(source.issue)) return true
  if (copy.floorZ <= source.floorZ) return false
  return floorFix(bin, copy.floorZ, copy.edge) !== floorFix(bin, source.floorZ, source.edge)
}

/** The warnings for a bin as it is laid out: those Preview gives for it, its name left out if not `named`. */
export function binFloorWarnings(
  bin: LayoutGroup & { metadata: BinMetadata },
  shapes: LayoutShape[],
  config: GridfinityConfig,
  named: boolean
): string[] {
  if (bin.metadata.hollow === true) return []
  const { heightUnits, hasLip } = bin.metadata
  const height = { heightUnits, unitHeight: config.unitHeight, hasLip }
  const highest = hollowFloorZ({ ...config, ...height })
  const pockets = shapes.flatMap((shape) => {
    const stored = storedPocketDepth(shape.metadata)
    // Most pockets are clear of every hole, and only for the rest is the outline read.
    const least = stored ?? autoPocketDepth(height, highest)
    if (floorIssue(height, least, { floorZ: highest, opens: false }) === null) return []
    const room = shapeRoom(bin, shape, config)
    if (!room) return []
    const depth = stored ?? autoPocketDepth(height, room.autoFloorZ)
    const edge = storedPocketEdge(shape.metadata)
    return [{ name: storedName(shape.metadata), depth, edge, under: room.under }]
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
