import { describe, it, expect } from 'vitest'
import { repairLayout, validateProject } from '../project-validator'
import {
  createEmptyProject,
  type ItemGroupData,
  type LayoutGroupData,
  type LayoutPatternData,
  type LayoutShapeData,
  type LayoutSnapshotData
} from '../../types/project'

// ─── Helpers ────────────────────────────────────────────────────────

function pocket(id: string, groupId: string | null, itemGroupId?: string | null): LayoutShapeData {
  return {
    id,
    type: 'rect',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#000',
    stroke: '#000',
    strokeWidth: 1,
    groupId,
    ...(itemGroupId !== undefined && { itemGroupId })
  }
}

function bin(id: string, more: Partial<LayoutGroupData> = {}): LayoutGroupData {
  return {
    id,
    x: 0,
    y: 0,
    width: 84,
    height: 42,
    rotation: 0,
    childIds: [],
    style: { fill: '#fff', stroke: '#000', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true },
    ...more
  }
}

function pattern(id: string, sourceId: string, itemGroupId?: string | null): LayoutPatternData {
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      {
        direction: { x: 1, y: 0 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      }
    ],
    ...(itemGroupId !== undefined && { itemGroupId })
  }
}

function group(id: string, more: Partial<ItemGroupData> = {}): ItemGroupData {
  return { id, kind: 'pockets', parentId: null, ...more }
}

/** A layout with these parts, each bin listing the shapes in it. */
function layoutOf(parts: Partial<LayoutSnapshotData>): LayoutSnapshotData {
  const layout = { ...createEmptyProject().layoutSnapshot, ...parts }
  return {
    ...layout,
    groups: layout.groups.map((given) => ({
      ...given,
      childIds: layout.shapes.filter(({ groupId }) => groupId === given.id).map(({ id }) => id)
    }))
  }
}

/** The groups a layout keeps when it is opened, each with its members' ids. */
function opened(layout: LayoutSnapshotData): Record<string, string[]> {
  const repaired = repairLayout(layout)
  // Whatever was put right stays so: a second pass finds nothing to change.
  expect(repairLayout(repaired)).toBe(repaired)
  const items = [...repaired.shapes, ...repaired.groups, ...repaired.patterns]
  const members = repaired.itemGroups.map(({ id }): [string, string[]] => [
    id,
    items.filter(({ itemGroupId }) => itemGroupId === id).map((item) => item.id)
  ])
  // No item names a group that isn't there.
  const named = items.flatMap(({ itemGroupId }) => itemGroupId ?? [])
  expect(named.filter((id) => !repaired.itemGroups.some((kept) => kept.id === id))).toEqual([])
  return Object.fromEntries(members)
}

// ─── Validation ─────────────────────────────────────────────────────

describe('validating item groups', () => {
  const fields = (parts: Record<string, unknown>): string[] =>
    validateProject({
      ...createEmptyProject(),
      layoutSnapshot: { ...createEmptyProject().layoutSnapshot, ...parts }
    }).errors.map(({ field }) => field)

  it('accepts groups of pockets and of bins', () => {
    expect(
      fields({
        shapes: [pocket('a', 'bin', 'sockets'), pocket('b', null, 'sockets'), pocket('c', null)],
        groups: [bin('bin', { itemGroupId: 'drawer' }), bin('other', { itemGroupId: 'drawer' })],
        itemGroups: [
          group('sockets', { name: 'Sockets' }),
          group('drawer', { kind: 'bins', parentId: 'elsewhere' })
        ]
      })
    ).toEqual([])
  })

  it('needs a list of groups', () => {
    expect(fields({ itemGroups: undefined })).toEqual(['layoutSnapshot.itemGroups'])
  })

  it.each<[string, unknown, string]>([
    ['no object', 'sockets', ''],
    ['no id', { kind: 'pockets', parentId: null }, '.id'],
    ['the id of a shape', group('a'), '.id'],
    ['a name that is no text', { ...group('g'), name: 7 }, '.name'],
    ['a kind the app doesn’t know', { ...group('g'), kind: 'plates' }, '.kind'],
    ['no parent field', { id: 'g', kind: 'bins' }, '.parentId']
  ])('refuses a group with %s', (_, given, field) => {
    expect(fields({ shapes: [pocket('a', null)], itemGroups: [given] })).toEqual([
      `layoutSnapshot.itemGroups[0]${field}`
    ])
  })

  it('refuses a membership that is no id, on shapes, bins and patterns', () => {
    expect(
      fields({
        shapes: [{ ...pocket('a', null), itemGroupId: 1 }],
        groups: [{ ...bin('bin'), itemGroupId: 1 }],
        patterns: [{ ...pattern('row', 'a'), itemGroupId: 1 }]
      })
    ).toEqual([
      'layoutSnapshot.groups[0].itemGroupId',
      'layoutSnapshot.shapes[0].itemGroupId',
      'layoutSnapshot.patterns[0].itemGroupId'
    ])
  })
})

// ─── Repair on open ─────────────────────────────────────────────────

