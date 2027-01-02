import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { TOOLS } from '../src/shared/names'
import type { ToolId } from '../src/shared/names'
import { StudioApp, mappingFromDrawnRect, readWhenComplete } from './app'
import type { Point, SavedGroup, SavedProject, WorldToScreen } from './app'

let app: StudioApp
/** The middle of each bin on screen, where its pocket is. */
let first: Point
let second: Point
/** The bins as they were saved, "Bin 1" first, and where a place in the layout is on screen. */
let bins: SavedGroup[]
let toScreen: WorldToScreen
/** The file the project was saved to, with its bins and the pocket in none. */
let file: string

test.afterEach(async () => {
  await app.close()
})

const row = (name: string): Locator => app.row(name)
/** The rows of a list of the left panel, top to bottom. */
const rowsIn = (list: 'space' | 'baseplates' | 'bins' | 'notInBin'): Locator =>
  app.section(list).getByRole('treeitem')

/**
 * Two 2 by 2 bins with a pocket in each, and a pocket in no bin: "Rectangle 1" in none,
 * "Rectangle 2" in "Bin 1" and "Rectangle 3" in "Bin 2".
 */
async function startWithTwoBins(): Promise<void> {
  app = await StudioApp.launch()
  file = join(app.dir, 'outline.gfstudio')
  await app.startProject()
  await app.addBin(2, 2)
  await app.addBin(2, 2)
  await app.expectBinCount(2)
  // A loose rectangle, to find places on screen from the saved file.
  const [looseFrom, looseTo] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  const saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes[0].groupId, 'the rectangle is in no bin').toBeNull()
  toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  bins = saved.layoutSnapshot.groups
  ;[first, second] = bins.map((bin) =>
    toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })
  )
  for (const at of [first, second]) {
    await app.selectTool('rectangle')
    await app.drag({ x: at.x - 15, y: at.y - 15 }, { x: at.x + 15, y: at.y + 15 })
  }
  await app.expectShapeCount(3)
}

/**
 * Draw a pocket 10 mm square in the lower left corner of a bin, clear of the one in its middle
 * and with room over it for a copy. `shapes` is how many pockets the panel lists after it.
 */
async function drawSmallPocket(bin: SavedGroup, shapes: number): Promise<void> {
  await app.selectTool('rectangle')
  await app.drag(
    toScreen({ x: bin.x + 6, y: bin.y - 16 }),
    toScreen({ x: bin.x + 16, y: bin.y - 6 })
  )
  await app.expectShapeCount(shapes)
}

/** Places on the canvas in no bin, each for a pocket 30 px square: its upper left corner. */
function looseSpots(count: number): Point[] {
  const taken = bins.map((bin) => {
    const corners = [
      toScreen({ x: bin.x, y: bin.y }),
      toScreen({ x: bin.x + bin.width, y: bin.y - bin.height })
    ]
    const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)]
    return {
      left: Math.min(...xs) - 20,
      right: Math.max(...xs) + 20,
      top: Math.min(...ys) - 20,
      bottom: Math.max(...ys) + 20
    }
  })
  // Left of "Rectangle 1", on its line and the one under it.
  const spots = [140, 200]
    .flatMap((y) => [800, 740, 680, 620, 560, 500].map((x) => ({ x, y })))
    .filter(({ x, y }) =>
      taken.every((box) => x + 30 < box.left || x > box.right || y + 30 < box.top || y > box.bottom)
    )
  expect(spots.length, 'room on the canvas beside the bins').toBeGreaterThanOrEqual(count)
  return spots.slice(0, count)
}

