import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import JSZip from 'jszip'
import { StudioApp, readWhenComplete } from './app'
import type { SavedProject } from './app'

type LibraryProject = SavedProject & {
  layoutSnapshot: SavedProject['layoutSnapshot'] & {
    patterns: Array<{ sourceId: string; axes: Array<{ count: number }> }>
  }
}

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/**
 * Select the bin by its row, which is under the Outline tab, and come back to the Library tab,
 * which is as it was left.
 */
async function selectBinFromLibrary(row: Locator): Promise<void> {
  await app.leftTab('outline').click()
  await app.expectLeftTab('outline')
  await row.click()
  await app.expectRowSelected(row)
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
}

/** The corners of the pocket floors in an exported 3MF, `depth` below a 3-unit bin's 21 mm top. */
async function floorCorners(file: string, depth: number): Promise<number> {
  return readWhenComplete(file, async (bytes) => {
    const zip = await JSZip.loadAsync(bytes)
    const model = Object.keys(zip.files).find((name) => name.endsWith('.model'))
    if (!model) throw new Error('3MF has no .model part')
    const xml = await zip.file(model)!.async('string')
    const heights = [...xml.matchAll(/<vertex [^>]*z="([^"]+)"/g)].map((m) => Number(m[1]))
    return heights.filter((z) => Math.abs(z - (21 - depth)) < 1e-3).length
  })
}

test('add a pocket from the library, fill a bin, undo each, and export what Design shows', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'library.gfstudio')
  await app.startProject()
  await app.addBin(1, 1)
  await app.expectBinCount(1)

  // The bin's right-click menu shows the Library tab, with the keyboard on the picked row.
  const row = app.binRows
  await row.click({ button: 'right' })
  await app.menuItem('addPocketFromLibrary').click()
  await app.expectLeftTab('library')
  await expect(app.libraryRow('AAA')).toBeFocused()
  await app.expectLibraryPicked('AAA')

  // Chosen by keyboard: type to the item, and it is picked as the keyboard comes to it.
  await page.keyboard.type('1/4')
  await expect(app.libraryRow('1/4 in hex bit')).toBeFocused()
  await app.expectLibraryPicked('1/4 in hex bit')
  // Enter changes nothing: the item is picked already.
  await page.keyboard.press('Enter')
  await expect(app.libraryRow('1/4 in hex bit')).toBeFocused()
  await app.expectLibraryPicked('1/4 in hex bit')
  await app.expectShapeCount(0)

  const sidebar: Locator = app.leftPanel.first()
  await sidebar.getByRole('button', { name: 'Add pocket', exact: true }).click()
  await app.expectShapeCount(1)
  let saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.shapes[0]).toMatchObject({
    type: 'polygon',
    metadata: { name: '1/4 in hex bit 1', pocket: { clearance: 0.25, depth: 12 } }
  })
  await app.menu('undo')
  await app.expectShapeCount(0)

  // Fill: the button says how many, and they are one pocket and one pattern. Spaced wide, so
  // there are few to draw: CI draws Preview in software. The tab kept the item while the bin
  // was selected under Outline.
  await selectBinFromLibrary(row)
  await app.expectLibraryPicked('1/4 in hex bit')
  await sidebar.getByRole('radio', { name: 'Fill bin' }).click()
  await expect(sidebar.getByRole('button', { name: 'Add 16 pockets', exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: /^Minimum spacing, / }).click()
  const spacing = sidebar.getByRole('textbox', { name: 'Minimum spacing', exact: true })
  await spacing.fill('4')
  await spacing.press('Enter')
  const count = 9
  await sidebar.getByRole('button', { name: `Add ${count} pockets`, exact: true }).click()
  await app.expectShapeCount(1)
  // The panel has a place for what it says of the outline too, empty here: this is the library's.
  await expect(sidebar.getByRole('status').filter({ hasText: /\S/ })).toHaveText(
    'This bin has pockets. Use One or Grid.'
  )
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.patterns).toHaveLength(1)
  const { axes } = saved.layoutSnapshot.patterns[0]
  expect(axes.reduce((copies, axis) => copies * axis.count, 1)).toBe(count)

  // Preview cuts them with nothing to warn about, and the file has a floor for each.
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  const model = join(app.dir, 'library.3mf')
  await app.stubSaveDialog(model)
  await app.exportAs('3MF')
  const corners = await floorCorners(model, 12)
  expect(corners).toBeGreaterThanOrEqual(6 * count)
  expect(corners % count, 'every copy is cut alike').toBe(0)

  // One undo takes them all away.
  await app.switchTo('layout')
  await app.menu('undo')
  await app.expectShapeCount(0)
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.patterns).toEqual([])
})

