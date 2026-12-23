import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

const dialog = vi.hoisted(() => ({ showOpenDialog: vi.fn() }))
vi.mock('electron', () => ({ dialog }))

import { MAX_SVG_BYTES, openSvg } from '../import-handler'

const win = {} as BrowserWindow

describe('openSvg', () => {
  let dir: string
  let path: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'gfstudio-import-'))
    path = join(dir, 'wrench.svg')
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path] })
  })

  afterEach(() => rm(dir, { recursive: true }))

  it('gives the file chosen and its text', async () => {
    await writeFile(path, '<svg/>')
    expect(await openSvg(win)).toEqual({ success: true, data: { path, text: '<svg/>' } })
  })

  it('is cancelled when no file is chosen', async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await openSvg(win)).toEqual({ success: false, reason: 'cancelled' })
  })

  it('does not read a file over the limit', async () => {
    await writeFile(path, '<svg/>')
    await truncate(path, MAX_SVG_BYTES + 1)
    expect(await openSvg(win)).toEqual({ success: false, reason: 'too-large' })
  })

  it('gives the reason a file could not be read', async () => {
    expect(await openSvg(win)).toMatchObject({
      success: false,
      error: expect.stringContaining('ENOENT')
    })
  })
})
