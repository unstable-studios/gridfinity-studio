import { describe, expect, it } from 'vitest'
import { copySelection, PASTE_OFFSET, planPaste, planPasteAt } from '../clipboard'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'

const GRID = { size: 42, origin: { x: 0, y: 0 } }

type BinUnder = Parameters<typeof copySelection>[3]

/** No shape copied on its own lies over a bin. */
const noBin = (): null => null

function bin(id: string, x: number, overrides: Partial<LayoutGroup> = {}): LayoutGroup {
  return {
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666666', strokeWidth: 1 },
    metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: `Bin ${id}` },
    ...overrides
  }
}

const EDGE = { style: 'fillet', size: 1.5 }

function rect(id: string, x: number, y: number, groupId: string | null = null): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#bbbbbb',
    stroke: '#000000',
    strokeWidth: 1,
    groupId,
    metadata: { name: `Rectangle ${id}`, pocket: { clearance: 0.25, edge: { ...EDGE } } }
  }
}

/** Ids n1, n2, ... in the order they are asked for. */
function counter(): () => string {
  let n = 0
  return () => `n${++n}`
}

describe('copySelection', () => {
  // Bin a is centered on (42, 42). Shape s1 is 5 mm right of that center.
  const groups = [bin('a', 0, { childIds: ['s1'] }), bin('b', 126)]
  const shapes = [rect('s1', 5, -3, 'a'), rect('s2', 300, 300)]

  it('copies nothing when nothing is selected', () => {
    expect(copySelection(groups, shapes, [], noBin)).toBeNull()
    expect(copySelection(groups, shapes, ['gone'], noBin)).toBeNull()
  })

  it('copies a bin with what is in it, at canvas positions', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!

    expect(content.groups.map((g) => g.id)).toEqual(['a'])
    expect(content.shapes).toHaveLength(1)
    expect(content.shapes[0]).toMatchObject({ id: 's1', x: 47, y: 39, groupId: 'a' })
  })

  it('copies a shape on its own without its bin', () => {
    const content = copySelection(groups, shapes, ['s1'], noBin)!

    expect(content.groups).toEqual([])
    expect(content.shapes[0]).toMatchObject({ id: 's1', x: 47, y: 39, groupId: null })
  })

  it('does not copy a shape twice when it and its bin are both selected', () => {
    const content = copySelection(groups, shapes, ['a', 's1', 's2'], noBin)!

    expect(content.shapes.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(content.shapes[0].groupId).toBe('a')
  })

  it('does not share data with the originals', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    ;(content.shapes[0].metadata!.pocket as { clearance: number }).clearance = 9

    expect((shapes[0].metadata!.pocket as { clearance: number }).clearance).toBe(0.25)
  })
})

describe('a pocket’s top edge', () => {
  it('is on its copies too, and changing one leaves the other', () => {
    const shapes = [rect('s1', 300, 300)]
    const content = copySelection([], shapes, ['s1'], noBin)!
    ;(content.shapes[0].metadata!.pocket as { edge: { size: number } }).edge.size = 4
    expect(shapes[0].metadata!.pocket).toEqual({ clearance: 0.25, edge: EDGE })
    expect(content.shapes[0].metadata!.pocket).toEqual({
      clearance: 0.25,
      edge: { ...EDGE, size: 4 }
    })
  })
})

describe('an item group', () => {
  const groups = [bin('a', 0, { childIds: ['s1', 's2'] })]
  const member = (id: string, x: number, groupId: string | null): LayoutShape => ({
    ...rect(id, x, 0, groupId),
    itemGroupId: 'g'
  })
  const shapes = [member('s1', 5, 'a'), member('s2', 25, 'a'), member('out', 300, null)]
  const from = {
    patterns: [],
    itemGroups: [{ id: 'g', name: 'Group 1', kind: 'pockets' as const, parentId: null }],
    options: { baseUnit: 42, shapeExtent: () => ({ width: 10, height: 10 }) }
  }

  it.each([
    ['all of it', ['s1', 's2', 'out'], ['g']],
    ['the bin it is in', ['a'], ['g']],
    ['some members', ['s1', 's2'], []]
  ])('is copied with %s, and no copy names one that is not', (_, selected, expected) => {
    const content = copySelection(groups, shapes, selected, noBin, from)!
    expect(content.itemGroups.map(({ id }) => id)).toEqual(expected)
    const named = content.shapes.flatMap(({ itemGroupId }) => itemGroupId ?? [])
    expect(named).toHaveLength(expected.length > 0 ? content.shapes.length : 0)
  })

  it('is not copied with a bin that has one of its members', () => {
    const [one, , out] = shapes
    const content = copySelection(groups, [one, out], ['a'], noBin, from)!
    expect(content.itemGroups).toEqual([])
    expect(content.shapes[0].itemGroupId).toBeUndefined()
  })
})