/** Type a value into a number field: its button is named with the value, as "Count X, 2". */
async function setField(scope: Locator, name: string, value: number): Promise<void> {
  await scope.getByRole('button', { name: new RegExp(`^${name}, `) }).click()
  const input = scope.getByRole('textbox', { name, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

/**
 * Make a pattern of the selection through the dialog: two copies, one over the other, or this
 * many across and up.
 */
async function patternUp(across = 1, up = 2): Promise<void> {
  await app.menu('pattern')
  const dialog = app.page.getByRole('dialog', { name: 'Pattern' })
  await expect(dialog).toBeVisible()
  await setField(dialog, 'Count X', across)
  await setField(dialog, 'Count Y', up)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

/** Group what is selected, and return the new group's row: "Group 1" is the first. */
async function group(name: string): Promise<Locator> {
  await app.page.keyboard.press('ControlOrMeta+g')
  await expect(row(name)).toBeVisible()
  return row(name)
}

/** The step each of these rows is on, top to bottom: 1 for a row under no other. */
const levelsOf = async (rows: Locator): Promise<string[]> =>
  rows.evaluateAll((all) => all.map((one) => one.getAttribute('aria-level') ?? ''))

test('each bin’s pockets are listed under it, and a closed bin stays closed', async () => {
  await startWithTwoBins()
  const { page } = app
  const [bin1, bin2] = [row('Bin 1'), row('Bin 2')]

  // ── What the panel lists, in its order ─────────────────────────────────────
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Rectangle 2/, /^Bin 2/, /^Rectangle 3/])
  await expect(rowsIn('notInBin')).toHaveText([/^Rectangle 1/])
  await expect(app.listTitle('notInBin', 1)).toBeVisible()
  // The tabs, then Bins, then Not in a bin, each under the one before. The pocket library is
  // the Library tab, and no longer a part of the outline.
  const tops = await Promise.all(
    [app.leftTab('library'), app.listTitle('bins', 2), app.listTitle('notInBin', 1)].map(
      async (title) => (await title.boundingBox())!.y
    )
  )
  expect([...tops].sort((a, b) => a - b)).toEqual(tops)
  expect(new Set(tops).size, 'each under the one before').toBe(tops.length)
  await app.expectLeftTab('outline')
  await expect(app.leftPanel.getByText('Pocket library')).toHaveCount(0)
  // A pocket's row is one step in from its bin's, and says so.
  await expect(bin1).toHaveAttribute('aria-level', '1')
  await expect(row('Rectangle 2')).toHaveAttribute('aria-level', '2')
  await expect(row('Rectangle 1')).toHaveAttribute('aria-level', '1')
  await app.expectRowOpen(bin1)
  await app.expectRowOpen(bin2)
  // A row with nothing under it says nothing of being open.
  await app.expectRowOpen(row('Rectangle 2'), null)
  await app.expectRowOpen(row('Rectangle 1'), null)

  // ── The triangle closes the bin, and selects nothing ───────────────────────
  await row('Rectangle 1').click()
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1, false)
  await expect(row('Rectangle 2')).toHaveCount(0)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Bin 2/, /^Rectangle 3/])
  await expect(app.selectedRows).toHaveCount(1)
  await app.expectRowSelected(row('Rectangle 1'))
  // The title still counts both bins.
  await app.expectBinCount(2)

  // ── It stays closed: another row selected ──────────────────────────────────
  await bin2.click()
  await app.expectRowSelected(bin2)
  await app.expectRowOpen(bin1, false)
  // A click on the rest of the closed row selects it, and leaves it closed.
  await bin1.click()
  await app.expectRowSelected(bin1)
  await app.expectRowOpen(bin1, false)
  await app.expectRowHoldsSelection(bin1, false)

  // ── Its pocket selected on the canvas ──────────────────────────────────────
  await row('Rectangle 1').click()
  await app.expectRowSelected(row('Rectangle 1'))
  await page.mouse.click(first.x, first.y)
  await expect(app.sectionTitle('shapeProperties')).toBeVisible()
  await expect(app.properties.getByRole('textbox', { name: 'Shape name' })).toHaveValue(
    'Rectangle 2'
  )
  await app.expectRowOpen(bin1, false)
  await expect(row('Rectangle 2')).toHaveCount(0)
  // No row is the selected one. The closed bin's says the selection is in it.
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRowHoldsSelection(bin1)
  await app.expectRowHoldsSelection(bin2, false)
  await expect(bin1).toHaveAccessibleName(/^Bin 1 2×2 \(3u\)\s*, selection inside$/)

  // ── Undo and redo ──────────────────────────────────────────────────────────
  // The pocket is deleted: the bin has nothing under it, and says nothing of being open.
  await page.keyboard.press('Delete')
  await app.expectRowOpen(bin1, null)
  await app.expectRowHoldsSelection(bin1, false)
  // It comes back under a bin that is closed as it was left.
  await app.menu('undo')
  await app.expectRowOpen(bin1, false)
  await expect(row('Rectangle 2')).toHaveCount(0)
  await app.menu('redo')
  await app.expectRowOpen(bin1, null)
  await app.menu('undo')
  await app.expectRowOpen(bin1, false)
  await app.expectRowOpen(bin2)

  // ── A closed bin emptied, and a pocket drawn in it ─────────────────────────
  await page.mouse.click(first.x, first.y)
  await app.expectRowHoldsSelection(bin1)
  await page.keyboard.press('Delete')
  // With nothing under it the row has no triangle, and says nothing of being open.
  await app.expectRowOpen(bin1, null)
  await expect(app.rowToggle('Bin 1').locator('svg')).toHaveCount(0)
  await app.selectTool('rectangle')
  await app.drag({ x: first.x - 15, y: first.y - 15 }, { x: first.x + 15, y: first.y + 15 })
  await expect(app.properties.getByRole('textbox', { name: 'Shape name' })).toBeVisible()
  // The bin is closed as it was left. The new pocket is selected, under a row that says so.
  await app.expectRowOpen(bin1, false)
  await expect(app.rowToggle('Bin 1').locator('svg')).toHaveCount(1)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Bin 2/, /^Rectangle 3/])
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRowHoldsSelection(bin1)
  // Right opens it, and the pocket shows.
  await bin1.focus()
  await page.keyboard.press('ArrowRight')
  await app.expectRowOpen(bin1)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Rectangle \d/, /^Bin 2/, /^Rectangle 3/])
  await expect(app.selectedRows).toHaveText([/^Rectangle \d/])
  await app.expectRowHoldsSelection(bin1, false)
  // Back to the pocket it had, and closed again for what follows.
  await app.menu('undo')
  await app.expectRowOpen(bin1, null)
  await app.menu('undo')
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Rectangle 2/, /^Bin 2/, /^Rectangle 3/])
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1, false)

  // ── The closed bin deleted, and brought back ───────────────────────────────
  await bin1.click()
  await page.keyboard.press('Delete')
  await app.expectBinCount(1)
  await app.menu('undo')
  await app.expectBinCount(2)
  await app.expectRowOpen(bin1, false)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Bin 2/, /^Rectangle 3/])

  // ── Preview and back, which draws the panel anew ───────────────────────────
  await app.switchTo('review')
  await expect(app.rows).toHaveCount(0)
  await app.switchTo('layout')
  await app.expectRowOpen(bin1, false)
  await app.expectRowOpen(bin2)

  // ── The triangle opens it again ────────────────────────────────────────────
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Rectangle 2/, /^Bin 2/, /^Rectangle 3/])
  await app.expectShapeCount(3)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('rows open and close from the keyboard, and the keyboard stays on a row', async () => {
  await startWithTwoBins()
  const { page } = app
  const [bin1, bin2] = [row('Bin 1'), row('Bin 2')]

  // ── Left closes an open row, and Right opens it ────────────────────────────
  await bin1.click()
  await expect(bin1).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await app.expectRowOpen(bin1, false)
  await expect(bin1).toBeFocused()
  await expect(row('Rectangle 2')).toHaveCount(0)
  // Down and Up go by the rows that show, and open nothing.
  await page.keyboard.press('ArrowDown')
  await expect(bin2).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(bin1).toBeFocused()
  await app.expectRowOpen(bin1, false)
  // Right opens the row and stays on it. Once it is open, Right goes to the first row under it.
  await page.keyboard.press('ArrowRight')
  await app.expectRowOpen(bin1)
  await expect(bin1).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(row('Rectangle 2')).toBeFocused()
  // Left from a row with nothing under it goes to the row it is under.
  await page.keyboard.press('ArrowLeft')
  await expect(bin1).toBeFocused()
  await app.expectRowOpen(bin1)
  // None of that selected anything: the bin's row was clicked at the start.
  await expect(app.selectedRows).toHaveCount(1)
  await app.expectRowSelected(bin1)

  // ── A click on a triangle, with the keyboard on a row under its row ────────
  await row('Rectangle 2').click()
  await expect(row('Rectangle 2')).toBeFocused()
  // The triangle takes no keyboard itself, so pressing it puts the keyboard on its row, and
  // then the click closes the row: nothing closes over the row the keyboard is on.
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1, false)
  await expect(bin1).toBeFocused()
  await expect(page.locator('body')).not.toBeFocused()
  // The pocket is still selected, under a row that says so.
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRowHoldsSelection(bin1)
  // And the keys go on from there.
  await page.keyboard.press('ArrowDown')
  await expect(bin2).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowRight')
  await app.expectRowOpen(bin1)
  await app.expectRowSelected(row('Rectangle 2'))
  await app.expectRowHoldsSelection(bin1, false)
  await page.keyboard.press('ArrowRight')
  await expect(row('Rectangle 2')).toBeFocused()

  // ── Tab stops once in each list ────────────────────────────────────────────
  await page.keyboard.press('Tab')
  await expect(row('Rectangle 1')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(row('Rectangle 2')).toBeFocused()

  // ── Shift between two pockets in two bins takes them, and not the second one's bin ──
  await row('Rectangle 2').click()
  await row('Rectangle 3').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/, /^Rectangle 3/])
  await app.expectRowSelected(bin2, false)
  // The other way, back up the list.
  await row('Rectangle 3').click()
  await row('Rectangle 2').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/, /^Rectangle 3/])
  await app.expectRowSelected(bin1, false)

  // ── Shift reaches back from the closed row over the row last picked ────────
  await row('Rectangle 2').click()
  await app.rowToggle('Bin 1').click()
  await app.expectRowHoldsSelection(bin1)
  await bin2.click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Bin 1/, /^Bin 2/])
  await app.expectRowHoldsSelection(bin1, false)
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1)

  // ── Shift reaches along the rows as shown, from Bins on into Not in a bin ──
  await row('Rectangle 3').click()
  await row('Rectangle 1').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveCount(2)
  await app.expectRowSelected(row('Rectangle 3'))
  await app.expectRowSelected(row('Rectangle 1'))
  // Over a closed bin, the rows under it are not in the range one by one: the bin's row is.
  await app.rowToggle('Bin 2').click()
  await app.expectRowOpen(bin2, false)
  await row('Rectangle 2').click()
  await row('Rectangle 1').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/, /^Bin 2/, /^Rectangle 1/])
  await app.expectRowHoldsSelection(bin2, false)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('rows are one line at every depth, and Add at Bins adds a bin', async () => {
  await startWithTwoBins()
  const { page } = app

  // ── A long name is cut on one line, under a bin as on a bin ────────────────
  const long = 'A name of sixty characters for a pocket, to cut on one line.'
  expect(long).toHaveLength(60)
  for (const name of ['Bin 1', 'Rectangle 2']) {
    await row(name).dblclick()
    await page.keyboard.type(`${long.slice(0, -2)}${name === 'Bin 1' ? ' B' : ' P'}`)
    await page.keyboard.press('Enter')
  }
  const longBin = row(`${long.slice(0, -2)} B`)
  const longPocket = row(`${long.slice(0, -2)} P`)
  await expect(longBin).toBeVisible()
  await expect(longPocket).toBeVisible()
  const within = async (part: Locator, of: Locator): Promise<void> => {
    await expect(part).toBeVisible()
    const [box, around] = [(await part.boundingBox())!, (await of.boundingBox())!]
    expect(box.width).toBeGreaterThan(0)
    expect(box.x).toBeGreaterThanOrEqual(around.x)
    expect(box.x + box.width).toBeLessThanOrEqual(around.x + around.width)
    expect(box.y).toBeGreaterThanOrEqual(around.y)
    expect(box.y + box.height).toBeLessThanOrEqual(around.y + around.height)
  }
  for (const [cut, short, kind] of [
    [longBin, row('Bin 2'), '2×2 (3u)'],
    [longPocket, row('Rectangle 3'), 'Rectangle']
  ] as const) {
    const [cutBox, shortBox] = [(await cut.boundingBox())!, (await short.boundingBox())!]
    expect(cutBox.height, 'one line').toBe(shortBox.height)
    expect(cutBox.width).toBe(shortBox.width)
    const name = cut.locator('[data-row-name]')
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth), 'the name is cut').toBe(
      true
    )
    // What kind of thing it is is still there to read, inside the row.
    await within(cut.getByText(kind, { exact: true }), cut)
  }
  // The bin's triangle too. The pocket's row keeps the same room empty, 14 px further in.
  await within(app.rowToggle(`${long.slice(0, -2)} B`), longBin)
  const nameLeft = async (of: Locator): Promise<number> =>
    (await of.locator('[data-row-name]').boundingBox())!.x
  expect((await nameLeft(longPocket)) - (await nameLeft(longBin))).toBeCloseTo(14, 0)
  expect((await nameLeft(row('Rectangle 3'))) - (await nameLeft(row('Bin 2')))).toBeCloseTo(14, 0)
  expect(await nameLeft(row('Rectangle 1'))).toBeCloseTo(await nameLeft(row('Bin 2')), 0)

  // ── Add at Bins ────────────────────────────────────────────────────────────
  // The bins were added from its row, so it is still open, under the title.
  const add = app.addLink('bins')
  await expect(add).toHaveText('Add')
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  const size = app.addSizeField('bins', 'Width')
  await expect(size).toBeVisible()
  const [titleBox, sizeBox, firstRow] = [
    (await app.listTitle('bins', 2).boundingBox())!,
    (await size.boundingBox())!,
    (await longBin.boundingBox())!
  ]
  expect(sizeBox.y).toBeGreaterThan(titleBox.y)
  expect(sizeBox.y).toBeLessThan(firstRow.y)
  // Add is at the right of the title's line.
  const addBox = (await add.boundingBox())!
  expect(addBox.x).toBeGreaterThan(titleBox.x + titleBox.width)
  const middle = (box: { y: number; height: number }): number => box.y + box.height / 2
  expect(Math.abs(middle(addBox) - middle(titleBox)), 'on the title’s line').toBeLessThanOrEqual(2)
  // It hides the row, and `addBin` opens it again to add a bin, whose row is open.
  await add.click()
  await expect(add).toHaveAttribute('aria-expanded', 'false')
  await expect(size).toHaveCount(0)
  await app.addBin(1, 1)
  await app.expectBinCount(3)
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await app.expectRowOpen(row('Bin 3'), null)
  await app.expectShapeCount(3)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Rename opens the rows over what it names, at any depth', async () => {
  await startWithTwoBins()
  const { page } = app
  const bin1 = row('Bin 1')
  /** The field a name is typed in, in the row it names. */
  const nameField = app.section('bins').getByRole('textbox')
  const rename = async (): Promise<void> => {
    await page.mouse.click(first.x, first.y, { button: 'right' })
    await app.menuItem('rename', { exact: true }).click()
  }
  const [empty] = looseSpots(1)

  // ── A pocket under a closed bin, from the canvas ───────────────────────────
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1, false)
  await expect(row('Rectangle 2')).toHaveCount(0)
  // A right-click on the pocket selects it, and Rename is in its menu.
  await rename()
  await app.expectRowOpen(bin1)
  await expect(nameField).toBeFocused()
  await expect(nameField).toHaveValue('Rectangle 2')
  await page.keyboard.type('Slot')
  await page.keyboard.press('Enter')
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Slot/, /^Bin 2/, /^Rectangle 3/])
  await expect(row('Slot')).toBeFocused()

  // ── A group under a closed bin ─────────────────────────────────────────────
  await drawSmallPocket(bins[0], 4)
  await row('Slot').click()
  await row('Rectangle 4').click({ modifiers: ['ControlOrMeta'] })
  await group('Group 1')
  await app.rowToggle('Group 1').click()
  await app.rowToggle('Bin 1').click()
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Bin 2/, /^Rectangle 3/])
  // A click on one of its pockets on the canvas takes the group.
  await page.mouse.click(empty.x + 15, empty.y + 15)
  await page.mouse.click(first.x, first.y)
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  await rename()
  await app.expectRowOpen(bin1)
  await expect(nameField).toBeFocused()
  await expect(nameField).toHaveValue('Group 1')
  await page.keyboard.type('Pair')
  await page.keyboard.press('Enter')
  await expect(row('Pair')).toBeFocused()
  // The rows over it were opened, and no more: the group's own are still hidden.
  await app.expectRowOpen(row('Pair'), false)
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Pair/, /^Bin 2/, /^Rectangle 3/])

  // ── A pocket under a closed group in a closed bin ──────────────────────────
  await app.rowToggle('Bin 1').click()
  await app.expectRowOpen(bin1, false)
  // A double-click on the canvas steps into the group, to the one pocket.
  await page.mouse.click(empty.x + 15, empty.y + 15)
  await page.waitForTimeout(500)
  await page.mouse.dblclick(first.x, first.y)
  await expect(app.properties.getByRole('textbox', { name: 'Shape name' })).toHaveValue('Slot')
  await app.expectRowOpen(bin1, false)
  await app.expectRowHoldsSelection(bin1)
  await rename()
  await app.expectRowOpen(bin1)
  await app.expectRowOpen(row('Pair'))
  await expect(nameField).toBeFocused()
  await expect(nameField).toHaveValue('Slot')
  await page.keyboard.type('Deep')
  await page.keyboard.press('Enter')
  await expect(row('Deep')).toBeFocused()
  await expect(row('Deep')).toHaveAttribute('aria-level', '3')
  await app.expectRowSelected(row('Deep'))

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('closed rows are kept through Save and Save as, and open in a project put in place', async () => {
  await startWithTwoBins()
  const { page } = app
  const bin1 = row('Bin 1')
  const closed = [/^Bin 1/, /^Bin 2/, /^Rectangle 3/]
  const open = [/^Bin 1/, /^Rectangle 2/, /^Bin 2/, /^Rectangle 3/]
  await app.rowToggle('Bin 1').click()
  await expect(rowsIn('bins')).toHaveText(closed)

  // ── Save, and Save as under another name ───────────────────────────────────
  expect((await app.save(file)).layoutSnapshot.shapes).toHaveLength(3)
  await expect(app.leftPanel.getByText('outline', { exact: true })).toBeVisible()
  await expect(rowsIn('bins')).toHaveText(closed)
  const copy = join(app.dir, 'copy.gfstudio')
  await app.stubSaveDialog(copy)
  await app.menu('saveAs')
  const kept = await readWhenComplete(
    copy,
    async (bytes) => JSON.parse(bytes.toString('utf8')) as SavedProject
  )
  expect(kept.layoutSnapshot.shapes).toHaveLength(3)
  // The window has the new file once the panel is titled with its name: the file is on disk
  // before the window is told.
  await expect(app.leftPanel.getByText('copy', { exact: true })).toBeVisible()
  await expect(rowsIn('bins')).toHaveText(closed)
  await app.expectRowOpen(bin1, false)

  // ── The file opened again: nothing in it differs, and its rows are open ────
  await app.stubOpenDialog(copy)
  await app.menu('openProject')
  await expect(rowsIn('bins')).toHaveText(open)
  await app.expectRowOpen(bin1)

  // ── A new project, and the first file opened after it ──────────────────────
  await app.rowToggle('Bin 1').click()
  await expect(rowsIn('bins')).toHaveText(closed)
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.expectBinCount(0)
  await expect(app.rows).toHaveCount(0)
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectBinCount(2)
  await expect(rowsIn('bins')).toHaveText(open)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a group and a pattern are listed under their bin, and their rows step into them', async () => {
  await startWithTwoBins()
  const { page } = app
  const shapeName = app.properties.getByRole('textbox', { name: 'Shape name' })

  // ── A group of two pockets in Bin 1 ────────────────────────────────────────
  await drawSmallPocket(bins[0], 4)
  await row('Rectangle 2').click()
  await row('Rectangle 4').click({ modifiers: ['ControlOrMeta'] })
  const pockets = await group('Group 1')
  await expect(rowsIn('bins')).toHaveCount(6)
  await expect(rowsIn('bins').nth(0)).toHaveText(/^Bin 1/)
  await expect(rowsIn('bins').nth(1)).toHaveText(/^Group 1/)
  expect(await levelsOf(rowsIn('bins'))).toEqual(['1', '2', '3', '3', '1', '2'])
  await expect(pockets).toContainText('2 pockets')
  await app.expectRowOpen(pockets)
  // The new group is what is selected.
  await app.expectRowSelected(pockets)
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  // A pocket's row steps into the group, to that pocket alone. The group's row takes it whole.
  await row('Rectangle 4').click()
  await expect(app.selectedRows).toHaveText([/^Rectangle 4/])
  await expect(shapeName).toHaveValue('Rectangle 4')
  await pockets.click()
  await app.expectRowSelected(pockets)
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  // Closed, the group hides its pockets and nothing else.
  await app.rowToggle('Group 1').click()
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Group 1/, /^Bin 2/, /^Rectangle 3/])
  await app.rowToggle('Group 1').click()
  await expect(rowsIn('bins')).toHaveCount(6)

  // ── A pattern in Bin 2 ─────────────────────────────────────────────────────
  await drawSmallPocket(bins[1], 5)
  await patternUp()
  const copies = row('Pattern')
  await expect(copies).toHaveAttribute('aria-level', '2')
  await app.expectRowOpen(copies)
  await expect(row('Rectangle 5')).toHaveAttribute('aria-level', '3')
  await expect(row('Rectangle 3')).toHaveAttribute('aria-level', '2')
  // The pocket is listed once, under its pattern, however many copies there are.
  await app.expectShapeCount(5)
  await expect(rowsIn('bins')).toHaveCount(8)
  // The pattern's row takes the pattern, and the row under it steps in to its pocket.
  await copies.click()
  await expect(app.selectedRows).toHaveText([/^Pattern/])
  await expect(app.sectionTitle('patternProperties')).toBeVisible()
  await row('Rectangle 5').click()
  await expect(app.selectedRows).toHaveText([/^Rectangle 5/])
  await expect(app.sectionTitle('shapeProperties')).toBeVisible()
  await copies.click()
  // Closed, the pattern hides its pocket, and is still one of the bin's rows.
  await app.rowToggle('Pattern').click()
  await expect(row('Rectangle 5')).toHaveCount(0)
  await app.expectRowOpen(copies, false)
  await app.rowToggle('Pattern').click()

  // ── The pattern in a group, in a bin, in a group of bins ───────────────────
  await row('Rectangle 3').click()
  await copies.click({ modifiers: ['ControlOrMeta'] })
  await group('Group 2')
  await expect(row('Group 2')).toHaveAttribute('aria-level', '2')
  await expect(copies).toHaveAttribute('aria-level', '3')
  await expect(row('Rectangle 5')).toHaveAttribute('aria-level', '4')
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: ['ControlOrMeta'] })
  const both = await group('Group 3')
  await expect(rowsIn('bins')).toHaveCount(10)
  await expect(rowsIn('bins').first()).toHaveText(/^Group 3/)
  await expect(both).toContainText('2 bins')
  for (const [name, level] of [
    ['Group 3', '1'],
    ['Bin 1', '2'],
    ['Group 1', '3'],
    ['Rectangle 2', '4'],
    ['Bin 2', '2'],
    ['Group 2', '3'],
    ['Pattern', '4'],
    ['Rectangle 5', '5']
  ]) {
    await expect(row(name), name).toHaveAttribute('aria-level', level)
  }
  // The title counts the bins, not the rows.
  await app.expectBinCount(2)

  // ── A right-click on a row far in acts on that row ─────────────────────────
  await row('Rectangle 5').click()
  await row('Rectangle 4').click({ button: 'right' })
  await expect(app.selectedRows).toHaveText([/^Rectangle 4/])
  await app.menuItem('delete', { exact: true }).click()
  await expect(row('Rectangle 4')).toHaveCount(0)
  await app.expectShapeCount(4)
  await expect(row('Rectangle 2')).toBeVisible()
  await app.expectBinCount(2)
  await expect(both).toBeVisible()

  // ── Four steps in, a row is one line and its name still has room ───────────
  const deep = row('Rectangle 5')
  const kind = deep.locator('[data-row-kind]')
  // With a short name, all of the row is there to read.
  await expect(kind).toHaveText('Rectangle')
  expect(await kind.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the kind is whole').toBe(
    true
  )
  const long = 'A name of sixty characters for a pocket, to cut on one line.'
  await deep.dblclick()
  await page.keyboard.type(long)
  await page.keyboard.press('Enter')
  const cut = row(long)
  await expect(cut).toHaveAttribute('aria-level', '5')
  const [cutBox, shortBox] = [(await cut.boundingBox())!, (await copies.boundingBox())!]
  expect(cutBox.height, 'one line').toBe(shortBox.height)
  expect(cutBox.width, 'as wide as the rows over it').toBe(shortBox.width)
  expect(await cut.evaluate((el) => el.scrollWidth <= el.clientWidth), 'nothing reaches out').toBe(
    true
  )
  // What kind of thing it is gives way first: the name keeps the room, and is cut at its end.
  const nameBox = (await cut.locator('[data-row-name]').boundingBox())!
  const kindWidth = await cut.locator('[data-row-kind]').evaluate((el) => el.clientWidth)
  expect(nameBox.width).toBeGreaterThanOrEqual(100)
  expect(kindWidth).toBeLessThan(10)
  expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(cutBox.x + cutBox.width)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('what is in no bin is listed under Not in a bin, and a group of bins over its bins', async () => {
  await startWithTwoBins()
  const loose = rowsIn('notInBin')

  // ── Pockets in no bin, and a group of two of them ──────────────────────────
  for (const [drawn, spot] of looseSpots(2).entries()) {
    await app.selectTool('rectangle')
    await app.drag(spot, { x: spot.x + 30, y: spot.y + 30 })
    await app.expectShapeCount(4 + drawn)
  }
  await expect(loose).toHaveText([/^Rectangle 1/, /^Rectangle 4/, /^Rectangle 5/])
  await expect(app.listTitle('notInBin', 3)).toBeVisible()
  await row('Rectangle 4').click()
  await row('Rectangle 5').click({ modifiers: ['ControlOrMeta'] })
  await group('Group 1')
  await expect(loose).toHaveText([/^Rectangle 1/, /^Group 1/, /^Rectangle 4/, /^Rectangle 5/])
  expect(await levelsOf(loose)).toEqual(['1', '1', '2', '2'])
  // The title counts the pockets in no bin, not the rows.
  await expect(app.listTitle('notInBin', 3)).toBeVisible()
  await app.rowToggle('Group 1').click()
  await expect(loose).toHaveText([/^Rectangle 1/, /^Group 1/])
  await expect(app.listTitle('notInBin', 3)).toBeVisible()
  await app.rowToggle('Group 1').click()

  // ── A group with a pocket in a bin and one in none is listed whole, here ───
  await row('Rectangle 1').click()
  await row('Rectangle 2').click({ modifiers: ['ControlOrMeta'] })
  await group('Group 2')
  await expect(app.section('notInBin').getByRole('treeitem', { name: /^Rectangle 2/ })).toHaveCount(
    1
  )
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Bin 2/, /^Rectangle 3/])
  // Its bin has no rows under it now, and the count is still of the pockets in no bin.
  await app.expectRowOpen(row('Bin 1'), null)
  await expect(row('Group 2')).toHaveAttribute('aria-level', '1')
  await expect(row('Rectangle 2')).toHaveAttribute('aria-level', '2')
  await expect(loose).toHaveCount(6)
  await expect(app.listTitle('notInBin', 3)).toBeVisible()

  // ── A group of bins is a row over its bins ─────────────────────────────────
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: ['ControlOrMeta'] })
  const both = await group('Group 3')
  await expect(rowsIn('bins')).toHaveText([/^Group 3/, /^Bin 1/, /^Bin 2/, /^Rectangle 3/])
  expect(await levelsOf(rowsIn('bins'))).toEqual(['1', '2', '2', '3'])
  await expect(both).toContainText('2 bins')
  await app.expectBinCount(2)
  // Closed, it hides its bins and what is in them. The title still counts them.
  await app.rowToggle('Group 3').click()
  await expect(rowsIn('bins')).toHaveText([/^Group 3/])
  await app.expectBinCount(2)
  await app.rowToggle('Group 3').click()
  await expect(rowsIn('bins')).toHaveCount(4)

  expect(app.errors, 'no renderer errors').toEqual([])
})

