import { describe, expect, it } from 'vitest'
import {
  isTreeKey,
  keyToggles,
  rowForKey,
  rowInPlaceOf,
  rowsWithRowsUnder,
  treePlaces
} from '../tree-rows'
import type { TreeRow } from '../tree-rows'

// a
// b
//   c
//     d
//   e
// f
const rows = [
  { id: 'a', depth: 0 },
  { id: 'b', depth: 0 },
  { id: 'c', depth: 1 },
  { id: 'd', depth: 2 },
  { id: 'e', depth: 1 },
  { id: 'f', depth: 0 }
]

describe('treePlaces', () => {
  it('counts each row among the rows under the same parent', () => {
    const place = (id: string): string => {
      const { posInSet, setSize } = treePlaces(rows).get(id)!
      return `${posInSet} of ${setSize}`
    }
    expect(['a', 'b', 'f'].map(place)).toEqual(['1 of 3', '2 of 3', '3 of 3'])
    expect(['c', 'e'].map(place)).toEqual(['1 of 2', '2 of 2'])
    expect(place('d')).toBe('1 of 1')
  })

  it('starts a new count under each parent', () => {
    const places = treePlaces([
      { id: 'p', depth: 0 },
      { id: 'p1', depth: 1 },
      { id: 'q', depth: 0 },
      { id: 'q1', depth: 1 },
      { id: 'q2', depth: 1 }
    ])
    expect(places.get('p1')).toEqual({ posInSet: 1, setSize: 1 })
    expect(places.get('q1')).toEqual({ posInSet: 1, setSize: 2 })
    expect(places.get('q2')).toEqual({ posInSet: 2, setSize: 2 })
  })

  it('has a place for every row, and none for no rows', () => {
    expect(treePlaces(rows).size).toBe(rows.length)
    expect(treePlaces([]).size).toBe(0)
  })
})

describe('rowsWithRowsUnder', () => {
  it('is each row whose next row is deeper', () => {
    expect([...rowsWithRowsUnder(rows)]).toEqual(['b', 'c'])
    expect(rowsWithRowsUnder([{ id: 'a', depth: 0 }]).size).toBe(0)
    expect(rowsWithRowsUnder([]).size).toBe(0)
  })
})

describe('rowForKey', () => {
  const to = (from: string, key: string): string | null => rowForKey(rows, from, key)

  it('goes to the row after and before, whatever its depth', () => {
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => to(id, 'ArrowDown'))).toEqual(['b', 'c', 'd', 'e', 'f']) // prettier-ignore
    expect(['f', 'e', 'd', 'c', 'b'].map((id) => to(id, 'ArrowUp'))).toEqual(['e', 'd', 'c', 'b', 'a']) // prettier-ignore
  })

  it('goes nowhere past the ends', () => {
    expect(to('f', 'ArrowDown')).toBeNull()
    expect(to('a', 'ArrowUp')).toBeNull()
    expect(to('a', 'Home')).toBeNull()
    expect(to('f', 'End')).toBeNull()
  })

  it('goes to the first and the last row', () => {
    expect(to('d', 'Home')).toBe('a')
    expect(to('d', 'End')).toBe('f')
  })

  it('goes to the first row under a row with Right, and nowhere from a row with none', () => {
    expect(to('b', 'ArrowRight')).toBe('c')
    expect(to('c', 'ArrowRight')).toBe('d')
    expect(to('a', 'ArrowRight')).toBeNull()
    expect(to('d', 'ArrowRight')).toBeNull()
    expect(to('f', 'ArrowRight')).toBeNull()
  })

  it('goes to the row a row is under with Left, and nowhere from a row under none', () => {
    expect(to('d', 'ArrowLeft')).toBe('c')
    expect(to('c', 'ArrowLeft')).toBe('b')
    expect(to('e', 'ArrowLeft')).toBe('b')
    expect(to('f', 'ArrowLeft')).toBeNull()
    expect(to('a', 'ArrowLeft')).toBeNull()
  })

  it('moves nowhere for another key, or from a row that is not there', () => {
    expect(to('b', 'Enter')).toBeNull()
    expect(to('b', 'PageDown')).toBeNull()
    expect(to('gone', 'ArrowDown')).toBeNull()
  })
})

// The rows that show of the tree above, with what each says of the rows under it: b is open, and
// c is closed over d.
// a
// b      open
//   c    closed
//   e
// f
const shown = [
  { id: 'a', depth: 0 },
  { id: 'b', depth: 0, open: true },
  { id: 'c', depth: 1, open: false },
  { id: 'e', depth: 1 },
  { id: 'f', depth: 0 }
]

describe('keyToggles', () => {
  it('opens a closed row with Right, and closes an open one with Left', () => {
    expect(keyToggles(shown, 'c', 'ArrowRight')).toBe(true)
    expect(keyToggles(shown, 'b', 'ArrowLeft')).toBe(true)
  })

  it('leaves the other way, and a row with nothing under it, to move the keyboard', () => {
    expect(keyToggles(shown, 'c', 'ArrowLeft')).toBe(false)
    expect(keyToggles(shown, 'b', 'ArrowRight')).toBe(false)
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      expect(keyToggles(shown, 'a', key), key).toBe(false)
      expect(keyToggles(shown, 'e', key), key).toBe(false)
      expect(keyToggles(shown, 'gone', key), key).toBe(false)
    }
  })

  it('is no other key', () => {
    for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ']) {
      expect(keyToggles(shown, 'b', key), key).toBe(false)
      expect(keyToggles(shown, 'c', key), key).toBe(false)
    }
  })
})

