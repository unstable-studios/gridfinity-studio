import { describe, it, expect } from 'vitest'
import type { ItemKind } from '../export-items'
import { allCheckedState, checkedItems, exportTitle, itemTitle } from '../export-plan'

const bins = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

const item = (id: string, kind: ItemKind = 'bin', name?: string): { id: string; kind: ItemKind; name?: string } => ({ id, kind, name }) // prettier-ignore

describe('checkedItems', () => {
  it('takes every bin when none is unchecked', () => {
    expect(checkedItems(bins, [])).toEqual(bins)
  })

  it('leaves out unchecked bins and keeps the order', () => {
    expect(checkedItems(bins, ['b'])).toEqual([{ id: 'a' }, { id: 'c' }])
  })

  it('ignores an unchecked bin that no longer exists', () => {
    expect(checkedItems(bins, ['gone'])).toEqual(bins)
  })

  it('takes nothing when every bin is unchecked', () => {
    expect(checkedItems(bins, ['c', 'a', 'b'])).toEqual([])
  })
})

describe('allCheckedState', () => {
  it('is checked when every bin is', () => {
    expect(allCheckedState(3, 3)).toBe(true)
  })

  it('is unchecked when no bin is', () => {
    expect(allCheckedState(0, 3)).toBe(false)
  })

  it('is in between when some are', () => {
    expect(allCheckedState(1, 3)).toBe('indeterminate')
  })
})

describe('exportTitle', () => {
  it('uses the project name when every bin is exported', () => {
    expect(
      exportTitle(
        'Workshop',
        bins,
        bins.map(({ id }) => item(id))
      )
    ).toBe('Workshop')
  })

  it('uses the project name when the only bin is exported', () => {
    expect(exportTitle('Workshop', [{ id: 'a' }], [item('a', 'bin', 'Pliers')])).toBe('Workshop')
  })

  it('uses the bin name when one of several bins is exported', () => {
    expect(exportTitle('Workshop', bins, [item('b', 'bin', 'Pliers')])).toBe('Pliers')
  })

  it('falls back to "Bin" for a bin with no name', () => {
    expect(exportTitle('Workshop', bins, [item('b')])).toBe('Bin')
  })

  it('says how many bins when some of them are exported', () => {
    expect(exportTitle('Workshop', bins, [item('a'), item('c')])).toBe('Workshop - 2 bins')
  })

  it('names what else it can hold: baseplates, or bins and baseplates together', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
    const plates = [item('c', 'baseplate'), item('d', 'baseplate', 'Top drawer')]
    expect(exportTitle('Workshop', items, plates)).toBe('Workshop - 2 baseplates')
    expect(exportTitle('Workshop', items, [item('a'), item('b')])).toBe('Workshop - 2 bins')
    expect(exportTitle('Workshop', items, [item('a'), ...plates])).toBe('Workshop - 3 items')
    expect(exportTitle('Workshop', items, [plates[0]])).toBe('Workshop - baseplate')
    expect(exportTitle('Workshop', items, [plates[1]])).toBe('Top drawer')
    expect(itemTitle('Workshop', plates[0])).toBe('Workshop - baseplate')
  })
})
