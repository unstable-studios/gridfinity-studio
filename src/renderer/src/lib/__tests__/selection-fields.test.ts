import { describe, expect, it } from 'vitest'
import { editedValue, fieldReach, selectionTitle, shared } from '../selection-fields'

describe('fieldReach', () => {
  it('tells a field every item has from one only some have, or none', () => {
    expect(fieldReach(3, 3)).toBe('all')
    expect(fieldReach(1, 3)).toBe('some')
    expect(fieldReach(0, 3)).toBe('none')
  })
})

describe('shared', () => {
  it('shows a value the items agree on', () => {
    expect(shared([4, 4, 4])).toEqual({ value: 4, mixed: false })
    expect(shared(['Slot', 'Slot'])).toEqual({ value: 'Slot', mixed: false })
  })

  it('is mixed when they differ, starting from the first item’s value', () => {
    expect(shared([4, 6])).toEqual({ value: 4, mixed: true })
    expect(shared([true, false])).toEqual({ value: true, mixed: true })
  })

  it('does not call two values mixed over rounding', () => {
    expect(shared([0.1 + 0.2, 0.3]).mixed).toBe(false)
  })
})

describe('editedValue', () => {
  it('gives every item a typed value', () => {
    expect(editedValue('typed', 10, 3, 7)).toBe(10)
  })

  it('moves every item by the step the first one took', () => {
    // The first went from 7 to 10: an item at 3 goes to 6.
    expect(editedValue('stepped', 10, 3, 7)).toBe(6)
  })
})

describe('selectionTitle', () => {
  it('says what several selected items are', () => {
    expect(selectionTitle(2, 0)).toBe('2 bins')
    expect(selectionTitle(0, 3)).toBe('3 shapes')
    expect(selectionTitle(1, 1)).toBe('2 items')
  })
})
