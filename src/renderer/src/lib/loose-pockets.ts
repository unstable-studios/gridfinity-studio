/**
 * What the app says about pockets in no bin, which aren't cut. The canvas draws them in amber
 * (`LOOSE_POCKET_STYLE`), and the Shapes list and Preview say it. A warning, never a block.
 */
import { isDivider, type LayoutShape } from '@/layout-engine/types'

export const LOOSE_POCKET_TEXT = 'In no bin, so it isn’t cut.'

export function isLoosePocket(shape: LayoutShape): boolean {
  return shape.groupId === null && !isDivider(shape)
}

/** Preview's warning for this many pockets in no bin, every copy counted, or null for none. */
export function loosePocketsText(count: number): string | null {
  if (count === 0) return null
  return count === 1
    ? '1 pocket is in no bin, so it isn’t cut. Put it in a bin in Design.'
    : `${count.toLocaleString('en-US')} pockets are in no bin, so they aren’t cut. Put them in a bin in Design.`
}
