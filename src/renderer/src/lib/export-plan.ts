/**
 * Which bins and baseplates an export takes, and what the result is called.
 */
import { itemNoun } from './export-items'
import type { ItemKind } from './export-items'

interface Identified {
  id: string
}

interface Named extends Identified {
  kind: ItemKind
  /** The name the person gave it, if any. */
  name?: string
}

/** What an export takes: every item that has not been unchecked, in the order of `items`. */
export function checkedItems<Item extends Identified>(
  items: Item[],
  unchecked: Iterable<string>
): Item[] {
  const left = new Set(unchecked)
  return items.filter((item) => !left.has(item.id))
}

/** What a "check all" box shows for `checked` out of `total` items. */
export function allCheckedState(checked: number, total: number): boolean | 'indeterminate' {
  if (checked === 0) return false
  return checked >= total ? true : 'indeterminate'
}

/** Name for a file that holds one item: the item's own, or what it is. */
export function itemTitle(projectName: string, { kind, name }: Omit<Named, 'id'>): string {
  return name ?? (kind === 'baseplate' ? `${projectName} - baseplate` : 'Bin')
}

/**
 * Name for an export holding `chosen` out of `items`, used for the file and for the object in
 * it: the project when it holds everything, the item when it holds one, and otherwise the
 * project with how many there are of what.
 */
export function exportTitle(projectName: string, items: Identified[], chosen: Named[]): string {
  if (chosen.length >= items.length) return projectName
  if (chosen.length === 1) return itemTitle(projectName, chosen[0])
  return `${projectName} - ${chosen.length} ${itemNoun(chosen)}`
}