describe('planPaste', () => {
  const groups = [bin('a', 0, { childIds: ['s1'] }), bin('b', 126)]
  const shapes = [rect('s1', 5, -3, 'a'), rect('s2', 300, 300)]

  it('puts a pasted bin one unit to the right of every bin, with its shapes', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    const plan = planPaste(content, groups, GRID, 1, counter())

    // Bins end at x = 210, so the copy starts at 252: moved by 252.
    expect(plan.groups[0]).toMatchObject({ id: 'n1', x: 252, y: 84, childIds: [] })
    expect(plan.shapes[0]).toMatchObject({ id: 'n2', x: 47 + 252, y: 39, groupId: null })
    expect(plan.shapeGroup.get('n2')).toBe('n1')
  })

  it('keeps the arrangement of several pasted bins', () => {
    const content = copySelection(groups, shapes, ['a', 'b'], noBin)!
    const plan = planPaste(content, groups, GRID, 1, counter())

    expect(plan.groups.map((g) => g.x)).toEqual([252, 378])
  })

  it('pastes a bin where it was when no bin is left on the canvas', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    const plan = planPaste(content, [], GRID, 0, counter())

    expect(plan.groups[0].x).toBe(0)
    expect(plan.shapes[0]).toMatchObject({ x: 47, y: 39 })
  })

  it('pastes a cut bin back where it was when that space is still free', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    // Bin a was cut. Bin b is still there, and not in the way.
    const plan = planPaste(content, [groups[1]], GRID, 0, counter())

    expect(plan.groups[0].x).toBe(0)
    expect(plan.shapes[0]).toMatchObject({ x: 47, y: 39 })
  })

  it('moves a pasted bin clear when another bin has taken its place', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    const squatter = bin('c', 42)
    const plan = planPaste(content, [groups[1], squatter], GRID, 0, counter())

    // Bins end at x = 210, so the paste starts at 252.
    expect(plan.groups[0].x).toBe(252)
  })

  it('lets a pasted bin touch another without moving it', () => {
    const content = copySelection(groups, shapes, ['a'], noBin)!
    const neighbor = bin('c', 84)

    expect(planPaste(content, [neighbor], GRID, 0, counter()).groups[0].x).toBe(0)
  })

  it('goes on the grid as it is now, clear of bins that are still off it', () => {
    const grid = { size: 42, origin: { x: 3, y: -16 } }
    const old = bin('old', 420)
    const inLine = bin('in line', 3, { y: 68 })
    const copy = planPaste(copySelection([inLine], [], ['in line'], noBin)!, [old, inLine], grid, 1, counter()) // prettier-ignore
    // The old bin ends at 504. The first line of the grid at least a unit past that is 549.
    expect(copy.groups[0]).toMatchObject({ x: 549, y: 68 })
    // Copied while the grid was elsewhere, and there is room where it was.
    const content = copySelection([bin('a', 0)], [rect('s', 5, -3, 'a')], ['a'], noBin)!
    const back = planPaste(content, [old], grid, 1, counter())
    expect(back.groups[0]).toMatchObject({ x: 3, y: 68 })
    expect(back.shapes[0]).toMatchObject({ x: 50, y: 23 })
  })

  it('lets a pasted bin touch another, whatever the last digit of its place', () => {
    const content = copySelection([bin('a', 0)], [], ['a'], noBin)!
    const next = [bin('next', 84 - 1e-10)]
    expect(planPaste(content, next, GRID, 0, counter()).groups[0].x).toBe(0)
    expect(planPasteAt(content, next, GRID, { x: 42, y: 42 }, false, counter())).not.toBeNull()
  })

  it('does not invent a name for something that had none', () => {
    const unnamed = [bin('a', 0, { metadata: { widthUnits: 2 } })]
    const loose = [{ ...rect('s9', 300, 300), metadata: { pocket: { clearance: 0.25 } } }]
    const plan = planPaste(
      copySelection(unnamed, loose, ['a', 's9'], noBin)!,
      unnamed,
      GRID,
      1,
      counter()
    )

    expect(plan.groups[0].metadata).toEqual({ widthUnits: 2 })
    expect(plan.shapes[0].metadata).toEqual({ pocket: { clearance: 0.25 } })
  })

  it('moves a shape copied on its own a step further with each paste', () => {
    const content = copySelection(groups, shapes, ['s2'], noBin)!

    expect(planPaste(content, groups, GRID, 0, counter()).shapes[0]).toMatchObject({
      x: 300,
      y: 300
    })
    expect(planPaste(content, groups, GRID, 2, counter()).shapes[0]).toMatchObject({
      x: 300 + 2 * PASTE_OFFSET,
      y: 300 + 2 * PASTE_OFFSET
    })
    expect(planPaste(content, groups, GRID, 1, counter()).shapeGroup.size).toBe(0)
  })

  it('names copies so they can be told from the originals', () => {
    const content = copySelection(groups, shapes, ['a', 's2'], noBin)!
    const plan = planPaste(content, groups, GRID, 1, counter())

    expect(plan.groups[0].metadata!.name).toBe('Bin a copy')
    // In a copied bin the shape keeps its name. Beside its original it does not.
    expect(plan.shapes.map((s) => s.metadata!.name)).toEqual(['Rectangle s1', 'Rectangle s2 copy'])
    expect(
      planPaste(copySelection(plan.groups, [], ['n1'], noBin)!, [], GRID, 1, counter()).groups[0]
        .metadata!.name
    ).toBe('Bin a copy')
  })

  it('keeps names on the first paste after a cut', () => {
    const content = copySelection(groups, shapes, ['a', 's2'], noBin)!
    const plan = planPaste(content, [groups[1]], GRID, 0, counter())

    expect(plan.groups[0].metadata!.name).toBe('Bin a')
    expect(plan.shapes.map((s) => s.metadata!.name)).toEqual(['Rectangle s1', 'Rectangle s2'])
  })

  it('gives everything a new id', () => {
    const content = copySelection(groups, shapes, ['a', 'b', 's2'], noBin)!
    const plan = planPaste(content, groups, GRID, 1, counter())
    const ids = [...plan.groups, ...plan.shapes].map((item) => item.id)

    expect(new Set(ids).size).toBe(4)
    expect(ids.some((id) => ['a', 'b', 's1', 's2'].includes(id))).toBe(false)
  })
})

