import { describe, it, expect } from 'vitest'
import { describeChange } from '../describe-change'
import { withPocketEdge } from '../pocket-edge'
import type {
  LayoutBaseplate,
  LayoutGroup,
  LayoutPattern,
  LayoutShape,
  LayoutSnapshot
} from '@/layout-engine/types'

const style = { fill: '', stroke: '', strokeWidth: 1 }

function bin(id: string, patch: Partial<LayoutGroup> = {}, name?: string): LayoutGroup {
  return {
    id,
    x: 0,
    y: 42,
    width: 42,
    height: 42,
    rotation: 0,
    childIds: [],
    style,
    metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true, name },
    ...patch
  }
}

function rect(id: string, patch: Record<string, unknown> = {}, name?: string): LayoutShape {
  return {
    id,
    type: 'rect',
    x: 10,
    y: 10,
    rotation: 0,
    fill: '',
    stroke: '',
    strokeWidth: 1,
    groupId: null,
    width: 8,
    height: 6,
    metadata: name ? { name } : undefined,
    ...patch
  } as LayoutShape
}

function layout(groups: LayoutGroup[] = [], shapes: LayoutShape[] = []): LayoutSnapshot {
  return {
    version: '1.0.0',
    groups,
    shapes,
    patterns: [],
    itemGroups: [],
    baseplates: [],
    gridConfig: { size: 42, enabled: true, visible: true, origin: { x: 0, y: 0 } }
  }
}

