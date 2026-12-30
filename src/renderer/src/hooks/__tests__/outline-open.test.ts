import { afterEach, describe, expect, it } from 'vitest'
import { useOutlineOpen } from '../useOutlineOpen'

const closed = (): string[] => [...useOutlineOpen.getState().closed].sort()
const { toggle, open, reveal, reset } = useOutlineOpen.getState()

afterEach(() => {
  reset()
  useOutlineOpen.setState({ rowsOver: null })
})

describe('which rows of the outline are closed', () => {
  it('is none to start with: a row is open unless it was closed', () => {
    expect(closed()).toEqual([])
    expect(useOutlineOpen.getState().closed.has('a bin added just now')).toBe(false)
  })

  it('closes an open row and opens a closed one, each on its own', () => {
    toggle('a')
    toggle('b')
    expect(closed()).toEqual(['a', 'b'])
    toggle('a')
    expect(closed()).toEqual(['b'])
    toggle('a')
    expect(closed()).toEqual(['a', 'b'])
  })

  it('keeps an id closed while nothing asks for it, as while its row is gone', () => {
    toggle('deleted')
    toggle('other')
    toggle('other')
    open(['another'])
    expect(closed()).toEqual(['deleted'])
  })

  it('opens the rows it is told to, and leaves the rest', () => {
    for (const id of ['a', 'b', 'c']) toggle(id)
    open(['a', 'c', 'never closed'])
    expect(closed()).toEqual(['b'])
  })

  it('is the same set when opening rows that are open, so nothing is drawn again', () => {
    toggle('a')
    const before = useOutlineOpen.getState().closed
    open(['b'])
    open([])
    expect(useOutlineOpen.getState().closed).toBe(before)
    open(['a'])
    expect(useOutlineOpen.getState().closed).not.toBe(before)
  })

  it('is a new set on every change, so what reads it is drawn again', () => {
    const before = useOutlineOpen.getState().closed
    toggle('a')
    expect(useOutlineOpen.getState().closed).not.toBe(before)
    expect([...before]).toEqual([])
  })

  it('opens every row again on reset, as for a project put in place', () => {
    toggle('a')
    toggle('b')
    reset()
    expect(closed()).toEqual([])
  })

  it('reveals a row by opening the rows it is under, and says whether any was closed', () => {
    const over: Record<string, string[]> = { pocket: ['bin', 'group'], bin: [] }
    useOutlineOpen.setState({ rowsOver: (id) => over[id] ?? null })
    for (const id of ['bin', 'group', 'other']) toggle(id)
    expect(reveal('pocket')).toBe(true)
    expect(closed()).toEqual(['other'])
    // They are open now, so nothing changes.
    const before = useOutlineOpen.getState().closed
    expect(reveal('pocket')).toBe(false)
    expect(useOutlineOpen.getState().closed).toBe(before)
  })

  it('reveals nothing for a row under none, an id with no row, or with nothing listing rows', () => {
    useOutlineOpen.setState({ rowsOver: (id) => (id === 'bin' ? [] : null) })
    toggle('bin')
    expect(reveal('bin'), 'the row itself stays closed').toBe(false)
    expect(reveal('a baseplate')).toBe(false)
    useOutlineOpen.setState({ rowsOver: null })
    expect(reveal('bin')).toBe(false)
    expect(closed()).toEqual(['bin'])
  })
})
