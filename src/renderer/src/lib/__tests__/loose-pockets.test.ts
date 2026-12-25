import { describe, expect, it } from 'vitest'
import { looseSelectionText, loosePocketsText } from '../loose-pockets'
import type { LayoutShape } from '@/layout-engine/types'

const pocket = (groupId: string | null): LayoutShape =>
  ({ id: 'a', type: 'rect', groupId }) as unknown as LayoutShape
const [loose, held] = [pocket(null), pocket('bin')]

describe('looseSelectionText', () => {
  it('says which of the selected pockets are not cut', () => {
    expect(looseSelectionText([])).toBeNull()
    expect(looseSelectionText([held, held])).toBeNull()
    expect(looseSelectionText([loose])).toBe('In no bin, so it isn’t cut.')
    expect(looseSelectionText([loose, loose])).toBe('In no bin, so they aren’t cut.')
    expect(looseSelectionText([loose, held])).toBe('1 of 2 is in no bin, so it isn’t cut.')
    expect(looseSelectionText([loose, held, loose])).toBe(
      '2 of 3 are in no bin, so they aren’t cut.'
    )
  })
})

describe('loosePocketsText', () => {
  it('counts the pockets in no bin', () => {
    expect(loosePocketsText(0)).toBeNull()
    expect(loosePocketsText(1)).toMatch(/^1 pocket is in no bin/)
    expect(loosePocketsText(1200)).toMatch(/^1,200 pockets are in no bin/)
  })
})
