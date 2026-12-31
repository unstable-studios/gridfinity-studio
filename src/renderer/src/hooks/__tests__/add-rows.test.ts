// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Module = typeof import('../useAddRows')

/** The module as it is when the app starts: nothing read from storage yet. */
async function freshModule(): Promise<Module> {
  vi.resetModules()
  return import('../useAddRows')
}

const FIRST_SIZE = { widthUnits: 2, depthUnits: 2 }

beforeEach(() => localStorage.clear())

describe('addRowOpen', () => {
  it('is open in an empty project until the person says otherwise', async () => {
    const { addRowOpen } = await freshModule()
    expect(addRowOpen('bin', { chosen: null, used: false }, 0)).toBe(true)
    expect(addRowOpen('bin', { chosen: false, used: false }, 0)).toBe(false)
  })

  it('is closed once there are bins, unless the person opened it', async () => {
    const { addRowOpen } = await freshModule()
    expect(addRowOpen('bin', { chosen: null, used: false }, 3)).toBe(false)
    expect(addRowOpen('bin', { chosen: true, used: false }, 3)).toBe(true)
  })

  it('stays open while bins are being added from it', async () => {
    const { addRowOpen } = await freshModule()
    expect(addRowOpen('bin', { chosen: null, used: true }, 3)).toBe(true)
    // Closing it by its title still closes it.
    expect(addRowOpen('bin', { chosen: false, used: true }, 3)).toBe(false)
  })

  it('is closed for baseplates until the person opens it, with none too', async () => {
    const { addRowOpen } = await freshModule()
    expect(addRowOpen('baseplate', { chosen: null, used: false }, 0)).toBe(false)
    expect(addRowOpen('baseplate', { chosen: null, used: false }, 3)).toBe(false)
    expect(addRowOpen('baseplate', { chosen: true, used: false }, 0)).toBe(true)
    expect(addRowOpen('baseplate', { chosen: true, used: true }, 3)).toBe(true)
    expect(addRowOpen('baseplate', { chosen: false, used: true }, 3)).toBe(false)
  })
})

describe('what is kept', () => {
  it('starts with no choice, nothing used and 2 × 2, for both rows', async () => {
    const { useAddRows } = await freshModule()
    const start = { chosen: null, used: false, size: FIRST_SIZE }
    expect(useAddRows.getState().rows).toEqual({ bin: start, baseplate: start })
  })

  it('keeps a choice made by the title for the next session', async () => {
    const first = await freshModule()
    first.useAddRows.getState().choose('bin', false)
    const next = await freshModule()
    expect(next.useAddRows.getState().rows.bin).toEqual({
      chosen: false,
      used: false,
      size: FIRST_SIZE
    })
  })

  it('keeps each row’s choice apart, Baseplates’ for the next session as Bins’', async () => {
    const first = await freshModule()
    first.useAddRows.getState().choose('baseplate', true)
    expect(first.useAddRows.getState().rows.bin.chosen).toBeNull()
    expect(first.useAddRows.getState().rows.baseplate.chosen).toBe(true)
    const next = await freshModule()
    expect(next.useAddRows.getState().rows.bin.chosen).toBeNull()
    expect(next.useAddRows.getState().rows.baseplate.chosen).toBe(true)
  })

  it('does not keep "used" for the next session: a 30-bin project opens with it closed', async () => {
    const first = await freshModule()
    first.useAddRows.getState().added('bin', FIRST_SIZE)
    expect(first.useAddRows.getState().rows.bin).toEqual({
      chosen: null,
      used: true,
      size: FIRST_SIZE
    })
    // Still used after the sidebar is rebuilt in the same session: the store is what holds it.
    expect(first.useAddRows.getState().rows.bin.used).toBe(true)
    const next = await freshModule()
    expect(next.useAddRows.getState().rows.bin).toEqual({
      chosen: null,
      used: false,
      size: FIRST_SIZE
    })
    expect(next.addRowOpen('bin', next.useAddRows.getState().rows.bin, 30)).toBe(false)
  })

  it('keeps the last size added for each row, until the app is closed', async () => {
    const first = await freshModule()
    first.useAddRows.getState().added('bin', { widthUnits: 3, depthUnits: 7 })
    expect(first.useAddRows.getState().rows.bin.size).toEqual({ widthUnits: 3, depthUnits: 7 })
    expect(first.useAddRows.getState().rows.baseplate.size).toEqual(FIRST_SIZE)
    first.useAddRows.getState().added('baseplate', { widthUnits: 10, depthUnits: 4 })
    first.useAddRows.getState().added('bin', { widthUnits: 1, depthUnits: 1 })
    expect(first.useAddRows.getState().rows.bin.size).toEqual({ widthUnits: 1, depthUnits: 1 })
    expect(first.useAddRows.getState().rows.baseplate.size).toEqual({
      widthUnits: 10,
      depthUnits: 4
    })
    // Nothing of it is written anywhere.
    expect(Object.keys(localStorage)).toEqual([])
    const next = await freshModule()
    expect(next.useAddRows.getState().rows.bin.size).toEqual(FIRST_SIZE)
    expect(next.useAddRows.getState().rows.baseplate.size).toEqual(FIRST_SIZE)
  })

  it('holds a choice for the session when storage cannot be written', async () => {
    const { useAddRows } = await freshModule()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    useAddRows.getState().choose('bin', true)
    expect(useAddRows.getState().rows.bin.chosen).toBe(true)
    setItem.mockRestore()
  })

  it('reads anything else in storage as no choice', async () => {
    localStorage.setItem('gridfinity-studio:add-bin-open', 'maybe')
    const { useAddRows } = await freshModule()
    expect(useAddRows.getState().rows.bin.chosen).toBeNull()
  })
})
