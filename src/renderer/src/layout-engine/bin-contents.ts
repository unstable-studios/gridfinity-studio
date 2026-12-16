/**
 * What a bin can hold. A solid bin holds pockets. A hollow bin is walls and floor only, so it
 * holds none: every way of putting a shape in a bin asks `canHoldPockets` first.
 */
import { isBinGroup } from './types'
import type { LayoutGroup } from './types'

/** Whether a bin is hollow: walls and floor, with nothing cut into it. */
export function isHollowBin(group: LayoutGroup): boolean {
  return isBinGroup(group) && group.metadata.hollow === true
}

/** Whether shapes can go in `group` as pockets. */
export function canHoldPockets(group: LayoutGroup): boolean {
  return !isHollowBin(group)
}
