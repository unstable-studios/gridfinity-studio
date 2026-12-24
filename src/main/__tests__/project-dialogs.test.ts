import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { createEmptyProject } from '../../shared/types/project'

const electron = vi.hoisted(() => ({
  userData: '',
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() }
}))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  dialog: electron.dialog
}))

import { loadProject, saveProject } from '../project-handler'

// A dialog with a parent window blocks it, so the project can't change while it is up.
describe('project dialogs', () => {
  const win = {} as BrowserWindow
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'gfstudio-dialogs-'))
    electron.userData = dir
    file = join(dir, 'drawer.gfstudio')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('attaches the save dialog to the window', async () => {
    electron.dialog.showSaveDialog.mockResolvedValue({ canceled: false, filePath: file })

    const result = await saveProject(win, createEmptyProject('Drawer'))

    expect(result).toEqual({ success: true, data: file })
    expect(electron.dialog.showSaveDialog).toHaveBeenCalledWith(win, expect.anything())
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ settings: { name: 'Drawer' } })
  })

  it('attaches the open dialog to the window', async () => {
    await writeFile(file, JSON.stringify(createEmptyProject('Drawer')))
    electron.dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [file] })

    const result = await loadProject(win)

    expect(result.data?.filePath).toBe(file)
    expect(electron.dialog.showOpenDialog).toHaveBeenCalledWith(win, expect.anything())
  })
})
