import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, readWhenComplete } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('undo and redo work as before after a visit to Preview', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'undo.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)
  // Drawing ends with the tool put back to Select.
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  await app.expectShapeCount(2)

  // Round trip: the history is not part of what Preview shows, so it must survive.
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await app.expectShapeCount(2)

  // Both drawings are still on the history, newest first.
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(1)
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)
  await app.menu('Edit', /^Redo/)
  await app.expectShapeCount(1)

  const saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes).toHaveLength(1)

  // A new project starts a history of its own.
  await app.menu('File', /^New project/)
  await app.page.getByRole('button', { name: 'Create', exact: true }).click()
  await app.page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(app.page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled()
})

test('the project base unit sets the grid, not the size stored in its layout', async () => {
  app = await StudioApp.launch()
  const first = join(app.dir, 'unit-42.gfstudio')
  const edited = join(app.dir, 'unit-40.gfstudio')
  const reopened = join(app.dir, 'unit-reopened.gfstudio')
  type Grid = {
    gridfinity: { baseUnit: number }
    layoutSnapshot: { gridConfig: { size: number } }
  }

  await app.page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.save(first)

  // A hand-edited or older file: its layout stores a grid size other than its base unit.
  const project = JSON.parse(await readFile(first, 'utf8')) as Grid
  project.gridfinity.baseUnit = 40
  project.layoutSnapshot.gridConfig.size = 42
  await writeFile(edited, JSON.stringify(project))

  // Opened over a project that is already open, as from File > Open project.
  await app.stubOpenDialog(edited)
  await app.menu('File', /^Open project/)
  await app.expectShapeCount(1)

  // Draw, then undo back to the state the file opened in: the grid stays at the base unit.
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  await app.expectShapeCount(2)
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(1)

  await app.stubSaveDialog(reopened)
  await app.menu('File', /^Save as/)
  const saved = await readWhenComplete(
    reopened,
    async (bytes) => JSON.parse(bytes.toString('utf8')) as Grid
  )
  expect(saved.layoutSnapshot.gridConfig.size).toBe(40)
})

