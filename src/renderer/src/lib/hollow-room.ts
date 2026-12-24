import { BASE_PROFILE_HEIGHT, FLOOR_THICKNESS } from '../../../shared/gridfinity-dimensions'
import { binHoleParts } from '../../../shared/hole-parts'
import type { BinHoles, HolePart } from '../../../shared/hole-parts'

/** What decides how high a hollow bin's floor is and whether there is room above it. */
export interface HollowRoomParams extends BinHoles {
  heightUnits: number
  unitHeight: number
}

/** The standard floor, raised over the parts of holes that reach past the base. */
export function floorOver(parts: readonly HolePart[]): number {
  return Math.max(BASE_PROFILE_HEIGHT, ...parts.map(({ top }) => top)) + FLOOR_THICKNESS
}

/**
 * The top of a hollow bin's floor: the standard floor, raised over magnet or screw holes that
 * reach past the base so that none opens into the bin.
 */
export function hollowFloorZ(params: HollowRoomParams): number {
  return floorOver(binHoleParts(params))
}

/**
 * Whether a hollow bin has room inside: its floor is below the top of its walls. One that
 * doesn't, such as a bin 1 unit tall with 6 mm deep screw holes, is made solid.
 */
export function hasRoomInside(params: HollowRoomParams): boolean {
  return hollowFloorZ(params) < params.heightUnits * params.unitHeight
}