// ── Both sides of the project in the one panel ───────────────────────────────

/** The side of a grid cell, in mm. */
const CELL = 42

/** Whether a place in the layout is on a bin or a baseplate, given by its lower left corner. */
const isOn = (
  at: Point,
  { x, y, width, height }: { x: number; y: number; width: number; height: number }
): boolean => at.x > x && at.x < x + width && at.y < y && at.y > y - height

/** The middle of a bin, in the layout. */
const middleOf = (bin: SavedGroup): Point => ({
  x: bin.x + bin.width / 2,
  y: bin.y - bin.height / 2
})

/**
 * Whether all of a row is inside the box of what the left panel lists, and so there to see
 * without scrolling. The line with the project's name is over that and does not scroll.
 */
async function showsInPanel(of: Locator): Promise<boolean> {
  const [box, panel] = [await of.boundingBox(), (await app.leftPanelList.boundingBox())!]
  return box !== null && box.y >= panel.y - 1 && box.y + box.height <= panel.y + panel.height + 1
}

/** How far the left panel is scrolled, and to scroll it to its top or its end. */
const panelScroll = async (): Promise<number> => app.leftPanelList.evaluate((el) => el.scrollTop)
const scrollPanel = async (to: 'top' | 'end'): Promise<void> =>
  app.leftPanelList.evaluate((el, end) => {
    el.scrollTop = end ? el.scrollHeight : 0
  }, to === 'end')