test('reopening the open project drops the edits and starts the history over', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'reopen.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)
  await app.save(file)

  // An edit that is not saved, with a step of history behind it.
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  await app.expectShapeCount(2)
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()

  // The same file again, as the way to throw the edit away.
  await app.answerUnsavedPrompt('discard')
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  await app.expectShapeCount(1)
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)

  // The history is the opened file's: nothing to undo or redo.
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled()
  await expect(page.getByRole('menuitem', { name: /^Redo/ })).toBeDisabled()
  await page.keyboard.press('Escape')

  // Saving to a new file writes what was opened, not the discarded edit. A new file, since
  // the opened one already holds one shape whatever the canvas shows.
  const copy = join(app.dir, 'reopen-copy.gfstudio')
  await app.stubSaveDialog(copy)
  await app.menu('File', /^Save as/)
  const saved = await readWhenComplete(
    copy,
    async (bytes) => JSON.parse(bytes.toString('utf8')) as SavedProject
  )
  expect(saved.layoutSnapshot.shapes).toHaveLength(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a base unit change starts the history over, so undo cannot bring back old bins', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'unit-undo.gfstudio')
  type Grid = {
    gridfinity: { baseUnit: number }
    layoutSnapshot: { gridConfig: { size: number }; groups: unknown[]; shapes: unknown[] }
  }

  await page.getByRole('button', { name: 'New project' }).click()
  // A bin sized for the old unit, added and then deleted: the base unit is locked while one exists.
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await page.getByRole('button', { name: /^Bin 1/ }).click()
  await page.getByRole('button', { name: 'Delete selected' }).click()
  await app.expectBinCount(0)

  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  await page.getByRole('tabpanel').getByRole('spinbutton').first().fill('40')
  await page.keyboard.press('Escape')

  // Nothing to undo past the change: the bin is not coming back.
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled()
  await page.keyboard.press('Escape')

  // Edits after it undo as usual, and only back to the change.
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  await app.expectShapeCount(1)
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled()
  await page.keyboard.press('Escape')

  const saved = (await app.save(file)) as unknown as Grid
  expect(saved.gridfinity.baseUnit).toBe(40)
  expect(saved.layoutSnapshot.gridConfig.size).toBe(40)
  expect(saved.layoutSnapshot.groups).toHaveLength(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('undo and Delete leave the canvas alone while a dialog is open', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'dialog-keys.gfstudio')
  const dialog = page.getByRole('dialog', { name: 'New project' })
  const rectangle = page.locator('aside').getByRole('button', { name: /^Rectangle 1/ })
  const unsaved = page.getByText('Unsaved', { exact: true })
  /**
   * Save, open the New project dialog, press `keys` away from its fields, and close it. Each key
   * leaves the project as saved: nothing behind the dialog is moved, edited or removed.
   */
  const pressInDialog = async (keys: string[]): Promise<void> => {
    await app.save(file)
    await app.menu('File', /^New project/)
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).focus()
    for (const key of keys) {
      await page.keyboard.press(key)
      await expect(unsaved, `${key} changed nothing`).toHaveCount(0)
    }
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
  }

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)

  // Undo doesn't take the rectangle back.
  await pressInDialog(['ControlOrMeta+z'])
  await app.expectShapeCount(1)

  // Delete and Backspace don't remove it, selected behind the dialog.
  await rectangle.click()
  await pressInDialog(['Delete', 'Backspace'])
  await app.expectShapeCount(1)
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true')

  // The name field keeps its own Backspace.
  await app.menu('File', /^New project/)
  const name = dialog.getByRole('textbox').first()
  await name.fill('Drawer')
  await name.press('Backspace')
  await expect(name).toHaveValue('Drawe')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await app.expectShapeCount(1)

  // With the dialog closed, the keys work again.
  await rectangle.click()
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectShapeCount(1)

  // Redo doesn't delete it again behind a dialog, and does once the dialog is closed.
  await pressInDialog(['ControlOrMeta+Shift+z'])
  await app.expectShapeCount(1)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await app.expectShapeCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a polygon being drawn is left alone while a dialog is open', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const { mouse } = page
  const file = join(app.dir, 'dialog-polygon.gfstudio')
  const dialog = page.getByRole('dialog', { name: 'New project' })

  await page.getByRole('button', { name: 'New project' }).click()
  // Saved, so New project opens its dialog without asking about unsaved changes.
  await app.save(file)

  // Three points of a polygon, not finished yet.
  await app.selectTool('Polygon')
  for (const [x, y] of [
    [820, 180],
    [880, 180],
    [850, 230]
  ]) {
    await mouse.click(x, y)
  }

  // Enter on the dialog's Cancel button closes the dialog and doesn't finish the polygon.
  await app.menu('File', /^New project/)
  await dialog.getByRole('button', { name: 'Cancel' }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await app.expectShapeCount(0)

  // Esc closes the dialog and doesn't throw the points away, with the keyboard on its button.
  await app.menu('File', /^New project/)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).focus()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await app.expectShapeCount(0)

  // The three points are still there: Enter finishes the polygon.
  await page.keyboard.press('Enter')
  await app.expectShapeCount(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('canvas keys leave the layout alone while a menu is open', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'menu-keys.gfstudio')
  const menu = page.getByRole('menu')
  const item = (name: string): ReturnType<typeof page.getByRole> =>
    menu.getByRole('menuitem', { name, exact: true })
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.locator('aside').getByRole('button', { name: new RegExp(`^${name}`) })
  const rectangle = row('Rectangle 1')
  const unsaved = page.getByText('Unsaved', { exact: true })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  // A third, undone, so that redo in the menu would have something to bring back.
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 380 }, { x: 880, y: 430 })
  await app.expectShapeCount(3)
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(2)
  await rectangle.click()
  const saved = await app.save(file)

  // ── With the context menu open, Delete, Backspace, undo, redo and select all do nothing ─
  await page.mouse.click(850, 205, { button: 'right' })
  await expect(item('Delete')).toBeVisible()
  for (const key of ['Backspace', 'Delete', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z']) {
    await page.keyboard.press(key)
    await expect(menu, `${key} left the menu open`).toBeVisible()
    await app.expectShapeCount(2)
    await expect(unsaved, `${key} changed nothing`).toHaveCount(0)
  }
  await page.keyboard.press('ControlOrMeta+a')
  expect(await page.evaluate(() => window.getSelection()?.toString()), 'no page text').toBe('')

  // ── The menu keeps its own keys: typeahead, arrows and Escape ───────────────
  await page.keyboard.type('Sel')
  await expect(item('Select all')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(item('Delete')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  // The sidebar is hidden from the accessibility tree while the menu is open, so the
  // selection is checked once it closes: select all didn't add the second rectangle.
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true')
  await expect(row('Rectangle 2'), 'select all left the shapes alone').toHaveAttribute(
    'aria-pressed',
    'false'
  )
  await expect(unsaved).toHaveCount(0)
  await app.expectShapeCount(2)
  // Saved as a new file, so the comparison reads what the app holds now.
  const afterPath = join(app.dir, 'menu-keys-after.gfstudio')
  await app.stubSaveDialog(afterPath)
  await app.menu('File', /^Save as/)
  const after = await readWhenComplete(
    afterPath,
    async (bytes) => JSON.parse(bytes.toString('utf8')) as SavedProject
  )
  expect(after.layoutSnapshot.shapes).toEqual(saved.layoutSnapshot.shapes)

  // ── Enter picks the focused item, and only that ─────────────────────────────
  await page.mouse.click(850, 205, { button: 'right' })
  await page.keyboard.type('Dup')
  await expect(item('Duplicate')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await app.expectShapeCount(3)

  // ── Escape closing a menu leaves a polygon being drawn, and Enter finishes it after ─
  await app.selectTool('Polygon')
  for (const [x, y] of [
    [820, 420],
    [880, 420],
    [850, 470]
  ]) {
    await page.mouse.click(x, y)
  }
  await row('Rectangle 2').click({ button: 'right' })
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await app.expectShapeCount(3)
  await page.keyboard.press('Enter')
  await app.expectShapeCount(4)

  expect(app.errors, 'no renderer errors').toEqual([])
})
