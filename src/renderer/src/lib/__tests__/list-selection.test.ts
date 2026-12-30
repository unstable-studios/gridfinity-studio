import { describe, expect, it } from 'vitest'
import { pressModifiers, selectionAfterClick } from '../list-selection'

const order = ['a', 'b', 'c', 'd', 'e']
const plain = { order, shift: false, toggle: false }

describe('selectionAfterClick', () => {
  it('selects only the clicked row on a plain click', () => {
    expect(
      selectionAfterClick({ ...plain, selected: ['a', 'b'], clicked: 'd', anchor: 'a' })
    ).toEqual({
      selected: ['d'],
      anchor: 'd'
    })
  })

  it('adds a row with Cmd or Ctrl', () => {
    const result = selectionAfterClick({
      ...plain,
      toggle: true,
      selected: ['a'],
      clicked: 'c',
      anchor: 'a'
    })

    expect(result).toEqual({ selected: ['a', 'c'], anchor: 'c' })
  })

  it('removes a selected row with Cmd or Ctrl', () => {
    const result = selectionAfterClick({
      ...plain,
      toggle: true,
      selected: ['a', 'c'],
      clicked: 'a',
      anchor: 'c'
    })

    expect(result).toEqual({ selected: ['c'], anchor: 'a' })
  })

  it('selects the range from the last clicked row with Shift', () => {
    const result = selectionAfterClick({
      ...plain,
      shift: true,
      selected: ['b'],
      clicked: 'd',
      anchor: 'b'
    })

    expect(result).toEqual({ selected: ['b', 'c', 'd'], anchor: 'b' })
  })

  it('selects a range upward, and keeps reaching back to the same row', () => {
    const down = selectionAfterClick({
      ...plain,
      shift: true,
      selected: ['c'],
      clicked: 'e',
      anchor: 'c'
    })
    const up = selectionAfterClick({ ...plain, shift: true, ...down, clicked: 'a' })

    expect(up).toEqual({ selected: ['a', 'b', 'c'], anchor: 'c' })
  })

  it('adds a range to the selection with Shift and Cmd or Ctrl together', () => {
    const result = selectionAfterClick({
      order,
      shift: true,
      toggle: true,
      selected: ['a', 'd'],
      clicked: 'e',
      anchor: 'd'
    })

    expect(result).toEqual({ selected: ['a', 'd', 'e'], anchor: 'd' })
  })

  it('treats Shift as a plain click when there is no earlier row to reach back to', () => {
    for (const anchor of [null, 'gone']) {
      expect(
        selectionAfterClick({ ...plain, shift: true, selected: [], clicked: 'c', anchor })
      ).toEqual({ selected: ['c'], anchor: 'c' })
    }
  })

  it('treats Shift as a plain click when the row to reach back to is not in the list', () => {
    // As when it is of another list: selected still, and nothing of this list is.
    for (const toggle of [false, true]) {
      expect(
        selectionAfterClick({ order, toggle, shift: true, selected: ['x'], clicked: 'c', anchor: 'x' }) // prettier-ignore
      ).toEqual({ selected: ['c'], anchor: 'c' })
    }
    // And when nothing of this list is selected, whatever was clicked before.
    expect(
      selectionAfterClick({ ...plain, shift: true, selected: [], clicked: 'c', anchor: 'a' })
    ).toEqual({ selected: ['c'], anchor: 'c' })
  })

  it('reaches back to what was selected on the canvas since the last row click', () => {
    // Row a was clicked, then c was selected on the canvas.
    const result = selectionAfterClick({
      ...plain,
      shift: true,
      selected: ['c'],
      clicked: 'e',
      anchor: 'a'
    })

    expect(result).toEqual({ selected: ['c', 'd', 'e'], anchor: 'c' })
  })

  it('reaches back to a canvas selection when no row was clicked before', () => {
    const result = selectionAfterClick({
      ...plain,
      shift: true,
      selected: ['b'],
      clicked: 'd',
      anchor: null
    })

    expect(result).toEqual({ selected: ['b', 'c', 'd'], anchor: 'b' })
  })

  it('takes the Shift range a list gives, where its rows are under one another', () => {
    const asked: string[][] = []
    const rangeOf = (anchor: string, clicked: string): string[] | null => {
      asked.push([anchor, clicked])
      return clicked === 'e' ? null : ['a', 'c', clicked]
    }
    const shift = { ...plain, shift: true, selected: ['a'], anchor: 'a', rangeOf }
    // The list's rows, not every row of `order` between the two: b is left out.
    expect(selectionAfterClick({ ...shift, clicked: 'd' })).toEqual({
      selected: ['a', 'c', 'd'],
      anchor: 'a'
    })
    // With Cmd or Ctrl as well, it is added to what was selected.
    expect(
      selectionAfterClick({ ...shift, toggle: true, selected: ['a', 'b'], clicked: 'd' })
    ).toEqual({ selected: ['b', 'a', 'c', 'd'], anchor: 'a' })
    // With nothing for the list to reach between, a plain click.
    expect(selectionAfterClick({ ...shift, clicked: 'e' })).toEqual({
      selected: ['e'],
      anchor: 'e'
    })
    expect(asked).toEqual([
      ['a', 'd'],
      ['a', 'd'],
      ['a', 'e']
    ])
    // It is not asked with no row to reach back to.
    expect(selectionAfterClick({ ...shift, anchor: null, selected: [], clicked: 'd' })).toEqual({
      selected: ['d'],
      anchor: 'd'
    })
    expect(asked).toHaveLength(3)
  })

  it('never repeats a row', () => {
    for (const shift of [false, true]) {
      for (const toggle of [false, true]) {
        for (const clicked of order) {
          const { selected } = selectionAfterClick({
            order,
            shift,
            toggle,
            selected: ['b', 'd'],
            clicked,
            anchor: 'd'
          })
          expect(new Set(selected).size).toBe(selected.length)
        }
      }
    }
  })
})

describe('pressModifiers', () => {
  const none = { shiftKey: false, metaKey: false, ctrlKey: false }

  it('reads a click and Enter alike: alone, with Cmd or Ctrl, with Shift', () => {
    for (const key of [undefined, 'Enter']) {
      expect(pressModifiers({ ...none, key })).toEqual({ shift: false, toggle: false })
      expect(pressModifiers({ ...none, key, metaKey: true })).toEqual({ shift: false, toggle: true }) // prettier-ignore
      expect(pressModifiers({ ...none, key, ctrlKey: true })).toEqual({ shift: false, toggle: true }) // prettier-ignore
      expect(pressModifiers({ ...none, key, shiftKey: true })).toEqual({ shift: true, toggle: false }) // prettier-ignore
    }
  })

  it('reads Space as adding or removing the row, and Shift+Space as reaching to it', () => {
    expect(pressModifiers({ ...none, key: ' ' })).toEqual({ shift: false, toggle: true })
    expect(pressModifiers({ ...none, key: ' ', ctrlKey: true })).toEqual({ shift: false, toggle: true }) // prettier-ignore
    // The range alone, not added to what is selected.
    expect(pressModifiers({ ...none, key: ' ', shiftKey: true })).toEqual({ shift: true, toggle: false }) // prettier-ignore
    expect(pressModifiers({ ...none, key: ' ', shiftKey: true, metaKey: true })).toEqual({ shift: true, toggle: true }) // prettier-ignore
  })
})
