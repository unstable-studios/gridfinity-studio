/**
 * What the app says about pockets in no bin, which aren't cut. The canvas marks them
 * (`LOOSE_POCKET_STYLE`), and the left panel's rows, the properties and Preview say it. A
 * warning, never a block.
 */
import { isDivider, type LayoutShape } from '@/layout-engine/types'

export const LOOSE_POCKET_TEXT = 'In no bin, so it isn’t cut.'
/** On a member of an item group (spec 016) that is not in the bin the others are in. */
export const OUTSIDE_GROUPS_BIN_TEXT = 'Not in its group’s bin, so it isn’t cut.'

export function isLoosePocket(shape: LayoutShape): boolean {
  return shape.groupId === null && !isDivider(shape)
}

/**
 * The properties' warning for the selected pockets, or null when all of them are in a bin.
 * `outside` has those not in the bin of their item group.
 */
export function looseSelectionText(
  pockets: LayoutShape[],
  outside: ReadonlySet<string> = new Set()
): string | null {
  const loose = pockets.filter(isLoosePocket).length
  if (loose === 0) return null
  if (loose < pockets.length) {
    return `${loose} of ${pockets.length} ${loose === 1 ? 'is in no bin, so it isn’t cut' : 'are in no bin, so they aren’t cut'}.`
  }
  if (loose > 1) return 'In no bin, so they aren’t cut.'
  return outside.has(pockets[0].id) ? OUTSIDE_GROUPS_BIN_TEXT : LOOSE_POCKET_TEXT
}

/** Preview's warning for this many pockets in no bin, every copy counted, or null for none. */
export function loosePocketsText(count: number): string | null {
  if (count === 0) return null
  return count === 1
    ? '1 pocket is in no bin, so it isn’t cut. Put it in a bin in Design.'
    : `${count.toLocaleString('en-US')} pockets are in no bin, so they aren’t cut. Put them in a bin in Design.`
}