describe('describeChange', () => {
  it('names an added bin or shape', () => {
    expect(describeChange(layout(), layout([bin('a', {}, 'Bin 1')]))).toBe('Add Bin 1')
    expect(describeChange(layout(), layout([], [rect('s')]))).toBe('Add rectangle')
    expect(describeChange(layout(), layout([], [rect('s', {}, 'Slot')]))).toBe('Add Slot')
  })

  it('counts several added at once', () => {
    expect(describeChange(layout(), layout([bin('a'), bin('b')]))).toBe('Add 2 bins')
    expect(describeChange(layout(), layout([], [rect('s'), rect('t')]))).toBe('Add 2 shapes')
    expect(describeChange(layout(), layout([bin('a')], [rect('s'), rect('t')]))).toBe('Add 3 items')
  })

  it('names each edit of a divider, and counts dividers as dividers', () => {
    const divider = (id: string, patch: Record<string, unknown> = {}): LayoutShape =>
      rect(id, { type: 'divider', length: 30, thickness: 1, ...patch }, `Divider ${id}`)
    const one = layout([], [divider('1')])
    expect(describeChange(layout(), one)).toBe('Add Divider 1')
    expect(describeChange(layout(), layout([], [divider('1'), divider('2')]))).toBe(
      'Add 2 dividers'
    )
    expect(describeChange(one, layout([], [divider('1', { thickness: 2 })]))).toBe(
      'Resize Divider 1'
    )
    expect(describeChange(one, layout([], [divider('1', { length: 40 })]))).toBe('Resize Divider 1')
    expect(describeChange(one, layout([], [divider('1', { rotation: 30 })]))).toBe(
      'Rotate Divider 1'
    )
    expect(describeChange(one, layout([], [divider('1', { x: 20 })]))).toBe('Move Divider 1')
  })

  it('names what was deleted', () => {
    const full = layout([bin('a', {}, 'Bin 1')], [rect('s'), rect('t')])
    expect(describeChange(full, layout([], [rect('s'), rect('t')]))).toBe('Delete Bin 1')
    expect(describeChange(full, layout([bin('a', {}, 'Bin 1')], [rect('s')]))).toBe(
      'Delete rectangle'
    )
    expect(describeChange(full, layout())).toBe('Delete 3 items')
  })

  it('names a bin split into pieces within it', () => {
    const whole = layout([bin('a', { width: 84, height: 42 }, 'Tray')], [rect('s')])
    const pieces = layout(
      [bin('b', { width: 42 }, 'Tray (1 of 2)'), bin('c', { x: 42, width: 42 }, 'Tray (2 of 2)')],
      [rect('t'), rect('u')]
    )
    expect(describeChange(whole, pieces)).toBe('Split Tray')
    // Bins that are not all inside the one removed are a replacement.
    const elsewhere = layout([bin('b', { x: 200 }), bin('c', { x: 300 })])
    expect(describeChange(whole, elsewhere)).toBe('Replace items')
  })

  it('names bins joined into one that covers them', () => {
    const apart = layout([bin('a', {}, 'Bin 1'), bin('b', { x: 84 }, 'Bin 2')], [rect('s')])
    const joined = layout([bin('c', { width: 126 }, 'Bin 1')], [rect('s')])
    expect(describeChange(apart, joined)).toBe('Join Bin 1 and Bin 2')
    const three = layout([bin('a'), bin('b', { x: 42 }), bin('d', { x: 84 })])
    expect(describeChange(three, layout([bin('c', { width: 126 })]))).toBe('Join 3 bins')
    // Two with no name are counted, not "bin and bin".
    const unnamed = layout([bin('a'), bin('b', { x: 84 })])
    expect(describeChange(unnamed, layout([bin('c', { width: 126 })]))).toBe('Join 2 bins')
    // One bin that doesn't cover the ones removed is a replacement.
    expect(describeChange(apart, layout([bin('c', { x: 500 })]))).toBe('Replace items')
  })

  it('tells a move, a resize and a rename of a bin apart', () => {
    const before = layout([bin('a', {}, 'Bin 1')])
    expect(describeChange(before, layout([bin('a', { x: 42 }, 'Bin 1')]))).toBe('Move Bin 1')
    expect(describeChange(before, layout([bin('a', { width: 84 }, 'Bin 1')]))).toBe('Resize Bin 1')
    expect(describeChange(before, layout([bin('a', {}, 'Tray')]))).toBe('Rename Tray')
  })

  it('names a bin rotated only when the operation rotated it', () => {
    const wide = bin('a', { width: 84 }, 'Bin 1')
    const tall = bin('a', { x: 21, y: 63, width: 42, height: 84 }, 'Bin 1')
    const rotated = new Set(['a'])
    expect(describeChange(layout([wide]), layout([tall]), rotated)).toBe('Rotate Bin 1')
    // The same width and depth swapped by a resize is a resize.
    expect(describeChange(layout([wide]), layout([tall]))).toBe('Resize Bin 1')
    // A square bin rotated in place is named for itself, not its pockets.
    const square = bin('a', {}, 'Bin 1')
    const before = layout([square], [rect('s', { groupId: 'a', x: 10, y: 0 })])
    const after = layout([square], [rect('s', { groupId: 'a', x: 0, y: 10 })])
    expect(describeChange(before, after, rotated)).toBe('Rotate Bin 1')
    // Bins rotated and moved together were moved.
    const other = bin('b', { x: 100 }, 'Bin 2')
    expect(
      describeChange(layout([wide, other]), layout([tall, bin('b', { x: 200 }, 'Bin 2')]), rotated)
    ).toBe('Move 2 bins')
  })

  it('calls a change of height or lip a change', () => {
    const before = layout([bin('a', {}, 'Bin 1')])
    const taller = bin('a', {}, 'Bin 1')
    taller.metadata = { ...taller.metadata, heightUnits: 6 }
    expect(describeChange(before, layout([taller]))).toBe('Change Bin 1')
  })

  it('names the bin when its pockets move with it', () => {
    const before = layout([bin('a', {}, 'Bin 1')], [rect('s', { groupId: 'a' })])
    const after = layout([bin('a', { x: 42 }, 'Bin 1')], [rect('s', { groupId: 'a', x: 52 })])
    expect(describeChange(before, after)).toBe('Move Bin 1')
  })

  it('tells a move, a resize, a turn and a rename of a shape apart', () => {
    const before = layout([], [rect('s')])
    expect(describeChange(before, layout([], [rect('s', { x: 20 })]))).toBe('Move rectangle')
    expect(describeChange(before, layout([], [rect('s', { width: 20 })]))).toBe('Resize rectangle')
    expect(describeChange(before, layout([], [rect('s', { rotation: 45 })]))).toBe(
      'Rotate rectangle'
    )
    expect(describeChange(before, layout([], [rect('s', {}, 'Slot')]))).toBe('Rename Slot')
  })

  it('calls a new depth a change', () => {
    const before = layout([], [rect('s')])
    const deeper = rect('s', { metadata: { pocket: { depth: 5 } } })
    expect(describeChange(before, layout([], [deeper]))).toBe('Change rectangle')
  })

  it('names a new edge around the top of pockets', () => {
    const pocket = (id: string, settings: object, name = 'Slot'): LayoutShape =>
      rect(id, { metadata: { name, pocket: settings } })
    const sharp = layout([], [pocket('s', { clearance: 0.25, depth: 5 }), rect('t')])
    const edge = { style: 'chamfer', size: 1 }
    const cut = pocket('s', { clearance: 0.25, edge, depth: 5 })
    expect(describeChange(sharp, layout([], [cut, rect('t')]))).toBe('Change top edge of Slot')
    expect(describeChange(layout([], [cut, rect('t')]), sharp)).toBe('Change top edge of Slot')
    const both = layout([], [cut, rect('t', { metadata: { pocket: { edge } } })])
    expect(describeChange(sharp, both)).toBe('Change top edge of 2 shapes')
    // As the app writes it on a pocket with nothing set yet.
    const named = rect('u', { metadata: { name: 'Cup' } })
    const edged = {
      ...named,
      metadata: withPocketEdge(named.metadata, { style: 'chamfer', size: 1 })
    }
    expect(describeChange(layout([], [named]), layout([], [edged]))).toBe('Change top edge of Cup')
    const deeper = pocket('s', { clearance: 0.25, edge, depth: 6 })
    expect(describeChange(sharp, layout([], [deeper, rect('t')]))).toBe('Change Slot')
  })

  it('counts several shapes changed the same way', () => {
    const before = layout([], [rect('s'), rect('t'), rect('u')])
    const after = layout([], [rect('s', { x: 0 }), rect('t', { x: 0 }), rect('u')])
    expect(describeChange(before, after)).toBe('Move 2 shapes')
  })

  it('says change when shapes changed in different ways', () => {
    const before = layout([], [rect('s'), rect('t')])
    const after = layout([], [rect('s', { x: 0 }), rect('t', { width: 20 })])
    expect(describeChange(before, after)).toBe('Change 2 shapes')
  })

  it('names a bin and a shape renamed together as items', () => {
    const before = layout([bin('a', {}, 'Bin 1')], [rect('s')])
    const after = layout([bin('a', {}, 'Tray')], [rect('s', {}, 'Tray')])
    expect(describeChange(before, after)).toBe('Rename 2 items')
  })

  it('has a name for a step with nothing it can point at', () => {
    expect(describeChange(layout(), layout())).toBe('Change layout')
  })

  describe('patterns', () => {
    function row(id: string, sourceId: string, count = 3): LayoutPattern {
      return {
        id,
        sourceId,
        groupId: null,
        axes: [
          {
            direction: { x: 1, y: 0 },
            count,
            spacing: { mode: 'pitch', value: 15, measure: 'center' }
          }
        ]
      }
    }
    const withPatterns = (shapes: LayoutShape[], patterns: LayoutPattern[]): LayoutSnapshot => ({
      ...layout([], shapes),
      patterns
    })

    it('names a pattern made of a pocket', () => {
      expect(
        describeChange(layout([], [rect('s')]), withPatterns([rect('s')], [row('p', 's')]))
      ).toBe('Add pattern')
    })

    it('names a pattern made of a pattern once, not as two', () => {
      const before = withPatterns([rect('s')], [row('inner', 's')])
      const after = withPatterns([rect('s')], [row('inner', 's'), row('outer', 'inner')])
      expect(describeChange(before, after)).toBe('Add pattern')
    })

    it('names a pasted pattern as a pattern, and more than that by its shapes', () => {
      const before = withPatterns([rect('s')], [row('p', 's')])
      const pasted = [row('p', 's'), row('inner', 't'), row('outer', 'inner')]
      expect(describeChange(before, withPatterns([rect('s'), rect('t')], pasted))).toBe(
        'Add pattern'
      )
      expect(describeChange(before, withPatterns([rect('s'), rect('t'), rect('u')], pasted))).toBe(
        'Add 2 shapes'
      )
    })

    it('names a change to a pattern’s counts or name', () => {
      const before = withPatterns([rect('s')], [row('p', 's')])
      expect(describeChange(before, withPatterns([rect('s')], [row('p', 's', 5)]))).toBe(
        'Change pattern'
      )
      expect(
        describeChange(before, withPatterns([rect('s')], [{ ...row('p', 's'), name: 'Sockets' }]))
      ).toBe('Change pattern')
    })

    it('names a pattern deleted with its source, a nested one included', () => {
      const before = withPatterns(
        [rect('s'), rect('t')],
        [row('inner', 's'), row('outer', 'inner')]
      )
      expect(describeChange(before, withPatterns([rect('t')], []))).toBe('Delete pattern')
      // The pattern alone, its source kept.
      expect(describeChange(before, withPatterns([rect('s'), rect('t')], []))).toBe(
        'Delete pattern'
      )
    })

    it('names an unlocked pattern, whose copies became pockets or patterns', () => {
      const one = withPatterns([rect('s')], [row('p', 's')])
      expect(describeChange(one, withPatterns([rect('s'), rect('t')], []))).toBe('Unlock pattern')
      const nested = withPatterns([rect('s')], [row('inner', 's'), row('outer', 'inner')])
      expect(
        describeChange(
          nested,
          withPatterns([rect('s'), rect('t')], [row('inner', 's'), row('copy', 't')])
        )
      ).toBe('Unlock pattern')
    })

    it('names the shapes when more than the patterns’ sources are deleted', () => {
      const before = withPatterns([rect('s'), rect('t')], [row('p', 's')])
      expect(describeChange(before, withPatterns([], []))).toBe('Delete 2 shapes')
    })

    it('names a move of a pattern’s source as a move, not a pattern change', () => {
      const before = withPatterns([rect('s')], [row('p', 's')])
      const after = withPatterns([rect('s', { x: 40 })], [row('p', 's')])
      expect(describeChange(before, after)).toBe('Move rectangle')
    })
  })
})

