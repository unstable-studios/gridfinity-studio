import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point } from './app'

let app: StudioApp

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

const CELL = 42

test('baseplates are drawn, moved, resized, copied and deleted in their own mode', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'baseplates.gfstudio')
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.locator('aside').getByRole('button', { name: new RegExp(`^${name}`) })
  const properties = page.getByRole('region', { name: 'Properties' })
  const history = page.getByRole('region', { name: 'History' }).locator('ol button')
  const topStep = async (): Promise<string | null> => {
    await page.getByRole('button', { name: 'History', exact: true }).click()
    const text = await history.first().textContent()
    await page.getByRole('button', { name: 'History', exact: true }).click()
    return text
  }
  const undo = (): Promise<void> => app.menu('Edit', /^Undo/)

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await app.expectBinCount(1)
  // A loose rectangle, to find places on screen from the saved file.
  const looseFrom = { x: 860, y: 140 }
  const looseTo = { x: 900, y: 170 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  const [bin] = saved.layoutSnapshot.groups
  const before = saved.layoutSnapshot
  const binAt = toScreen({ x: bin.x + CELL / 2, y: bin.y - CELL / 2 })
  /** The middle of the cell this many right of and above the bin's. */
  const cell = (right: number, up: number): Point =>
    toScreen({ x: bin.x + (right + 0.5) * CELL, y: bin.y - (up + 0.5) * CELL })

  // ── Baseplate mode: bins can't be selected ─────────────────────────────────
  await app.selectTool('Baseplate')
  await expect(page.getByText('Baseplates can’t be previewed or exported yet.')).toBeVisible()
  await expect(page.getByText(/^Bins \(\d+\)$/)).toHaveCount(0)
  await page.mouse.click(binAt.x, binAt.y)
  await expect(properties).toHaveCount(0)

  // Nor moved from the menu.
  const autoArrange = page.getByRole('menuitem', { name: 'Auto-arrange bins…' })
  await page.getByRole('menuitem', { name: 'Arrange', exact: true }).click()
  await expect(autoArrange).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(autoArrange).toHaveCount(0)
  await expect(app.tool('Baseplate')).toBeChecked()

  // ── Drawn over the bin, three cells by two ─────────────────────────────────
  await app.drag(cell(0, 0), cell(2, 1))
  await expect(page.getByText('Baseplates (1)', { exact: true })).toBeVisible()
  await expect(row('Baseplate 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 3×2')
  await expect(properties.getByText('Baseplate properties')).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 1')
  saved = await app.save(file)
  expect(saved.schemaVersion).toBe('0.10.0')
  const [drawn] = saved.layoutSnapshot.baseplates
  expect(drawn).toMatchObject({ x: bin.x, y: bin.y, widthUnits: 3, depthUnits: 2 })

  // ── Moved by its middle, from on top of the bin: only the baseplate goes ───
  await page.mouse.click(cell(6, 6).x, cell(6, 6).y)
  await expect(properties).toHaveCount(0)
  await app.drag(cell(0, 0), cell(1, 1))
  expect(await topStep()).toBe('Move Baseplate 1')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates).toEqual([
    { ...drawn, x: drawn.x + CELL, y: drawn.y - CELL }
  ])
  expect(saved.layoutSnapshot.groups).toEqual(before.groups)
  await undo()
  expect((await app.save(file)).layoutSnapshot.baseplates).toEqual([drawn])

  // ── Resized by its right handle ────────────────────────────────────────────
  await row('Baseplate 1').click()
  const handle = toScreen({ x: drawn.x + 3 * CELL, y: drawn.y - CELL })
  await app.drag({ x: handle.x + 2, y: handle.y }, { x: cell(3, 0).x + 10, y: handle.y })
  expect(await topStep()).toBe('Resize Baseplate 1')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates).toEqual([{ ...drawn, widthUnits: 4 }])

  // ── No larger than a file may hold, and there is still room for another ────
  await properties.getByRole('button', { name: /^Width/ }).click()
  await page.keyboard.type('1000000000000')
  await page.keyboard.press('Enter')
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 100×2')
  await page.locator('aside').getByRole('button', { name: '1×1', exact: true }).first().click()
  await expect(page.getByText('Baseplates (2)', { exact: true })).toBeVisible()
  await undo()
  await undo()
  await row('Baseplate 1').click()

  // ── Copied with the keyboard, and both selected with Shift+drag ────────────
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByText('Baseplates (2)', { exact: true })).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 1 copy')
  await undo()
  await page.keyboard.down('Shift')
  await app.drag(cell(-1, 3), cell(1, 1))
  await page.keyboard.up('Shift')
  await expect(row('Baseplate 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Baseplates (1)', { exact: true })).toBeVisible()

  // ── The right-click menu is for baseplates ─────────────────────────────────
  await page.mouse.click(cell(1, 1).x, cell(1, 1).y, { button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Stacking lip' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByRole('textbox', { name: 'Baseplate name' }).first().fill('Top drawer')
  await page.keyboard.press('Enter')
  expect(await topStep()).toBe('Rename Top drawer')

  // ── Outside the mode the baseplate is out of the way ───────────────────────
  // Esc calls a drawing off first, then leaves.
  await page.mouse.move(cell(5, 4).x, cell(5, 4).y)
  await page.mouse.down()
  await page.mouse.move(cell(6, 5).x, cell(6, 5).y, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(app.tool('Baseplate')).toBeChecked()
  await expect(page.getByText('Baseplates (1)', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(app.tool('Select')).toBeChecked()
  await app.expectBinCount(1)
  await page.mouse.click(cell(2, 1).x, cell(2, 1).y)
  await expect(properties).toHaveCount(0)
  await page.mouse.click(binAt.x, binAt.y)
  await expect(properties.getByText('Bin properties')).toBeVisible()
  await app.selectTool('Bin')
  await page.mouse.click(cell(2, 1).x, cell(2, 1).y)
  await app.expectBinCount(2)

  // ── Preview says it isn't there ────────────────────────────────────────────
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText('Baseplates (1)', { exact: true })).toBeVisible()
  await expect(page.getByText('Baseplates can’t be previewed or exported yet.')).toBeVisible()
  await page.getByRole('radio', { name: 'Design', exact: true }).click()

  // ── Deleted, it leaves its bins, and one undo brings it back ───────────────
  const whole = (await app.save(file)).layoutSnapshot
  await app.selectTool('Baseplate')
  await row('Top drawer').click()
  await page.keyboard.press('Delete')
  await expect(row('Top drawer')).toHaveCount(0)
  expect(await topStep()).toBe('Delete Top drawer')
  expect((await app.save(file)).layoutSnapshot).toEqual({ ...whole, baseplates: [] })
  await undo()
  await expect(row('Top drawer')).toBeVisible()
  expect((await app.save(file)).layoutSnapshot).toEqual(whole)

  // ── Reopened as it was ─────────────────────────────────────────────────────
  await app.menu('File', 'New project')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(row('Top drawer')).toHaveCount(0)
  await app.stubOpenDialog(file)
  await app.menu('File', 'Open project…')
  await expect(row('Top drawer')).toContainText('4×2')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('files from before baseplates open as they are, and a damaged baseplate is refused', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'old.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  const saved = await app.save(file)

  const layout: Record<string, unknown> = {
    ...saved.layoutSnapshot,
    gridConfig: { size: CELL, enabled: true, visible: true }
  }
  delete layout.baseplates
  const old: Record<string, unknown> = {
    ...saved,
    schemaVersion: '0.9.0',
    layoutSnapshot: layout
  }
  delete old.baseplates
  await writeFile(file, JSON.stringify(old))
  await app.stubOpenDialog(file)
  await app.menu('File', 'Open project…')
  await app.expectBinCount(1)
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)

  const damaged = join(app.dir, 'damaged.gfstudio')
  const plate = {
    id: 'plate',
    x: 0,
    y: 0,
    widthUnits: 2,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: [{ type: 'somethingNew' }]
  }
  await writeFile(
    damaged,
    JSON.stringify({ ...saved, layoutSnapshot: { ...saved.layoutSnapshot, baseplates: [plate] } })
  )
  await app.stubOpenDialog(damaged)
  await app.menu('File', 'Open project…')
  await expect(page.getByText(/baseplates\[0\]\.features\[0\]\.type/)).toBeVisible()
  await app.expectBinCount(1)
})