describe('item groups when a file is opened', () => {
  it('leaves groups that are in step as they are', () => {
    const layout = layoutOf({
      shapes: [
        pocket('a', 'bin', 'inside'),
        pocket('b', 'bin', 'inside'),
        pocket('left outside', null, 'inside'),
        pocket('c', null, 'loose'),
        pocket('d', null, 'loose')
      ],
      groups: [bin('bin', { itemGroupId: 'drawer' }), bin('other', { itemGroupId: 'drawer' })],
      itemGroups: [
        group('inside', { name: 'Sockets' }),
        group('loose'),
        group('drawer', { kind: 'bins' })
      ]
    })
    expect(repairLayout(layout)).toBe(layout)
  })

  it('takes a group out of the one it is in: groups don’t nest yet', () => {
    const layout = layoutOf({
      shapes: [pocket('a', null, 'inner'), pocket('b', null, 'inner')],
      itemGroups: [group('inner', { name: 'Bits', parentId: 'outer' }), group('outer')]
    })
    expect(opened(layout)).toEqual({ inner: ['a', 'b'] })
    expect(repairLayout(layout).itemGroups).toEqual([group('inner', { name: 'Bits' })])
    // The file as read is left alone.
    expect(layout.itemGroups[0].parentId).toBe('outer')
  })

  it('puts the outermost pattern in the group its source, or a pattern inside it, is in', () => {
    expect(
      opened(
        layoutOf({
          shapes: [
            pocket('a', null, 'one'),
            pocket('b', null, 'one'),
            pocket('c', null),
            pocket('d', null, 'two')
          ],
          patterns: [
            pattern('outer', 'inner'),
            pattern('inner', 'a'),
            pattern('around c', 'row of c'),
            pattern('row of c', 'c', 'two')
          ],
          itemGroups: [group('one'), group('two')]
        })
      )
    ).toEqual({ one: ['b', 'outer'], two: ['d', 'around c'] })
  })

  it('keeps the group a pattern is in over its source’s', () => {
    expect(
      opened(
        layoutOf({
          shapes: [pocket('a', null, 'theirs'), pocket('b', null, 'mine'), pocket('c', null)],
          patterns: [pattern('row', 'a', 'mine')],
          itemGroups: [group('mine'), group('theirs')]
        })
      )
    ).toEqual({ mine: ['b', 'row'] })
  })

  it('takes the group of an inner pattern over the one of its source', () => {
    expect(
      opened(
        layoutOf({
          shapes: [
            pocket('a', null, 'first'),
            pocket('b', null, 'first'),
            pocket('c', null, 'first'),
            pocket('d', null, 'second')
          ],
          patterns: [pattern('outer', 'inner'), pattern('inner', 'a', 'second')],
          itemGroups: [group('first'), group('second')]
        })
      )
    ).toEqual({ first: ['b', 'c'], second: ['d', 'outer'] })
  })

  it('puts a pattern of bins in a group of bins', () => {
    expect(
      opened(
        layoutOf({
          groups: [
            bin('a', { itemGroupId: 'drawer' }),
            bin('b', { itemGroupId: 'drawer' }),
            bin('c')
          ],
          patterns: [pattern('row', 'a')],
          itemGroups: [group('drawer', { kind: 'bins' })]
        })
      )
    ).toEqual({ drawer: ['b', 'row'] })
  })

  it('takes out items of the other kind, dividers, and items whose group is not there', () => {
    const divider: LayoutShapeData = {
      ...pocket('wall', 'hollow', 'sockets'),
      type: 'divider',
      width: undefined,
      height: undefined,
      length: 20,
      thickness: 1.2
    }
    expect(
      opened(
        layoutOf({
          shapes: [
            pocket('a', null, 'sockets'),
            pocket('b', null, 'sockets'),
            pocket('c', null, 'drawer'),
            pocket('d', null, 'gone'),
            divider
          ],
          groups: [
            bin('one', { itemGroupId: 'drawer' }),
            bin('two', { itemGroupId: 'drawer' }),
            bin('three', { itemGroupId: 'sockets' }),
            bin('hollow', {
              metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true, hollow: true }
            })
          ],
          itemGroups: [group('sockets'), group('drawer', { kind: 'bins' })]
        })
      )
    ).toEqual({ sockets: ['a', 'b'], drawer: ['one', 'two'] })
  })

  it('keeps a group of pockets to the bin most of them are in, and the ones in no bin', () => {
    const layout = layoutOf({
      shapes: [
        pocket('a', 'two', 'sockets'),
        pocket('b', 'one', 'sockets'),
        pocket('c', null, 'sockets'),
        pocket('d', 'one', 'sockets')
      ],
      groups: [bin('one'), bin('two')],
      itemGroups: [group('sockets')]
    })
    expect(opened(layout)).toEqual({ sockets: ['b', 'c', 'd'] })
    // Where a pocket is cut doesn't change.
    expect(repairLayout(layout).shapes.map(({ groupId }) => groupId)).toEqual([
      'two',
      'one',
      null,
      'one'
    ])
  })

  it('on a tie, keeps the group to the bin of its first member in one', () => {
    expect(
      opened(
        layoutOf({
          shapes: [
            pocket('a', null, 'sockets'),
            pocket('b', 'two', 'sockets'),
            pocket('c', 'one', 'sockets')
          ],
          groups: [bin('one'), bin('two')],
          itemGroups: [group('sockets')]
        })
      )
    ).toEqual({ sockets: ['a', 'b'] })
  })

  it('counts a pattern in its source’s bin', () => {
    expect(
      opened(
        layoutOf({
          shapes: [pocket('a', 'one'), pocket('b', 'two', 'sockets'), pocket('c', 'one')],
          groups: [bin('one'), bin('two')],
          // Their `groupId`s are put right first.
          patterns: [pattern('row a', 'a', 'sockets'), pattern('row c', 'c', 'sockets')],
          itemGroups: [group('sockets')]
        })
      )
    ).toEqual({ sockets: ['row a', 'row c'] })
  })

  it('removes a group with fewer than two members, and takes the last one out of it', () => {
    expect(
      opened(
        layoutOf({
          shapes: [pocket('a', null, 'alone')],
          itemGroups: [group('alone'), group('empty'), group('no bins', { kind: 'bins' })]
        })
      )
    ).toEqual({})
  })
})
