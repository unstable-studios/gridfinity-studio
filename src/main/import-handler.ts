import { dialog } from 'electron'
import { readFile, stat } from 'fs/promises'
import type { BrowserWindow } from 'electron'
import type { OperationResult } from '../shared/types/results'
import type { SvgFile } from '../shared/types/import'

/** The largest SVG that is read. Its text is parsed whole, so this keeps that short. */
export const MAX_SVG_BYTES = 10 * 1024 * 1024

/** Ask for an SVG file and read its text. What is in it is not looked at here. */
export async function openSvg(win: BrowserWindow): Promise<OperationResult<SvgFile>> {
  try {
    const result = await dialog.showOpenDialog(win, {
      title: 'Import SVG',
      filters: [{ name: 'SVG files', extensions: ['svg'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, reason: 'cancelled' }
    }
    const path = result.filePaths[0]
    if ((await stat(path)).size > MAX_SVG_BYTES) return { success: false, reason: 'too-large' }
    return { success: true, data: { path, text: await readFile(path, 'utf-8') } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}