describe('a loose shape lying over a copied bin', () => {
  // Shape s3 is loose, its center over bin a; s2 is loose and over no bin.
  const groups = [bin('a', 0), bin('b', 126)]
  const shapes = [rect('s3', 60, 40), rect('s2', 300, 300)]
  const binUnder = (id: string): string | null => (id === 's3' ? 'a' : null)

  it('is copied as lying on that bin, only when the bin is copied too', () => {
    expect(copySelection(groups, shapes, ['a', 's3', 's2'], binUnder)!.liesOn).toEqual({ s3: 'a' })
    expect(copySelection(groups, shapes, ['s3'], binUnder)!.liesOn).toEqual({})
  })

  it('moves with the copy of the bin, and is marked as lying on it', () => {
    const content = copySelection(groups, shapes, ['a', 's3', 's2'], binUnder)!
    const plan = planPaste(content, groups, GRID, 1, counter())

    // Bins end at x = 210, so the copy of a starts at 252: s3 moves by 252, s2 by the offset.
    expect(plan.groups[0]).toMatchObject({ id: 'n1', x: 252 })
    expect(plan.shapes[0]).toMatchObject({ id: 'n2', x: 60 + 252, y: 40, groupId: null })
    // It keeps its name, as a shape in a pasted bin does; s2, pasted beside itself, doesn't.
    expect(plan.shapes[0].metadata?.name).toBe('Rectangle s3')
    expect(plan.shapes[1].metadata?.name).toBe('Rectangle s2 copy')
    expect(plan.shapes[1]).toMatchObject({ x: 300 + PASTE_OFFSET, y: 300 + PASTE_OFFSET })
    expect([...plan.liesOn]).toEqual([['n2', 'n1']])
    expect(plan.shapeGroup.size).toBe(0)
  })
})

