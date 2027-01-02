import { mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import JSZip from 'jszip'
import { StudioApp, readWhenComplete } from './app'

let app: StudioApp

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

interface Box {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** The box around each object in a 3MF file. On a plate, each bin is one. */
async function binsInFile(path: string): Promise<Box[]> {
  return readWhenComplete(path, async (bytes) => {
    const xml = await (await JSZip.loadAsync(bytes)).file('3D/3dmodel.model')!.async('string')
    return [...xml.matchAll(/<object [^]*?<\/object>/g)].map(([object]) => {
      const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
      for (const m of object.matchAll(/<vertex x="([^"]+)" y="([^"]+)"/g)) {
        box.minX = Math.min(box.minX, Number(m[1]))
        box.maxX = Math.max(box.maxX, Number(m[1]))
        box.minY = Math.min(box.minY, Number(m[2]))
        box.maxY = Math.max(box.maxY, Number(m[2]))
      }
      return box
    })
  })
}

/**
 * Start a project with a bin of each of `sizes` (width and depth in grid units), and with `stored`
 * in the app's own settings, as if chosen before.
 */
async function startWithBins(
  sizes: Array<[number, number]>,
  stored: Record<string, Record<string, number | string>> = {}
): Promise<void> {
  app = await StudioApp.launch()
  const { page } = app
  await page.evaluate((settings) => {
    for (const [key, value] of Object.entries(settings)) {
      localStorage.setItem(`gfstudio:${key}`, JSON.stringify(value))
    }
  }, stored)
  await page.reload()
  await app.startProject()
  for (const [i, [width, depth]] of sizes.entries()) {
    await app.addBin(width, depth)
    await app.expectBinCount(i + 1)
  }
}

/** Go to what Print shows: the layout or the print plates. */
async function show(view: 'layout' | 'plates'): Promise<void> {
  await app.printView(view).click()
}

const plateList = (): Locator => app.plateList
const leftOutList = (): Locator => app.page.getByRole('list', { name: 'Not on a plate' })
/** What is too big for the bed, under the printer. */
const tooBigList = (): Locator => app.page.getByRole('list', { name: 'Too big for the print bed' })
/** The bins on all plates together. */
const binsOnPlates = (): Locator => plateList().locator('> li').getByRole('listitem')

/** A bed 180 mm square. */
const BED = { printBed: { width: 180, depth: 180 } }
/** A bin of 209 mm, which that bed can't take, and seven bars of 4 units. */
const BARS: Array<[number, number]> = [
  [5, 2],
  [4, 1],
  [4, 1],
  [1, 4],
  [1, 4],
  [1, 4],
  [1, 4],
  [1, 4]
]
/** The bars on each plate: four to that bed when they all lie the same way. */
const BARS_ON_PLATES = [4, 3]

/** Seven bars of 4 units, four to a plate, and the bin that no plate takes. */
async function expectBarsOnPlates(): Promise<void> {
  const plates = plateList()
  await expect(app.listTitle('plates', 2)).toBeVisible()
  await expect(plates.getByText(/^Plate \d$/)).toHaveCount(2)
  for (const [i, count] of BARS_ON_PLATES.entries()) {
    await expect(plates.locator('> li').nth(i).getByRole('listitem')).toHaveCount(count)
  }
  await expect(plates.getByText(/turned 90°$/).first()).toBeVisible()
  // Bin 1 is 209 mm long. It is named, with the way to split it.
  await expect(tooBigList().getByText('Bin 1 is larger than the print bed.')).toBeVisible()
  await expect(leftOutList()).toHaveCount(0)
}

test('the list of printers has the focus again once one is chosen, in an empty project too', async () => {
  await startWithBins([])
  const { page } = app
  await app.switchTo('review')
  await app.choosePrinter('Bambu Lab A1 mini')
  await expect(app.printer).toBeFocused()
  // Also when it was opened from a field that is gone once left.
  const section = app.printerSection
  await section.getByRole('button', { name: /^Bed width/ }).click()
  await expect(section.getByRole('textbox')).toBeFocused()
  await app.printer.click()
  await page.getByRole('option', { name: 'Bambu Lab A1 mini', exact: true }).click()
  await expect(app.printer).toBeFocused()

  // A size typed in is no listed printer's.
  await app.typeBedSize(300, 310)
  await expect(app.printer).toHaveText('Custom size')
  // With nothing to lay out, there is no switch to Plates.
  await expect(app.printView('plates')).toHaveCount(0)

  // Kept on this computer: the same after a restart.
  app = await app.restart()
  await app.startProject()
  await app.switchTo('review')
  await expect(app.printer).toHaveText('Custom size')
  const depth = app.printerSection.getByRole('button', { name: /^Bed depth/ })
  await expect(depth).toHaveText('310mm')
  // So is a listed one, with the corner it keeps free.
  const corner = (): Locator => app.page.getByText(/^The printer keeps 18 × 28 mm free/)
  await app.choosePrinter('Bambu Lab P1, X1')
  await expect(corner()).toBeVisible()
  app = await app.restart()
  await app.startProject()
  await app.switchTo('review')
  await expect(app.printer).toHaveText('Bambu Lab P1, X1')
  await expect(corner()).toBeVisible()

  // A drag given up with Esc changes nothing. One that is let go makes the size a custom one.
  const width = app.printerSection.getByRole('button', { name: /^Bed width/ })
  const box = (await width.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  for (const key of ['Escape', null]) {
    await app.page.mouse.move(x, y)
    await app.page.mouse.down()
    await app.page.mouse.move(x - 30, y, { steps: 6 })
    await expect(app.printer).toHaveText('Custom size')
    if (key) await app.page.keyboard.press(key)
    await app.page.mouse.up()
    await expect(app.printer).toHaveText(key ? 'Bambu Lab P1, X1' : 'Custom size')
    await expect(corner()).toHaveCount(key ? 1 : 0)
  }

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('there are no plates, and none to export, until a printer is chosen', async () => {
  await startWithBins(BARS)
  const { page } = app
  const perPlate = page.getByRole('radio', { name: 'File per plate', exact: true })
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })

  // Dimmed, with its reason, and a press does nothing. The keyboard still reaches it.
  await expect(app.printer).toHaveText('None')
  const plates = app.printView('plates')
  await expect(plates).toBeDisabled()
  await expect(plates).toHaveAccessibleDescription('Choose a printer to see plates.')
  await plates.click({ force: true })
  await expect(app.printView('layout')).toBeChecked()
  await plates.focus()
  await expect(plates).toBeFocused()

  await app.openExport()
  await perPlate.click()
  await expect(app.commandButton('exportAs3mf')).toBeDisabled()
  await expect(app.commandButton('exportAs3mf')).toHaveAccessibleDescription(
    'Choose a printer to export a file per plate.'
  )
  await app.closeExport()

  await app.choosePrinter('Bambu Lab A1 mini')
  await expect(plates).toBeEnabled()
  await expect(plates).toHaveAccessibleDescription('')
  await show('plates')
  await expectBarsOnPlates()
  await app.openExport()
  await expect(app.commandButton('exportAs3mf')).toBeEnabled()
  await app.closeExport()

  // Without a printer again, the layout shows.
  await app.choosePrinter('None')
  await expect(app.printView('layout')).toBeChecked()
  await expect(plateList()).toHaveCount(0)
  await expect(plates).toBeDisabled()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the 3D view shows the plates, not the layout', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  // Every bin is drawn in the layout before the plates are shown.
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })
  await show('plates')
  await expectBarsOnPlates()
  // Only its middle, clear of the panels.
  const { width, height } =
    page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  const middle = { x: width * 0.4, y: height * 0.25, width: width * 0.5, height: height * 0.5 }
  const platesDrawn = await page.screenshot({ clip: middle })
  await show('layout')
  await expect
    .poll(async () => (await page.screenshot({ clip: middle })).equals(platesDrawn))
    .toBe(false)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the plates shown are the plates exported', async () => {
  await startWithBins(BARS)
  const { page } = app
  const file = join(app.dir, 'kit.gfstudio')
  const before = await app.save(file)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })
  await app.choosePrinter('Bambu Lab A1 mini')
  await show('plates')
  await expectBarsOnPlates()

  // Export saves what shows, a file for each plate, with nothing else to choose.
  const folder = join(app.dir, 'plates')
  await mkdir(folder)
  await app.stubOpenDialog(folder)
  await app.openExport()
  await expect(page.getByRole('radio', { name: 'One file' })).toHaveCount(0)
  await expect(page.getByText('8 of 8 bins, 2 plates')).toBeVisible()
  await app.exportAs('3MF')
  await expect(page.getByText('Exported 2 files to plates')).toBeVisible()
  await expect(page.getByText('Bin 1 wasn’t exported')).toBeVisible()
  expect((await readdir(folder)).sort()).toEqual(['kit - plate 1.3mf', 'kit - plate 2.3mf'])

  // Read back: as many bins on each as shown, inside the 2 mm margin and 2 mm apart.
  for (const [i, count] of BARS_ON_PLATES.entries()) {
    const boxes = await binsInFile(join(folder, `kit - plate ${i + 1}.3mf`))
    expect(boxes).toHaveLength(count)
    boxes.forEach((a, n) => {
      expect(Math.min(a.minX, a.minY)).toBeGreaterThan(1.99)
      expect(Math.max(a.maxX, a.maxY)).toBeLessThan(178.01)
      expect([a.maxX - a.minX, a.maxY - a.minY].map(Math.round).sort()).toEqual([167, 41])
      for (const b of boxes.slice(n + 1)) {
        expect(
          Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY)
        ).toBeGreaterThan(1.99)
      }
    })
  }

  // A new export takes back the notice about the last one.
  await page.getByRole('checkbox', { name: 'Export Bin 1' }).click()
  await expect(leftOutList()).toHaveCount(0)
  await expect(tooBigList()).toHaveCount(0)
  await app.stubDialogsCancelled()
  await app.exportAs('3MF')
  await expect(page.getByText('Bin 1 wasn’t exported')).toHaveCount(0)

  // Choosing a printer and exporting plates leave the project as it was, and its history.
  await app.switchTo('layout')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect((await app.save(file)).layoutSnapshot).toEqual(before.layoutSnapshot)
  await app.menu('undo')
  await app.expectBinCount(BARS.length - 1)
  await app.menu('redo')
  await app.expectBinCount(BARS.length)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the plates follow the gap and what is checked, and the project stays as it was', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  const [plates, leftOut] = [plateList(), tooBigList()]
  const file = join(app.dir, 'kit.gfstudio')
  const before = await app.save(file)
  await app.switchTo('review')
  await show('plates')
  await expect(app.listTitle('plates', 2)).toBeVisible()
  await expect(leftOut).toBeVisible()

  // More room between bins needs another plate, set from the keyboard.
  await page.getByRole('button', { name: 'Plate gap' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect(app.listTitle('plates', 3)).toBeVisible()

  // An unchecked bin is on no plate, and is not named as too large for one.
  await page.getByRole('checkbox', { name: 'Export Bin 1' }).click()
  await expect(leftOut).toHaveCount(0)
  await expect(plates.getByText(/^Bin 8\b/)).toHaveCount(1)
  await page.getByRole('checkbox', { name: 'Export Bin 8' }).click()
  await expect(plates.getByText(/^Bin 8\b/)).toHaveCount(0)

  // Back in Design everything is as it was: nothing unsaved, the same layout, the same history.
  await show('layout')
  await app.switchTo('layout')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect((await app.save(file)).layoutSnapshot).toEqual(before.layoutSnapshot)
  await app.menu('undo')
  await app.expectBinCount(BARS.length - 1)
  await app.menu('redo')
  await app.expectBinCount(BARS.length)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin too big for the bed is split, plated and exported without leaving Print', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  await app.switchTo('review')
  await show('plates')
  const split = page.getByRole('button', { name: 'Split into 2 pieces that fit' })
  await expect(split).toHaveAccessibleDescription(/Bin 1 is larger than the print bed\.$/)
  await split.focus()
  await page.keyboard.press('Enter')
  // Still in Print, on the plates, with the two pieces checked and built. The keyboard is on the
  // printer, since the button is gone.
  await expect(app.printView('plates')).toBeChecked()
  await expect(binsOnPlates()).toHaveCount(BARS.length + 1)
  await expect(tooBigList()).toHaveCount(0)
  await expect(app.printer).toBeFocused()
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length + 1, { timeout: 30_000 })

  // Undo in Print puts the bin back, in one step, and redo splits it again.
  await app.menu('undo')
  await expect(tooBigList().getByText('Bin 1 is larger than the print bed.')).toBeVisible()
  await expect(binsOnPlates()).toHaveCount(BARS.length - 1)
  await app.menu('redo')
  await expect(binsOnPlates()).toHaveCount(BARS.length + 1)
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length + 1, { timeout: 30_000 })

  // And out to a file for each plate.
  const count = await plateList().locator('> li').count()
  const folder = join(app.dir, 'plates')
  await mkdir(folder)
  await app.stubOpenDialog(folder)
  await app.exportAs('3MF')
  await expect(page.getByText(`Exported ${count} files to plates`)).toBeVisible()
  const files = await readdir(folder)
  const boxes = await Promise.all(files.map((file) => binsInFile(join(folder, file))))
  expect(boxes.flat()).toHaveLength(BARS.length + 1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('each thing too big is named once, with its own way out, in Layout and in Plates', async () => {
  // On a bed 180 mm square a 5 × 2 and a 5 × 5 can be split.
  await startWithBins([[5, 2], [5, 5], [2, 2]], BED) // prettier-ignore
  const { page } = app
  const named = tooBigList().getByRole('listitem')
  await app.switchTo('review')
  for (const view of ['layout', 'plates'] as const) {
    await show(view)
    await expect(named).toHaveText([
      /^⚠Bin 1 is larger than the print bed\.Split into 2 pieces that fitPlace cuts$/,
      /^⚠Bin 2 is larger than the print bed\.Split into 4 pieces that fitPlace cuts$/
    ])
    await expect(page.getByText('Bin 1 is larger than the print bed.')).toHaveCount(1)
  }
  // Export, beside the panel, names them without buttons.
  await app.openExport()
  const inExport = page.getByRole('dialog', { name: 'Export' }).getByRole('list')
  await expect(inExport).toContainText('Bin 2 is larger than the print bed.')
  await expect(inExport.getByRole('button')).toHaveCount(0)
  await app.closeExport()
  // An unchecked one is not printed, so it is not named.
  await page.getByRole('checkbox', { name: 'Export Bin 2' }).click()
  await expect(named).toHaveCount(1)
  await page.getByRole('checkbox', { name: 'Export Bin 2' }).click()

  // Splitting one moves the keyboard to the next one's button.
  await named
    .first()
    .getByRole('button', { name: /^Split/ })
    .focus()
  await page.keyboard.press('Enter')
  await expect(named).toHaveCount(1)
  await expect(named.getByRole('button', { name: /^Split/ })).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('cuts placed from Print end in Print, and what was checked stays so', async () => {
  await startWithBins([[5, 2], [2, 2], [1, 1]], BED) // prettier-ignore
  const { page } = app
  const cuts = page.getByRole('group', { name: 'Cuts' })
  const placeCuts = tooBigList().getByRole('button', { name: 'Place cuts', exact: true })
  const checkbox = (name: string): Locator => page.getByRole('checkbox', { name: `Export ${name}` })
  /** In Design, with the cuts that fit started and the keyboard on them. */
  const arrive = async (): Promise<void> => {
    await expect(app.printer).toHaveCount(0)
    await expect(cuts.getByRole('button', { name: /^Vertical cut 1, / })).toHaveText('3u')
    await expect(cuts.getByText('Cuts', { exact: true })).toBeFocused()
  }
  const backWithChoice = async (): Promise<void> => {
    await expect(app.printer).toBeVisible()
    await expect(checkbox('Bin 3')).not.toBeChecked()
    await expect(checkbox('Bin 2')).toBeChecked()
  }
  await app.switchTo('review')
  await checkbox('Bin 3').click()

  await placeCuts.click()
  await arrive()
  await page.keyboard.press('Escape')
  await backWithChoice()
  await expect(placeCuts).toBeFocused()

  await page.keyboard.press('Enter')
  await arrive()
  await cuts.getByRole('button', { name: 'Cancel', exact: true }).click()
  await backWithChoice()
  await expect(placeCuts).toBeFocused()

  // The bar goes back too, and ends the cuts: they are not there the next time in Design.
  await placeCuts.click()
  await arrive()
  await app.switchTo('review')
  await backWithChoice()
  await app.switchTo('layout')
  await expect(page.getByRole('button', { name: 'Place cuts', exact: true })).toBeVisible()
  await expect(cuts).toHaveCount(0)
  // That visit was not for the cuts, so everything is checked again.
  await app.switchTo('review')
  await expect(checkbox('Bin 3')).toBeChecked()
  await checkbox('Bin 3').click()

  // A cut moved by hand, and the split: two pieces, both checked.
  await placeCuts.click()
  await arrive()
  await cuts.getByRole('button', { name: /^Vertical cut 1, / }).click()
  await cuts.getByRole('textbox', { name: 'Vertical cut 1' }).fill('1')
  await page.keyboard.press('Enter')
  await cuts.getByRole('button', { name: 'Split into 2 pieces', exact: true }).click()
  await backWithChoice()
  await expect(app.printer).toBeFocused()
  await expect(tooBigList()).toHaveCount(0)
  await expect(page.getByText('1×2 (3u)')).toHaveCount(1)
  await expect(page.getByText('4×2 (3u)')).toHaveCount(1)
  await expect(page.getByRole('checkbox', { name: /^Export Bin/, checked: true })).toHaveCount(3)
  await app.menu('undo')
  await expect(placeCuts).toBeVisible()

  // Something else selected ends the cuts and stays in Design. That visit was not only for the
  // cuts, so everything is checked again.
  await placeCuts.click()
  await arrive()
  await app.row('Bin 2').click()
  await expect(cuts).toHaveCount(0)
  await expect(app.printer).toHaveCount(0)
  await app.row('Bin 1').click()
  await expect(cuts).toHaveCount(0)
  // Started here, they end here.
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(cuts).toHaveCount(0)
  await expect(app.printer).toHaveCount(0)
  await app.switchTo('review')
  await expect(checkbox('Bin 3')).toBeChecked()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin that fits the bed only at an angle has Place cuts with the plates', async () => {
  await startWithBins([[5, 1], [2, 2]], BED) // prettier-ignore
  await app.switchTo('review')
  await show('plates')
  await expect(tooBigList()).toHaveCount(0)
  await expect(leftOutList()).toContainText(/^Bin 1 .*angle/)
  const placeCuts = leftOutList().getByRole('button', { name: 'Place cuts in Bin 1' })
  await placeCuts.click()
  await expect(app.page.getByRole('group', { name: 'Cuts' })).toBeVisible()
  await app.page.keyboard.press('Escape')
  await expect(app.printView('plates')).toBeChecked()
  await expect(placeCuts).toBeFocused()

  // Esc steps out of a group too. While cuts are placed it only ends those.
  await app.switchTo('layout')
  await app.row('Bin 1').click()
  await app.row('Bin 2').click({ modifiers: ['Shift'] })
  await app.menu('group')
  await app.switchTo('review')
  await placeCuts.click()
  await expect(app.page.getByRole('group', { name: 'Cuts' })).toBeVisible()
  await app.page.keyboard.press('Escape')
  await expect(placeCuts).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the plates change no other export, and one bin has a plate too', async () => {
  await startWithBins([[1, 2]], BED)
  const { page } = app
  const files = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('radio', { name, exact: true })

  // One bin: a file with it in the middle of the bed.
  await app.save(join(app.dir, 'kit.gfstudio'))
  await app.switchTo('review')
  await show('plates')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await expect(app.listTitle('plates', 1)).toBeVisible()
  const plate = join(app.dir, 'plate.3mf')
  await app.stubSaveDialog(plate)
  await app.exportAs('3MF')
  const [box] = await binsInFile(plate)
  expect(await app.lastSaveDialogDefault()).toBe('kit - plate 1.3mf')
  expect((box.minX + box.maxX) / 2).toBeCloseTo(90, 2)
  expect((box.minY + box.maxY) / 2).toBeCloseTo(90, 2)

  // The layout keeps its own choice of files: having looked at the plates does not change it.
  await app.switchTo('layout')
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.switchTo('review')
  await show('layout')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await app.openExport()
  await expect(files('One file')).toBeChecked()
  await expect(page.getByText('2 of 2 bins', { exact: true })).toBeVisible()
  // Plates can be exported from the layout too.
  await files('File per plate').click()
  await expect(page.getByText('2 of 2 bins, 1 plate', { exact: true })).toBeVisible()
  await app.closeExport()

  // A bin exported on its own from Design is that bin, not a plate.
  await show('plates')
  await app.switchTo('layout')
  await app.row('Bin 1').click({ button: 'right' })
  await app.menuItem('exportThisBin').click()
  await expect(app.printView('layout')).toBeChecked()
  await expect(files('One file')).toBeChecked()
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  const one = join(app.dir, 'one.3mf')
  await app.stubSaveDialog(one)
  await app.exportAs('3MF')
  expect(await binsInFile(one)).toHaveLength(1)
  expect(await app.lastSaveDialogDefault()).toBe('Bin 1.3mf')

  expect(app.errors, 'no renderer errors').toEqual([])
})

const CLOSE = { plateSpacing: { margin: 1, gap: 2 } }
/** Four bins to a plate of 256 mm, and one that fills most of it. */
const CUPS: Array<[number, number]> = [
  [3, 3],
  [3, 3],
  [3, 3],
  [3, 3],
  [6, 6]
]
/** The Bambu Lab A1, which keeps nothing free. */
const A1 = { printBed: { width: 256, depth: 256, printer: 'bambu-a1' } }

test('a bin too large to clear the corner a printer keeps free is named, and fits once split', async () => {
  await startWithBins(CUPS, CLOSE)
  const { page } = app
  const leftOut = tooBigList()
  await app.switchTo('review')
  // The A1 keeps nothing free: one plate for the four bins, and one for the large bin.
  await app.choosePrinter('Bambu Lab A1')
  await show('plates')
  await expect(app.listTitle('plates', 2)).toBeVisible()
  await expect(leftOut).toHaveCount(0)

  await app.choosePrinter('Bambu Lab P1, X1')
  await expect(page.getByText('The printer keeps 18 × 28 mm free at the front left.')).toBeVisible()
  await expect(
    leftOut.getByText('Bin 5 is too large to clear the corner the printer keeps free.')
  ).toBeVisible()
  await expect(app.listTitle('plates', 2)).toBeVisible()

  await leftOut.getByRole('button', { name: 'Split into 2 pieces that fit' }).click()
  await expect(binsOnPlates()).toHaveCount(CUPS.length + 1)
  await expect(leftOut).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a printer that keeps a corner of its bed free gets no bin in it', async () => {
  await startWithBins(CUPS, { ...CLOSE, ...A1 })
  const { page } = app
  await app.save(join(app.dir, 'kit.gfstudio'))
  await app.switchTo('review')
  await show('plates')
  await expect(page.getByText(/\bReady$/)).toHaveCount(CUPS.length, { timeout: 30_000 })
  await expect(app.listTitle('plates', 2)).toBeVisible()
  await expect(tooBigList()).toHaveCount(0)

  // The large bin is left out, and the others are laid out and exported without it.
  await app.choosePrinter('Bambu Lab P1, X1')
  await expect(
    tooBigList().getByText('Bin 5 is too large to clear the corner the printer keeps free.')
  ).toBeVisible()
  await expect(app.listTitle('plates', 2)).toBeVisible()

  const folder = join(app.dir, 'plates')
  await mkdir(folder)
  await app.stubOpenDialog(folder)
  await app.exportAs('3MF')
  await expect(page.getByText('Exported 2 files to plates')).toBeVisible()
  let exported = 0
  for (const plate of ['kit - plate 1.3mf', 'kit - plate 2.3mf']) {
    const boxes = await binsInFile(join(folder, plate))
    exported += boxes.length
    // BambuStudio puts the box around all of them in the middle of the bed when it opens a file.
    const dx = 128 - (Math.min(...boxes.map((b) => b.minX)) + Math.max(...boxes.map((b) => b.maxX))) / 2 // prettier-ignore
    const dy = 128 - (Math.min(...boxes.map((b) => b.minY)) + Math.max(...boxes.map((b) => b.maxY))) / 2 // prettier-ignore
    for (const { minX, minY } of boxes) {
      expect(minX + dx > 18.99 || minY + dy > 28.99, `${plate}: ${minX}, ${minY}`).toBe(true)
    }
  }
  expect(exported).toBe(4)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin that fits the bed but not its margin is offered a smaller margin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.evaluate(() =>
    localStorage.setItem('gfstudio:printBed', JSON.stringify({ width: 250, depth: 210 }))
  )
  await page.reload()
  await app.startProject()
  for (const [i, [width, depth]] of [
    [5, 5],
    [5, 5],
    [5, 6]
  ].entries()) {
    await app.addBin(width, depth)
    await app.expectBinCount(i + 1)
  }
  await app.switchTo('review')
  await app.printView('plates').click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(3, { timeout: 30_000 })

  // Bins 1 and 2 are 209 mm of 210, so they fit no plate at 2 mm.
  const leftOut = page.getByRole('list', { name: 'Not on a plate' })
  await expect(app.listTitle('plates', 0)).toBeVisible()
  const setMargin = leftOut.getByRole('button', { name: 'Set margin to 0.5 mm' })
  await expect(setMargin).toHaveCount(2)
  // Bin 3 is 251 mm long, so no margin helps it.
  await expect(leftOut.getByRole('listitem')).toHaveCount(2)
  await expect(tooBigList().getByText('Bin 3 is larger than the print bed.')).toBeVisible()

  // Export has the button only from Layout, where the panel says nothing of plates.
  const inExport = page.getByRole('dialog', { name: 'Export' }).getByRole('list')
  await app.openExport()
  await expect(inExport.getByRole('listitem')).toHaveCount(3)
  await expect(inExport.getByRole('button')).toHaveCount(0)
  await app.closeExport()
  await app.printView('layout').click()
  await app.openExport()
  await page.getByRole('radio', { name: 'File per plate', exact: true }).click()
  await expect(inExport.getByRole('button', { name: 'Set margin to 0.5 mm' })).toHaveCount(2)
  await app.closeExport()
  await app.printView('plates').click()

  await setMargin.first().focus()
  await page.keyboard.press('Enter')
  await expect(app.listTitle('plates', 2)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plate margin' })).toHaveText(/0\.5/)
  await expect(setMargin).toHaveCount(0)
  await expect(leftOut).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})
