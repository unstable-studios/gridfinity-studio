import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import JSZip from 'jszip'
import { StudioApp, mappingFromDrawnRect, readWhenComplete } from './app'
import type { Point, SavedProject } from './app'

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

test('baseplates are drawn, moved, resized, copied and deleted while they are worked on', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'baseplates.gfstudio')
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const properties = app.properties
  const history = app.historySteps
  const topStep = async (): Promise<string | null> => {
    await app.historyButton.click()
    const text = await history.first().textContent()
    await app.historyButton.click()
    return text
  }
  const undo = (): Promise<void> => app.menu('undo')

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  // A loose rectangle, to find places on screen from the saved file.
  const looseFrom = { x: 860, y: 140 }
  const looseTo = { x: 900, y: 170 }
  await app.selectTool('rectangle')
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
  await app.selectTool('baseplate')
  // The left panel lists the same as before: the bin is still there to see, and to go back to.
  await app.expectBinCount(1)
  await app.expectBaseplateToolWorksOnBaseplates()
  await page.mouse.click(binAt.x, binAt.y)
  await expect(properties).toHaveCount(0)

  // Nor moved from the menu.
  const autoArrange = app.menuItem('autoArrange')
  await app.openMenu('arrange')
  await expect(autoArrange).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(autoArrange).toHaveCount(0)
  await expect(app.tool('baseplate')).toBeChecked()

  // ── Drawn over the bin, three cells by two ─────────────────────────────────
  await expect(page.getByText('Drag to draw a baseplate.', { exact: true })).toBeVisible()
  await app.drag(cell(0, 0), cell(2, 1))
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectRowSelected(row('Baseplate 1'))
  // Drawn, the tool is Select again, which moves and resizes what was drawn. Baseplates are
  // still what is worked on.
  await expect(app.tool('select')).toBeChecked()
  await app.expectWorkingOnBaseplates(true)
  await expect(page.getByText('Click to select. Drag to move.', { exact: true })).toBeVisible()
  await expect(page.getByText('back to bins')).toBeVisible()
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 3×2')
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 1')
  saved = await app.save(file)
  expect(saved.schemaVersion).toBe('0.13.0')
  const [drawn] = saved.layoutSnapshot.baseplates
  expect(drawn).toMatchObject({ x: bin.x, y: bin.y, widthUnits: 3, depthUnits: 2 })

  // ── Moved with Select by its middle, from on top of the bin: only the baseplate goes ──
  // Whether the bins go along is set in a baseplate's properties, under In the drawer.
  await expect(app.sectionTitle('inTheDrawer')).toBeVisible()
  await properties.getByRole('checkbox', { name: 'Move contents with baseplate' }).click()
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

  // ── Resized with Select by its right handle ────────────────────────────────
  await row('Baseplate 1').click()
  const handle = toScreen({ x: drawn.x + 3 * CELL, y: drawn.y - CELL })
  await app.drag({ x: handle.x + 2, y: handle.y }, { x: cell(3, 0).x + 10, y: handle.y })
  expect(await topStep()).toBe('Resize Baseplate 1')
  saved = await app.save(file)
  const [resized] = saved.layoutSnapshot.baseplates
  expect(resized).toEqual({ ...drawn, widthUnits: 4 })

  // ── The Baseplate tool only draws: on a baseplate it selects, moves and resizes nothing ──
  await app.selectTool('baseplate')
  // Picking it keeps what is selected, so the handles are there to be pressed.
  await app.expectRowSelected(row('Baseplate 1'))
  // From the right handle, which resizes with Select: another baseplate is drawn, over it.
  const widerHandle = toScreen({ x: resized.x + 4 * CELL, y: resized.y - CELL })
  await app.drag({ x: widerHandle.x + 2, y: widerHandle.y }, { x: cell(5, 0).x, y: cell(5, 0).y })
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 2')
  await expect(app.tool('select')).toBeChecked()
  expect((await app.save(file)).layoutSnapshot.baseplates[0]).toEqual(resized)
  await undo()
  // Undo leaves nothing selected, and the baseplates are still what is worked on.
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectWorkingOnBaseplates(true)
  await expect(properties).toHaveCount(0)
  // A click on it selects nothing, and a drag from its middle, which moves it with Select,
  // draws.
  await row('Baseplate 1').click()
  await app.selectTool('baseplate')
  await page.mouse.click(cell(1, 0).x, cell(1, 0).y)
  await expect(properties).toHaveCount(0)
  await expect(app.tool('baseplate')).toBeChecked()
  await app.drag(cell(1, 0), cell(2, 1))
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  expect((await app.save(file)).layoutSnapshot.baseplates[0]).toEqual(resized)
  await undo()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await row('Baseplate 1').click()

  // ── A scrub of the width is one step, however far it goes ───────────────────
  const label = properties
    .locator('[data-numeric-drag]')
    .filter({ has: page.getByRole('button', { name: /^Width/ }) })
    .locator('span')
    .first()
  const from = (await label.boundingBox())!
  const at = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 20, at.y, { steps: 5 })
  await page.mouse.up()
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 9×2')
  expect(await topStep()).toBe('Resize Baseplate 1')
  await undo()
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 4×2')
  // Undo leaves nothing selected.
  await row('Baseplate 1').click()

  // ── No larger than a file may hold, and there is still room for another ────
  await properties.getByRole('button', { name: /^Width/ }).click()
  await page.keyboard.type('1000000000000')
  await page.keyboard.press('Enter')
  await expect(row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 100×2')
  // Added by its size with the Baseplate tool, it ends as a drawn one does: selected, with
  // Select to move it, and baseplates still worked on.
  await app.selectTool('baseplate')
  await app.addBaseplate(1, 1)
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  await expect(app.tool('select')).toBeChecked()
  await app.expectRowSelected(row('Baseplate 2'))
  await undo()
  await undo()
  await row('Baseplate 1').click()

  // ── Copied with the keyboard, and both selected with Shift+drag ────────────
  await app.selectTool('baseplate')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 1 copy')
  // A paste ends with Select too.
  await expect(app.tool('select')).toBeChecked()
  await undo()
  await page.keyboard.down('Shift')
  await app.drag(cell(-1, 3), cell(1, 1))
  await page.keyboard.up('Shift')
  await app.expectRowSelected(row('Baseplate 1'))
  await expect(app.listTitle('baseplates', 1)).toBeVisible()

  // ── The right-click menu is for baseplates ─────────────────────────────────
  await page.mouse.click(cell(1, 1).x, cell(1, 1).y, { button: 'right' })
  await expect(app.menuCheckbox('stackingLip')).toHaveCount(0)
  await app.menuItem('rename').click()
  await page.getByRole('textbox', { name: 'Baseplate name' }).first().fill('Top drawer')
  await page.keyboard.press('Enter')
  expect(await topStep()).toBe('Rename Top drawer')

  // ── Back at the bins the baseplate is out of the way ───────────────────────
  // Esc calls a drawing off first, then goes back to the bins.
  await app.selectTool('baseplate')
  await page.mouse.move(cell(5, 4).x, cell(5, 4).y)
  await page.mouse.down()
  await page.mouse.move(cell(6, 5).x, cell(6, 5).y, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(app.tool('baseplate')).toBeChecked()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectBaseplateToolWorksOnBaseplates()
  await app.backToBins()
  // The Baseplate tool has nothing to draw on there, so the tool is Select.
  await expect(app.tool('select')).toBeChecked()
  await app.expectBinCount(1)
  await page.mouse.click(cell(2, 1).x, cell(2, 1).y)
  await expect(properties).toHaveCount(0)
  await page.mouse.click(binAt.x, binAt.y)
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  await app.selectTool('bin')
  await page.mouse.click(cell(2, 1).x, cell(2, 1).y)
  await app.expectBinCount(2)

  // ── Deleted, it leaves its bins, and one undo brings it back ───────────────
  const whole = (await app.save(file)).layoutSnapshot
  await app.selectTool('baseplate')
  await row('Top drawer').click()
  await page.keyboard.press('Delete')
  await expect(row('Top drawer')).toHaveCount(0)
  expect(await topStep()).toBe('Delete Top drawer')
  expect((await app.save(file)).layoutSnapshot).toEqual({ ...whole, baseplates: [] })
  await undo()
  await expect(row('Top drawer')).toBeVisible()
  expect((await app.save(file)).layoutSnapshot).toEqual(whole)

  // ── Reopened as it was ─────────────────────────────────────────────────────
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(row('Top drawer')).toHaveCount(0)
  // The new project starts at its bins, though baseplates were worked on when it was made.
  await app.expectWorkingOnBaseplates(false)
  await expect(app.tool('select')).toBeChecked()
  // So does one that is opened while baseplates are worked on with Select. Its bins and its
  // baseplates are both listed, with no tool picked.
  await app.selectTool('baseplate')
  await app.selectTool('select')
  await app.expectWorkingOnBaseplates(true)
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectBinCount(2)
  await app.expectWorkingOnBaseplates(false)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.selectTool('baseplate')
  await expect(row('Top drawer')).toContainText('4×2')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Add at Baseplates and Add drawer work with a bin selected and Select active, and start work on baseplates', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'added.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await app.selectTool('select')
  await app.row('Bin 1').click()
  await app.expectRowSelected(app.row('Bin 1'))
  await app.expectWorkingOnBaseplates(false)

  // ── Add at Baseplates: its row is closed until it is clicked ───────────────
  const add = app.addLink('baseplates')
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await expect(add).toHaveText('Add')
  await expect(add).toHaveAttribute('aria-expanded', 'false')
  const sizes = app.section('baseplates').getByRole('button', { name: /^(Width|Depth), \d+u$/ })
  await expect(sizes).toHaveCount(0)
  await expect(app.commandButton('addBaseplate')).toHaveCount(0)
  await add.click()
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await expect(sizes).not.toHaveCount(0)
  await expect(app.commandButton('addBaseplate')).toHaveText('Add baseplate')
  // Opening it selects nothing and starts nothing.
  await app.expectRowSelected(app.row('Bin 1'))
  await app.expectWorkingOnBaseplates(false)

  // Add baseplate adds one of the size in the row, selected, and that starts work on baseplates
  // with Select.
  await app.addBaseplate(2, 1)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 2×1')
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.tool('select')).toBeChecked()
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  // The bin is still listed, and the row stays open for the next baseplate.
  await app.expectBinCount(1)
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await app.expectLatestSteps('Add Baseplate 1')
  const saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates).toMatchObject([{ widthUnits: 2, depthUnits: 1 }])
  expect(saved.layoutSnapshot.groups).toHaveLength(1)

  // ── With a tool that draws in bins active, it ends with Select as well ─────
  await app.row('Bin 1').click()
  await app.expectWorkingOnBaseplates(false)
  await app.selectTool('rectangle')
  await app.addBaseplate(1, 1)
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  await expect(app.selectedRows).toHaveText([/^Baseplate 2/])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.tool('select')).toBeChecked()

  // ── Add drawer, from among the bins ────────────────────────────────────────
  await app.row('Bin 1').click()
  await app.expectWorkingOnBaseplates(false)
  await expect(app.section('space').getByText('No drawer', { exact: true })).toBeVisible()
  await app.commandButton('addDrawer').click()
  await expect(app.drawerRow).toHaveAccessibleName('Drawer 400 × 300 mm')
  await expect(app.selectedRows).toHaveText([/^Drawer/])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.tool('select')).toBeChecked()
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await expect(app.section('space').getByText('No drawer', { exact: true })).toHaveCount(0)

  // Esc goes back to the bins, and everything is still listed.
  await app.backToBins()
  expect(await app.sectionTitles()).toEqual(['Space', 'Baseplates (2)', 'Bins (1)'])
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the bins on a baseplate move, copy and cut with it, unless the project says not to', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'contents.gfstudio')
  const layoutNow = async (): Promise<SavedProject['layoutSnapshot']> =>
    (await app.save(file)).layoutSnapshot
  const row = app.row('Baseplate 1')
  // In a baseplate's properties, so it shows while a baseplate is selected.
  const checkbox = app.properties.getByRole('checkbox', { name: 'Move contents with baseplate' })
  const topStep = async (): Promise<string | null> => {
    const history = app.historyButton
    await history.click()
    const steps = app.historySteps
    const text = await steps.first().textContent()
    await history.click()
    return text
  }
  const undo = (): Promise<void> => app.menu('undo')

  // ── Three bins in a row, a cell apart, and a loose rectangle ───────────────
  await page.getByRole('button', { name: 'New project' }).click()
  for (const count of [1, 2, 3]) {
    await app.addBin(1, 1)
    await app.expectBinCount(count)
  }
  const looseFrom = { x: 860, y: 140 }
  const looseTo = { x: 900, y: 170 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  const { shapes, groups } = await layoutNow()
  const toScreen = mappingFromDrawnRect(shapes[0], looseFrom, looseTo)
  const cell = (right: number, up: number): Point =>
    toScreen({ x: groups[0].x + (right + 0.5) * CELL, y: groups[0].y - (up + 0.5) * CELL })
  expect(groups.map((bin) => (bin.x - groups[0].x) / CELL)).toEqual([0, 2, 4])
  // A pocket in the first bin.
  const { x, y } = cell(0, 0)
  await app.selectTool('rectangle')
  await app.drag({ x: x - 12, y: y - 12 }, { x: x + 12, y: y + 12 })
  await app.expectShapeCount(2)

  // ── A baseplate under the first two ────────────────────────────────────────
  await app.selectTool('baseplate')
  // The left panel has no checkbox for it: it is in a baseplate's properties.
  await expect(app.leftPanel.getByRole('checkbox')).toHaveCount(0)
  await app.drag(cell(0, 0), cell(2, 0))
  await expect(row).toHaveAccessibleName('Baseplate 1 3×1')
  await expect(checkbox).toBeChecked()
  const start = await layoutNow()
  /** Where everything is once the baseplate and the bins on it have moved. */
  const movedUp = (cells: number, bins = true): unknown => ({
    ...start,
    baseplates: start.baseplates.map((plate) => ({ ...plate, y: plate.y - cells * CELL })),
    groups: start.groups.map((bin, i) =>
      bins && i < 2 ? { ...bin, y: bin.y - cells * CELL } : bin
    )
  })

  // Drawn, the tool is Select, which moves it.
  await expect(app.tool('select')).toBeChecked()
  await app.drag(cell(1, 0), cell(1, 2))
  expect(await topStep()).toBe('Move Baseplate 1 and 2 bins')
  // Esc after the drop goes back to the bins, and leaves the move as it is.
  await app.backToBins()
  await app.expectBinCount(3)
  expect(await layoutNow()).toEqual(movedUp(2))
  // Picking the Baseplate tool starts the work again, and picking Select does not end it:
  // Select is the tool that moves baseplates.
  await app.selectTool('baseplate')
  await app.selectTool('select')
  await expect(app.tool('select')).toBeChecked()
  await app.expectWorkingOnBaseplates(true)
  await expect(row).toBeVisible()

  // ── Undo halfway through a drag undoes the last step, from where things were ─
  await page.mouse.move(cell(1, 2).x, cell(1, 2).y)
  await page.mouse.down()
  await page.mouse.move(cell(1, 4).x, cell(1, 4).y, { steps: 6 })
  await page.keyboard.press('ControlOrMeta+z')
  await page.mouse.up()
  expect(await layoutNow()).toEqual(start)
  // Undo does not go back to the bins.
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectWorkingOnBaseplates(true)

  // ── Not onto another bin, and Esc calls a drag off ─────────────────────────
  await app.drag(cell(1, 0), cell(3, 0))
  await expect(page.getByText('Not moved: Bin 2 would land on another bin')).toBeVisible()
  expect(await layoutNow()).toEqual(start)

  await page.mouse.move(cell(1, 0).x, cell(1, 0).y)
  await page.mouse.down()
  await page.mouse.move(cell(1, 3).x, cell(1, 3).y, { steps: 6 })
  // Held long enough to repeat, it still only calls the drag off.
  await page.keyboard.down('Escape')
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  await page.mouse.move(cell(1, 4).x, cell(1, 4).y, { steps: 3 })
  await page.mouse.up()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectWorkingOnBaseplates(true)
  expect(await layoutNow()).toEqual(start)

  // With a baseplate held that hasn't moved yet, Esc doesn't go back to the bins.
  await page.mouse.move(cell(1, 0).x, cell(1, 0).y)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectWorkingOnBaseplates(true)
  expect(await layoutNow()).toEqual(start)

  // ── Deleted halfway through a drag, the bins are where they were ───────────
  await row.click()
  await page.mouse.move(cell(1, 0).x, cell(1, 0).y)
  await page.mouse.down()
  await page.mouse.move(cell(1, 3).x, cell(1, 3).y, { steps: 6 })
  await page.keyboard.press('Delete')
  await page.mouse.up()
  expect(await topStep()).toBe('Delete Baseplate 1')
  expect(await layoutNow()).toEqual({ ...start, baseplates: [] })
  await undo()
  expect(await layoutNow()).toEqual(start)

  // ── Copied with their pockets ──────────────────────────────────────────────
  await row.click()
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  expect(await topStep()).toBe('Add Baseplate 1 copy and 2 bins')
  const copied = await layoutNow()
  expect(copied.groups.map((bin) => bin.metadata?.name)).toEqual([
    'Bin 1',
    'Bin 2',
    'Bin 3',
    'Bin 1 copy',
    'Bin 2 copy'
  ])
  expect(copied.groups[3].childIds).toEqual([copied.shapes[2].id])
  await undo()

  // ── Cut, then pasted somewhere else: the same bins, once ───────────────────
  await row.click()
  await page.keyboard.press('ControlOrMeta+x')
  await expect(row).toHaveCount(0)
  expect(await topStep()).toBe('Delete Baseplate 1 and 2 bins')
  expect((await layoutNow()).groups).toEqual([start.groups[2]])
  await page.mouse.click(cell(1, 3).x, cell(1, 3).y, { button: 'right' })
  await app.menuItem('pasteHere').click()
  await expect(row).toHaveCount(1)
  const pasted = await layoutNow()
  expect(pasted.shapes).toHaveLength(2)
  const places = (bins: SavedProject['layoutSnapshot']['groups'], up = 0): unknown[] =>
    bins.map((bin) => [bin.metadata?.name, bin.x, bin.y - up * CELL])
  expect(places(pasted.groups)).toEqual([
    ...places([start.groups[2]]),
    ...places(start.groups.slice(0, 2), 3)
  ])
  await undo()
  await undo()
  expect(await layoutNow()).toEqual(start)

  // ── Unchecked, the bins stay, and the project remembers it ─────────────────
  // Undo left nothing selected, and the checkbox is in the properties of a baseplate.
  await row.click()
  await checkbox.click()
  await app.drag(cell(1, 0), cell(1, 2))
  expect(await topStep()).toBe('Move Baseplate 1')
  const saved = await app.save(file)
  expect(saved.layoutSnapshot).toEqual(movedUp(2, false))
  expect(saved.baseplates).toEqual({ moveContents: false })

  // A project that takes the open one's place starts at its bins: the checkbox is in a
  // baseplate's properties, so a baseplate is added to see it, and taken back.
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.expectWorkingOnBaseplates(false)
  await app.selectTool('baseplate')
  await app.addBaseplate(1, 1)
  await expect(checkbox).toBeChecked()
  await undo()
  await expect(app.listTitle('baseplates', 1)).toHaveCount(0)
  // The title stays, with no baseplate to count.
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectWorkingOnBaseplates(false)
  await app.selectTool('baseplate')
  await row.click()
  await expect(checkbox).not.toBeChecked()
  // For a person to look at.
  await page.screenshot({ path: test.info().outputPath('move-contents.png') })
  expect(app.errors, 'no renderer errors').toEqual([])
})

