import { describe, expect, it } from 'vitest'
import type {
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import {
  buildOutline,
  closedOverSelection,
  keptForClick,
  rowsOver,
  shiftRange,
  shownOrder,
  shownRowOver,
  shownRows,
  sideOfKind
} from '../outline'
import type { Outline, OutlineLayout, OutlineRow } from '../outline'
import { DRAWER_ID } from '../../../../shared/baseplates'

/** A bin, in the group of bins `itemGroupId` if one is given. */
const bin = (id: string, itemGroupId: string | null = null): LayoutGroup => ({
  id,
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  itemGroupId,
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
})
/** A pocket in the bin `groupId`, or in none, and in the group of pockets `itemGroupId`. */
const pocket = (
  id: string,
  groupId: string | null,
  itemGroupId: string | null = null,
  type = 'rect'
): LayoutShape => ({ id, type, groupId, itemGroupId }) as LayoutShape
const pattern = (
  id: string,
  sourceId: string,
  groupId: string | null,
  itemGroupId: string | null = null
): LayoutPattern => ({ id, sourceId, groupId, itemGroupId, axes: [] })
const itemGroup = (id: string, kind: LayoutItemGroup['kind'] = 'pockets'): LayoutItemGroup => ({
  id,
  kind,
  parentId: null
})

const NOTHING: OutlineLayout = {
  groups: [],
  shapes: [],
  patterns: [],
  itemGroups: [],
  baseplates: [],
  hasDrawer: false
}
/** Baseplates with these ids, in this order. */
const plates = (...ids: string[]): Array<{ id: string }> => ids.map((id) => ({ id }))
const outlineOf = (layout: Partial<OutlineLayout>, closed: string[] = []): Outline =>
  buildOutline({ ...NOTHING, ...layout }, new Set(closed))
/** Rows as text: each row's id, after one "> " for every row it is under. */
const text = (rows: readonly OutlineRow[]): string[] =>
  rows.map(({ id, depth }) => `${'> '.repeat(depth)}${id}`)
const rowOf = (outline: Outline, id: string): OutlineRow =>
  [...outline.bins.rows, ...outline.notInBin.rows].find((row) => row.id === id)!

describe('buildOutline', () => {
  it('lists each bin in the layout’s order, with its pockets under it', () => {
    const outline = outlineOf({
      groups: [bin('A'), bin('B'), bin('C')],
      shapes: [pocket('c1', 'C'), pocket('a1', 'A'), pocket('a2', 'A')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a1', '> a2', 'B', 'C', '> c1'])
    expect(outline.bins.rows).toEqual(outline.bins.shown)
    expect(outline.bins.count).toBe(3)
    expect(outline.bins.rows.map(({ kind }) => kind)).toEqual(['bin', 'shape', 'shape', 'bin', 'bin', 'shape']) // prettier-ignore
    expect(outline.bins.rows.map(({ parentId }) => parentId)).toEqual([null, 'A', 'A', null, null, 'C']) // prettier-ignore
    // Nothing is in no bin.
    expect(outline.notInBin).toEqual({ rows: [], shown: [], count: 0 })
  })

  it('says of a row with rows under it that it is open, and nothing of any other', () => {
    const outline = outlineOf({ groups: [bin('A'), bin('B')], shapes: [pocket('a1', 'A')] })
    expect(outline.bins.rows.map(({ id, open }) => [id, open])).toEqual([
      ['A', true],
      ['a1', undefined],
      ['B', undefined]
    ])
    expect('open' in rowOf(outline, 'B')).toBe(false)
  })

  it('lists a divider under its bin, as a pocket is', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [pocket('a1', 'A'), pocket('wall', 'A', null, 'divider')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a1', '> wall'])
    expect(rowOf(outline, 'wall').kind).toBe('shape')
  })

  it('lists a pattern above its source, the outermost first, each one step further in', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [pocket('a1', 'A'), pocket('socket', 'A')],
      patterns: [pattern('inner', 'socket', 'A'), pattern('outer', 'inner', 'A')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a1', '> outer', '> > inner', '> > > socket'])
    expect(['outer', 'inner', 'socket'].map((id) => rowOf(outline, id).kind)).toEqual(['pattern', 'pattern', 'shape']) // prettier-ignore
    expect(['outer', 'inner', 'socket'].map((id) => rowOf(outline, id).parentId)).toEqual(['A', 'outer', 'inner']) // prettier-ignore
    expect(['A', 'outer', 'inner', 'socket'].map((id) => rowOf(outline, id).open)).toEqual([true, true, true, undefined]) // prettier-ignore
  })

  it('lists a group of pockets under their bin, where its first pocket was', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [
        pocket('a1', 'A'),
        pocket('a2', 'A', 'G'),
        pocket('a3', 'A'),
        pocket('a4', 'A', 'G')
      ],
      itemGroups: [itemGroup('G')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a1', '> G', '> > a2', '> > a4', '> a3'])
    expect(rowOf(outline, 'G')).toEqual({ id: 'G', kind: 'itemGroup', depth: 1, parentId: 'A', open: true }) // prettier-ignore
    expect(rowOf(outline, 'a4').parentId).toBe('G')
  })

  it('lists a pattern in a group under the group, with its source under it', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [pocket('socket', 'A'), pocket('a2', 'A', 'G')],
      patterns: [pattern('row', 'socket', 'A', 'G')],
      itemGroups: [itemGroup('G')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> G', '> > row', '> > > socket', '> > a2'])
  })

  it('lists a group of bins above its bins, each with its pockets', () => {
    const outline = outlineOf({
      groups: [bin('A', 'Bins'), bin('B'), bin('C', 'Bins')],
      shapes: [pocket('a1', 'A'), pocket('b1', 'B'), pocket('c1', 'C')],
      itemGroups: [itemGroup('Bins', 'bins')]
    })
    expect(text(outline.bins.shown)).toEqual([
      'Bins',
      '> A',
      '> > a1',
      '> C',
      '> > c1',
      'B',
      '> b1'
    ])
    expect(rowOf(outline, 'A').parentId).toBe('Bins')
    // The count is of bins, not of rows.
    expect(outline.bins.count).toBe(3)
  })

  it('lists a pocket in no bin, and a group of them, under Not in a bin', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [
        pocket('l1', null),
        pocket('a1', 'A'),
        pocket('l2', null, 'G'),
        pocket('l3', null, 'G')
      ],
      itemGroups: [itemGroup('G')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a1'])
    expect(text(outline.notInBin.shown)).toEqual(['l1', 'G', '> l2', '> l3'])
    expect(outline.notInBin.count).toBe(3)
    expect(rowOf(outline, 'l1').parentId).toBeNull()
    expect(rowOf(outline, 'l2').parentId).toBe('G')
  })

  it('takes a pocket whose bin is not there as in no bin', () => {
    const outline = outlineOf({ groups: [bin('A')], shapes: [pocket('lost', 'gone')] })
    expect(text(outline.bins.shown)).toEqual(['A'])
    expect(text(outline.notInBin.shown)).toEqual(['lost'])
    expect(outline.notInBin.count).toBe(1)
  })

  it('lists a group with a pocket outside its bin once, whole, under Not in a bin', () => {
    const outline = outlineOf({
      groups: [bin('A')],
      shapes: [pocket('a1', 'A', 'G'), pocket('a2', 'A'), pocket('out', null, 'G')],
      itemGroups: [itemGroup('G')]
    })
    expect(text(outline.bins.shown)).toEqual(['A', '> a2'])
    expect(text(outline.notInBin.shown)).toEqual(['G', '> a1', '> out'])
    // The count is of pockets in no bin: a1 is in one.
    expect(outline.notInBin.count).toBe(1)
  })

  it('lists every item once', () => {
    const outline = outlineOf({
      groups: [bin('A', 'Bins'), bin('B', 'Bins')],
      shapes: [
        pocket('a1', 'A', 'G'),
        pocket('out', null, 'G'),
        pocket('a2', 'A', 'H'),
        pocket('a3', 'A', 'H'),
        pocket('socket', 'B'),
        pocket('loose', null)
      ],
      patterns: [pattern('row', 'socket', 'B')],
      itemGroups: [itemGroup('Bins', 'bins'), itemGroup('G'), itemGroup('H')]
    })
    const ids = [...outline.bins.rows, ...outline.notInBin.rows].map(({ id }) => id)
    expect([...ids].sort()).toEqual(
      ['A', 'B', 'Bins', 'G', 'H', 'a1', 'a2', 'a3', 'loose', 'out', 'row', 'socket'].sort()
    )
    expect(new Set(ids).size).toBe(ids.length)
    // And each is found by its id, in whichever list it is.
    expect([...outline.byId.keys()].sort()).toEqual([...ids].sort())
    expect(outline.byId.get('socket')).toBe(rowOf(outline, 'socket'))
  })

  it('has no rows for an empty layout, and counts no bins', () => {
    const outline = outlineOf({})
    expect(outline.bins).toEqual({ rows: [], shown: [], count: 0 })
    expect(outline.notInBin).toEqual({ rows: [], shown: [], count: 0 })
    // Nor a drawer or a baseplate.
    expect(outline.space).toEqual({ rows: [], shown: [], count: 0 })
    expect(outline.baseplates).toEqual({ rows: [], shown: [], count: 0 })
    expect(outline.byId.size).toBe(0)
  })
})

describe('the drawer and the baseplates', () => {
  const outline = outlineOf({
    groups: [bin('A')],
    shapes: [pocket('a1', 'A'), pocket('l1', null)],
    baseplates: plates('p2', 'p1', 'p3'),
    hasDrawer: true
  })

  it('lists the drawer under Space, as one row under no other', () => {
    expect(outline.space.rows).toEqual([
      { id: DRAWER_ID, kind: 'drawer', depth: 0, parentId: null }
    ])
    expect(outline.space.shown).toEqual(outline.space.rows)
    expect(outline.space.count).toBe(1)
  })

  it('lists each baseplate in the layout’s order, under no other row, and counts them', () => {
    expect(text(outline.baseplates.shown)).toEqual(['p2', 'p1', 'p3'])
    expect(outline.baseplates.rows.map(({ kind, parentId }) => [kind, parentId])).toEqual([
      ['baseplate', null],
      ['baseplate', null],
      ['baseplate', null]
    ])
    expect(outline.baseplates.count).toBe(3)
    expect(outline.baseplates.rows.some((row) => 'open' in row)).toBe(false)
  })

  it('leaves the bins and what is in none as they are without them', () => {
    const without = outlineOf({
      groups: [bin('A')],
      shapes: [pocket('a1', 'A'), pocket('l1', null)]
    })
    expect(outline.bins).toEqual(without.bins)
    expect(outline.notInBin).toEqual(without.notInBin)
  })

  it('finds each by its id, with the rows of the bins', () => {
    expect([...outline.byId.keys()]).toEqual([DRAWER_ID, 'p2', 'p1', 'p3', 'A', 'a1', 'l1'])
    expect(outline.byId.get('p1')).toBe(outline.baseplates.rows[1])
    expect(rowsOver(outline, 'p1')).toEqual([])
    expect(rowsOver(outline, DRAWER_ID)).toEqual([])
    expect(shownRowOver(outline, 'p1')).toBeNull()
  })

  it('lists every row that shows from Space down to Not in a bin', () => {
    expect(shownRows(outline).map(({ id }) => id)).toEqual([DRAWER_ID, 'p2', 'p1', 'p3', 'A', 'a1', 'l1']) // prettier-ignore
    const closed = buildOutline(
      { ...NOTHING, groups: [bin('A')], shapes: [pocket('a1', 'A')], baseplates: plates('p1') },
      new Set(['A', 'p1', DRAWER_ID])
    )
    // A row with nothing under it does not close, and there is no row for a drawer that is not.
    expect(shownRows(closed).map(({ id }) => id)).toEqual(['p1', 'A'])
  })

  it('says which side each kind of row is of', () => {
    expect((['drawer', 'baseplate'] as const).map(sideOfKind)).toEqual(['baseplates', 'baseplates'])
    expect((['bin', 'shape', 'pattern', 'itemGroup'] as const).map(sideOfKind)).toEqual(['bins', 'bins', 'bins', 'bins']) // prettier-ignore
  })

  it('keeps, for a click on a baseplate’s row, only what has a baseplate’s row', () => {
    const kept = (id: string): boolean => keptForClick(outline, 'baseplates', id)
    expect(['p1', 'p2', 'p3'].map(kept)).toEqual([true, true, true])
    // Not the drawer, which is selected alone, nor anything of the bins’ side.
    expect([DRAWER_ID, 'A', 'a1', 'l1'].map(kept)).toEqual([false, false, false, false])
    // Nor an id with no row, as that of a baseplate that is gone: with a baseplate it would be
    // a mix, which selects nothing.
    expect(kept('gone')).toBe(false)
  })

  it('keeps, for a click on a row of the bins’ side, what is of that side or has no row', () => {
    const kept = (id: string): boolean => keptForClick(outline, 'bins', id)
    expect(['A', 'a1', 'l1', 'gone'].map(kept)).toEqual([true, true, true, true])
    expect([DRAWER_ID, 'p1', 'p2', 'p3'].map(kept)).toEqual([false, false, false, false])
  })

  it('marks no closed row for a selected baseplate or the drawer', () => {
    const closed = outlineOf(
      {
        groups: [bin('A')],
        shapes: [pocket('a1', 'A')],
        baseplates: plates('p1'),
        hasDrawer: true
      },
      ['A']
    )
    for (const id of ['p1', DRAWER_ID]) {
      expect([...closedOverSelection(closed, [id], (row) => row === id)], id).toEqual([])
    }
  })
})

describe('closed rows', () => {
  const layout: Partial<OutlineLayout> = {
    groups: [bin('A'), bin('B')],
    shapes: [
      pocket('a1', 'A'),
      pocket('a2', 'A', 'G'),
      pocket('a3', 'A', 'G'),
      pocket('b1', 'B'),
      pocket('l1', null, 'L'),
      pocket('l2', null, 'L')
    ],
    itemGroups: [itemGroup('G'), itemGroup('L')]
  }
  const all = ['A', '> a1', '> G', '> > a2', '> > a3', 'B', '> b1']

  it('are open unless they are closed', () => {
    const outline = outlineOf(layout)
    expect(text(outline.bins.shown)).toEqual(all)
    expect(text(outline.notInBin.shown)).toEqual(['L', '> l1', '> l2'])
  })

  it('hide every row under them, however deep, and no other', () => {
    const outline = outlineOf(layout, ['A'])
    expect(text(outline.bins.shown)).toEqual(['A', 'B', '> b1'])
    expect(rowOf(outline, 'A').open).toBe(false)
    expect(rowOf(outline, 'B').open).toBe(true)
    // Every row is still known, for a command that goes to one.
    expect(text(outline.bins.rows)).toEqual(all)
    expect(outline.bins.count).toBe(2)
    expect(text(outline.notInBin.shown)).toEqual(['L', '> l1', '> l2'])
  })

  it('close alike at any depth, and in either list', () => {
    const outline = outlineOf(layout, ['G', 'L'])
    expect(text(outline.bins.shown)).toEqual(['A', '> a1', '> G', 'B', '> b1'])
    expect(rowOf(outline, 'G').open).toBe(false)
    expect(text(outline.notInBin.shown)).toEqual(['L'])
    // The count is of what there is, not of what shows.
    expect(outline.notInBin.count).toBe(2)
  })

  it('stay closed under a closed row, for when that one is opened', () => {
    expect(text(outlineOf(layout, ['A', 'G']).bins.shown)).toEqual(['A', 'B', '> b1'])
    expect(rowOf(outlineOf(layout, ['A', 'G']), 'G').open).toBe(false)
    expect(text(outlineOf(layout, ['G']).bins.shown)).toEqual(['A', '> a1', '> G', 'B', '> b1'])
  })

  it('change nothing for a row with nothing under it, or an id with no row', () => {
    const outline = outlineOf(layout, ['a1', 'b1', 'gone'])
    expect(text(outline.bins.shown)).toEqual(all)
    expect(rowOf(outline, 'a1').open).toBeUndefined()
  })
})

describe('rowsOver', () => {
  const outline = outlineOf(
    {
      groups: [bin('A')],
      shapes: [pocket('a1', 'A', 'G'), pocket('a2', 'A', 'G'), pocket('l1', null)],
      itemGroups: [itemGroup('G')]
    },
    ['A', 'G']
  )

  it('is the rows a row is under, outermost first, closed or not', () => {
    expect(rowsOver(outline, 'a2')).toEqual(['A', 'G'])
    expect(rowsOver(outline, 'G')).toEqual(['A'])
  })

  it('is no rows for a row under none, in either list', () => {
    expect(rowsOver(outline, 'A')).toEqual([])
    expect(rowsOver(outline, 'l1')).toEqual([])
  })

  it('is null for an id with no row, as that of a baseplate that is gone', () => {
    expect(rowsOver(outline, 'plate')).toBeNull()
  })
})

describe('shownOrder', () => {
  const layout: Partial<OutlineLayout> = {
    groups: [bin('A'), bin('B')],
    shapes: [pocket('l1', null), pocket('a1', 'A'), pocket('b1', 'B'), pocket('l2', null)],
    baseplates: plates('p1', 'p2'),
    hasDrawer: true
  }

  it('is, of the bins’ side, the rows of Bins as shown, then those of Not in a bin', () => {
    expect(shownOrder(outlineOf(layout), 'bins')).toEqual(['A', 'a1', 'B', 'b1', 'l1', 'l2'])
  })

  it('leaves out the rows under a closed row', () => {
    expect(shownOrder(outlineOf(layout, ['A']), 'bins')).toEqual(['A', 'B', 'b1', 'l1', 'l2'])
  })

  it('is, of the baseplates’ side, the baseplates and never the drawer', () => {
    expect(shownOrder(outlineOf(layout), 'baseplates')).toEqual(['p1', 'p2'])
    expect(shownOrder(outlineOf({ hasDrawer: true }), 'baseplates')).toEqual([])
  })

  it('has every row that shows but the drawer’s in one side or the other, once', () => {
    const outline = outlineOf(layout, ['B'])
    const both = [...shownOrder(outline, 'baseplates'), ...shownOrder(outline, 'bins')]
    expect(both).toEqual(shownRows(outline).map(({ id }) => id).filter((id) => id !== DRAWER_ID)) // prettier-ignore
  })
})

describe('closedOverSelection', () => {
  const layout: Partial<OutlineLayout> = {
    groups: [bin('A'), bin('B')],
    shapes: [pocket('a1', 'A'), pocket('a2', 'A', 'G'), pocket('a3', 'A', 'G'), pocket('b1', 'B')],
    itemGroups: [itemGroup('G')]
  }
  const holding = (closed: string[], ...selected: string[]): string[] =>
    [
      ...closedOverSelection(outlineOf(layout, closed), selected, (id) => selected.includes(id))
    ].sort()

  it('is the closed row over a selected row that does not show', () => {
    expect(holding(['A'], 'a1')).toEqual(['A'])
    expect(holding(['A'], 'a3')).toEqual(['A'])
    expect(holding(['G'], 'a2')).toEqual(['G'])
  })

  it('is only the row that shows, when a closed row is under another', () => {
    expect(holding(['A', 'G'], 'a2')).toEqual(['A'])
  })

  it('is no row when what is selected shows, or nothing is selected', () => {
    expect(holding(['A'], 'b1')).toEqual([])
    expect(holding(['G'], 'a1')).toEqual([])
    expect(holding([], 'a1', 'a2')).toEqual([])
    expect(holding(['A', 'G'])).toEqual([])
  })

  it('is not a row that is selected itself', () => {
    expect(holding(['A'], 'A', 'a1')).toEqual([])
    expect(holding(['G'], 'G', 'a2', 'a3')).toEqual([])
  })

  it('is each closed row that has one', () => {
    const closed = outlineOf({ ...layout, shapes: [...layout.shapes!, pocket('b2', 'B')] }, [
      'A',
      'B'
    ])
    const selected = ['a1', 'b2']
    expect([...closedOverSelection(closed, selected, (id) => selected.includes(id))].sort()).toEqual(['A', 'B']) // prettier-ignore
  })

  it('goes by what is selected and never reads the rows that do not show', () => {
    // An id with no row marks nothing.
    expect(holding(['A'], 'plate')).toEqual([])
    // A bin under a closed group of bins, selected with its pockets: the group's row.
    const grouped = outlineOf(
      {
        groups: [bin('A', 'Bins'), bin('B', 'Bins')],
        shapes: [pocket('a1', 'A')],
        itemGroups: [itemGroup('Bins', 'bins')]
      },
      ['Bins', 'A']
    )
    expect([...closedOverSelection(grouped, ['A'], (id) => id === 'A')]).toEqual(['Bins'])
  })
})

describe('shownRowOver', () => {
  const layout: Partial<OutlineLayout> = {
    groups: [bin('A'), bin('B')],
    shapes: [pocket('a1', 'A'), pocket('a2', 'A', 'G'), pocket('a3', 'A', 'G'), pocket('b1', 'B')],
    itemGroups: [itemGroup('G')]
  }

  it('is the closed row a row is hidden under', () => {
    expect(shownRowOver(outlineOf(layout, ['A']), 'a1')).toBe('A')
    expect(shownRowOver(outlineOf(layout, ['G']), 'a2')).toBe('G')
  })

  it('is the outermost one, which is the one that shows', () => {
    expect(shownRowOver(outlineOf(layout, ['A', 'G']), 'a3')).toBe('A')
    expect(shownRowOver(outlineOf(layout, ['A', 'G']), 'G')).toBe('A')
  })

  it('is null for a row that shows, closed itself or not, and for an id with no row', () => {
    expect(shownRowOver(outlineOf(layout, ['G']), 'a1')).toBeNull()
    expect(shownRowOver(outlineOf(layout, ['A']), 'A')).toBeNull()
    expect(shownRowOver(outlineOf(layout, ['A']), 'b1')).toBeNull()
    expect(shownRowOver(outlineOf(layout, ['A']), 'plate')).toBeNull()
  })
})

describe('shiftRange', () => {
  // Bins: a group of two bins, A (a1, a group G of a2 and a3, a4) and B (b1, b2), then C with a
  // pattern of c1. Not in a bin: l1, and a group L of l2 and l3.
  const layout: Partial<OutlineLayout> = {
    groups: [bin('A', 'Bins'), bin('B', 'Bins'), bin('C')],
    shapes: [
      pocket('a1', 'A'),
      pocket('a2', 'A', 'G'),
      pocket('a3', 'A', 'G'),
      pocket('a4', 'A'),
      pocket('b1', 'B'),
      pocket('b2', 'B'),
      pocket('c1', 'C'),
      pocket('l1', null),
      pocket('l2', null, 'L'),
      pocket('l3', null, 'L')
    ],
    patterns: [pattern('P', 'c1', 'C')],
    itemGroups: [itemGroup('Bins', 'bins'), itemGroup('G'), itemGroup('L')]
  }
  const range = (anchor: string, clicked: string, closed: string[] = []): string[] | null =>
    shiftRange(outlineOf(layout, closed), anchor, clicked)

  it('is the rows that show from the one to the other, in the order shown, either way', () => {
    expect(range('a1', 'a4')).toEqual(['a1', 'G', 'a2', 'a3', 'a4'])
    expect(range('a4', 'a1')).toEqual(['a1', 'G', 'a2', 'a3', 'a4'])
    expect(range('b1', 'b1')).toEqual(['b1'])
  })

  it('leaves out a row the clicked row is under: two pockets in two bins, not the second bin', () => {
    expect(range('a4', 'b1')).toEqual(['a4', 'b1'])
    expect(range('a4', 'b2')).toEqual(['a4', 'b1', 'b2'])
    // A group and a pattern over the clicked row alike.
    expect(range('a1', 'a2')).toEqual(['a1', 'a2'])
    expect(range('b2', 'c1')).toEqual(['b2', 'c1'])
  })

  it('leaves out a row the row reached back to is under, the other way around', () => {
    expect(range('b1', 'a4')).toEqual(['a4', 'b1'])
    expect(range('a3', 'a1')).toEqual(['a1', 'a2', 'a3'])
    expect(range('c1', 'b2')).toEqual(['b2', 'c1'])
  })

  it('takes a bin lying whole between them as a bin, with the rows under it', () => {
    expect(range('a4', 'c1')).toEqual(['a4', 'B', 'b1', 'b2', 'c1'])
    expect(range('a4', 'P')).toEqual(['a4', 'B', 'b1', 'b2', 'P'])
    // Closed, by its row alone.
    expect(range('a4', 'c1', ['B'])).toEqual(['a4', 'B', 'c1'])
  })

  it('reaches from Bins on into Not in a bin', () => {
    expect(range('b2', 'l2')).toEqual(['b2', 'C', 'P', 'c1', 'l1', 'l2'])
    expect(range('l3', 'c1')).toEqual(['c1', 'l1', 'l2', 'l3'])
  })

  it('takes the clicked row when it is over the row reached back to, which goes with it', () => {
    expect(range('a2', 'A')).toEqual(['A', 'a1', 'a2'])
    expect(range('a2', 'G')).toEqual(['G', 'a2'])
    expect(range('b1', 'Bins')).toEqual(['Bins', 'A', 'a1', 'G', 'a2', 'a3', 'a4', 'b1'])
  })

  it('takes only the rows from under the row reached back to, when the clicked row is one', () => {
    expect(range('A', 'a2')).toEqual(['a1', 'a2'])
    expect(range('G', 'a3')).toEqual(['a2', 'a3'])
  })

  it('reaches back from the closed row over a row that does not show', () => {
    // a2 was picked, and then its bin was closed: the bin stands for it.
    expect(range('a2', 'B', ['A'])).toEqual(['A', 'B'])
    expect(range('a2', 'b1', ['A'])).toEqual(['A', 'b1'])
    // Under two closed rows, the one that shows.
    expect(range('a2', 'C', ['G', 'A'])).toEqual(['A', 'B', 'b1', 'b2', 'C'])
    expect(range('a2', 'a4', ['G'])).toEqual(['G', 'a4'])
    // And upward, from Not in a bin.
    expect(range('l3', 'l1', ['L'])).toEqual(['l1', 'L'])
  })

  it('is null with no row to reach back to, or none to reach', () => {
    expect(range('plate', 'a1')).toBeNull()
    expect(range('a1', 'plate')).toBeNull()
    expect(range('a1', 'a2', ['A'])).toBeNull()
  })

  describe('with baseplates and a drawer', () => {
    const both = outlineOf({
      ...layout,
      baseplates: plates('p1', 'p2', 'p3', 'p4'),
      hasDrawer: true
    })

    it('reaches along the baseplates, either way', () => {
      expect(shiftRange(both, 'p1', 'p3')).toEqual(['p1', 'p2', 'p3'])
      expect(shiftRange(both, 'p4', 'p2')).toEqual(['p2', 'p3', 'p4'])
      expect(shiftRange(both, 'p2', 'p2')).toEqual(['p2'])
    })

    it('is null from one side to the other, whichever way', () => {
      expect(shiftRange(both, 'p1', 'a1')).toBeNull()
      expect(shiftRange(both, 'a1', 'p1')).toBeNull()
      expect(shiftRange(both, 'p4', 'A')).toBeNull()
      expect(shiftRange(both, 'l3', 'p4')).toBeNull()
      // Nor from a row closed over the row reached back to.
      const closed = outlineOf({ ...layout, baseplates: plates('p1'), hasDrawer: true }, ['A'])
      expect(shiftRange(closed, 'a1', 'p1')).toBeNull()
    })

    it('is null to the drawer and from it: the drawer is never reached', () => {
      expect(shiftRange(both, DRAWER_ID, 'p3')).toBeNull()
      expect(shiftRange(both, 'p1', DRAWER_ID)).toBeNull()
      expect(shiftRange(both, DRAWER_ID, DRAWER_ID)).toBeNull()
      expect(shiftRange(both, DRAWER_ID, 'a1')).toBeNull()
      expect(shiftRange(both, 'a1', DRAWER_ID)).toBeNull()
    })

    it('reaches among the bins as without them', () => {
      expect(shiftRange(both, 'a1', 'a4')).toEqual(range('a1', 'a4'))
      expect(shiftRange(both, 'b2', 'l1')).toEqual(range('b2', 'l1'))
    })
  })

  it('always has the clicked row, the row reached back to unless the clicked row is under it, and neither one’s rows over it', () => {
    const closedSets = [[], ['A'], ['G'], ['B', 'L'], ['Bins'], ['A', 'G', 'P'], ['C', 'L']]
    let pairs = 0
    for (const closed of closedSets) {
      const outline = outlineOf(layout, closed)
      const order = shownOrder(outline, 'bins')
      for (const anchor of outline.byId.keys()) {
        for (const clicked of order) {
          const reached = shiftRange(outline, anchor, clicked)!
          const from = shownRowOver(outline, anchor) ?? anchor
          const overClicked = rowsOver(outline, clicked)!
          const overFrom = rowsOver(outline, from)!
          const told = `${anchor} to ${clicked}, closed: ${closed.join(' ')}`
          expect(reached, told).toContain(clicked)
          expect(reached.includes(from), told).toBe(!overClicked.includes(from))
          expect(
            reached.filter((id) => overClicked.includes(id)),
            told
          ).toEqual([])
          expect(
            reached.filter((id) => overFrom.includes(id) && id !== clicked),
            told
          ).toEqual([])
          // Nothing but rows that show, in the order shown, with none left out between but those.
          const [start, end] = [order.indexOf(from), order.indexOf(clicked)].sort((a, b) => a - b)
          const between = order.slice(start, end + 1)
          expect(reached, told).toEqual(
            between.filter((id) => reached.includes(id) || id === clicked)
          )
          expect(
            between
              .filter((id) => !reached.includes(id))
              .every((id) => [...overClicked, ...overFrom].includes(id)),
            told
          ).toBe(true)
          pairs++
        }
      }
    }
    expect(pairs).toBeGreaterThan(900)
  })
})

/** How long some work takes, in ms: the fastest of three, so a busy machine does not decide it. */
const fastest = (work: () => void): number =>
  Math.min(
    ...[0, 1, 2].map(() => {
      const start = performance.now()
      work()
      return performance.now() - start
    })
  )

describe('the outline of a layout with many pockets in each bin', () => {
  // 200 bins of 250 pockets each, 100 groups of two pockets, and a pattern of 10,000 copies.
  const BINS = 200
  const POCKETS = 250
  const groups = Array.from({ length: BINS }, (_, b) => bin(`bin${b}`))
  const shapes = groups.flatMap(({ id }, b) =>
    Array.from({ length: POCKETS }, (_, p) =>
      pocket(`${id}-p${p}`, id, b % 2 === 0 && p >= 10 && p < 12 ? `group${b / 2}` : null)
    )
  )
  const itemGroups = Array.from({ length: BINS / 2 }, (_, g) => itemGroup(`group${g}`))
  const copies = { ...pattern('copies', 'bin1-p0', 'bin1'), axes: [{ count: 100 }, { count: 100 }] }
  const large: OutlineLayout = {
    ...NOTHING,
    groups,
    shapes,
    patterns: [copies as unknown as LayoutPattern],
    itemGroups
  }
  const closed = new Set(groups.filter((_, b) => b % 3 === 0).map(({ id }) => id))

  it('lists every item once, each pattern of copies as one row', () => {
    const outline = buildOutline(large, closed)
    expect(outline.bins.count).toBe(BINS)
    expect(outline.bins.rows).toHaveLength(BINS + BINS * POCKETS + BINS / 2 + 1)
    expect(outline.byId.size).toBe(outline.bins.rows.length)
    expect(outline.notInBin.rows).toEqual([])
    expect(outline.byId.get('bin1-p0')).toMatchObject({ parentId: 'copies', depth: 2 })
  })

  it('is worked out, and read for a selection, without reading every pocket again for each one', () => {
    // One pass over 50,000 pockets takes some tens of milliseconds. Work done again for each
    // pocket that reads them all is 2.5 billion reads, which takes seconds. With only 200 bins
    // and 100 groups, work done again for each bin or group does not show here: the next case
    // is for that.
    expect(fastest(() => buildOutline(large, closed))).toBeLessThan(500)

    const outline = buildOutline(large, closed)
    const everyOther = shapes.filter((_, at) => at % 2 === 0).map(({ id }) => id)
    const picked = new Set(everyOther)
    let holding = new Set<string>()
    expect(
      fastest(() => {
        holding = closedOverSelection(outline, everyOther, (id) => picked.has(id))
      })
    ).toBeLessThan(500)
    expect(holding.size).toBe(closed.size)
    expect(fastest(() => shiftRange(outline, 'bin1-p3', `bin${BINS - 1}-p9`))).toBeLessThan(500)
  }, 30_000)
})

describe('the outline of a layout with many bins and groups', () => {
  // 10,000 bins of 5 pockets each, and a group of two pockets in every one of them.
  const BINS = 10_000
  const POCKETS = 5
  const GROUPS = 10_000
  const groups = Array.from({ length: BINS }, (_, b) => bin(`bin${b}`))
  const shapes = groups.flatMap(({ id }, b) =>
    Array.from({ length: POCKETS }, (_, p) =>
      pocket(`${id}-p${p}`, id, b < GROUPS && p < 2 ? `group${b}` : null)
    )
  )
  const itemGroups = Array.from({ length: GROUPS }, (_, g) => itemGroup(`group${g}`))
  const many: OutlineLayout = { ...NOTHING, groups, shapes, itemGroups }
  const closed = new Set(groups.filter((_, b) => b % 3 === 0).map(({ id }) => id))

  it('lists every bin, group and pocket once', () => {
    const outline = buildOutline(many, closed)
    expect(outline.bins.count).toBe(BINS)
    expect(outline.bins.rows).toHaveLength(BINS + BINS * POCKETS + GROUPS)
    expect(outline.byId.size).toBe(outline.bins.rows.length)
    expect(outline.byId.get('bin7-p1')).toMatchObject({ parentId: 'group7', depth: 2 })
    expect(outline.byId.get('group7')).toMatchObject({ parentId: 'bin7', depth: 1 })
    expect(outline.byId.get('bin7-p4')).toMatchObject({ parentId: 'bin7', depth: 1 })
  })

  it('is worked out without making anything again for each bin', () => {
    // The same 50,000 pockets, so one pass takes the same tens of milliseconds. What is made
    // again for each bin shows here: a Map of the 10,000 groups built 10,000 times is 100 million
    // entries, which takes seconds, and so does every pocket read for each bin, 500 million
    // reads. A plain look at each group for each bin may be too quick to show.
    expect(fastest(() => buildOutline(many, closed))).toBeLessThan(500)
  }, 60_000)
})
