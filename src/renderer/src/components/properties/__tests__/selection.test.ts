import { describe, expect, it } from 'vitest'
import type { LayoutEngine } from '@/layout-engine/interface'
import { itemsKind, readSelection } from '../selection'

/**
 * An engine where an id says what the item is: `bin 1` is a bin, `shape 1` a shape, `pattern 1` a
 * pattern and `plate 1` a baseplate. `grouped` are the members of its one item group, if any.
 */
function engineWith(grouped: string[] = []): LayoutEngine {
  const is = (kind: string, id: string): { id: string } | undefined =>
    id.startsWith(kind) ? { id } : undefined
  const bin = { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
  return {
    getGroup: (id: string) => is('bin', id) && { id, metadata: bin },
    getShape: (id: string) => is('shape', id),
    getPattern: (id: string) => is('pattern', id),
    getBaseplate: (id: string) => is('plate', id),
    getItemGroups: () => (grouped.length > 0 ? [{ id: 'group', kind: 'pockets' }] : []),
    getItemGroupOf: (id: string) => (grouped.includes(id) ? 'group' : null),
    getItemGroupMembers: () => grouped
  } as unknown as LayoutEngine
}

/** What the panel shows for these: the kinds of selection they are, in the panel's order. */
function kinds(ids: string[], grouped?: string[]): string[] {
  const selection = readSelection(engineWith(grouped), ids, null)
  if (!selection) return []
  return [
    selection.pattern && 'pattern',
    selection.baseplates.length > 0 && 'baseplates',
    selection.itemGroup && 'group',
    itemsKind(selection)
  ].filter((kind) => typeof kind === 'string')
}

describe('the kind of selection the properties panel shows', () => {
  it('is none when nothing with properties is selected', () => {
    expect(kinds([])).toEqual([])
    expect(kinds(['pattern 1', 'pattern 2'])).toEqual([])
  })

  it('is the pattern for one pattern on its own', () => {
    expect(kinds(['pattern 1'])).toEqual(['pattern'])
    expect(readSelection(engineWith(), ['pattern 1'], null)).toMatchObject({
      pattern: { id: 'pattern 1' },
      patterns: 0
    })
  })

  it('is the baseplates when any are selected', () => {
    expect(kinds(['plate 1'])).toEqual(['baseplates'])
    expect(kinds(['plate 1', 'plate 2'])).toEqual(['baseplates'])
  })

  it('is bins for one bin or several', () => {
    expect(kinds(['bin 1'])).toEqual(['bins'])
    expect(kinds(['bin 1', 'bin 2'])).toEqual(['bins'])
  })

  it('is shapes for one shape or several, with any patterns among them', () => {
    expect(kinds(['shape 1'])).toEqual(['shapes'])
    expect(kinds(['shape 1', 'shape 2'])).toEqual(['shapes'])
    expect(kinds(['shape 1', 'pattern 1'])).toEqual(['shapes'])
    expect(readSelection(engineWith(), ['shape 1', 'pattern 1'], null)).toMatchObject({
      shapes: [{ id: 'shape 1' }],
      patterns: 1
    })
  })

  it('is mixed for bins with shapes or patterns', () => {
    expect(kinds(['bin 1', 'shape 1'])).toEqual(['mixed'])
    expect(kinds(['bin 1', 'pattern 1'])).toEqual(['mixed'])
    expect(kinds(['bin 1', 'bin 2', 'shape 1', 'pattern 1'])).toEqual(['mixed'])
  })

  it('has the group above its members when all of a group is selected', () => {
    const members = ['shape 1', 'shape 2']
    expect(kinds(members, members)).toEqual(['group', 'shapes'])
    expect(kinds(['shape 1'], members)).toEqual(['shapes'])
    expect(kinds([...members, 'shape 3'], members)).toEqual(['shapes'])
  })

  it('is the group alone for a group of patterns', () => {
    const members = ['pattern 1', 'pattern 2']
    expect(kinds(members, members)).toEqual(['group'])
  })
})