interface Part {
  name: string
  /** Edges that are not used once in each direction. A closed solid has none. */
  open: number
  min: number[]
  max: number[]
}

/** The objects in a 3MF file. */
async function partsInFile(path: string): Promise<Part[]> {
  return readWhenComplete(path, async (bytes) => {
    const xml = await (await JSZip.loadAsync(bytes)).file('3D/3dmodel.model')!.async('string')
    return [...xml.matchAll(/<object [^>]*name="([^"]*)">(.*?)<\/object>/gs)].map(
      ([, name, mesh]) => {
        const part: Part = { name, open: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }
        for (const m of mesh.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)) {
          const at = m.slice(1, 4).map(Number)
          part.min = part.min.map((value, axis) => Math.min(value, at[axis]))
          part.max = part.max.map((value, axis) => Math.max(value, at[axis]))
        }
        const edges = new Map<string, number>()
        for (const m of mesh.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
          const [a, b, c] = m.slice(1, 4)
          for (const edge of [`${a}>${b}`, `${b}>${c}`, `${c}>${a}`]) {
            edges.set(edge, (edges.get(edge) ?? 0) + 1)
          }
        }
        for (const [edge, count] of edges) {
          const [from, to] = edge.split('>')
          if (count !== 1 || edges.get(`${to}>${from}`) !== 1) part.open++
        }
        return part
      }
    )
  })
}

