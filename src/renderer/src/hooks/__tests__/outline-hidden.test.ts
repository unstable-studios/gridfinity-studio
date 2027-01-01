// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Module = typeof import('../useOutlineHidden')

const KEY = 'gridfinity-studio:outline-hidden'

/** The module as it is when the app starts: nothing read from storage yet. */
async function freshModule(): Promise<Module> {
  vi.resetModules()
  return import('../useOutlineHidden')
}

beforeEach(() => localStorage.clear())

describe('the stored choice', () => {
  it('is shown when nothing is stored', async () => {
    const { readOutlineHidden, useOutlineHidden } = await freshModule()
    expect(readOutlineHidden()).toBe(false)
    expect(useOutlineHidden.getState().hidden).toBe(false)
  })

  it('is read as it was written', async () => {
    const { readOutlineHidden, writeOutlineHidden } = await freshModule()
    writeOutlineHidden(true)
    expect(localStorage.getItem(KEY)).toBe('true')
    expect(readOutlineHidden()).toBe(true)
    writeOutlineHidden(false)
    expect(localStorage.getItem(KEY)).toBe('false')
    expect(readOutlineHidden()).toBe(false)
  })

  it.each(['', '1', 'yes', 'TRUE', 'null', '{"hidden":true}'])(
    'is shown for %j, which the app never writes',
    async (stored) => {
      localStorage.setItem(KEY, stored)
      const { readOutlineHidden, useOutlineHidden } = await freshModule()
      expect(readOutlineHidden()).toBe(false)
      expect(useOutlineHidden.getState().hidden).toBe(false)
    }
  )

  it('is shown when storage cannot be read, and a write that fails throws nothing', async () => {
    const { readOutlineHidden, writeOutlineHidden } = await freshModule()
    const broken = {
      getItem: (): string => {
        throw new Error('no storage')
      },
      setItem: (): void => {
        throw new Error('no storage')
      }
    }
    expect(readOutlineHidden(broken)).toBe(false)
    expect(() => writeOutlineHidden(true, broken)).not.toThrow()
  })
})

describe('hiding and showing', () => {
  it('starts hidden in the session after it was hidden, and shown after it was shown', async () => {
    const first = await freshModule()
    first.useOutlineHidden.getState().setHidden(true)
    expect(first.useOutlineHidden.getState().hidden).toBe(true)

    const second = await freshModule()
    expect(second.useOutlineHidden.getState().hidden).toBe(true)
    second.useOutlineHidden.getState().setHidden(false)

    const third = await freshModule()
    expect(third.useOutlineHidden.getState().hidden).toBe(false)
  })

  it('holds until the app is closed when storage cannot be written', async () => {
    const { useOutlineHidden } = await freshModule()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    try {
      useOutlineHidden.getState().setHidden(true)
      expect(useOutlineHidden.getState().hidden).toBe(true)
    } finally {
      setItem.mockRestore()
    }
  })

  it('says each change, whatever made it, and nothing before the first', async () => {
    const { useOutlineHidden, OUTLINE_HIDDEN_TEXT, OUTLINE_SHOWN_TEXT } = await freshModule()
    const { setHidden, show } = useOutlineHidden.getState()
    const said = (): string => useOutlineHidden.getState().said
    expect(said()).toBe('')

    setHidden(true)
    expect(said()).toBe(OUTLINE_HIDDEN_TEXT)
    setHidden(false)
    expect(said()).toBe(OUTLINE_SHOWN_TEXT)
    setHidden(true)
    expect(said()).toBe(OUTLINE_HIDDEN_TEXT)
    show()
    expect(said()).toBe(OUTLINE_SHOWN_TEXT)
  })

  it('says nothing of the state the app starts in', async () => {
    localStorage.setItem(KEY, 'true')
    const { useOutlineHidden } = await freshModule()
    expect(useOutlineHidden.getState()).toMatchObject({ hidden: true, said: '' })
  })

  it('changes and says nothing when it is so already', async () => {
    const { useOutlineHidden } = await freshModule()
    const { setHidden, show } = useOutlineHidden.getState()
    // Shown already: a command that needs it in view says nothing.
    show()
    expect(useOutlineHidden.getState()).toMatchObject({ hidden: false, said: '' })
    expect(localStorage.getItem(KEY)).toBeNull()

    setHidden(true)
    useOutlineHidden.setState({ said: '' })
    setHidden(true)
    expect(useOutlineHidden.getState(), 'hidden already').toMatchObject({ hidden: true, said: '' })
  })

  it('is shown by a command that works in it, which says so', async () => {
    const { useOutlineHidden, OUTLINE_SHOWN_TEXT } = await freshModule()
    useOutlineHidden.getState().setHidden(true)
    useOutlineHidden.getState().show()
    expect(useOutlineHidden.getState()).toMatchObject({ hidden: false, said: OUTLINE_SHOWN_TEXT })
    expect(localStorage.getItem(KEY)).toBe('false')
  })
})
