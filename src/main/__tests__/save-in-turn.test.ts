import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { createEmptyProject } from '../../shared/types/project'
import type { OperationResult } from '../../shared/types/results'

interface Write {
  path: string
  name: string
  end: () => void
  fail: () => void
}

const mocks = vi.hoisted(() => ({
  writes: [] as Write[],
  showSaveDialog: vi.fn(),
  /** Ends once the list of recent projects is written. */
  recentWritten: Promise.resolve(),
  recentWrites: 0
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/user-data' },
  dialog: { showSaveDialog: mocks.showSaveDialog }
}))
// Every write of a project waits until the test ends it, as on a drive that doesn't answer.
vi.mock('fs/promises', () => ({
  readFile: async () => '[]',
  writeFile: (path: string, text: string) => {
    if (!path.endsWith('.gfstudio')) {
      mocks.recentWrites++
      return mocks.recentWritten
    }
    return new Promise<void>((resolve, reject) => {
      const { name } = JSON.parse(text).settings
      mocks.writes.push({ path, name, end: resolve, fail: () => reject(new Error('EIO')) })
    })
  }
}))

import { saveProject } from '../project-handler'

describe('saving while another save is being written', () => {
  const win = {} as BrowserWindow
  const { writes } = mocks
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
  const save = (name: string, path?: string): Promise<OperationResult<string>> =>
    saveProject(win, createEmptyProject(name), path)
  let share: string
  let desk: string

  let count = 0
  beforeEach(() => {
    writes.length = 0
    // One of its own for each test: a write left hanging holds up the next to that file.
    count++
    share = join('/share', `${count}.gfstudio`)
    desk = join('/desk', `${count}.gfstudio`)
  })

  it('writes to another file at once', async () => {
    void save('One', share)
    await settle()
    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: desk })
    const saving = save('Two')
    await settle()
    expect(writes.map(({ path }) => path)).toEqual([share, desk])
    writes[1].end()
    expect(await saving).toEqual({ success: true, data: desk })
  })

  it('writes to the same file one after the other, in the order asked', async () => {
    const sameFile = `/desk/../Share/${count}.gfstudio`
    const saves = [save('One', share), save('Two', share), save('Three', sameFile)]
    for (const names of [['One'], ['One', 'Two'], ['One', 'Two', 'Three']]) {
      await settle()
      expect(writes.map(({ name }) => name)).toEqual(names)
      writes.at(-1)!.end()
    }
    expect((await Promise.all(saves)).every(({ success }) => success)).toBe(true)
  })

  // Else the second could fail, having emptied the file, before the first says it is good.
  it('ends one save before it writes the next to the same file', async () => {
    let end = (): void => {}
    mocks.recentWritten = new Promise((resolve) => (end = resolve))
    const ended: string[] = []
    const first = save('One', share).then(() => ended.push('One'))
    const second = save('Two', share).then(() => ended.push('Two'))
    await settle()
    writes[0].end()
    await settle()
    expect(writes).toHaveLength(1)
    end()
    await first
    await settle()
    writes[1].fail()
    await second
    expect(ended).toEqual(['One', 'Two'])
  })

  it('writes the list of recent projects for one save at a time', async () => {
    let end = (): void => {}
    mocks.recentWritten = new Promise((resolve) => (end = resolve))
    mocks.recentWrites = 0
    const saves = [save('One', share), save('Two', desk)]
    await settle()
    for (const write of writes) write.end()
    await settle()
    expect(mocks.recentWrites).toBe(1)
    end()
    await Promise.all(saves)
    expect(mocks.recentWrites).toBe(2)
  })

  it('goes on after a write that fails', async () => {
    const first = save('One', share)
    const second = save('Two', share)
    await settle()
    writes[0].fail()
    expect(await first).toMatchObject({ success: false, error: 'EIO' })
    await settle()
    writes[1].end()
    expect(await second).toMatchObject({ success: true })
  })
})