/**
 * Start a project with a 1×1 bin on a baseplate of 3×2 that has every kind of hole, and go to
 * Preview once both are cut.
 */
async function previewBinOnBaseplate(): Promise<void> {
  app = await StudioApp.launch()
  const { page } = app
  // A bed 180 mm square, as if chosen before.
  await page.evaluate(() =>
    localStorage.setItem('gfstudio:printBed', JSON.stringify({ width: 180, depth: 180 }))
  )
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  const looseFrom = { x: 860, y: 140 }
  const looseTo = { x: 900, y: 170 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  const file = join(app.dir, 'kit.gfstudio')
  const { shapes, groups } = (await app.save(file)).layoutSnapshot
  const toScreen = mappingFromDrawnRect(shapes[0], looseFrom, looseTo)
  const cell = (right: number, up: number): Point =>
    toScreen({ x: groups[0].x + (right + 0.5) * CELL, y: groups[0].y - (up + 0.5) * CELL })

  // ── Three cells by two under the bin, with magnets and screws ──────────────
  await app.selectTool('baseplate')
  await app.drag(cell(0, 0), cell(2, 1))
  const properties = app.properties
  await properties.getByRole('checkbox', { name: 'Magnet holes' }).click()
  // A feature's sizes are each on a row of their own, and run to the edge of the panel.
  const diameter = (await properties
    .getByRole('button', { name: /^Magnet holes: diameter/ })
    .boundingBox())!
  const wide = (await app.commandButton('deleteSelected').boundingBox())!
  expect(Math.round(diameter.x + diameter.width)).toBe(Math.round(wide.x + wide.width))
  await properties.getByRole('checkbox', { name: 'Bin screw holes' }).click()
  await properties.getByRole('checkbox', { name: 'Drawer screw holes' }).click()
  await properties.getByRole('radio', { name: 'Every other' }).click()
  await expect(properties.getByText('A solid magnet blocks the screw in its corner.')).toBeVisible()
  await properties.screenshot({ path: test.info().outputPath('features.png') })
  const saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates[0]).toMatchObject({
    features: [
      { type: 'magnetHoles', diameter: 6.5, depth: 2.4 },
      { type: 'drawerScrewHoles', diameter: 3.4, headDiameter: 8, cells: 'alternate' },
      { type: 'binScrewHoles', diameter: 3.4 }
    ]
  })

  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
}