/** The size of the window's page, as the drawing has it. */
async function sizeWindow(width: number, height: number): Promise<void> {
  await app.electronApp.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height]
  )
  await expect
    .poll(() => app.page.evaluate(() => [innerWidth, innerHeight]))
    .toEqual([width, height])
}

/** Type a size of the selected drawer into its properties. */
async function setDrawerSide(side: 'width' | 'depth', mm: number): Promise<void> {
  await app.page.getByRole('button', { name: new RegExp(`^Space ${side}`) }).click()
  await app.page.keyboard.type(String(mm))
  await app.page.keyboard.press('Enter')
}

/**
 * That the panel is laid out as the drawing has it: the two tabs with Outline chosen, under them
 * its parts in this order with these titles and no Pocket library, Add on the line of
 * Baseplates and of Bins, and every row on one line, its name starting 14 px further in for each
 * step it is under another.
 */
async function expectDrawnLayout(titles: string[]): Promise<void> {
  expect(await app.sectionTitles()).toEqual(titles)
  const top = async (of: Locator): Promise<number> => (await of.boundingBox())!.y
  const tops = [
    await top(app.leftTab('outline')),
    await top(app.sectionTitle('space')),
    await top(app.section('baseplates')),
    await top(app.section('bins')),
    ...(titles.length > 3 ? [await top(app.section('notInBin'))] : [])
  ]
  expect(
    [...tops].sort((a, b) => a - b),
    'in the drawing’s order, top to bottom'
  ).toEqual(tops)
  expect(new Set(tops).size, 'each under the one before').toBe(tops.length)
  // The tabs are on one line, Outline first, and the library is the other tab, not a part here.
  expect(await top(app.leftTab('library'))).toBe(tops[0])
  expect((await app.leftTab('library').boundingBox())!.x).toBeGreaterThan(
    (await app.leftTab('outline').boundingBox())!.x
  )
  await app.expectLeftTab('outline')
  await expect(app.leftPanel.getByText('Pocket library')).toHaveCount(0)

  // Add is at the right of its title, on the title's line.
  const middle = (box: { y: number; height: number }): number => box.y + box.height / 2
  for (const [add, title] of [
    [app.addLink('baseplates'), titles[1]],
    [app.addLink('bins'), titles[2]]
  ] as const) {
    await expect(add).toHaveText('Add')
    const [addBox, titleBox] = [
      (await add.boundingBox())!,
      (await app.leftPanel.getByText(title, { exact: true }).boundingBox())!
    ]
    expect(addBox.x, `${title}: Add is right of it`).toBeGreaterThan(titleBox.x + titleBox.width)
    expect(
      Math.abs(middle(addBox) - middle(titleBox)),
      `${title}: on its line`
    ).toBeLessThanOrEqual(2)
  }

  // Every row is one line: as high as every other, and less than two lines of its text.
  const rows = await app.rows.evaluateAll((all) =>
    all.map((one) => ({
      height: one.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(one).lineHeight),
      level: Number(one.getAttribute('aria-level')),
      nameLeft: one.querySelector('[data-row-name]')!.getBoundingClientRect().left,
      reachesOut: one.scrollWidth > one.clientWidth
    }))
  )
  expect(rows.length).toBeGreaterThan(0)
  for (const [i, one] of rows.entries()) {
    expect(one.height, `row ${i + 1} is as high as the first`).toBe(rows[0].height)
    expect(one.height, `row ${i + 1} is one line`).toBeLessThan(2 * one.line)
    expect(one.reachesOut, `row ${i + 1} fits its line`).toBe(false)
    expect(one.nameLeft - rows[0].nameLeft, `row ${i + 1} is indented by its level`).toBeCloseTo(
      14 * (one.level - 1),
      0
    )
  }
}

