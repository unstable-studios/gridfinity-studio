/**
 * What the Library tab lists (`components/left-panel/LibraryList.tsx`): sections of entries, one
 * row each. An entry has a kind, which says what it is and which fields show under the list while
 * it is picked (`LibraryTab.tsx` has a component for each kind). The list itself knows no kind:
 * it draws a section's title and its entries' names and sizes, whatever they are.
 *
 * Today there is one kind, the stock items of the pocket library (`pocket-library.ts`), in a
 * section for each of its categories. What a person saves will be entries of another kind, in a
 * section of their own above those (`docs/design/app-structure.md`, "Your own library, later"):
 * that is one more section handed to the list and one more line in the tab's kinds, and nothing
 * here or in the list changes for it. Until saving exists no such section is made, so no title
 * shows over nothing.
 */
import { POCKET_LIBRARY, sizeText } from './pocket-library'
import type { LibraryItem } from './pocket-library'

/** One row of the list. */
export interface LibraryEntry {
  /** What it is, which picks the fields that show under the list: `STOCK_KIND` for a stock item. */
  kind: string
  /** Its id among the entries of its kind. */
  id: string
  name: string
  /** The muted text after its name: its size. */
  size: string
}

/** A titled part of the list. */
export interface LibrarySection {
  /** Its id among the sections, which no other has. */
  id: string
  title: string
  entries: readonly LibraryEntry[]
}

/** The kind of the pocket library's own items. */
export const STOCK_KIND = 'stock'

/** What an entry is known by in the list: its kind and its id, since two kinds can share an id. */
export function entryKey({ kind, id }: Pick<LibraryEntry, 'kind' | 'id'>): string {
  return `${kind}:${id}`
}

/** The key of a stock item's entry. */
export function stockKey(itemId: string): string {
  return entryKey({ kind: STOCK_KIND, id: itemId })
}

/**
 * The pocket library as sections: one for each category, in the order the categories first come
 * in the data, each with its items in the data's order.
 */
export function stockSections(items: readonly LibraryItem[] = POCKET_LIBRARY): LibrarySection[] {
  const categories = [...new Set(items.map((item) => item.category))]
  return categories.map((category) => ({
    id: entryKey({ kind: STOCK_KIND, id: category }),
    title: category,
    entries: items
      .filter((item) => item.category === category)
      .map((item) => ({
        kind: STOCK_KIND,
        id: item.id,
        name: item.name,
        size: sizeText(item.outline)
      }))
  }))
}

/** Every entry of the list, from the top. */
export function entriesOf(sections: readonly LibrarySection[]): LibraryEntry[] {
  return sections.flatMap((section) => section.entries)
}

/**
 * The entry that is picked: the one with the key `picked`, or the first of the list when none
 * has it, as when what was picked is no longer listed. So an entry is always picked while the
 * list has any, and null only for a list with none.
 */
export function pickedEntry(
  sections: readonly LibrarySection[],
  picked: string
): LibraryEntry | null {
  const entries = entriesOf(sections)
  return entries.find((entry) => entryKey(entry) === picked) ?? entries[0] ?? null
}

const LIST_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End'])

/** Whether a key moves the pick in the list. */
export function isListKey(key: string): boolean {
  return LIST_KEYS.has(key)
}

/**
 * The entry a key moves the pick to from the entry with the key `from`, or null when it moves
 * nowhere: Up and Down go to the entry before and after, across sections, and stop at the ends;
 * Home and End go to the first and the last. These are the keys of a list box whose selection
 * follows the keyboard: https://www.w3.org/WAI/ARIA/apg/patterns/listbox/
 */
export function entryForKey(
  entries: readonly LibraryEntry[],
  from: string,
  key: string
): LibraryEntry | null {
  const at = entries.findIndex((entry) => entryKey(entry) === from)
  if (at === -1) return null
  const to = ((): LibraryEntry | undefined => {
    switch (key) {
      case 'ArrowDown':
        return entries[at + 1]
      case 'ArrowUp':
        return entries[at - 1]
      case 'Home':
        return entries[0]
      case 'End':
        return entries[entries.length - 1]
      default:
        return undefined
    }
  })()
  return to && entryKey(to) !== from ? to : null
}

/**
 * The entry typing moves the pick to, or null when no name starts with what was typed. `typed` is
 * what was typed so far without a pause. One letter, or the same letter again and again, goes to
 * the next entry whose name starts with it, around the end of the list, so C goes from C to
 * CR2032 and back. Anything longer stays on the entry it is on while that still starts with it,
 * and else goes to the next one that does. Case is not told apart.
 */
export function entryForTyped(
  entries: readonly LibraryEntry[],
  from: string,
  typed: string
): LibraryEntry | null {
  const text = typed.toLowerCase()
  if (text === '') return null
  const oneLetter = [...text].every((letter) => letter === text[0])
  const prefix = oneLetter ? text[0] : text
  const at = Math.max(
    0,
    entries.findIndex((entry) => entryKey(entry) === from)
  )
  // One letter looks from the entry after this one, a longer text from this one.
  const first = oneLetter ? at + 1 : at
  for (let step = 0; step < entries.length; step++) {
    const entry = entries[(first + step) % entries.length]
    if (entry.name.toLowerCase().startsWith(prefix)) return entry
  }
  return null
}