/** Export what is shown in one 3MF file. */
async function save3MF(name: string): Promise<Part[]> {
  const path = join(app.dir, name)
  await app.stubSaveDialog(path)
  await app.exportAs('3MF')
  return partsInFile(path)
}

/** The size across and up, and the lowest and highest point, to 0.01 mm. */
const box = ({ min, max }: Part): number[] =>
  [max[0] - min[0], max[1] - min[1], min[2], max[2]].map((n) => Math.round(n * 100) / 100)

const inExport = (name: string): Locator =>
  app.page.getByRole('checkbox', { name: `Export ${name}`, exact: true })

test('a baseplate with holes is previewed with its bin on it, and exported so in one file', async () => {
  await previewBinOnBaseplate()
  const { page } = app
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(inExport('Bin 1')).toBeChecked()
  await expect(inExport('Baseplate 1')).toBeChecked()
  // For a person to look at.
  await page.screenshot({ path: test.info().outputPath('baseplate-preview.png') })

  // ── In one file they are where Preview shows them ──────────────────────────
  await app.openExport()
  await expect(page.getByText(/^This file shows bins in place on their baseplates\./)).toBeVisible()
  await app.closeExport()
  const both = await save3MF('both.3mf')
  expect(await app.lastSaveDialogDefault()).toBe('kit.3mf')
  await expect(page.getByText('Bins are in place on their baseplates')).toBeVisible()
  expect(both.map(({ name, open }) => [name, open])).toEqual([
    ['Bin 1', 0],
    ['Baseplate 1', 0]
  ])
  // A 3.4 mm recess for a screw's head, the 0.4 mm steps of its ceiling, 1 mm over them and a
  // 2.4 mm magnet, then the 4.65 mm of the sockets.
  expect(box(both[0])).toEqual([41, 41, 7.2, 32.6])
  expect(box(both[1])).toEqual([126, 84, 0, 11.85])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a baseplate and the bin on it are each exported on the ground', async () => {
  await previewBinOnBaseplate()
  const { page } = app

  // ── Each on its own, named after itself and standing on the ground ─────────
  await inExport('Bin 1').click()
  await app.openExport()
  await expect(page.getByText('1 of 2 items')).toBeVisible()
  await expect(page.getByText(/^This file shows bins in place/)).toHaveCount(0)
  await app.closeExport()
  const plate = await save3MF('plate.3mf')
  expect(plate.map(({ name, open }) => [name, open])).toEqual([['Baseplate 1', 0]])
  expect(plate.map(box)).toEqual([[126, 84, 0, 11.85]])
  await inExport('Bin 1').click()
  await inExport('Baseplate 1').click()
  expect((await save3MF('bin.3mf')).map(box)).toEqual([[41, 41, 0, 25.4]])
  await inExport('Baseplate 1').click()
  await app.openExport()
  await expect(page.getByText('2 of 2 items')).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a baseplate and the bin on it get a file each, and lie side by side on a print plate', async () => {
  await previewBinOnBaseplate()
  const { page } = app
  const folder = join(app.dir, 'parts')
  await mkdir(folder)
  await app.stubOpenDialog(folder)
  await app.openExport()
  await page.getByRole('radio', { name: 'File per item' }).click()
  await app.exportAs('STL')
  await expect(page.getByText('Exported 2 files to parts')).toBeVisible()
  expect((await readdir(folder)).sort()).toEqual(['Baseplate 1.stl', 'Bin 1.stl'])

  // ── Side by side on a print plate ──────────────────────────────────────────
  await app.previewView('plates').click()
  await expect(app.listTitle('plates', 1)).toBeVisible()
  const plates = app.plateList
  await expect(plates.getByText(/^Baseplate 1/)).toBeVisible()
  const onPlate = await save3MF('plates.3mf')
  expect(onPlate.map((part) => part.name)).toEqual(['Baseplate 1', 'Bin 1'])
  expect(onPlate.map((part) => part.min[2])).toEqual([0, 0])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a project of only a baseplate previews, reopens with its features, and says when it is too large', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('baseplate')
  await app.addBaseplate(3, 2)
  const properties = app.properties
  await properties.getByRole('checkbox', { name: 'Magnet holes' }).click()
  await properties.getByRole('checkbox', { name: 'Drawer screw holes' }).click()
  const file = join(app.dir, 'kit.gfstudio')
  const saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates[0]).toMatchObject({
    features: [{ type: 'magnetHoles' }, { type: 'drawerScrewHoles', cells: 'all' }]
  })

  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  // With one item there is nothing to choose.
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  expect((await app.save(file)).layoutSnapshot).toEqual(saved.layoutSnapshot)

  // ── Too large to build: said, with what to do, and nothing hangs ───────────
  await app.switchTo('layout')
  await app.selectTool('baseplate')
  await app.row('Baseplate 1').click()
  for (const side of [/^Width/, /^Depth/]) {
    await properties.getByRole('button', { name: side }).click()
    await page.keyboard.type('100')
    await page.keyboard.press('Enter')
  }
  await app.switchTo('review')
  await expect(page.getByText('⚠ Too large')).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByText('Baseplate 1 is too large to build. Make it smaller in Design.')
  ).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})