test('Backspace and Delete on a list or number field leave the selection', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await app.selectTool('rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)
  await app.selectTool('select')
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  const row = app.binRows
  const item = app.libraryRow('AA')
  /** Press both keys, and find the bin still there and selected. */
  const pressBoth = async (): Promise<void> => {
    for (const key of ['Backspace', 'Delete']) {
      await page.keyboard.press(key)
      await app.expectRowSelected(row)
    }
  }

  // The list keeps the focus once an item is picked.
  await row.click({ button: 'right' })
  await app.menuItem('addPocketFromLibrary').click()
  await app.expectLeftTab('library')
  await item.click()
  await app.expectLibraryPicked('AA')
  await expect(item).toBeFocused()
  await pressBoth()

  // A click on the canvas takes the keyboard from it: Delete removes what was clicked.
  await page.mouse.click(850, 205)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)

  // Enter leaves the focus on a number field.
  await selectBinFromLibrary(row)
  const spacing = app.leftPanel.getByRole('button', { name: /^Minimum spacing, / })
  await app.leftPanel.getByRole('radio', { name: 'Fill bin' }).click()
  await spacing.click()
  await page.keyboard.press('Enter')
  await expect(spacing).toBeFocused()
  await pressBoth()

  // A button leaves the keys to the canvas, so a click in the sidebar and Delete still work.
  // The bins are counted under Outline.
  await app.leftPanel.getByRole('radio', { name: 'One', exact: true }).click()
  await page.keyboard.press('Delete')
  await app.leftTab('outline').click()
  await app.expectBinCount(0)
  await app.menu('undo')
  await app.expectBinCount(1)
  // A tab is a button too: with the keyboard on it, Delete removes what is selected.
  await row.click()
  await app.leftTab('library').click()
  await expect(app.leftTab('library')).toBeFocused()
  await page.keyboard.press('Delete')
  await app.leftTab('outline').click()
  await app.expectBinCount(0)
  await app.menu('undo')
  await app.expectBinCount(1)
  await row.click()
  await page.keyboard.press('Backspace')
  await app.expectBinCount(0)
})

test('Delete removes a shape clicked while a number is being typed', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  for (const x of [640, 740, 840]) {
    await app.selectTool('rectangle')
    await app.drag({ x, y: 180 }, { x: x + 60, y: 230 })
  }
  await app.expectShapeCount(3)
  await app.selectTool('select')
  const row = (name: string): Locator => app.row(name)
  const typeWidth = async (): Promise<void> => {
    await row('Rectangle 1').click()
    await app.properties.getByRole('button', { name: /^Width, / }).click()
    await page.keyboard.type('20')
  }

  // On the canvas, then in the sidebar.
  await typeWidth()
  await page.mouse.click(870, 205)
  await app.expectRowSelected(row('Rectangle 3'))
  await page.keyboard.press('Delete')
  await app.expectShapeCount(2)
  await typeWidth()
  await row('Rectangle 2').click()
  await app.expectRowSelected(row('Rectangle 2'))
  await page.keyboard.press('Delete')
  await app.expectShapeCount(1)
  await expect(row('Rectangle 1')).toBeVisible()
})