describe('planPasteAt', () => {
  it('puts the middle of a copied shape at the point', () => {
    const content = copySelection([], [rect('s', 10, 20)], ['s'], noBin)!
    const plan = planPasteAt(content, [], GRID, { x: 100, y: 50 }, true, counter())!
    expect(plan.shapes[0]).toMatchObject({ x: 100, y: 50, groupId: null })
  })

  it('keeps several shapes arranged as they were, around the point', () => {
    const content = copySelection([], [rect('s', 0, 0), rect('t', 20, 10)], ['s', 't'], noBin)!
    const plan = planPasteAt(content, [], GRID, { x: 100, y: 100 }, true, counter())!
    expect(plan.shapes.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 90, y: 95 },
      { x: 110, y: 105 }
    ])
  })

  it('moves a bin by whole grid squares, with its pockets', () => {
    const groups = [bin('a', 0)]
    const content = copySelection(groups, [rect('s', 5, -5, 'a')], ['a'], noBin)!
    // The bin's middle is at (42, 42). The point is 110 right and 95 down of it.
    const plan = planPasteAt(content, groups, GRID, { x: 152, y: 137 }, true, counter())!
    expect(plan.groups[0]).toMatchObject({ x: 126, y: 168, width: 84, height: 84 })
    // The pocket was at (47, 37) on the canvas and moved the same 126 and 84.
    expect(plan.shapes[0]).toMatchObject({ x: 173, y: 121 })
    expect(plan.shapeGroup.get(plan.shapes[0].id)).toBe(plan.groups[0].id)
  })

  it('puts a bin on the grid as it is now', () => {
    const grid = { size: 42, origin: { x: 3, y: -16 } }
    const content = copySelection([bin('a', 0)], [rect('s', 5, -5, 'a')], ['a'], noBin)!
    const plan = planPasteAt(content, [], grid, { x: 152, y: 137 }, true, counter())!
    // Its corner would be at 110, 179: the nearest lines are 3 + 3 × 42 and -16 + 5 × 42.
    expect(plan.groups[0]).toMatchObject({ x: 129, y: 194 })
    expect(plan.shapes[0]).toMatchObject({ x: 176, y: 147 })
  })

  it('refuses when a pasted bin would land on another', () => {
    const groups = [bin('a', 0)]
    const content = copySelection(groups, [], ['a'], noBin)!
    expect(planPasteAt(content, groups, GRID, { x: 60, y: 42 }, true, counter())).toBeNull()
  })

  it('lets a pasted bin touch another', () => {
    const groups = [bin('a', 0)]
    const content = copySelection(groups, [], ['a'], noBin)!
    const plan = planPasteAt(content, groups, GRID, { x: 126, y: 42 }, true, counter())!
    expect(plan.groups[0].x).toBe(84)
  })

  it('names copies, and keeps names after a cut', () => {
    const content = copySelection([], [rect('s', 0, 0)], ['s'], noBin)!
    const copy = planPasteAt(content, [], GRID, { x: 5, y: 5 }, true, counter())!
    const cut = planPasteAt(content, [], GRID, { x: 5, y: 5 }, false, counter())!
    expect(copy.shapes[0].metadata?.name).toBe('Rectangle s copy')
    expect(cut.shapes[0].metadata?.name).toBe('Rectangle s')
  })
})

