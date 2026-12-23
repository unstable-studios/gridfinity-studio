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
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await app.expectBinCount(1)

  // The bin's right-click menu opens the section, with the keyboard on the item.
  const row = page.locator('aside [data-bin-row]')
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add pocket from library…' }).click()
  const item = page.getByRole('combobox', { name: 'Item' })
  await expect(item).toBeFocused()

  // Chosen by keyboard: open the list, type to the item, take it.
  await page.keyboard.press('Enter')
  await expect(page.getByRole('option', { name: 'AAA', exact: true })).toBeFocused()
  await page.keyboard.type('1/4')
  await expect(page.getByRole('option', { name: '1/4 in hex bit' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(item).toHaveText('1/4 in hex bit')

  const sidebar: Locator = page.locator('aside').first()
  await sidebar.getByRole('button', { name: 'Add pocket', exact: true }).click()
  await app.expectShapeCount(1)
  let saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.shapes[0]).toMatchObject({
    type: 'polygon',
    metadata: { name: '1/4 in hex bit 1', pocket: { clearance: 0.25, depth: 12 } }
  })
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)

  // Fill: the button says how many, and they are one pocket and one pattern. Spaced wide, so
  // there are few to draw: CI draws Preview in software.
  await row.click()
  await sidebar.getByRole('radio', { name: 'Fill bin' }).click()
  await expect(sidebar.getByRole('button', { name: 'Add 16 pockets', exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: /^Minimum spacing, / }).click()
  const spacing = sidebar.getByRole('textbox', { name: 'Minimum spacing', exact: true })
  await spacing.fill('4')
  await spacing.press('Enter')
  const count = 9
  await sidebar.getByRole('button', { name: `Add ${count} pockets`, exact: true }).click()
  await app.expectShapeCount(1)
  await expect(sidebar.getByRole('status')).toHaveText('This bin has pockets. Use One or Grid.')
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.patterns).toHaveLength(1)
  const { axes } = saved.layoutSnapshot.patterns[0]
  expect(axes.reduce((copies, axis) => copies * axis.count, 1)).toBe(count)

  // Preview cuts them with nothing to warn about, and the file has a floor for each.
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  const model = join(app.dir, 'library.3mf')
  await app.stubSaveDialog(model)
  await app.exportAs('3MF')
  const corners = await floorCorners(model, 12)
  expect(corners).toBeGreaterThanOrEqual(6 * count)
  expect(corners % count, 'every copy is cut alike').toBe(0)

  // One undo takes them all away.
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.patterns).toEqual([])
})

test('Backspace and Delete on a list or number field leave the selection', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)
  await app.selectTool('Select')
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await app.expectBinCount(1)
  const row = page.locator('aside [data-bin-row]')
  const item = page.getByRole('combobox', { name: 'Item' })
  /** Press both keys, and find the bin still there and selected. */
  const pressBoth = async (): Promise<void> => {
    for (const key of ['Backspace', 'Delete']) {
      await page.keyboard.press(key)
      await expect(row).toHaveAttribute('aria-pressed', 'true')
    }
  }

  // The list keeps the focus once an item is picked.
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add pocket from library…' }).click()
  await item.click()
  await page.getByRole('option', { name: 'AA', exact: true }).click()
  await expect(item).toBeFocused()
  await pressBoth()

  // A click on the canvas takes the keyboard from it: Delete removes what was clicked.
  await page.mouse.click(850, 205)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)

  // Enter leaves the focus on a number field.
  await row.click()
  const spacing = page.locator('aside').getByRole('button', { name: /^Minimum spacing, / })
  await page.locator('aside').getByRole('radio', { name: 'Fill bin' }).click()
  await spacing.click()
  await page.keyboard.press('Enter')
  await expect(spacing).toBeFocused()
  await pressBoth()

  // A button leaves the keys to the canvas, so a click in the sidebar and Delete still work.
  await page.locator('aside').getByRole('radio', { name: 'One', exact: true }).click()
  await page.keyboard.press('Delete')
  await app.expectBinCount(0)
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(1)
  await row.click()
  await page.keyboard.press('Backspace')
  await app.expectBinCount(0)
})

test('Delete removes a shape clicked while a number is being typed', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  for (const x of [640, 740, 840]) {
    await app.selectTool('Rectangle')
    await app.drag({ x, y: 180 }, { x: x + 60, y: 230 })
  }
  await app.expectShapeCount(3)
  await app.selectTool('Select')
  const row = (name: string): Locator => page.getByRole('button', { name: new RegExp(`^${name}`) })
  const typeWidth = async (): Promise<void> => {
    await row('Rectangle 1').click()
    await page.getByRole('button', { name: /^Width, / }).click()
    await page.keyboard.type('20')
  }

  // On the canvas, then in the sidebar.
  await typeWidth()
  await page.mouse.click(870, 205)
  await expect(row('Rectangle 3')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Delete')
  await app.expectShapeCount(2)
  await typeWidth()
  await row('Rectangle 2').click()
  await expect(row('Rectangle 2')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Delete')
  await app.expectShapeCount(1)
  await expect(row('Rectangle 1')).toBeVisible()
})