describe('rowForKey, with rows that open and close', () => {
  const to = (from: string, key: string): string | null => rowForKey(shown, from, key)

  it('goes with Right to the first row under an open row, and nowhere from a closed one', () => {
    expect(to('b', 'ArrowRight')).toBe('c')
    expect(to('c', 'ArrowRight')).toBeNull()
  })

  it('goes with Left to the row a closed row is under, and nowhere from an open one', () => {
    expect(to('c', 'ArrowLeft')).toBe('b')
    expect(to('e', 'ArrowLeft')).toBe('b')
    expect(to('b', 'ArrowLeft')).toBeNull()
  })

  it('goes up and down over the rows that show, opening and closing none', () => {
    expect(['a', 'b', 'c', 'e'].map((id) => to(id, 'ArrowDown'))).toEqual(['b', 'c', 'e', 'f'])
    expect(['f', 'e', 'c', 'b'].map((id) => to(id, 'ArrowUp'))).toEqual(['e', 'c', 'b', 'a'])
  })
})

describe('isTreeKey', () => {
  it('is the six keys that move between rows', () => {
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
    expect(keys.every(isTreeKey)).toBe(true)
    expect(['Enter', ' ', 'Tab', 'Delete', 'a', 'PageDown'].some(isTreeKey)).toBe(false)
  })
})

describe('rowInPlaceOf', () => {
  // A list with no row under another.
  const before = ['a', 'b', 'c', 'd'].map((id): TreeRow => ({ id, depth: 0 }))

  it('is the next row still there', () => {
    expect(rowInPlaceOf(before, 'b', ['a', 'c', 'd'])).toBe('c')
    expect(rowInPlaceOf(before, 'b', ['a', 'd'])).toBe('d')
  })

  it('is the last row before it when none is left after it', () => {
    expect(rowInPlaceOf(before, 'd', ['a', 'b', 'c'])).toBe('c')
    expect(rowInPlaceOf(before, 'c', ['a'])).toBe('a')
  })

  it('is no row when none is left', () => {
    expect(rowInPlaceOf(before, 'b', [])).toBeNull()
    expect(rowInPlaceOf(before, 'b', ['x'])).toBeNull()
  })
})

describe('rowInPlaceOf, with rows under rows', () => {
  // Two bins with two pockets each, then a group of two under a third.
  const before: TreeRow[] = [
    { id: 'one', depth: 0 },
    { id: 'a', depth: 1 },
    { id: 'b', depth: 1 },
    { id: 'two', depth: 0 },
    { id: 'c', depth: 1 },
    { id: 'd', depth: 1 },
    { id: 'three', depth: 0 },
    { id: 'group', depth: 1 },
    { id: 'e', depth: 2 },
    { id: 'f', depth: 2 }
  ]
  const ids = before.map(({ id }) => id)
  const without = (...gone: string[]): string[] => ids.filter((id) => !gone.includes(id))

  it('is the next row beside it, under the same row', () => {
    expect(rowInPlaceOf(before, 'a', without('a'))).toBe('b')
    expect(rowInPlaceOf(before, 'one', without('one', 'a', 'b'))).toBe('two')
  })

  it('is the row before it under the same row, not the next row down the list', () => {
    // The last pocket of a bin: the keyboard stays in that bin.
    expect(rowInPlaceOf(before, 'b', without('b'))).toBe('a')
    expect(rowInPlaceOf(before, 'f', without('f'))).toBe('e')
  })

  it('is the row before it at its own depth, not the last row under that one', () => {
    // The last bin, deleted with its rows: the bin before it, and not that bin's last pocket.
    expect(rowInPlaceOf(before, 'three', without('three', 'group', 'e', 'f'))).toBe('two')
    expect(rowInPlaceOf(before, 'two', without('two', 'c', 'd', 'three', 'group', 'e', 'f'))).toBe(
      'one'
    )
  })

  it('is the row it was under once no row beside it is left', () => {
    expect(rowInPlaceOf(before, 'a', without('a', 'b'))).toBe('one')
    expect(rowInPlaceOf(before, 'group', without('group', 'e', 'f'))).toBe('three')
  })

  it('is the first row that was under it, when those are left', () => {
    // Ungroup: the items take the group's place.
    expect(rowInPlaceOf(before, 'group', without('group'))).toBe('e')
  })

  it('is the place of the row it was under, when that is gone too', () => {
    // A bin deleted with the keyboard on one of its pockets.
    expect(rowInPlaceOf(before, 'c', without('two', 'c', 'd'))).toBe('three')
    expect(rowInPlaceOf(before, 'e', without('three', 'group', 'e', 'f'))).toBe('two')
    expect(rowInPlaceOf(before, 'e', [])).toBeNull()
  })
})
