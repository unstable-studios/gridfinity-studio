import { describe, expect, it } from 'vitest'
import type { LayoutEngine } from '@/layout-engine/interface'
import { DRAWER_ID } from '../../../../../shared/baseplates'
import type { DrawerData } from '../../../../../shared/baseplates'
import { itemsKind, readSelection } from '../selection'

const DRAWER: DrawerData = { x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 }

/**
 * An engine where an id says what the item is: `bin 1` is a bin, `shape 1` a shape, `pattern 1` a
 * pattern and `plate 1` a baseplate. `grouped` are the members of its one item group, if any,
 * and `drawer` is its drawer.
 */
function engineWith(grouped: string[] = [], drawer: DrawerData | null = DRAWER): LayoutEngine {
  const is = (kind: string, id: string): { id: string } | undefined =>
    id.startsWith(kind) ? { id } : undefined
  const bin = { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
  return {
    getGroup: (id: string) => is('bin', id) && { id, metadata: bin },
    getShape: (id: string) => is('shape', id),
    getPattern: (id: string) => is('pattern', id),
    getBaseplate: (id: string) => is('plate', id),
    getDrawer: () => drawer,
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
    selection.drawer && 'drawer',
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

  it('is the drawer when the drawer is what is selected', () => {
    expect(kinds([DRAWER_ID])).toEqual(['drawer'])
    expect(readSelection(engineWith(), [DRAWER_ID], null)).toEqual({
      ids: [DRAWER_ID],
      enteredGroup: null,
      pattern: undefined,
      drawer: DRAWER,
      baseplates: [],
      itemGroup: null,
      bins: [],
      shapes: [],
      patterns: 0
    })
    // Nothing else is: the drawer is never among what a baseplate, a bin or a shape gives.
    for (const id of ['plate 1', 'bin 1', 'shape 1', 'pattern 1']) {
      expect(readSelection(engineWith(), [id], null)?.drawer, id).toBeNull()
    }
  })

  it('is none for the drawer’s id once the drawer is gone', () => {
    expect(readSelection(engineWith([], null), [DRAWER_ID], null)).toBeNull()
  })

  it('is neither bins, shapes nor mixed for the drawer, so it is not joined or arranged', () => {
    expect(itemsKind(readSelection(engineWith(), [DRAWER_ID], null)!)).toBeNull()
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
