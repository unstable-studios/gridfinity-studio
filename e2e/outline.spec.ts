import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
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
const rowsIn = (list: 'bins' | 'notInBin'): Locator => app.section(list).getByRole('treeitem')

/**
 * Two 2 by 2 bins with a pocket in each, and a pocket in no bin: "Rectangle 1" in none,
 * "Rectangle 2" in "Bin 1" and "Rectangle 3" in "Bin 2".
 */
async function startWithTwoBins(): Promise<void> {
  app = await StudioApp.launch()
  const { page } = app
  file = join(app.dir, 'outline.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()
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

/** Make a pattern of the selection through the dialog: two copies, one over the other. */
async function patternUp(): Promise<void> {
  await app.menu('pattern')
  const dialog = app.page.getByRole('dialog', { name: 'Pattern' })
  await expect(dialog).toBeVisible()
  await setField(dialog, 'Count X', 1)
  await setField(dialog, 'Count Y', 2)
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
  // Bins, then Not in a bin, then the pocket library, each under the one before.
  const tops = await Promise.all(
    [
      app.listTitle('bins', 2),
      app.listTitle('notInBin', 1),
      app.sectionTitle('pocketLibrary').first()
    ].map(async (title) => (await title.boundingBox())!.y)
  )
  expect([...tops].sort((a, b) => a - b)).toEqual(tops)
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
  // The bins were added from its sizes, so they are still open, under the title.
  const add = app.commandButton('addBin')
  await expect(add).toHaveText('Add')
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  const size = app.section('bins').getByRole('button', { name: '1×1', exact: true })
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
  // It hides them, and `addBin` opens them again to add a bin, whose row is open.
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