describe('describeChange for baseplates', () => {
  const plate = (id: string, patch: Partial<LayoutBaseplate> = {}): LayoutBaseplate => ({
    id,
    name: `Baseplate ${id}`,
    x: 0,
    y: 0,
    widthUnits: 3,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: [],
    ...patch
  })
  const on = (...baseplates: LayoutBaseplate[]): LayoutSnapshot => ({ ...layout(), baseplates })

  it('names what was done to one', () => {
    const before = on(plate('1'))
    expect(describeChange(on(), before)).toBe('Add Baseplate 1')
    expect(describeChange(before, on())).toBe('Delete Baseplate 1')
    expect(describeChange(before, on(plate('1', { x: 42 })))).toBe('Move Baseplate 1')
    expect(describeChange(before, on(plate('1', { x: 42, widthUnits: 2 })))).toBe(
      'Resize Baseplate 1'
    )
    expect(describeChange(before, on(plate('1', { name: 'Drawer' })))).toBe('Rename Drawer')
    expect(
      describeChange(before, on(plate('1', { features: [{ type: 'binScrewHoles', diameter: 3 }] })))
    ).toBe('Change Baseplate 1')
    expect(describeChange(on(), on(plate('1', { name: undefined })))).toBe('Add baseplate')
  })

  it('counts several', () => {
    const before = on(plate('1'), plate('2'), plate('3'))
    expect(describeChange(on(), before)).toBe('Add 3 baseplates')
    expect(describeChange(before, on(plate('3')))).toBe('Delete 2 baseplates')
    expect(
      describeChange(before, on(plate('1', { y: 42 }), plate('2', { y: 42 }), plate('3')))
    ).toBe('Move 2 baseplates')
  })

  it('names what was done to the drawer and the grid, after what is in them', () => {
    const drawer = { x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 }
    const { gridConfig } = layout()
    const moved = { gridConfig: { ...gridConfig, origin: { x: 3, y: 0 } } }
    const before = { ...on(), drawer }
    expect(describeChange(on(), before)).toBe('Set space size')
    expect(describeChange(before, { ...on(), drawer: { ...drawer, width: 301 } })).toBe(
      'Change space'
    )
    expect(describeChange(before, on())).toBe('Delete space')
    expect(describeChange(on(), { ...on(), ...moved })).toBe('Move grid')
    expect(describeChange(before, { ...on(plate('1')), ...moved, drawer })).toBe('Add Baseplate 1')
  })

  describe('with the bins on them', () => {
    const layoutOf = (baseplates: LayoutBaseplate[], groups: LayoutGroup[]): LayoutSnapshot => ({
      ...layout(groups),
      baseplates
    })
    const bins = (x: number): LayoutGroup[] =>
      ['1', '2', '3'].map((id) => bin(id, { x }, `Bin ${id}`))

    it('counts the bins that went along, or names the one that did', () => {
      const before = layoutOf([plate('1')], bins(0))
      const moved = [plate('1', { x: 42 })]
      expect(describeChange(before, layoutOf(moved, bins(42)))).toBe('Move Baseplate 1 and 3 bins')
      const [one] = bins(42)
      expect(describeChange(before, layoutOf(moved, [one, ...bins(0).slice(1)]))).toBe(
        'Move Baseplate 1 and Bin 1'
      )
    })

    it('says so for a copy and a cut', () => {
      const [there] = bins(0)
      const before = layoutOf([plate('1')], [there])
      const after = layoutOf([plate('1'), plate('2'), plate('3')], bins(0))
      expect(describeChange(before, after)).toBe('Add 2 baseplates and 2 bins')
      expect(describeChange(after, before)).toBe('Delete 2 baseplates and 2 bins')
    })
  })
})

