/**
 * What a bin can hold. A solid bin holds pockets. A hollow bin is walls and floor only, so it
 * holds no pockets, only the dividers that split it up. Every way of putting a shape in a bin
 * asks `canHold` (for a pocket, `canHoldPockets`) first. A divider is always in a bin.
 */
import { isBinGroup, isDivider } from './types'
import type { LayoutGroup, LayoutShape } from './types'

/** Whether a bin is hollow: walls and floor, with nothing cut into it. */
export function isHollowBin(group: LayoutGroup): boolean {
  return isBinGroup(group) && group.metadata.hollow === true
}

/** Whether shapes can go in `group` as pockets. */
export function canHoldPockets(group: LayoutGroup): boolean {
  return !isHollowBin(group)
}

/** Whether `shape` can go in `group`: a divider in a hollow bin, a pocket in a solid one. */
export function canHold(group: LayoutGroup, shape: Pick<LayoutShape, 'type'>): boolean {
  return isDivider(shape) ? isHollowBin(group) : canHoldPockets(group)
}