describe('patterns', () => {
  /** `count` copies along +X, 20 mm apart from center to center. */
  function row(id: string, sourceId: string, count = 3, name?: string): LayoutPattern {
    return {
      id,
      sourceId,
      groupId: null,
      axes: [
        {
          direction: { x: 1, y: 0 },
          count,
          spacing: { mode: 'pitch', value: 20, measure: 'center' }
        }
      ],
      ...(name === undefined ? {} : { name })
    }
  }
  const options = { baseUnit: 42, shapeExtent: () => ({ width: 10, height: 10 }) }
  // Shape s1 is in bin a and s2 is loose, each in a pattern. The one of s2 is in another.
  const groups = [bin('a', 0, { childIds: ['s1'] })]
  const shapes = [rect('s1', 5, -3, 'a'), rect('s2', 300, 300)]
  // The outer pattern is listed first, as a file may have it.
  const patterns = [row('outer', 'inner', 2), row('inner', 's2', 3, 'Row'), row('p1', 's1')]
  const copyOf = (selected: string[], under: BinUnder = noBin): ReturnType<typeof copySelection> =>
    copySelection(groups, shapes, selected, under, { patterns, itemGroups: [], options })

  it('are copied with their source and every pattern between, sources first', () => {
    const content = copyOf(['outer'])!
    expect(content.shapes.map((s) => s.id)).toEqual(['s2'])
    expect(content.patterns.map((p) => p.id)).toEqual(['inner', 'outer'])
  })

  it('are copied from the selected level in', () => {
    expect(copyOf(['inner'])!.patterns.map((p) => p.id)).toEqual(['inner'])
  })

  it('are copied with the bin they are in', () => {
    const content = copyOf(['a'])!
    expect(content.shapes.map((s) => s.id)).toEqual(['s1'])
    expect(content.patterns.map((p) => p.id)).toEqual(['p1'])
  })

  it('stay behind when only the source is copied', () => {
    expect(copyOf(['s2'])!.patterns).toEqual([])
  })

  it('are pasted as new patterns of the new copies', () => {
    const content = copyOf(['outer', 'a'])!
    expect(content.patterns.map((p) => p.id)).toEqual(['inner', 'outer', 'p1'])
    const plan = planPaste(content, groups, GRID, 1, counter())
    const [inBin, loose] = plan.shapes
    const [inner, outer, p1] = plan.patterns
    expect(p1.sourceId).toBe(inBin.id)
    expect(inner.sourceId).toBe(loose.id)
    expect(outer.sourceId).toBe(inner.id)
    const ids = [...plan.groups, ...plan.shapes, ...plan.patterns].map((item) => item.id)
    expect(new Set(ids).size).toBe(6)
    expect(ids.every((id) => /^n\d$/.test(id))).toBe(true)
    // The originals are not touched.
    expect(patterns[1].sourceId).toBe('s2')
  })

  it('are named as copies with their pocket, and keep their names after a cut', () => {
    const content = copyOf(['outer'])!
    const copied = planPaste(content, groups, GRID, 1, counter())
    expect(copied.shapes[0].metadata?.name).toBe('Rectangle s2 copy')
    expect(copied.patterns.map((p) => p.name)).toEqual(['Row copy', undefined])
    const cut = planPaste(content, groups, GRID, 0, counter())
    expect(cut.shapes[0]).toMatchObject({ x: 300, y: 300, metadata: { name: 'Rectangle s2' } })
    expect(cut.patterns.map((p) => p.name)).toEqual(['Row', undefined])
  })

  it('keep their names in a pasted bin, as its pockets do', () => {
    const content = copySelection(groups, shapes, ['a'], noBin, {
      patterns: [row('p1', 's1', 3, 'Sockets')],
      itemGroups: [],
      options
    })!
    expect(planPaste(content, groups, GRID, 1, counter()).patterns[0].name).toBe('Sockets')
  })

  it('lie on a copied bin by the middle of all their copies', () => {
    const asked: unknown[] = []
    const content = copyOf(['a', 'outer'], (...args) => {
      asked.push(args)
      return 'a'
    })!
    // Copies at 0, 20 and 40, and again 20 further: the middle is 30 from the source.
    expect(asked).toEqual([['s2', { x: 30, y: 0 }]])
    expect(content.liesOn).toEqual({ s2: 'a' })
    const plan = planPaste(content, groups, GRID, 1, counter())
    expect(plan.patterns.map((p) => p.name)).toContain('Row')
  })

  it('go with the middle of all their copies at the point', () => {
    const plan = planPasteAt(copyOf(['outer'])!, [], GRID, { x: 100, y: 50 }, true, counter())!
    expect(plan.shapes[0]).toMatchObject({ x: 70, y: 50 })
  })
})
