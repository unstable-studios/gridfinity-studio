/**
 * Adding a bin and a baseplate by size, from the row Add opens under the title of Bins and of
 * Baseplates in the left panel: a width, a depth and a button. And the size in Properties, which
 * is W and D alone.
 */
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

type List = 'bins' | 'baseplates'
const BUTTON = { bins: 'addBin', baseplates: 'addBaseplate' } as const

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

/** What the row's two fields read, while neither is typed in: ["Width, 2u", "Depth, 2u"]. */
const fieldsOf = (list: List): Locator =>
  app.section(list).getByRole('button', { name: /^(Width|Depth), / })

/** That a row's fields hold this size. */
async function expectFields(list: List, width: number, depth: number): Promise<void> {
  await expect(app.addSizeField(list, 'Width')).toHaveAccessibleName(`Width, ${width}u`)
  await expect(app.addSizeField(list, 'Depth')).toHaveAccessibleName(`Depth, ${depth}u`)
}

/**
 * That the row is laid out as screen 4 draws it: W, D and the button on one line in that order,
 * under the title's line and above the first row, inside the panel, with every number inside
 * its field.
 */
async function expectRowAsDrawn(list: List, firstRow: Locator | null): Promise<void> {
  const [add, width, depth, button] = [
    app.addLink(list),
    app.addSizeField(list, 'Width'),
    app.addSizeField(list, 'Depth'),
    app.commandButton(BUTTON[list])
  ]
  const box = async (
    of: Locator
  ): Promise<{ x: number; y: number; width: number; height: number }> => (await of.boundingBox())!
  const [addBox, w, d, b, part] = [
    await box(add),
    await box(width),
    await box(depth),
    await box(button),
    await box(app.section(list))
  ]
  const middle = (of: { y: number; height: number }): number => of.y + of.height / 2
  // One line, in the drawing's order.
  expect(w.x + w.width, 'W is left of D').toBeLessThan(d.x)
  expect(d.x + d.width, 'D is left of the button').toBeLessThanOrEqual(b.x)
  expect(Math.abs(middle(w) - middle(d)), 'W and D on one line').toBeLessThanOrEqual(1)
  expect(Math.abs(middle(w) - middle(b)), 'the button on their line').toBeLessThanOrEqual(2)
  // The two fields share the room the button leaves, so they are as wide as each other but for
  // their letters, and the row is as wide as its part of the panel: W starts where the title
  // does, and the button ends where Add does.
  expect(Math.abs(w.width - d.width), 'fields of one width').toBeLessThan(6)
  expect(Math.abs(b.x + b.width - (part.x + part.width)), 'the button ends the row').toBeLessThan(1)
  expect(
    Math.abs(b.x + b.width - (addBox.x + addBox.width)),
    'under Add’s right edge'
  ).toBeLessThan(1)
  expect(w.x - part.x, 'W and its field start the row').toBeLessThan(20)
  expect(b.height, 'the button is 24 px high, as drawn').toBeCloseTo(24, 0)
  // Under the title's line, above the rows.
  expect(w.y, 'under Add').toBeGreaterThanOrEqual(addBox.y + addBox.height - 4)
  if (firstRow) expect(b.y + b.height).toBeLessThanOrEqual((await box(firstRow)).y + 0.5)
  // The labels are W and D, before their fields.
  const row = app.section(list).locator(`[id="${await add.getAttribute('aria-controls')}"]`)
  await expect(row).toHaveText(
    new RegExp(`^W\\d+uD\\d+u${await button.textContent()}([A-Z].+\\.)?$`)
  )
  // A number never runs out of its field.
  for (const field of [width, depth]) {
    const inside = await field.evaluate((el) => {
      const text = document.createRange()
      text.selectNodeContents(el)
      const [inner, outer] = [text.getBoundingClientRect(), el.getBoundingClientRect()]
      return inner.left >= outer.left && inner.right <= outer.right
    })
    expect(inside, `${await field.getAttribute('aria-label')} fits its field`).toBe(true)
  }
}