test('a baseplate’s row and the drawer’s start work on baseplates with Select active, and a bin’s row ends it', async () => {
  await startWithTwoBins()
  const { page } = app
  // A baseplate one cell wide and four deep, so that part of it is under no bin, and a drawer.
  await app.addBaseplate(1, 4)
  await app.commandButton('addDrawer').click()
  await app.expectRowSelected(app.drawerRow)
  await app.backToBins()
  const { layoutSnapshot } = await app.save(file)
  const [plate] = layoutSnapshot.baseplates
  const plateBox = { ...plate, width: plate.widthUnits * CELL, height: plate.depthUnits * CELL }
  // A place on the baseplate and on no bin, and one on Bin 1, near a corner, and off the baseplate.
  const far = ({ x, y }: Point): boolean => Math.abs(x - 880) > 60 || Math.abs(y - 155) > 60
  const onPlateWorld = Array.from({ length: plate.depthUnits }, (_, up) => ({
    x: plate.x + CELL / 2,
    y: plate.y - (up + 0.5) * CELL
  })).find((at) => bins.every((bin) => !isOn(at, bin)) && far(toScreen(at)))
  const onBinWorld = [8, bins[0].width - 8]
    .flatMap((right) => [8, bins[0].height - 8].map((up) => ({ right, up })))
    .map(({ right, up }) => ({ x: bins[0].x + right, y: bins[0].y - up }))
    .find((at) => !isOn(at, plateBox))
  expect(onPlateWorld, 'a place on the baseplate and on no bin').toBeDefined()
  expect(onBinWorld, 'a place on Bin 1 and off the baseplate').toBeDefined()
  const [onPlate, onBin] = [toScreen(onPlateWorld!), toScreen(onBinWorld!)]

  // ── Among the bins, with Select: the baseplate takes no click on the canvas ──
  await app.expectToolPressed('select')
  await app.expectWorkingOnBaseplates(false)
  await page.mouse.click(onPlate.x, onPlate.y)
  await expect(app.selectedRows).toHaveCount(0)
  await expect(app.properties).toHaveCount(0)
  await page.mouse.click(onBin.x, onBin.y)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  /** How a row looks: how strong it is drawn, and the color of its text. */
  const looks = async (of: Locator): Promise<string[]> =>
    of.evaluate((el) => [getComputedStyle(el).opacity, getComputedStyle(el).color])
  const amongBins = await looks(row('Bin 2'))

  // ── Its row takes one, and that starts work on baseplates ──────────────────
  await row('Baseplate 1').click()
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await app.expectWorkingOnBaseplates(true)
  await app.expectToolPressed('select')
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  // The bins are dimmed and take no click: one on Bin 1 only lets go of the baseplate.
  await page.mouse.click(onBin.x, onBin.y)
  await expect(app.selectedRows).toHaveCount(0)
  await expect(app.properties).toHaveCount(0)
  await app.expectWorkingOnBaseplates(true)
  // The baseplate takes one now.
  await page.mouse.click(onPlate.x, onPlate.y)
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  // Every row is still listed, and a bin's looks as it did among the bins: none is dimmed.
  await expect(rowsIn('bins')).toHaveText([/^Bin 1/, /^Rectangle 2/, /^Bin 2/, /^Rectangle 3/])
  await expect(rowsIn('notInBin')).toHaveText([/^Rectangle 1/])
  expect(await looks(row('Bin 2'))).toEqual(amongBins)

  // ── A bin's row ends it ────────────────────────────────────────────────────
  await row('Bin 1').click()
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  await app.expectWorkingOnBaseplates(false)
  await app.expectToolPressed('select')
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  // The baseplate takes no click again: one on it only lets go of the bin.
  await page.mouse.click(onPlate.x, onPlate.y)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectWorkingOnBaseplates(false)
  await page.mouse.click(onBin.x, onBin.y)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])

  // ── The drawer's row starts it, and a pocket's row ends it ─────────────────
  await app.drawerRow.click()
  await expect(app.selectedRows).toHaveText([/^Size/])
  await app.expectWorkingOnBaseplates(true)
  await app.expectToolPressed('select')
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await page.mouse.click(onBin.x, onBin.y)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectWorkingOnBaseplates(true)
  await row('Rectangle 2').click()
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/])
  await app.expectWorkingOnBaseplates(false)
  await expect(app.sectionTitle('shapeProperties')).toBeVisible()

  // ── From the keyboard, as by a click ───────────────────────────────────────
  await row('Baseplate 1').focus()
  await page.keyboard.press('Enter')
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await app.expectWorkingOnBaseplates(true)
  await row('Rectangle 1').focus()
  await page.keyboard.press('Enter')
  await expect(app.selectedRows).toHaveText([/^Rectangle 1/])
  await app.expectWorkingOnBaseplates(false)

  // Selecting is no step to undo, and nothing in the layout moved.
  expect((await app.save(file)).layoutSnapshot).toEqual(layoutSnapshot)
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a Shift or Cmd/Ctrl click on a row of the other side selects that row alone', async () => {
  await startWithTwoBins()
  for (let i = 0; i < 3; i++) await app.addBaseplate(1, 1)
  await app.commandButton('addDrawer').click()
  await app.backToBins()
  await expect(rowsIn('baseplates')).toHaveText([/^Baseplate 1/, /^Baseplate 2/, /^Baseplate 3/])

  // ── Cmd or Ctrl, from two pockets to a baseplate and back ──────────────────
  await row('Rectangle 2').click()
  await row('Rectangle 3').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/, /^Rectangle 3/])
  await row('Baseplate 2').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 2/])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  // On its own side it adds, as before.
  await row('Baseplate 3').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 2/, /^Baseplate 3/])
  await row('Rectangle 1').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Rectangle 1/])
  await app.expectWorkingOnBaseplates(false)

  // ── Shift reaches along one side only ──────────────────────────────────────
  await row('Baseplate 1').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await app.expectWorkingOnBaseplates(true)
  await row('Baseplate 3').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/, /^Baseplate 2/, /^Baseplate 3/])
  await row('Bin 2').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Bin 2/])
  await app.expectWorkingOnBaseplates(false)
  // From the bin down to what is in none: its pocket goes with it, and is not marked itself.
  await row('Rectangle 1').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Bin 2/, /^Rectangle 1/])

  // ── The drawer is always selected alone, and nothing reaches to it or from it ──
  await app.drawerRow.click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Size/])
  await app.expectWorkingOnBaseplates(true)
  await row('Baseplate 3').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 3/])
  await app.drawerRow.click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Size/])
  await row('Baseplate 1').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await row('Bin 1').click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  await app.expectWorkingOnBaseplates(false)

  // ── A right-click on a row of the other side opens that row's menu ─────────
  await row('Baseplate 2').click({ button: 'right' })
  await expect(app.selectedRows).toHaveText([/^Baseplate 2/])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.menuItem('rename')).toBeVisible()
  await expect(app.menuItem('exportThisBin')).toHaveCount(0)
  await app.page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)
  await row('Bin 2').click({ button: 'right' })
  await expect(app.selectedRows).toHaveText([/^Bin 2/])
  await app.expectWorkingOnBaseplates(false)
  await expect(app.menuItem('exportThisBin')).toBeVisible()
  await app.page.keyboard.press('Escape')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the left panel lists the same whatever tool is active, among the bins and among the baseplates', async () => {
  await startWithTwoBins()
  // A hollow bin, so that the Divider tool can be picked as well.
  await app.addBin(1, 1)
  await row('Bin 3').click()
  await app.page.getByRole('switch', { name: 'Hollow' }).click()
  await expect(row('Bin 3')).toHaveText('Bin 3 1×1 (3u, hollow)')
  await app.addBaseplate(2, 1)
  await app.commandButton('addDrawer').click()
  await app.backToBins()
  /** What the panel reads as: its parts, its rows and their steps, and every word in it. */
  const read = async (): Promise<unknown> => ({
    sections: await app.sectionTitles(),
    rows: await app.rows.allInnerTexts(),
    levels: await levelsOf(app.rows),
    words: await app.leftPanel.innerText()
  })
  const before = await read()
  expect(await app.sectionTitles()).toEqual([
    'Space',
    'Baseplates (1)',
    'Bins (3)',
    'Not in a bin (1)'
  ])
  await expect(app.rows).toHaveText([
    /^Size/,
    /^Baseplate 1/,
    /^Bin 1/,
    /^Rectangle 2/,
    /^Bin 2/,
    /^Rectangle 3/,
    /^Bin 3/,
    /^Rectangle 1/
  ])
  await app.expectLeftTab('outline')
  await expect(app.leftTab('library')).toBeVisible()

  // ── Each tool in turn, the Baseplate tool last ─────────────────────────────
  const inTurn: ToolId[] = [
    ...TOOLS.map(({ id }) => id).filter((id) => id !== 'baseplate'),
    'baseplate'
  ]
  expect(inTurn.at(-1)).toBe('baseplate')
  expect([...inTurn].sort(), 'every tool').toEqual(TOOLS.map(({ id }) => id).sort())
  for (const id of inTurn) {
    await app.selectTool(id)
    await app.expectToolPressed(id)
    // What is worked on first: it waits, so the panel is not read a frame early. The Baseplate
    // tool's own hint says nothing of the engine, so that pass reads it through Select.
    if (id === 'baseplate') await app.expectBaseplateToolWorksOnBaseplates()
    else await app.expectWorkingOnBaseplates(false)
    expect(await read(), `with the ${id} tool`).toEqual(before)
  }
  // The Baseplate tool says what it does, and how to get back.
  await expect(app.page.getByText('Drag to draw a baseplate.', { exact: true })).toBeVisible()

  // ── Among the baseplates, with Select and with something selected ──────────
  await app.selectTool('select')
  await app.expectWorkingOnBaseplates(true)
  expect(await read(), 'Select, among the baseplates').toEqual(before)
  await row('Baseplate 1').click()
  expect(await read(), 'a baseplate selected').toEqual(before)
  await app.drawerRow.click()
  expect(await read(), 'the drawer selected').toEqual(before)
  await row('Rectangle 2').click()
  await app.expectWorkingOnBaseplates(false)
  expect(await read(), 'a pocket selected').toEqual(before)

  expect(app.errors, 'no renderer errors').toEqual([])
})

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test('the panel is the drawing’s with the Tool tray example: a pocket, a baseplate and the drawer selected', async ({}, testInfo) => {
  app = await StudioApp.launch()
  const { page } = app
  await sizeWindow(1280, 800)
  const picture = async (name: string): Promise<void> =>
    testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' })
  await page.getByRole('button', { name: /^Tool tray/ }).click()
  await app.expectBinCount(2)
  // The example has no drawer and no baseplate: the drawing's are added here.
  await app.addBaseplate(4, 2)
  await app.commandButton('addDrawer').click()
  await setDrawerSide('width', 300)
  await setDrawerSide('depth', 200)
  // The row Add at Baseplates opened is hidden again, as the drawing has it.
  for (const add of [app.addLink('baseplates'), app.addLink('bins')]) {
    if ((await add.getAttribute('aria-expanded')) === 'true') await add.click()
    await expect(add).toHaveAttribute('aria-expanded', 'false')
  }
  const titles = ['Space', 'Baseplates (1)', 'Bins (2)']
  const open = [
    'Size 300 × 200 mm',
    'Baseplate 1 4×2',
    'Tools 3×2 (3u)',
    'Knife Polygon',
    'Tape Ellipse',
    'Bits Rectangle',
    'Spares 1×2 (3u)',
    'Blades Rectangle',
    'Screws Rectangle'
  ]

  // ── Screen 1: a pocket selected ────────────────────────────────────────────
  await row('Knife').click()
  await expect(app.selectedRows).toHaveText(['Knife Polygon'])
  await app.expectWorkingOnBaseplates(false)
  await expect(app.rows).toHaveText(open)
  expect(await levelsOf(app.rows)).toEqual(['1', '1', '1', '2', '2', '2', '1', '2', '2'])
  await expectDrawnLayout(titles)
  // Space has no Add while there is a drawer, and no count.
  await expect(app.commandButton('addDrawer')).toHaveCount(0)
  await expect(app.section('space').getByRole('button')).toHaveCount(0)
  await app.expectRowOpen(row('Tools'))
  await app.expectRowOpen(row('Spares'))
  await expect(app.sectionTitle('shapeProperties')).toBeVisible()
  await picture('screen-1-a-pocket-selected')

  // ── Screen 2: a baseplate selected ─────────────────────────────────────────
  await row('Baseplate 1').click()
  await expect(app.selectedRows).toHaveText(['Baseplate 1 4×2'])
  await app.expectWorkingOnBaseplates(true)
  await expect(page.getByText('back to bins')).toBeVisible()
  await expect(app.rows).toHaveText(open)
  await expectDrawnLayout(titles)
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  await picture('screen-2-a-baseplate-selected')

  // ── Screen 3: the drawer selected, and Spares closed ───────────────────────
  await app.drawerRow.click()
  await app.rowToggle('Spares').click()
  await expect(app.selectedRows).toHaveText(['Size 300 × 200 mm'])
  await app.expectWorkingOnBaseplates(true)
  await app.expectRowOpen(row('Spares'), false)
  await expect(app.rows).toHaveText(open.slice(0, 7))
  expect(await levelsOf(app.rows)).toEqual(['1', '1', '1', '2', '2', '2', '1'])
  await expectDrawnLayout(titles)
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await picture('screen-3-the-drawer-selected')

  expect(app.errors, 'no renderer errors').toEqual([])
})