// eslint-disable-next-line no-empty-pattern
test('a drawer is filled with a baseplate that is padded to its sides, with a bin on its cells', async ({}, testInfo) => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'drawer.gfstudio')
  const action = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true })
  const setSide = async (name: RegExp, mm: string): Promise<void> => {
    await page.getByRole('button', { name }).click()
    await page.keyboard.type(mm)
    await page.keyboard.press('Enter')
  }

  // ── Nothing to fill or pad to until there is a drawer ──────────────────────
  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('baseplate')
  // Fill drawer is the drawer's, and under Space the left panel only offers to add one.
  await expect(app.leftPanel.getByText('No drawer', { exact: true })).toBeVisible()
  await expect(action('Fill drawer')).toHaveCount(0)
  // Lining up and padding are a baseplate's, and say what they wait for.
  await app.addBaseplate(1, 1)
  await expect(app.sectionTitle('inTheDrawer')).toBeVisible()
  await expect(action('Pad to drawer')).toHaveAttribute('aria-disabled', 'true')
  await expect(action('Pad to drawer')).toHaveAccessibleDescription(
    'Add a drawer to align and pad to it.'
  )
  await expect(app.drawerAlignment('Left')).toBeDisabled()
  await app.menu('undo')
  await expect(app.properties).toHaveCount(0)

  // ── Added, the drawer is selected, and its size is in its properties ───────
  await action('Add drawer').click()
  await app.expectRowSelected(app.drawerRow)
  await expect(app.sectionTitle('space')).toBeVisible()
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await expect(app.sectionTitle('fill')).toBeVisible()
  // Clearance is on a row of its own, and runs to the edge of the panel as the buttons do.
  const rightEdge = async (of: ReturnType<typeof action>): Promise<number> => {
    const box = (await of.boundingBox())!
    return Math.round(box.x + box.width)
  }
  expect(await rightEdge(page.getByRole('button', { name: /^Drawer clearance/ }))).toBe(
    await rightEdge(action('Fill drawer'))
  )
  // Nothing is lined up here: the two groups say where Fill drawer puts the baseplate.
  await expect(app.fillPosition('Center')).toBeChecked()
  await expect(app.fillPosition('Middle')).toBeChecked()
  await expect(app.drawerAlignment('Center')).toHaveCount(0)
  await setSide(/^Drawer width/, '300')
  await setSide(/^Drawer depth/, '200')
  await expect(app.drawerRow).toHaveAccessibleName('Drawer 300 × 200 mm')
  const onlyDrawer = (await app.save(file)).layoutSnapshot

  // ── Fill drawer leaves the keys with the canvas: Delete removes what it added ──
  await action('Fill drawer').click()
  await app.expectRowSelected(app.row('Baseplate 1'))
  // The button went with the drawer's properties. The keyboard is on the new baseplate's row,
  // not on a control of its properties, where Enter would change it and Delete could be a
  // field's.
  await expect(app.row('Baseplate 1')).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(app.row('Baseplate 1')).toHaveCount(0)
  await app.expectLatestSteps('Delete Baseplate 1', 'Add Baseplate 1')
  await app.menu('undo')
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 7×4')
  await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot).toEqual(onlyDrawer)

  // ── A width typed and not entered is entered before a command, as its own step ──
  const typeWidth = async (mm: string): Promise<void> => {
    await app.drawerRow.click()
    await page.getByRole('button', { name: /^Drawer width/ }).click()
    await page.keyboard.type(mm)
    await expect(page.getByRole('textbox', { name: 'Drawer width' })).toHaveValue(mm)
  }
  /** Undo the command, find the width that was typed, and undo that too. */
  const undoBoth = async (name: string): Promise<void> => {
    await app.menu('undo')
    await expect(app.drawerRow).toHaveAccessibleName(name)
    await app.menu('undo')
    expect((await app.save(file)).layoutSnapshot).toEqual(onlyDrawer)
  }
  await typeWidth('310')
  await app.commandButton('deleteSelected').click()
  await expect(app.drawerRow).toHaveCount(0)
  await app.expectLatestSteps('Delete drawer', 'Change drawer')
  await undoBoth('Drawer 310 × 200 mm')

  await typeWidth('320')
  await action('Fill drawer').click()
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 7×4')
  await expect(app.drawerRow).toHaveAccessibleName('Drawer 320 × 200 mm')
  await app.expectLatestSteps('Add Baseplate 1', 'Change drawer')
  await undoBoth('Drawer 320 × 200 mm')

  // A right-click on the drawer's row opens its menu, and Delete there comes after the width.
  await typeWidth('330')
  await app.drawerRow.click({ button: 'right' })
  await app.menuItem('delete').click()
  await expect(app.drawerRow).toHaveCount(0)
  await app.expectLatestSteps('Delete drawer', 'Change drawer')
  await undoBoth('Drawer 330 × 200 mm')
  await app.drawerRow.click()

  // ── Filled, with what is left over split evenly ────────────────────────────
  await action('Fill drawer').click()
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 7×4')
  // Filled with the Baseplate tool, it ends as a drawn one does: with Select to move it.
  await expect(app.tool('select')).toBeChecked()
  await app.expectWorkingOnBaseplates(true)
  let { layoutSnapshot } = await app.save(file)
  expect(layoutSnapshot.drawer).toEqual({ x: 0, y: 0, width: 300, depth: 200, clearance: 0.5 })
  expect(layoutSnapshot.baseplates).toMatchObject([{ x: 3, y: -16, widthUnits: 7, depthUnits: 4 }])

  // ── To the left, and undone with the grid ──────────────────────────────────
  // The new baseplate is selected, so the panel is its properties now.
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  await app.drawerAlignment('Left').click()
  const aligned = (await app.save(file)).layoutSnapshot
  expect(aligned.baseplates).toMatchObject([{ x: 0.5, y: -16 }])
  expect(aligned.gridConfig.origin).toEqual({ x: 0.5, y: -16 })
  await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)
  // ── A name typed and not entered is entered before a command, as its own step ──
  const name = app.properties.getByRole('textbox', { name: 'Baseplate name' })
  await app.row('Baseplate 1').click()
  await name.fill('Tray')
  await app.commandButton('deleteSelected').click()
  await expect(app.listTitle('baseplates', 1)).toHaveCount(0)
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await app.expectLatestSteps('Delete Tray', 'Rename Tray')
  await app.menu('undo')
  await expect(app.row('Tray')).toHaveAccessibleName('Tray 7×4')
  await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)

  await app.row('Baseplate 1').click()
  await name.fill('Tray')
  await app.drawerRow.click({ button: 'right' })
  await app.menuItem('delete').click()
  await expect(app.drawerRow).toHaveCount(0)
  await expect(app.row('Tray')).toHaveAccessibleName('Tray 7×4')
  await app.expectLatestSteps('Delete drawer', 'Rename Tray')
  await app.menu('undo')
  await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)

  // Undo left nothing selected. In the drawer's properties the alignment is only chosen.
  await app.drawerRow.click()
  await app.fillPosition('Center').click()

  // ── A bin that was cut goes on the grid as it is when pasted ───────────────
  await app.backToBins()
  await app.addBin(1, 1)
  await app.menu('cut')
  await app.expectBinCount(0)
  await app.selectTool('baseplate')
  await app.row('Baseplate 1').click()
  await app.drawerAlignment('Left').click()
  await app.backToBins()
  await app.menu('paste')
  await app.expectBinCount(1)
  expect((await app.save(file)).layoutSnapshot.groups).toMatchObject([{ x: 0.5, y: -16 }])
  // The paste, the alignment, the cut and the bin.
  for (let step = 0; step < 4; step++) await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)
  await app.selectTool('baseplate')
  await app.drawerRow.click()
  await app.fillPosition('Center').click()
  // Chosen with the drawer selected, it moved nothing and is no step.
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)

  // ── Padded out to the drawer ───────────────────────────────────────────────
  await app.row('Baseplate 1').click()
  const properties = app.properties
  await properties.getByRole('button', { name: 'Pad to drawer', exact: true }).click()
  await expect(properties.getByText('15.5')).toHaveCount(2)
  // For a person to look at.
  await page.screenshot({ path: testInfo.outputPath('drawer.png') })

  // ── A bin goes on the cells, off the canvas origin ─────────────────────────
  await app.backToBins()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  ;({ layoutSnapshot } = await app.save(file))
  expect(layoutSnapshot.baseplates).toMatchObject([
    { x: 3, y: -16, padding: { left: 2.5, right: 2.5, front: 15.5, back: 15.5 } }
  ])
  expect(layoutSnapshot.groups).toMatchObject([{ x: 3, y: -16 }])

  // ── The drawer's outline stays while bins are worked on, out of the way of clicks ──
  {
    // A loose rectangle, to find places on screen from the saved file.
    const looseFrom = { x: 860, y: 140 }
    const looseTo = { x: 900, y: 170 }
    await app.selectTool('rectangle')
    await app.drag(looseFrom, looseTo)
    await app.expectShapeCount(1)
    const [loose] = (await app.save(file)).layoutSnapshot.shapes
    const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
    await app.menu('undo')
    await app.expectShapeCount(0)
    await app.selectTool('select')
    const selectedBin = app.binRows.and(app.selectedRows)

    // The bin goes a cell to the left, so the drawer's left side runs under it.
    const inBin = toScreen({ x: 3 + CELL / 2, y: -16 - CELL / 2 })
    const inMovedBin = toScreen({ x: 3 - CELL / 2, y: -16 - CELL / 2 })
    await app.drag(inBin, inMovedBin)
    expect((await app.save(file)).layoutSnapshot.groups).toMatchObject([{ x: 3 - CELL, y: -16 }])
    await page.mouse.click(inMovedBin.x, inMovedBin.y)
    await expect(selectedBin).toHaveCount(1)
    // On the drawer's left side: above the bin, and where the bin lies over it.
    const onOutline = toScreen({ x: 0, y: -120 })
    const onOutlineOverBin = toScreen({ x: 0, y: -16 - CELL / 2 })

    // A click on the outline is a click on the empty canvas.
    await page.mouse.click(onOutline.x, onOutline.y)
    await expect(app.selectedRows).toHaveCount(0)
    await expect(app.properties).toHaveCount(0)
    // A drag from it is a rubber band, which takes the bin it reaches.
    await app.drag(onOutline, inMovedBin)
    await expect(selectedBin).toHaveCount(1)
    await page.mouse.click(onOutline.x, onOutline.y)
    await expect(app.selectedRows).toHaveCount(0)
    // And a click on a bin where the outline runs under it takes the bin.
    await page.mouse.click(onOutlineOverBin.x, onOutlineOverBin.y)
    await expect(selectedBin).toHaveCount(1)
    await expect(app.sectionTitle('binProperties')).toBeVisible()
    // The bin goes back.
    await app.menu('undo')
    await expect(app.selectedRows).toHaveCount(0)

    // The outline is drawn the same whichever side is worked on. Its back right corner is
    // clear of the bin, the panels and the hint, and nothing is selected in either picture.
    const corner = toScreen({ x: 300, y: -200 })
    const clip = {
      x: Math.round(corner.x) - 24,
      y: Math.round(corner.y) - 24,
      width: 48,
      height: 48
    }
    /**
     * The corner as the canvas draws it now. Call it once the window shows that what was done
     * is done: the canvas draws on the next frame, so this lets two go by and takes one picture.
     * A picture taken sooner could be of the canvas as it was, and match by that alone.
     */
    const cornerDrawn = async (): Promise<Buffer> => {
      await page.evaluate(
        () =>
          new Promise<void>((drawn) =>
            requestAnimationFrame(() => requestAnimationFrame(() => drawn()))
          )
      )
      return page.screenshot({ clip })
    }
    const amongBins = await cornerDrawn()
    await app.selectTool('baseplate')
    await app.expectWorkingOnBaseplates(true)
    expect((await cornerDrawn()).equals(amongBins), 'the same among baseplates').toBe(true)
    // It is the outline that the picture is of: with the drawer deleted it is another. This one
    // waits for a change, so it looks until there is one.
    await app.drawerRow.click({ button: 'right' })
    await app.menuItem('delete').click()
    await expect(app.drawerRow).toHaveCount(0)
    await expect
      .poll(async () => (await page.screenshot({ clip })).equals(amongBins), 'gone with the drawer')
      .toBe(false)
    await app.menu('undo')
    await expect(app.drawerRow).toHaveAccessibleName('Drawer 300 × 200 mm')
    expect((await cornerDrawn()).equals(amongBins), 'back with the drawer').toBe(true)
    // Esc: `backToBins` returns once the hint says the bins are worked on again.
    await app.backToBins()
    expect((await cornerDrawn()).equals(amongBins), 'the same back among the bins').toBe(true)
    expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)
  }

  // ── Reopened as it was, and built with its padding ─────────────────────────
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectBinCount(1)
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  const path = join(app.dir, 'drawer.3mf')
  await app.stubSaveDialog(path)
  await app.exportAs('3MF')
  const [bin, plate] = await partsInFile(path)
  expect([bin.open, plate.open]).toEqual([0, 0])
  // The drawer less its clearance, with the bin's foot in a socket.
  expect(plate.max[0] - plate.min[0]).toBeCloseTo(299, 2)
  expect(plate.max[1] - plate.min[1]).toBeCloseTo(199, 2)
  expect(bin.min[2]).toBeLessThan(plate.max[2])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a name being typed is entered before the Baseplate tool draws or the canvas is panned, and the keys go back to the canvas', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const steps = app.historySteps
  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('baseplate')
  await app.addBaseplate(1, 1)
  // The Baseplate tool again, which keeps what is selected: its name is there to type.
  await app.selectTool('baseplate')
  const name = app.properties.getByRole('textbox', { name: 'Baseplate name' })

  // ── A press of the Baseplate tool takes the keyboard from the field ────────
  await name.fill('Left')
  await expect(name).toBeFocused()
  await app.drag({ x: 430, y: 480 }, { x: 530, y: 560 })
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  await expect(app.row('Left')).toBeVisible()
  // Delete is for the baseplate just drawn, which is selected, not for a letter of a name.
  await page.keyboard.press('Delete')
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.row('Left')).toHaveAccessibleName('Left 1×1')
  await app.historyButton.click()
  // The name was entered before the baseplate was drawn, which so got the name that was
  // free again. Newest first.
  await expect(steps.nth(0)).toHaveText('Delete Baseplate 1')
  await expect(steps.nth(1)).toHaveText('Add Baseplate 1')
  await expect(steps.nth(2)).toHaveText('Rename Left')
  await expect(steps.nth(3)).toHaveText('Add Baseplate 1')
  await app.historyButton.click()

  // ── So does a pan, with the middle button or with Alt ──────────────────────
  await app.row('Left').click()
  await name.fill('Right')
  await expect(name).toBeFocused()
  await page.mouse.move(430, 480)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(480, 520, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  await expect(app.row('Right')).toBeVisible()
  await expect(name).not.toBeFocused()

  await name.fill('Far')
  await expect(name).toBeFocused()
  await page.keyboard.down('Alt')
  await app.drag({ x: 480, y: 520 }, { x: 430, y: 480 })
  await page.keyboard.up('Alt')
  await expect(app.row('Far')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(app.row('Far')).toHaveCount(0)
  await app.historyButton.click()
  await expect(steps.nth(0)).toHaveText('Delete Far')
  await expect(steps.nth(1)).toHaveText('Rename Far')
  await expect(steps.nth(2)).toHaveText('Rename Right')

  // ── And each closes a menu that is open, as any press on the canvas does ───
  // A menu of the menu bar closes on a press outside of it, and the press does its work as
  // well: so it is with Select, and with Rectangle. Left open, the menu would keep the keys.
  const openFileMenu = async (): Promise<void> => {
    await app.openMenu('file')
    // The menu starts to wait for a press a moment after it opens, sooner than a hand can
    // press: once it has the keyboard, and the timers queued by then have run.
    await expect(app.menus).toBeFocused()
    await page.evaluate(() => new Promise((ran) => setTimeout(ran, 0)))
  }
  await expect(app.tool('select')).toBeChecked()
  await openFileMenu()
  await page.mouse.click(430, 480)
  await expect(app.menus, 'a press with Select').toHaveCount(0)

  await app.selectTool('baseplate')
  await openFileMenu()
  await app.drag({ x: 430, y: 480 }, { x: 530, y: 560 })
  await expect(app.menus, 'a press with the Baseplate tool').toHaveCount(0)
  await expect(steps.nth(0)).toHaveText('Add Baseplate 1')
  // The keys are the canvas's, which they are not while a menu is open.
  await page.keyboard.press('Delete')
  await expect(steps.nth(0)).toHaveText('Delete Baseplate 1')

  await openFileMenu()
  await page.mouse.move(430, 480)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(480, 520, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  await expect(app.menus, 'a pan with the middle button').toHaveCount(0)

  await openFileMenu()
  await page.keyboard.down('Alt')
  await app.drag({ x: 480, y: 520 }, { x: 430, y: 480 })
  await page.keyboard.up('Alt')
  await expect(app.menus, 'a pan with Alt').toHaveCount(0)
  // History is a panel, not a menu: a press on the canvas leaves it open, with any tool.
  await expect(app.history).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a baseplate left off the grid by lining up another goes back on it when it is dragged', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'snap.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()
  // A loose rectangle, to find places on screen from the saved file.
  const looseFrom = { x: 860, y: 140 }
  const looseTo = { x: 900, y: 170 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let { layoutSnapshot } = await app.save(file)
  const toScreen = mappingFromDrawnRect(layoutSnapshot.shapes[0], looseFrom, looseTo)

  await app.selectTool('baseplate')
  await app.addBaseplate(1, 1)
  await app.addBaseplate(1, 1)
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  // From the keyboard: the button goes, and the new drawer's row takes the keyboard.
  await page.getByRole('button', { name: 'Add drawer', exact: true }).focus()
  await page.keyboard.press('Enter')

  // ── The drawer is selected by its row, and deleted like anything selected ──
  const drawer = app.drawerRow
  await expect(drawer).toBeFocused()
  // Added, it is selected, and the panel at the right is its properties.
  await expect(drawer).toHaveAccessibleName('Drawer 400 × 300 mm')
  await app.expectRowSelected(drawer)
  await app.expectRowSelected(app.row('Baseplate 2'), false)
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  const withDrawer = (await app.save(file)).layoutSnapshot
  expect(withDrawer.drawer).toMatchObject({ width: 400, depth: 300, clearance: 0.5 })
  // Delete selected, the last button of its properties.
  await app.commandButton('deleteSelected').click()
  await expect(drawer).toHaveCount(0)
  await expect(app.leftPanel.getByText('No drawer', { exact: true })).toBeVisible()
  await expect(app.properties).toHaveCount(0)
  await app.expectLatestSteps('Delete drawer')
  expect((await app.save(file)).layoutSnapshot.drawer).toBeUndefined()
  // One undo brings it back, not selected, with baseplates still what is worked on.
  await app.menu('undo')
  await app.expectRowSelected(drawer, false)
  await app.expectWorkingOnBaseplates(true)
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  expect((await app.save(file)).layoutSnapshot).toEqual(withDrawer)
  // The Delete key does the same for the row that was clicked.
  await drawer.click()
  await app.expectRowSelected(drawer)
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(drawer).toHaveCount(0)
  await app.expectLatestSteps('Delete drawer')
  await app.menu('undo')
  await app.expectWorkingOnBaseplates(true)
  expect((await app.save(file)).layoutSnapshot).toEqual(withDrawer)
  // Its right-click menu selects it and offers Delete, and nothing that copies or renames.
  await app.row('Baseplate 1').click()
  await drawer.click({ button: 'right' })
  await expect(app.menuItem('delete')).toBeVisible()
  for (const id of ['rename', 'cut', 'copy', 'duplicate'] as const) {
    await expect(app.menuItem(id)).toHaveCount(0)
  }
  // An open menu hides the rest of the window from a reader, so the row is read once it closes.
  await page.keyboard.press('Escape')
  await expect(app.menuItem('delete')).toHaveCount(0)
  await app.expectRowSelected(drawer)
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await app.expectWorkingOnBaseplates(true)
  // Chosen from that menu, Delete removes the drawer and not the baseplate that was selected.
  await app.row('Baseplate 1').click()
  await drawer.click({ button: 'right' })
  await app.menuItem('delete').click()
  await expect(drawer).toHaveCount(0)
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  await app.expectLatestSteps('Delete drawer')
  await app.menu('undo')
  await app.expectWorkingOnBaseplates(true)
  expect((await app.save(file)).layoutSnapshot).toEqual(withDrawer)
  // Esc with the drawer selected goes back to the bins. Baseplates worked on again start with
  // nothing selected: the drawer's row is not pressed and Properties is closed.
  await drawer.click()
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await app.backToBins()
  await expect(app.properties).toHaveCount(0)
  await app.selectTool('baseplate')
  await app.expectRowSelected(drawer, false)
  await expect(app.properties).toHaveCount(0)
  await app.selectTool('select')
  await app.expectWorkingOnBaseplates(true)

  // The second baseplate, lined up from its properties, takes the grid along.
  await app.row('Baseplate 2').click()
  await app.drawerAlignment('Center').click()
  ;({ layoutSnapshot } = await app.save(file))
  const [left, aligned] = layoutSnapshot.baseplates
  const { origin } = layoutSnapshot.gridConfig
  const cellsFrom = (at: number, line: number): number => (at - line) / CELL
  const isWhole = (cells: number): boolean => Math.abs(cells - Math.round(cells)) < 1e-6
  expect(isWhole(cellsFrom(aligned.x, origin.x))).toBe(true)
  expect(isWhole(cellsFrom(left.x, origin.x)), 'the other is off the grid').toBe(false)

  // Select moves a baseplate, and picking it does not go back to the bins.
  await app.selectTool('select')
  await expect(app.listTitle('baseplates', 2)).toBeVisible()
  await app.expectWorkingOnBaseplates(true)
  const middle = { x: left.x + CELL / 2, y: left.y - CELL / 2 }
  await app.drag(toScreen(middle), toScreen({ x: middle.x + CELL, y: middle.y }))
  ;({ layoutSnapshot } = await app.save(file))
  const [dragged, other] = layoutSnapshot.baseplates
  expect(other).toEqual(aligned)
  expect(dragged.x).not.toBe(left.x)
  expect(isWhole(cellsFrom(dragged.x, origin.x)), 'it is on the grid').toBe(true)
  expect(isWhole(cellsFrom(dragged.y, origin.y))).toBe(true)

  await app.menu('undo')
  expect((await app.save(file)).layoutSnapshot.baseplates).toEqual([left, aligned])
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('files from before baseplates open as they are, and a damaged baseplate is refused', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'old.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  const saved = await app.save(file)

  const layout: Record<string, unknown> = {
    ...saved.layoutSnapshot,
    gridConfig: { size: CELL, enabled: true, visible: true }
  }
  delete layout.baseplates
  const old: Record<string, unknown> = {
    ...saved,
    schemaVersion: '0.10.0',
    layoutSnapshot: layout
  }
  delete old.baseplates
  await writeFile(file, JSON.stringify(old))
  await app.stubOpenDialog(file)
  await app.menu('openProject')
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
  await app.menu('openProject')
  await expect(page.getByText(/baseplates\[0\]\.features\[0\]\.type/)).toBeVisible()
  await app.expectBinCount(1)
})

/** Open one of the projects `saveWithAndWithoutBaseplates` saved, by the name of its file. */
async function openFourBins(
  files: { plain: string; both: string },
  name: 'plain' | 'both'
): Promise<void> {
  await app.stubOpenDialog(files[name])
  await app.menu('openProject')
  // The project open before can have as many bins and shapes, so the title tells them apart.
  await expect(app.page).toHaveTitle(new RegExp(`^${name} - `))
  await expect(app.page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  await app.expectBinCount(4)
  await app.expectShapeCount(3)
}

/**
 * Start the app, and save a project of four bins twice: as it is, and with a baseplate under each
 * bin. The pockets are from the library, from an SVG file, and one with a top edge.
 */
async function saveWithAndWithoutBaseplates(): Promise<{
  files: { plain: string; both: string }
  withBaseplates: SavedProject
}> {
  app = await StudioApp.launch()
  const { page } = app
  // ── Bins with pockets from the library, from an SVG file and with a top edge ──
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  const sidebar = app.leftPanel.first()
  await app.binRows.click({ button: 'right' })
  await app.menuItem('addPocketFromLibrary').click()
  await sidebar.getByRole('radio', { name: 'Fill bin' }).click()
  await sidebar.getByRole('button', { name: /^Add \d+ pockets$/ }).click()
  await app.expectShapeCount(1)

  await app.addBin(2, 2)
  await app.expectBinCount(2)
  await app.row('Bin 2').click()
  const drawing = join(app.dir, 'ring.svg')
  await writeFile(
    drawing,
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 40 40">' +
      '<path fill-rule="evenodd" d="M2 2H38V38H2ZM14 14H26V26H14Z"/></svg>'
  )
  await app.stubOpenDialog(drawing)
  await app.menu('importSvg')
  await app.expectShapeCount(2)
  await app.addBin(2, 2)
  await app.expectBinCount(3)
  // Too long to share a plate with all the others.
  await app.addBin(4, 3)
  await app.expectBinCount(4)
  const saved = await app.save(join(app.dir, 'start.gfstudio'))

  const plain = structuredClone(saved)
  const { shapes, groups } = plain.layoutSnapshot
  const edged = groups.find((group) => group.metadata?.name === 'Bin 3')!
  const ring = shapes.find((shape) => shape.type === 'svgPath')!
  edged.childIds.push('edged')
  shapes.push({
    ...ring,
    id: 'edged',
    type: 'rect',
    x: 0,
    y: 0,
    width: 30,
    height: 20,
    groupId: edged.id,
    metadata: {
      name: 'Edged',
      pocket: { clearance: 0.25, depth: 8, edge: { style: 'fillet', size: 2 } }
    }
  })
  for (const key of ['pathData', 'fillRule']) delete (shapes.at(-1) as never)[key]
  const withBaseplates = structuredClone(plain)
  const padding = { left: 0, right: 5, front: 0, back: 0 }
  withBaseplates.layoutSnapshot.baseplates = groups.map((bin, i) => ({
    id: `plate-${i}`,
    name: `Baseplate ${i + 1}`,
    x: bin.x,
    y: bin.y,
    widthUnits: bin.metadata!.widthUnits!,
    depthUnits: bin.metadata!.depthUnits!,
    padding,
    features: []
  }))
  const files = { plain: join(app.dir, 'plain.gfstudio'), both: join(app.dir, 'both.gfstudio') }
  await writeFile(files.plain, JSON.stringify(plain))
  await writeFile(files.both, JSON.stringify(withBaseplates))
  return { files, withBaseplates }
}

test('a project with baseplates under its bins opens as it is, and saves and undoes to the same', async () => {
  const { files, withBaseplates } = await saveWithAndWithoutBaseplates()
  const { page } = app
  await openFourBins(files, 'both')
  await app.row('Bin 3').click()
  await page.keyboard.press('Delete')
  await app.expectBinCount(3)
  await app.selectTool('baseplate')
  await app.row('Baseplate 2').click()
  await page.keyboard.press('Delete')
  await expect(app.listTitle('baseplates', 3)).toBeVisible()
  const changed = (await app.save(files.both)).layoutSnapshot
  expect([changed.groups.length, changed.baseplates.length]).toEqual([3, 3])
  await app.menu('undo')
  await app.menu('undo')
  expect((await app.save(files.both)).layoutSnapshot).toEqual(withBaseplates.layoutSnapshot)
  expect(app.errors).toEqual([])
})

/** Open a project of four bins in Preview, with every bin to be exported and no baseplate. */
async function previewItsBins(
  files: { plain: string; both: string },
  name: 'plain' | 'both'
): Promise<void> {
  const { page } = app
  await app.switchTo('layout')
  await openFourBins(files, name)
  await app.switchTo('review')
  const items = name === 'both' ? 8 : 4
  await expect(page.getByText(/\bReady$/)).toHaveCount(items, { timeout: 60_000 })
  await expect(app.listTitle('baseplates', 4)).toHaveCount(name === 'both' ? 1 : 0)
  if (name === 'both') await page.getByRole('checkbox', { name: 'All baseplates' }).click()
}

test('baseplates change nothing about the layout exported, whatever is cut in the bins', async () => {
  const { files } = await saveWithAndWithoutBaseplates()
  const exported = async (name: 'plain' | 'both'): Promise<string> => {
    await previewItsBins(files, name)
    const stl = join(app.dir, `${name}.stl`)
    await app.stubSaveDialog(stl)
    await app.exportAs('STL')
    return readWhenComplete(stl, async (bytes) => {
      if (bytes.length < 84 || bytes.length !== 84 + bytes.readUInt32LE(80) * 50) {
        throw new Error(`STL is ${bytes.length} bytes`)
      }
      return bytes.subarray(80).toString('base64')
    })
  }
  // With baseplates first, so that one left behind would show without them.
  const over = await exported('both')
  const without = await exported('plain')
  // Not `toBe`: a difference would print megabytes.
  expect(over === without, 'the STL file is the same').toBe(true)
  expect(app.errors).toEqual([])
})

test('baseplates change nothing about the plates of bins, whatever is cut in those', async () => {
  const { files } = await saveWithAndWithoutBaseplates()
  const { page } = app
  await app.menu('preferences')
  await page.getByRole('tab', { name: 'Printer' }).click()
  await page.getByRole('combobox', { name: 'Print bed' }).click()
  await page.getByRole('option', { name: 'Bambu Lab A1 mini', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Print bed' })).toHaveText('Bambu Lab A1 mini')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const exported = async (name: 'plain' | 'both'): Promise<{ shown: string; plates: string[] }> => {
    await previewItsBins(files, name)
    await app.previewView('plates').click()
    const shown = await app.plateList.innerText()
    const folder = join(app.dir, name)
    await mkdir(folder)
    await app.stubOpenDialog(folder)
    await app.exportAs('3MF')
    await expect.poll(async () => (await readdir(folder)).length).toBe(2)
    const plates = await Promise.all(
      (await readdir(folder)).sort().map((file) =>
        readWhenComplete(join(folder, file), async (bytes) => {
          const model = await (
            await JSZip.loadAsync(bytes)
          )
            .file('3D/3dmodel.model')!
            .async('string')
          // The names above the mesh have the project's in them.
          return model.slice(model.indexOf('<mesh>'))
        })
      )
    )
    return { shown, plates }
  }
  const without = await exported('plain')
  const over = await exported('both')
  expect(without.shown).toContain('Bin 3')
  expect(over.shown).toBe(without.shown)
  // Not `toEqual`: a difference would print megabytes.
  expect(
    JSON.stringify(over.plates) === JSON.stringify(without.plates),
    'the plates are the same'
  ).toBe(true)
  expect(app.errors).toEqual([])
})