test('Add at Bins opens a width, a depth and Add bin, and Enter in a field adds as the button does', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'sizes.gfstudio')
  const add = app.addLink('bins')
  const widthField = app.addSizeField('bins', 'Width')
  const depthField = app.addSizeField('bins', 'Depth')
  await sizeWindow(1280, 800)
  await page.getByRole('button', { name: 'New project' }).click()

  // ── The row, as screen 4 draws it ──────────────────────────────────────────
  // Open already in a project with no bins, at 2 × 2.
  await expect(add).toHaveText('Add')
  await expect(add).toHaveAccessibleName('Add')
  await expect(add).toHaveAccessibleDescription('Bins (0)')
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await expectFields('bins', 2, 2)
  await expect(app.commandButton('addBin')).toHaveText('Add bin')
  await expect(app.commandButton('addBin')).toHaveAccessibleName('Add bin')
  await expectRowAsDrawn('bins', null)
  // The wheel over a field scrolls the panel, and leaves the size as it is.
  await app.addSizeField('bins', 'Width').hover()
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, 100)
  await app.addSizeField('bins', 'Depth').hover()
  await page.mouse.wheel(0, -100)
  await expectFields('bins', 2, 2)
  // Where a note about the size is said from is there already, with nothing to say.
  await expect(app.section('bins').getByRole('status')).toHaveCount(1)
  await expect(app.section('bins').getByRole('status')).toHaveText('')
  // No square to pick a size from, in the panel or anywhere.
  await expect(page.getByRole('button', { name: /^\d+×\d+$/ })).toHaveCount(0)
  await expect(page.getByText('Pick a size')).toHaveCount(0)

  // ── Enter in a field that is typed in ──────────────────────────────────────
  const width = await app.typeAddSize('bins', 'Width', '3')
  await width.press('Enter')
  await app.expectBinCount(1)
  // The new bin is selected, with its properties, as one added from the squares was.
  await expect(app.selectedRows).toHaveText(['Bin 1 3×2 (3u)'])
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  await app.expectWorkingOnBaseplates(false)
  // The row stays, at that size, and the keyboard is on the field it was in.
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await expectFields('bins', 3, 2)
  await expect(widthField).toBeFocused()
  await expectRowAsDrawn('bins', app.row('Bin 1'))

  // ── Enter again, on the field as it is ─────────────────────────────────────
  await page.keyboard.press('Enter')
  await app.expectBinCount(2)
  await expect(app.selectedRows).toHaveText(['Bin 2 3×2 (3u)'])
  await expect(widthField).toBeFocused()

  // ── A number typed straight after Tab, then Enter ──────────────────────────
  await page.keyboard.press('Tab')
  await expect(depthField).toBeFocused()
  await page.keyboard.type('12')
  await expect(app.addSizeInput('bins', 'Depth')).toHaveValue('12')
  await page.keyboard.press('Enter')
  // Larger than the six by six the squares went to.
  await app.expectBinCount(3)
  await expect(app.selectedRows).toHaveText(['Bin 3 3×12 (3u)'])
  await expect(depthField).toBeFocused()
  await expectFields('bins', 3, 12)

  // ── Undo, with the keyboard still on the field ─────────────────────────────
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectBinCount(2)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await app.expectBinCount(3)

  // ── The button, after both fields are typed in ─────────────────────────────
  await app.addBin(8, 7)
  await app.expectBinCount(4)
  await expect(app.selectedRows).toHaveText(['Bin 4 8×7 (3u)'])
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await expectFields('bins', 8, 7)
  await app.expectLatestSteps('Add Bin 4', 'Add Bin 3', 'Add Bin 2', 'Add Bin 1')

  // Each is where a bin added by size goes: clear of the others, on the grid.
  const { groups } = (await app.save(file)).layoutSnapshot
  expect(groups.map((bin) => [bin.metadata!.widthUnits, bin.metadata!.depthUnits])).toEqual([
    [3, 2],
    [3, 2],
    [3, 12],
    [8, 7]
  ])
  const unit = groups[0].width / 3
  for (const [i, a] of groups.entries()) {
    expect(Number.isInteger(a.x / unit) && Number.isInteger(a.y / unit), `bin ${i + 1}`).toBe(true)
    for (const b of groups.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y - a.height >= b.y ||
        b.y - b.height >= a.y
      expect(apart, `bin ${i + 1} is clear of the ones after it`).toBe(true)
    }
  }

  // ── The same row at 800 × 600 ──────────────────────────────────────────────
  await sizeWindow(800, 600)
  await expectRowAsDrawn('bins', app.row('Bin 1'))

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a size the app does not allow says why under the row, and nothing is added', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'limits.gfstudio')
  const binNote = 'A bin can be up to 100 × 100 units.'
  const plateNote = 'A baseplate can be up to 100 × 100 units.'
  const wholeNote = 'Width and depth are whole numbers of grid units.'
  const widthField = app.addSizeField('bins', 'Width')
  /** Where the note is said from. */
  const said = app.section('bins').getByRole('status')
  await sizeWindow(1280, 800)
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await expect(app.section('bins').getByText(binNote)).toHaveCount(0)

  // ── Past the most, entered with Enter ──────────────────────────────────────
  let width = await app.typeAddSize('bins', 'Width', '101')
  await width.press('Enter')
  // The field took the most a bin can be, the note says so, and no bin was added.
  await expect(widthField).toHaveAccessibleName('Width, 100u')
  await expect(app.section('bins').getByText(binNote)).toBeVisible()
  await expect(widthField).toHaveAccessibleDescription(binNote)
  await expect(widthField).toBeFocused()
  await app.expectBinCount(1)
  await expectRowAsDrawn('bins', app.row('Bin 1'))

  // ── Past the most, with the button pressed while the number is still typed ─
  await app.typeAddSize('bins', 'Width', '1')
  await app.addSizeField('bins', 'Depth').click()
  await expect(app.section('bins').getByText(binNote)).toHaveCount(0)
  await app.addSizeInput('bins', 'Depth').fill('1000000000000')
  await app.commandButton('addBin').click()
  await expect(app.addSizeField('bins', 'Depth')).toHaveAccessibleName('Depth, 100u')
  await expect(app.section('bins').getByText(binNote)).toBeVisible()
  await app.expectBinCount(1)

  // ── Less than one ──────────────────────────────────────────────────────────
  width = await app.typeAddSize('bins', 'Width', '0')
  await width.press('Enter')
  await expect(widthField).toHaveAccessibleName('Width, 1u')
  await expect(app.section('bins').getByText('A bin is at least 1 × 1 unit.')).toBeVisible()
  await app.expectBinCount(1)

  // ── Not a whole number ─────────────────────────────────────────────────────
  // Text that is no number leaves the field as it was, adds nothing, and the note says why.
  width = await app.typeAddSize('bins', 'Width', 'wide')
  await width.press('Enter')
  await expect(widthField).toHaveAccessibleName('Width, 1u')
  await expect(said).toHaveText(wholeNote)
  await expect(widthField).toHaveAccessibleDescription(wholeNote)
  await app.expectBinCount(1)
  // So does a field emptied.
  width = await app.typeAddSize('bins', 'Width', '')
  await width.press('Enter')
  await expect(widthField).toHaveAccessibleName('Width, 1u')
  await expect(said).toHaveText(wholeNote)
  await app.expectBinCount(1)
  // A fraction is rounded, and not added on that press either: by Enter, or by the button.
  width = await app.typeAddSize('bins', 'Width', '2.6')
  await width.press('Enter')
  await expect(widthField).toHaveAccessibleName('Width, 3u')
  await expect(said).toHaveText(wholeNote)
  await app.expectBinCount(1)
  await app.typeAddSize('bins', 'Width', '4.5')
  await app.commandButton('addBin').click()
  await expect(widthField).toHaveAccessibleName('Width, 5u')
  await expect(said).toHaveText(wholeNote)
  await app.expectBinCount(1)

  // ── What the fields show is then added ─────────────────────────────────────
  await app.commandButton('addBin').click()
  await app.expectBinCount(2)
  await expect(app.selectedRows).toHaveText(['Bin 2 5×100 (3u)'])
  // The note is then the one for a field at its most, as in a bin's properties.
  await expect(said).toHaveText(binNote)
  // Past the most again while it shows: the note stays, and nothing is added.
  const depth = await app.typeAddSize('bins', 'Depth', '500')
  await depth.press('Enter')
  await expect(said).toHaveText(binNote)
  await app.expectBinCount(2)
  // A number within the limits takes the note away.
  await app.typeAddSize('bins', 'Depth', '4')
  await widthField.click()
  await expect(app.section('bins').getByText(binNote)).toHaveCount(0)
  await expect(said).toHaveText('')
  // Esc gives up the field that is open, and then closes the row.
  await page.keyboard.press('Escape')
  await expect(widthField).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(app.addLink('bins')).toHaveAttribute('aria-expanded', 'false')

  // ── Baseplates: the same, with what a baseplate's W and D take ─────────────
  await app.addLink('baseplates').click()
  await expectFields('baseplates', 2, 2)
  const plateWidth = await app.typeAddSize('baseplates', 'Width', '101')
  await plateWidth.press('Enter')
  await expect(app.addSizeField('baseplates', 'Width')).toHaveAccessibleName('Width, 100u')
  await expect(app.section('baseplates').getByText(plateNote)).toBeVisible()
  await expect(app.addSizeField('baseplates', 'Width')).toHaveAccessibleDescription(plateNote)
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await app.expectWorkingOnBaseplates(false)
  // The narrowest the row gets: 100 in both fields beside the longer button.
  await app.typeAddSize('baseplates', 'Depth', '100')
  await app.addSizeField('baseplates', 'Width').click()
  await page.keyboard.press('Tab')
  await expectFields('baseplates', 100, 100)
  await expectRowAsDrawn('baseplates', null)
  await sizeWindow(800, 600)
  await expectRowAsDrawn('baseplates', null)
  // The most a baseplate can be is added.
  await app.commandButton('addBaseplate').click()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.selectedRows).toHaveText(['Baseplate 1 100×100'])

  const saved = await app.save(file)
  expect(
    saved.layoutSnapshot.groups.map((bin) => [bin.metadata!.widthUnits, bin.metadata!.depthUnits])
  ).toEqual([
    [1, 1],
    [5, 100]
  ])
  expect(saved.layoutSnapshot.baseplates).toMatchObject([{ widthUnits: 100, depthUnits: 100 }])
  await app.expectLatestSteps('Add Baseplate 1', 'Add Bin 2', 'Add Bin 1')
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Esc closes the row, and each row keeps its last size and whether it is open', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const [addBin, addBaseplate] = [app.addLink('bins'), app.addLink('baseplates')]
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(3, 5)
  await app.expectBinCount(1)

  // ── Esc in a field that is typed in, and then on the field ─────────────────
  // The first gives up what was typed, as in every number field. The next closes the row.
  const width = await app.typeAddSize('bins', 'Width', '9')
  await width.press('Escape')
  await expect(addBin).toHaveAttribute('aria-expanded', 'true')
  await expectFields('bins', 3, 5)
  await expect(app.addSizeField('bins', 'Width')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(addBin).toHaveAttribute('aria-expanded', 'false')
  await expect(addBin).toBeFocused()
  await expect(fieldsOf('bins')).toHaveCount(0)
  await expect(app.commandButton('addBin')).toHaveCount(0)
  await app.expectBinCount(1)
  // Opened again from the keyboard, it starts at the last size added, not at what was typed.
  await page.keyboard.press('Enter')
  await expect(addBin).toHaveAttribute('aria-expanded', 'true')
  await expectFields('bins', 3, 5)
  // Esc on a field that is not typed in, and on the button.
  await page.keyboard.press('Tab')
  await expect(app.addSizeField('bins', 'Width')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(addBin).toHaveAttribute('aria-expanded', 'false')
  await expect(addBin).toBeFocused()
  await addBin.click()
  await app.commandButton('addBin').focus()
  await page.keyboard.press('Escape')
  await expect(addBin).toHaveAttribute('aria-expanded', 'false')
  await expect(addBin).toBeFocused()

  // ── Baseplates' row keeps a size of its own ────────────────────────────────
  await expect(addBaseplate).toHaveAccessibleDescription('Baseplates (0)')
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')
  await addBaseplate.click()
  await expectFields('baseplates', 2, 2)
  await app.addBaseplate(6, 4)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.selectedRows).toHaveText(['Baseplate 1 6×4'])
  await app.expectWorkingOnBaseplates(true)
  await expect(app.tool('select')).toBeChecked()
  await expectFields('baseplates', 6, 4)
  // Esc in its row closes the row and nothing else: baseplates are still what is worked on.
  await app.addSizeField('baseplates', 'Depth').click()
  await page.keyboard.press('Escape')
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'true')
  await expect(app.addSizeField('baseplates', 'Depth')).toBeFocused()
  await app.expectWorkingOnBaseplates(true)
  await page.keyboard.press('Escape')
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')
  await expect(addBaseplate).toBeFocused()
  await app.expectWorkingOnBaseplates(true)
  await expect(app.selectedRows).toHaveText(['Baseplate 1 6×4'])
  // On a field that is not typed in, too. The next Esc, on Add, is the window's: back to bins.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(app.addSizeField('baseplates', 'Width')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')
  await expect(addBaseplate).toBeFocused()
  await app.expectWorkingOnBaseplates(true)
  await page.keyboard.press('Escape')
  await app.expectWorkingOnBaseplates(false)
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')

  // ── Both are as they were left after a visit to Preview ────────────────────
  await addBaseplate.click()
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'true')
  await expect(addBin).toHaveAttribute('aria-expanded', 'false')
  await app.switchTo('review')
  // Preview has its own left panel, with no Add.
  await expect(app.exportButton).toBeVisible()
  await expect(addBaseplate).toHaveCount(0)
  await expect(addBin).toHaveCount(0)
  await app.switchTo('layout')
  await app.expectBinCount(1)
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'true')
  await expect(addBin).toHaveAttribute('aria-expanded', 'false')
  await expectFields('baseplates', 6, 4)
  await addBin.click()
  await expectFields('bins', 3, 5)
  await addBaseplate.click()
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')
  await app.switchTo('review')
  await expect(app.exportButton).toBeVisible()
  await app.switchTo('layout')
  await expect(addBaseplate).toHaveAttribute('aria-expanded', 'false')
  await expect(addBin).toHaveAttribute('aria-expanded', 'true')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin’s and a baseplate’s properties give the size as W and D, with no squares to pick from', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'properties.gfstudio')
  const properties = app.properties
  const squares = page.getByRole('button', { name: /^\d+×\d+$/ })
  const field = (name: string): Locator =>
    properties.getByRole('button', { name: new RegExp(`^${name}, `) })
  await page.getByRole('button', { name: 'New project' }).click()

  // ── One bin ────────────────────────────────────────────────────────────────
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  await expect(squares).toHaveCount(0)
  await expect(page.getByText('Pick a size')).toHaveCount(0)
  await expect(properties.getByText('2×2', { exact: true })).toHaveCount(0)
  await expect(field('Width')).toHaveAccessibleName('Width, 2u')
  await expect(field('Depth')).toHaveAccessibleName('Depth, 2u')
  await expect(field('Height')).toHaveAccessibleName('Height, 3u')
  await app.setSize(7, 3)
  await expect(app.selectedRows).toHaveText(['Bin 1 7×3 (3u)'])
  await app.expectLatestSteps('Resize Bin 1', 'Resize Bin 1', 'Add Bin 1')

  // ── Two bins: a number typed goes to both ──────────────────────────────────
  await app.addBin(1, 4)
  await app.expectBinCount(2)
  await app.row('Bin 1').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  await expect(squares).toHaveCount(0)
  await expect(field('Width')).toHaveAccessibleName('Width, Mixed')
  await field('Depth').click()
  await properties.getByRole('textbox', { name: 'Depth', exact: true }).fill('5')
  await page.keyboard.press('Enter')
  await expect(field('Depth')).toHaveAccessibleName('Depth, 5u')
  let saved = await app.save(file)
  expect(
    saved.layoutSnapshot.groups.map((bin) => [bin.metadata!.widthUnits, bin.metadata!.depthUnits])
  ).toEqual([
    [7, 5],
    [1, 5]
  ])

  // ── A baseplate ────────────────────────────────────────────────────────────
  await app.addBaseplate(4, 2)
  await expect(app.sectionTitle('baseplateProperties')).toBeVisible()
  await expect(squares).toHaveCount(0)
  await expect(page.getByText('Pick a size')).toHaveCount(0)
  await expect(field('Width')).toHaveAccessibleName('Width, 4u')
  await expect(field('Depth')).toHaveAccessibleName('Depth, 2u')
  await app.setSize(9, 8)
  await expect(app.selectedRows).toHaveText(['Baseplate 1 9×8'])
  saved = await app.save(file)
  expect(saved.layoutSnapshot.baseplates).toMatchObject([{ widthUnits: 9, depthUnits: 8 }])

  expect(app.errors, 'no renderer errors').toEqual([])
})