// eslint-disable-next-line no-empty-pattern
test('the panel is the drawing’s with the Socket tray example: no drawer, and the rows that nest', async ({}, testInfo) => {
  app = await StudioApp.launch()
  const { page } = app
  file = join(app.dir, 'socket-tray.gfstudio')
  await sizeWindow(1280, 800)
  await page.getByRole('button', { name: /^Socket tray/ }).click()
  await app.expectBinCount(1)
  await app.expectShapeCount(14)
  await expect(rowsIn('bins')).toHaveCount(15)

  // ── The drawing's pattern: one small socket, eight across ──────────────────
  // The example has eight pockets there. All but the first go, and the first is patterned.
  await rowsIn('bins').nth(2).click()
  await rowsIn('bins')
    .nth(8)
    .click({ modifiers: ['Shift'] })
  await expect(app.selectedRows).toHaveCount(7)
  await expect(app.selectedRows.first()).toHaveText('Small 12 mm Ellipse')
  await expect(app.selectedRows.last()).toHaveText('Small 12 mm Ellipse')
  await page.keyboard.press('Delete')
  await app.expectShapeCount(7)
  await rowsIn('bins').nth(1).click()
  await expect(app.selectedRows).toHaveText(['Small 12 mm Ellipse'])
  await patternUp(8, 1)
  await expect(row('Pattern')).toBeVisible()

  // ── Its group: the two largest sockets ─────────────────────────────────────
  await row('Large 22 mm').click()
  await row('Large 24 mm').click({ modifiers: ['ControlOrMeta'] })
  await group('Group 1')

  // ── Its pocket in no bin, named Label ──────────────────────────────────────
  // A rectangle drawn anywhere says where the layout is on screen, and is then taken back.
  const [probeFrom, probeTo] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(probeFrom, probeTo)
  await app.expectShapeCount(8)
  const probed = await app.save(file)
  const [bin] = probed.layoutSnapshot.groups
  const probe = probed.layoutSnapshot.shapes.find((shape) => shape.type === 'rect')!
  // Drawn on the bin, it is stored from the bin's middle.
  const from = probe.groupId === null ? { x: 0, y: 0 } : middleOf(bin)
  toScreen = mappingFromDrawnRect(
    { ...probe, x: probe.x + from.x, y: probe.y + from.y },
    probeFrom,
    probeTo
  )
  await app.menu('undo')
  await app.expectShapeCount(7)
  // Beside the bin, clear of it and of the panels and the bars around the canvas.
  const corners = [
    toScreen({ x: bin.x, y: bin.y }),
    toScreen({ x: bin.x + bin.width, y: bin.y - bin.height })
  ]
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)]
  const box = {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys)
  }
  const [midX, midY] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
  const spot = [
    { x: box.right + 60, y: midY },
    { x: midX, y: box.top - 50 },
    { x: midX, y: box.bottom + 50 },
    { x: box.left - 60, y: midY }
  ].find(({ x, y }) => x > 330 && x < 1180 && y > 110 && y < 660)
  expect(spot, `room on the canvas beside the bin at ${JSON.stringify(box)}`).toBeDefined()
  await app.selectTool('rectangle')
  await app.drag({ x: spot!.x - 20, y: spot!.y - 12 }, { x: spot!.x + 20, y: spot!.y + 12 })
  await app.expectShapeCount(8)
  await expect(app.listTitle('notInBin', 1)).toBeVisible()
  await rowsIn('notInBin').first().dblclick()
  await page.keyboard.type('Label')
  await page.keyboard.press('Enter')
  await expect(row('Label')).toBeVisible()
  // Add at Bins is open, as the drawing has it.
  const addBin = app.addLink('bins')
  if ((await addBin.getAttribute('aria-expanded')) !== 'true') await addBin.click()
  await expect(addBin).toHaveAttribute('aria-expanded', 'true')

  // ── Screen 4 ───────────────────────────────────────────────────────────────
  await expectDrawnLayout(['Space', 'Baseplates (0)', 'Bins (1)', 'Not in a bin (1)'])
  // Space: a line that says there is no drawer, starting where a row's name does, and its button.
  const space = app.section('space')
  await expect(space.getByRole('treeitem')).toHaveCount(0)
  await expect(space).toHaveText('SpaceNo size setSet size')
  const addDrawer = app.commandButton('addDrawer')
  await expect(addDrawer).toHaveText('Set size')
  const none = space.getByText('No size set', { exact: true })
  const [noneBox, addDrawerBox, nameBox] = [
    (await none.boundingBox())!,
    (await addDrawer.boundingBox())!,
    (await row('Sockets').locator('[data-row-name]').boundingBox())!
  ]
  expect(noneBox.x).toBeCloseTo(nameBox.x, 0)
  expect(addDrawerBox.x).toBeGreaterThan(noneBox.x + noneBox.width)
  expect(noneBox.y + noneBox.height / 2).toBeGreaterThan(addDrawerBox.y)
  expect(noneBox.y + noneBox.height / 2).toBeLessThan(addDrawerBox.y + addDrawerBox.height)
  // Baseplates: its title with (0) and Add, and nothing under it.
  await expect(app.section('baseplates')).toHaveText('Baseplates (0)Add')
  await expect(app.addLink('baseplates')).toHaveAttribute('aria-expanded', 'false')
  // Bins: the bin, its pattern with the one pocket it copies, four pockets, and the group.
  await expect(rowsIn('bins')).toHaveText([
    'Sockets 4×2 (3u)',
    'Pattern 8',
    'Small 12 mm Ellipse',
    'Large 17 mm Ellipse',
    'Large 18 mm Ellipse',
    'Large 19 mm Ellipse',
    'Large 20 mm Ellipse',
    'Group 1 2 pockets',
    'Large 22 mm Ellipse',
    'Large 24 mm Ellipse'
  ])
  expect(await levelsOf(rowsIn('bins'))).toEqual(['1', '2', '3', '2', '2', '2', '2', '2', '3', '3'])
  for (const name of ['Sockets', 'Pattern', 'Group 1']) await app.expectRowOpen(row(name))
  // The pocket in no bin has the mark that says it isn't cut, after its name and type.
  await expect(rowsIn('notInBin')).toHaveText([/^Label Rectangle/])
  await expect(rowsIn('notInBin').locator('[data-row-name]')).toHaveText(['Label'])
  await expect(rowsIn('notInBin').locator('[data-row-kind]')).toHaveText(['Rectangle'])
  expect(await levelsOf(rowsIn('notInBin'))).toEqual(['1'])
  await app.expectWorkingOnBaseplates(false)
  await testInfo.attach('screen-4-no-drawer-and-rows-that-nest', {
    body: await page.screenshot(),
    contentType: 'image/png'
  })

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the first selected row is scrolled into view when the selection changes outside the panel, and the keyboard stays where it is', async () => {
  await startWithTwoBins()
  const { page } = app
  // Baseplates enough for the panel to scroll, added from the panel.
  for (let i = 0; i < 24; i++) await app.addBaseplate(1, 1)
  await expect(app.listTitle('baseplates', 24)).toBeVisible()
  expect(
    await app.leftPanelList.evaluate((el) => el.scrollHeight - el.clientHeight),
    'the panel is longer than its room'
  ).toBeGreaterThan(300)
  const plates = rowsIn('baseplates')
  const firstPlate = plates.first()
  await expect(firstPlate).toHaveText('Baseplate 1 1×1')

  // ── A command run by a key, with the keyboard on a row ─────────────────────
  // The last baseplate's row has the keyboard, and the first is out of sight above.
  await row('Baseplate 24').click()
  await app.expectWorkingOnBaseplates(true)
  await expect(row('Baseplate 24')).toBeFocused()
  await scrollPanel('end')
  expect(await showsInPanel(firstPlate), 'Baseplate 1 is out of sight').toBe(false)
  await page.keyboard.press('ControlOrMeta+a')
  await expect(app.selectedRows).toHaveCount(24)
  await expect.poll(() => showsInPanel(firstPlate), 'Baseplate 1 is in sight').toBe(true)
  await expect(row('Baseplate 24'), 'the keyboard stays on its row').toBeFocused()

  // ── A click in the panel moves nothing ─────────────────────────────────────
  await firstPlate.click()
  await expect(app.selectedRows).toHaveText(['Baseplate 1 1×1'])
  await scrollPanel('end')
  const scrolled = await panelScroll()
  expect(scrolled).toBeGreaterThan(300)
  expect(await showsInPanel(firstPlate), 'Baseplate 1 is out of sight').toBe(false)
  // A baseplate's row that is in sight. With it added, the first selected row is still
  // Baseplate 1's, out of sight, and it is not scrolled to.
  let inSight = -1
  for (let i = 23; i > 0 && inSight < 0; i--) if (await showsInPanel(plates.nth(i))) inSight = i
  expect(inSight, 'a baseplate’s row in sight with the panel at its end').toBeGreaterThan(0)
  await plates.nth(inSight).click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  await expect(app.selectedRows.first()).toHaveText('Baseplate 1 1×1')
  expect(await panelScroll()).toBe(scrolled)
  // Nor by Space on that row, which takes it out of the selection again.
  await plates.nth(inSight).press('Space')
  await expect(app.selectedRows).toHaveText(['Baseplate 1 1×1'])
  expect(await panelScroll()).toBe(scrolled)

  // ── A click on the canvas ──────────────────────────────────────────────────
  // The pocket in Bin 1: its row is far down the panel, which is at its top.
  await row('Rectangle 1').click()
  await app.expectWorkingOnBaseplates(false)
  await scrollPanel('top')
  expect(await panelScroll()).toBe(0)
  expect(await showsInPanel(row('Rectangle 2')), 'Rectangle 2 is out of sight').toBe(false)
  await page.mouse.click(first.x, first.y)
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/])
  await expect.poll(() => showsInPanel(row('Rectangle 2')), 'Rectangle 2 is in sight').toBe(true)
  // No further than it takes: the row is at the foot of the panel, not in its middle.
  const [rowBox, panelBox] = [
    (await row('Rectangle 2').boundingBox())!,
    (await app.leftPanel.boundingBox())!
  ]
  expect(panelBox.y + panelBox.height - (rowBox.y + rowBox.height)).toBeLessThan(rowBox.height)
  await expect(row('Rectangle 2'), 'the row does not take the keyboard').not.toBeFocused()
  // A row that is in sight already moves nothing: the bin's, just above its pocket's.
  const resting = await panelScroll()
  expect(resting).toBeGreaterThan(0)
  expect(await showsInPanel(row('Bin 1'))).toBe(true)
  const corner = toScreen({ x: bins[0].x + 8, y: bins[0].y - 8 })
  await page.mouse.click(corner.x, corner.y)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  expect(await panelScroll()).toBe(resting)

  // ── Duplicate, from the right-click menu on the canvas ─────────────────────
  // The keyboard is on a tool in the rail, so no row has it.
  const rowWithKeyboard = (): Promise<string | null> =>
    page.evaluate(() => document.activeElement?.closest('[role="treeitem"]')?.textContent ?? null)
  await app.tool('select').focus()
  expect(await rowWithKeyboard()).toBeNull()
  // Bin 1 is selected already, so the right-click on it selects nothing new and scrolls
  // nothing. Its copy is listed after the last bin, under 24 baseplates and two bins, and the
  // panel is at its top: the copy's row starts out of sight.
  await scrollPanel('top')
  expect(await showsInPanel(app.binRows.last()), 'the last bin is out of sight').toBe(false)
  await page.mouse.click(corner.x, corner.y, { button: 'right' })
  await expect(app.menuItem('duplicate', { exact: true })).toBeVisible()
  expect(await panelScroll()).toBe(0)
  await app.menuItem('duplicate', { exact: true }).click()
  await app.expectBinCount(3)
  await expect(app.binRows.last()).toHaveText(/^Bin 1 copy/)
  await expect(app.selectedRows).toHaveText([/^Bin 1 copy/])
  await expect.poll(() => showsInPanel(row('Bin 1 copy')), 'the copy is in sight').toBe(true)
  expect(await panelScroll()).toBeGreaterThan(0)
  await expect(row('Bin 1 copy'), 'the row does not take the keyboard').not.toBeFocused()
  expect(await rowWithKeyboard(), 'no row takes the keyboard').toBeNull()

  expect(app.errors, 'no renderer errors').toEqual([])
})
