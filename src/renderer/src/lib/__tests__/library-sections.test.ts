import { describe, expect, it } from 'vitest'
import {
  STOCK_KIND,
  entriesOf,
  entryForKey,
  entryForTyped,
  entryKey,
  isListKey,
  pickedEntry,
  stockKey,
  stockSections
} from '../library-sections'
import type { LibraryEntry, LibrarySection } from '../library-sections'
import { POCKET_LIBRARY, sizeText } from '../pocket-library'

/** A kind that is not the stock one, as a person's saved entries will be. */
const OWN = 'made-up-kind'
const own = (id: string, name = id): LibraryEntry => ({ kind: OWN, id, name, size: '' })

describe('the pocket library as sections', () => {
  const sections = stockSections()

  it('has a section for each category, in the order the data first names them', () => {
    const categories = [...new Set(POCKET_LIBRARY.map((item) => item.category))]
    expect(sections.map((section) => section.title)).toEqual(categories)
    expect(new Set(sections.map((section) => section.id)).size).toBe(sections.length)
  })

  it('has every item once, in the data’s order within its category, as a stock entry', () => {
    for (const section of sections) {
      const items = POCKET_LIBRARY.filter((item) => item.category === section.title)
      expect(section.entries, section.title).toEqual(
        items.map((item) => ({
          kind: STOCK_KIND,
          id: item.id,
          name: item.name,
          size: sizeText(item.outline)
        }))
      )
    }
    const ids = entriesOf(sections).map((entry) => entry.id)
    expect([...ids].sort()).toEqual(POCKET_LIBRARY.map((item) => item.id).sort())
  })

  it('makes sections of any list of items, and none of an empty one', () => {
    const [first, ...rest] = POCKET_LIBRARY
    const other = rest.find((item) => item.category !== first.category)!
    // Out of order in the data: the category's section is where it first came.
    const made = stockSections([first, other, { ...first, id: 'again' }])
    expect(made.map((section) => section.title)).toEqual([first.category, other.category])
    expect(made[0].entries.map((entry) => entry.id)).toEqual([first.id, 'again'])
    expect(stockSections([])).toEqual([])
  })
})

describe('a section of another kind', () => {
  const saved: LibrarySection = {
    id: 'own',
    title: 'Your own',
    // One has the id of a stock item.
    entries: [own('tray'), own(POCKET_LIBRARY[0].id)]
  }
  const sections = [saved, ...stockSections()]

  it('is listed with the stock sections, its entries told from theirs by their keys', () => {
    const entries = entriesOf(sections)
    expect(entries).toHaveLength(2 + POCKET_LIBRARY.length)
    expect(new Set(entries.map(entryKey)).size).toBe(entries.length)
    expect(entryKey(saved.entries[1])).not.toBe(stockKey(POCKET_LIBRARY[0].id))
  })

  it('is picked from and moved through like any other', () => {
    const stock = stockKey(POCKET_LIBRARY[0].id)
    expect(pickedEntry(sections, stock)).toMatchObject({ kind: STOCK_KIND })
    expect(pickedEntry(sections, entryKey(saved.entries[1]))).toBe(saved.entries[1])
    const entries = entriesOf(sections)
    expect(entryForKey(entries, stock, 'ArrowUp')).toBe(saved.entries[1])
    expect(entryForKey(entries, entryKey(saved.entries[1]), 'ArrowDown')).toMatchObject({
      kind: STOCK_KIND,
      id: POCKET_LIBRARY[0].id
    })
    expect(entryForKey(entries, stock, 'Home')).toBe(saved.entries[0])
  })
})

describe('the picked entry', () => {
  const sections: LibrarySection[] = [
    { id: 'a', title: 'A', entries: [own('one'), own('two')] },
    { id: 'b', title: 'B', entries: [own('three')] }
  ]

  it('is the one with the key, and the first of the list when none has it', () => {
    expect(pickedEntry(sections, entryKey(own('three')))?.id).toBe('three')
    expect(pickedEntry(sections, 'gone')?.id).toBe('one')
    expect(pickedEntry(sections, stockKey('one'))?.id, 'another kind’s key').toBe('one')
  })

  it('is none only in a list with no entries', () => {
    expect(pickedEntry([], 'gone')).toBeNull()
    expect(pickedEntry([{ id: 'a', title: 'A', entries: [] }], 'gone')).toBeNull()
  })
})

describe('moving the pick with the keys', () => {
  const entries = ['one', 'two', 'three'].map((id) => own(id))
  const from = (id: string, key: string): string | undefined =>
    entryForKey(entries, entryKey(own(id)), key)?.id

  it('tells the keys that move it from the rest', () => {
    expect(['ArrowUp', 'ArrowDown', 'Home', 'End'].every(isListKey)).toBe(true)
    expect(['ArrowLeft', 'ArrowRight', 'Enter', ' ', 'a', 'PageDown'].some(isListKey)).toBe(false)
  })

  it('goes to the entry before and after, and stops at the ends', () => {
    expect(from('one', 'ArrowDown')).toBe('two')
    expect(from('two', 'ArrowDown')).toBe('three')
    expect(from('three', 'ArrowDown')).toBeUndefined()
    expect(from('two', 'ArrowUp')).toBe('one')
    expect(from('one', 'ArrowUp')).toBeUndefined()
  })

  it('goes to the first and the last, and nowhere from an end to itself', () => {
    expect(from('two', 'Home')).toBe('one')
    expect(from('two', 'End')).toBe('three')
    expect(from('one', 'Home')).toBeUndefined()
    expect(from('three', 'End')).toBeUndefined()
  })

  it('moves nowhere for another key, or from an entry that is not listed', () => {
    expect(from('two', 'Enter')).toBeUndefined()
    expect(from('gone', 'ArrowDown')).toBeUndefined()
  })
})

describe('moving the pick by typing', () => {
  const entries = ['Cell', 'Card', 'Plug', 'card reader', 'CR mount'].map((name) => own(name))
  const typed = (from: string, text: string): string | undefined =>
    entryForTyped(entries, entryKey(own(from)), text)?.name

  it('goes to the next entry that starts with the letter, around the end of the list', () => {
    expect(typed('Cell', 'c')).toBe('Card')
    expect(typed('Card', 'c')).toBe('card reader')
    expect(typed('CR mount', 'c')).toBe('Cell')
    expect(typed('Cell', 'p')).toBe('Plug')
    // The only one that starts with it is the one it is on.
    expect(typed('Plug', 'p')).toBe('Plug')
  })

  it('takes the same letter again as another press of it', () => {
    expect(typed('Cell', 'cc')).toBe('Card')
    expect(typed('Card', 'ccc')).toBe('card reader')
  })

  it('stays on its entry while what is typed still starts it, and else goes to the next', () => {
    expect(typed('Card', 'ca')).toBe('Card')
    expect(typed('Card', 'card ')).toBe('card reader')
    expect(typed('Cell', 'cr')).toBe('CR mount')
    expect(typed('CR mount', 'ce')).toBe('Cell')
  })

  it('does not tell case apart', () => {
    expect(typed('Plug', 'CARD R')).toBe('card reader')
    expect(typed('Plug', 'cr M')).toBe('CR mount')
  })

  it('goes nowhere when no name starts with it, or nothing was typed', () => {
    expect(typed('Cell', 'x')).toBeUndefined()
    expect(typed('Cell', 'cx')).toBeUndefined()
    expect(typed('Cell', '')).toBeUndefined()
  })

  it('looks from the top for an entry that is not listed', () => {
    expect(typed('gone', 'ca')).toBe('Card')
  })
})
