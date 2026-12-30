import { describe, expect, it } from 'vitest'
import type { LayoutItemGroup, LayoutShape } from '@/layout-engine/types'
import { itemGroupCount, listSections, outsideItemGroupsBin } from '../item-group-commands'

const itemGroup = (id: string, kind: LayoutItemGroup['kind'] = 'pockets'): LayoutItemGroup => ({
  id,
  name: id,
  kind,
  parentId: null
})
const inGroups =
  (groups: Record<string, string[]>) =>
  (id: string): string | null =>
    Object.entries(groups).find(([, members]) => members.includes(id))?.[0] ?? null

describe('listSections', () => {
  const list = (ids: string, groups: Record<string, string[]>): string[] =>
    listSections(
      [...ids].map((id) => ({ id })),
      new Map(Object.keys(groups).map((id) => [id, itemGroup(id)])),
      inGroups(groups)
    ).map(({ itemGroup: group, items }) => `${group?.id ?? ''}:${items.map((i) => i.id).join('')}`)

  it('is one part without groups, and none without items', () => {
    expect(list('abc', {})).toEqual([':abc'])
    expect(list('', { G: [] })).toEqual([])
  })

  it('puts each group where its first member was, with the rest under it', () => {
    expect(list('abcdef', { G: ['b', 'e'], H: ['d', 'f'] })).toEqual([':a', 'G:be', ':c', 'H:df'])
    expect(list('abcd', { G: ['a', 'd'] })).toEqual(['G:ad', ':bc'])
  })
})

describe('outsideItemGroupsBin', () => {
  it('has the members in no bin of a group that is in one', () => {
    const shape = (id: string, groupId: string | null): LayoutShape =>
      ({ id, groupId }) as LayoutShape
    const shapes = [shape('a', 'bin'), shape('b', null), shape('c', null), shape('d', null)]
    const groupOf = inGroups({ G: ['a', 'b'], H: ['c', 'x'] })
    expect([...outsideItemGroupsBin(shapes, groupOf)]).toEqual(['b'])
  })
})

describe('itemGroupCount', () => {
  it('counts bins or pockets', () => {
    expect(itemGroupCount(itemGroup('G'), 3)).toBe('3 pockets')
    expect(itemGroupCount(itemGroup('G', 'bins'), 2)).toBe('2 bins')
    expect(itemGroupCount(itemGroup('G'), 1)).toBe('1 pocket')
  })
})
