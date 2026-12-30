import { describe, expect, it } from 'vitest'
import { isTreeKey, rowForKey, rowInPlaceOf, rowsWithRowsUnder, treePlaces } from '../tree-rows'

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

describe('isTreeKey', () => {
  it('is the six keys that move between rows', () => {
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
    expect(keys.every(isTreeKey)).toBe(true)
    expect(['Enter', ' ', 'Tab', 'Delete', 'a', 'PageDown'].some(isTreeKey)).toBe(false)
  })
})

describe('rowInPlaceOf', () => {
  const before = ['a', 'b', 'c', 'd']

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