describe('describeChange with item groups', () => {
  const itemGroup = (id: string, name = 'Group 1'): LayoutSnapshot['itemGroups'][number] => ({
    id,
    name,
    kind: 'pockets',
    parentId: null
  })
  const pockets = (itemGroupId?: string, dx = 0): LayoutShape[] => [
    rect('a', { x: 10 + dx, ...(itemGroupId && { itemGroupId }) }, 'Slot'),
    rect('b', { x: 30 + dx, ...(itemGroupId && { itemGroupId }) })
  ]
  const loose = layout([], [...pockets(), rect('c', { x: 90 })])
  const grouped = {
    ...layout([], [...pockets('g'), rect('c', { x: 90 })]),
    itemGroups: [itemGroup('g')]
  }

  it('names grouping, ungrouping and renaming', () => {
    expect(describeChange(loose, grouped)).toBe('Group 2 pockets')
    expect(describeChange(grouped, loose)).toBe('Ungroup')
    expect(describeChange(grouped, { ...grouped, itemGroups: [itemGroup('g', 'Set')] })).toBe(
      'Rename group'
    )
  })

  it('counts a pattern as one, and is not a change to it', () => {
    const pattern = {
      id: 'p',
      sourceId: 'a',
      groupId: null,
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 3,
          spacing: { mode: 'pitch' as const, value: 9, measure: 'center' as const }
        }
      ]
    }
    const before = { ...loose, patterns: [pattern] }
    const after = {
      ...layout(
        [],
        [rect('a', {}, 'Slot'), rect('b', { x: 30, itemGroupId: 'g' }), loose.shapes[2]]
      ),
      patterns: [{ ...pattern, itemGroupId: 'g' }],
      itemGroups: [itemGroup('g')]
    }
    expect(describeChange(before, after)).toBe('Group 2 pockets')
  })

  it('names what is done to a whole group, and to a member', () => {
    const with_ = (shapes: LayoutShape[]): LayoutSnapshot => ({ ...grouped, shapes })
    const [a, b, c] = grouped.shapes
    expect(describeChange(grouped, with_([...pockets('g', 5), c]))).toBe('Move group')
    expect(describeChange(grouped, with_([{ ...a, x: 15 }, b, c]))).toBe('Move Slot')
    expect(describeChange(grouped, with_([...pockets('g', 5), { ...c, x: 95 }]))).toBe(
      'Move 3 shapes'
    )
    expect(describeChange(grouped, layout([], [c]))).toBe('Delete group')
    expect(describeChange(grouped, layout([], [{ ...b, itemGroupId: undefined }, c]))).toBe(
      'Delete Slot'
    )
  })
})
