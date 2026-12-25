import { describe, expect, it } from 'vitest'
import { indexItemGroups, nextItemGroupName, planGrouping } from '../item-groups'
import type { GroupingLayout } from '../item-groups'
import type { LayoutPattern } from '../types'

const pocket = (
  id: string,
  groupId: string | null = null,
  itemGroupId?: string
): GroupingLayout['shapes'][number] => ({ id, type: 'rect', groupId, itemGroupId })
const divider = { id: 'divider', type: 'divider' as const, groupId: 'tray' }
const bin = (id: string, itemGroupId?: string): GroupingLayout['groups'][number] => ({
  id,
  width: 42,
  height: 42,
  itemGroupId
})
const pattern = (id: string, sourceId: string, itemGroupId?: string): LayoutPattern => ({
  id,
  sourceId,
  groupId: null,
  axes: [
    { direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'pitch', value: 5, measure: 'center' } }
  ],
  itemGroupId
})

const layout: GroupingLayout = {
  shapes: [
    pocket('a', 'one'),
    pocket('b', 'one'),
    pocket('c', 'two'),
    pocket('loose'),
    pocket('g1', 'one', 'g'),
    pocket('g2', 'one'),
    pocket('g3', null, 'g'),
    pocket('source', 'one'),
    divider
  ],
  groups: [bin('one'), bin('two'), bin('three', 'h'), bin('four', 'h')],
  patterns: [pattern('p', 'g2', 'g'), pattern('inner', 'source'), pattern('outer', 'inner')]
}

describe('planGrouping', () => {
  it.each([
    ['pockets of one bin', ['a', 'b'], ['a', 'b'], 'pockets'],
    ['pockets of one bin with a loose one', ['a', 'loose'], ['a', 'loose'], 'pockets'],
    ['bins', ['one', 'two'], ['one', 'two'], 'bins'],
    ['a pattern as one item, by any level', ['source', 'inner', 'a'], ['outer', 'a'], 'pockets'],
    ['the whole group of a member', ['a', 'g3'], ['a', 'p', 'g1', 'g3'], 'pockets'],
    ['a group of bins and another bin', ['three', 'one'], ['three', 'four', 'one'], 'bins']
  ])('takes %s', (_, ids, members, kind) => {
    const plan = planGrouping(layout, ids)
    expect(plan.problem).toBeUndefined()
    if (plan.problem) return
    expect([...plan.members].sort()).toEqual([...members].sort())
    expect(plan.kind).toBe(kind)
  })

  it.each([
    ['pockets with a bin', ['a', 'two'], 'mixed'],
    ['pockets of two bins', ['a', 'c'], 'bins'],
    ['a loose pocket whose group is in another bin', ['c', 'g3'], 'bins'],
    ['a divider with pockets', ['a', 'b', 'divider'], 'divider'],
    ['nothing', [], 'few'],
    ['one item', ['a'], 'few'],
    ['one pattern, by two of its levels', ['source', 'outer'], 'few'],
    ['items that are not there', ['a', 'gone'], 'few'],
    ['one member of a group', ['g1'], 'grouped'],
    ['a whole group', ['g1', 'p', 'g3'], 'grouped']
  ])('refuses %s', (_, ids, problem) => {
    expect(planGrouping(layout, ids)).toEqual({ problem })
  })
})

describe('indexItemGroups', () => {
  it('has every level of a pattern in the group of its outermost', () => {
    const index = indexItemGroups(layout)
    expect(index.groupOf('g2')).toBe('g')
    expect(index.membersOf('g').sort()).toEqual(['g1', 'g3', 'p'])
    expect(index.groupOf('a')).toBeNull()
  })

  it('has a pattern in the group of its source until it takes its place', () => {
    const patterns = [pattern('q', 'g1')]
    const index = indexItemGroups({ ...layout, patterns })
    expect(index.groupOf('q')).toBe('g')
    expect(index.membersOf('g').sort()).toEqual(['g3', 'q'])
  })
})

describe('nextItemGroupName', () => {
  it('goes on from the highest number', () => {
    const named = (...names: string[]): Parameters<typeof nextItemGroupName>[0] =>
      names.map((name) => ({ id: name, name, kind: 'pockets', parentId: null }))
    expect(nextItemGroupName([])).toBe('Group 1')
    expect(nextItemGroupName(named('Group 2', 'Sockets', 'Group 7b'))).toBe('Group 3')
  })
})
