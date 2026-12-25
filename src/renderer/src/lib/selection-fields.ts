/**
 * What the properties sidebar shows for the selection: which fields the selected items share,
 * which only some of them have, and the value a field shows for several items.
 *
 * A field every selected item has is edited for all of them at once. A field only some of
 * them have is shown disabled, with a note that says why and what to select instead.
 */
import type { NumericChange } from '@/components/ui/numeric-input'

/** Every selected item has the field, some do, or none do (then it is not shown). */
export type FieldReach = 'all' | 'some' | 'none'

/** Whether `have` of `total` selected items is all of them, some or none. */
export function fieldReach(have: number, total: number): FieldReach {
  if (have === 0) return 'none'
  return have === total ? 'all' : 'some'
}

export const BINS_ONLY_NOTE = 'Only bins have these. Select only bins to change them.'
export const SHAPES_ONLY_NOTE = 'Only shapes have these. Select only shapes to change them.'
export const PATTERNS_NOTE =
  'Patterned pockets keep their size, depth and edge. Select one in the list to change it.'
/** Where X and Y leave them out too: they move with a whole group only. */
export const LOOSE_PATTERNS_NOTE =
  'Patterned pockets keep their position, size, depth and edge. Select one in the list to change it.'
export const DEPTH_NOTE =
  'Only pockets in a bin have a depth and top edge. Select only those, or move the others into a bin.'
export const SIZE_NOTE =
  'Some of these have no size to set. Select only the others to change theirs.'
export const CORNER_RADIUS_NOTE =
  'Only rectangles have a corner radius. Select only rectangles to change it.'

/** The value a field shows for several items: theirs if they agree, else mixed. */
export interface Shared<T> {
  /** The first item's value, which steps start from when they differ. */
  value: T
  mixed: boolean
}

/** What `values` have in common. Numbers this close count as equal, so rounding is no mix. */
export function shared<T>(values: readonly T[]): Shared<T> {
  const [first] = values
  const same = (a: T, b: T): boolean =>
    typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b
  return { value: first, mixed: values.some((value) => !same(value, first)) }
}

/**
 * The value an edit gives an item whose value was `own` when the edit began. A typed value is
 * taken by every item. A step moves each item by as much as it moved the first one, whose
 * value was `first`, so items that differ keep their differences.
 */
export function editedValue(how: NumericChange, value: number, own: number, first: number): number {
  return how === 'typed' ? value : own + (value - first)
}

/** "2 bins", "3 shapes" or "4 items": what a selection of several holds. */
export function selectionTitle(bins: number, shapes: number): string {
  if (shapes === 0) return `${bins} bins`
  if (bins === 0) return `${shapes} shapes`
  return `${bins + shapes} items`
}
