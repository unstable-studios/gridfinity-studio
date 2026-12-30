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
  await page.getByRole('button', { name: 'New project' }).click()
  for (const [i, [width, depth]] of sizes.entries()) {
    await app.addBin(width, depth)
    await app.expectBinCount(i + 1)
  }
}

/** Go to what Preview shows: the layout or the print plates. */
async function show(name: 'Layout' | 'Plates'): Promise<void> {
  await app.page.getByRole('radio', { name, exact: true }).click()
}

const plateList = (): Locator => app.page.getByRole('list', { name: 'Plates' })
const leftOutList = (): Locator => app.page.getByRole('list', { name: 'Not on a plate' })
/** The bins on all plates together. */
const binsOnPlates = (): Locator => plateList().locator('> li').getByRole('listitem')

/** Choose a printer in Preferences, which stays open. Gives the list it is chosen in. */
async function choosePrinter(name: string): Promise<Locator> {
  const { page } = app
  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Printer' }).click()
  const printer = page.getByRole('combobox', { name: 'Print bed' })
  await printer.click()
  await page.getByRole('option', { name, exact: true }).click()
  // The list is closed, so Escape closes Preferences.
  await expect(printer).toHaveText(name)
  return printer
}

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
  const { page } = app
  const plates = plateList()
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()
  await expect(plates.getByText(/^Plate \d$/)).toHaveCount(2)
  for (const [i, count] of BARS_ON_PLATES.entries()) {
    await expect(plates.locator('> li').nth(i).getByRole('listitem')).toHaveCount(count)
  }
  await expect(plates.getByText(/turned 90°$/).first()).toBeVisible()
  // Bin 1 is 209 mm long. It is named, with the way to split it.
  await expect(leftOutList().getByText('Bin 1 is larger than the print bed.')).toBeVisible()
}

test('the list of print beds has the focus again once a bed is chosen', async () => {
  await startWithBins([])
  const { page } = app
  const printer = await choosePrinter('Bambu Lab A1 mini')
  await expect(printer).toBeFocused()
  // Also when it was opened from a field that is gone once left.
  const preferences = page.getByRole('dialog')
  await preferences
    .getByRole('button', { name: /^180\s*mm$/ })
    .first()
    .click()
  await expect(preferences.getByRole('textbox')).toBeFocused()
  await printer.click()
  await page.getByRole('option', { name: 'Bambu Lab A1 mini', exact: true }).click()
  await expect(printer).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('there are no plates, and none to export, until a printer is chosen', async () => {
  await startWithBins(BARS)
  const { page } = app
  await app.switchTo('preview')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })
  await show('Plates')
  await expect(page.getByText(/^Choose a printer in Edit > Preferences…/)).toBeVisible()
  await app.openExport()
  await expect(page.getByRole('button', { name: 'Export 3MF…' })).toBeDisabled()
  await app.closeExport()

  await choosePrinter('Bambu Lab A1 mini')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectBarsOnPlates()
  await app.openExport()
  await expect(page.getByRole('button', { name: 'Export 3MF…' })).toBeEnabled()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the 3D view shows the plates, not the layout', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  // Every bin is drawn in the layout before the plates are shown.
  await app.switchTo('preview')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })
  await show('Plates')
  await expectBarsOnPlates()
  // Only its middle, clear of the panels.
  const { width, height } =
    page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  const middle = { x: width * 0.4, y: height * 0.25, width: width * 0.5, height: height * 0.5 }
  const platesDrawn = await page.screenshot({ clip: middle })
  await show('Layout')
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
  await app.switchTo('preview')
  await show('Plates')
  await expect(page.getByText(/\bReady$/)).toHaveCount(BARS.length, { timeout: 30_000 })
  await choosePrinter('Bambu Lab A1 mini')
  await page.keyboard.press('Escape')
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
  await app.stubDialogsCancelled()
  await app.exportAs('3MF')
  await expect(page.getByText('Bin 1 wasn’t exported')).toHaveCount(0)

  // Choosing a printer and exporting plates leave the project as it was, and its history.
  await app.switchTo('design')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect((await app.save(file)).layoutSnapshot).toEqual(before.layoutSnapshot)
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(BARS.length - 1)
  await app.menu('Edit', /^Redo/)
  await app.expectBinCount(BARS.length)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the plates follow the gap and what is checked, and the project stays as it was', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  const [plates, leftOut] = [plateList(), leftOutList()]
  const file = join(app.dir, 'kit.gfstudio')
  const before = await app.save(file)
  await app.switchTo('preview')
  await show('Plates')
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()
  await expect(leftOut).toBeVisible()

  // More room between bins needs another plate, set from the keyboard.
  await page.getByRole('button', { name: 'Plate gap' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('12')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Plates (3)', { exact: true })).toBeVisible()

  // An unchecked bin is on no plate, and is not named as too large for one.
  await page.getByRole('checkbox', { name: 'Export Bin 1' }).click()
  await expect(leftOut).toHaveCount(0)
  await expect(plates.getByText(/^Bin 8\b/)).toHaveCount(1)
  await page.getByRole('checkbox', { name: 'Export Bin 8' }).click()
  await expect(plates.getByText(/^Bin 8\b/)).toHaveCount(0)

  // Back in Design everything is as it was: nothing unsaved, the same layout, the same history.
  await show('Layout')
  await app.switchTo('design')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  expect((await app.save(file)).layoutSnapshot).toEqual(before.layoutSnapshot)
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(BARS.length - 1)
  await app.menu('Edit', /^Redo/)
  await app.expectBinCount(BARS.length)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin too large for a plate is one click from being split', async () => {
  await startWithBins(BARS, BED)
  const { page } = app
  await app.switchTo('preview')
  await show('Plates')
  await page.getByRole('button', { name: 'Split Bin 1 in Design' }).click()
  await page.getByRole('button', { name: 'Split into 2 pieces that fit' }).click()
  await app.expectBinCount(BARS.length + 1)
  await app.switchTo('preview')
  await expect(page.getByRole('radio', { name: 'Plates', exact: true })).toBeChecked()
  await expect(binsOnPlates()).toHaveCount(BARS.length + 1)
  await expect(leftOutList()).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the plates change no other export, and one bin has a plate too', async () => {
  await startWithBins([[1, 2]], BED)
  const { page } = app
  const files = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('radio', { name, exact: true })

  // One bin: a file with it in the middle of the bed.
  await app.save(join(app.dir, 'kit.gfstudio'))
  await app.switchTo('preview')
  await show('Plates')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await expect(page.getByText('Plates (1)', { exact: true })).toBeVisible()
  const plate = join(app.dir, 'plate.3mf')
  await app.stubSaveDialog(plate)
  await app.exportAs('3MF')
  const [box] = await binsInFile(plate)
  expect(await app.lastSaveDialogDefault()).toBe('kit - plate 1.3mf')
  expect((box.minX + box.maxX) / 2).toBeCloseTo(90, 2)
  expect((box.minY + box.maxY) / 2).toBeCloseTo(90, 2)

  // The layout keeps its own choice of files: having looked at the plates does not change it.
  await app.switchTo('design')
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.switchTo('preview')
  await show('Layout')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await app.openExport()
  await expect(files('One file')).toBeChecked()
  await expect(page.getByText('2 of 2 bins', { exact: true })).toBeVisible()
  // Plates can be exported from the layout too.
  await files('File per plate').click()
  await expect(page.getByText('2 of 2 bins, 1 plate', { exact: true })).toBeVisible()
  await app.closeExport()

  // A bin exported on its own from Design is that bin, not a plate.
  await show('Plates')
  await app.switchTo('design')
  await app.row('Bin 1').click({ button: 'right' })
  await app.menuItem(/^Export/).click()
  await expect(files('Layout')).toBeChecked()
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
  const leftOut = leftOutList()
  await app.switchTo('preview')
  await show('Plates')
  // The A1 keeps nothing free: one plate for the four bins, and one for the large bin.
  await choosePrinter('Bambu Lab A1')
  await page.keyboard.press('Escape')
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()
  await expect(leftOut).toHaveCount(0)

  await choosePrinter('Bambu Lab P1, X1')
  await expect(page.getByText('The printer keeps 18 × 28 mm free at the front left.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(
    leftOut.getByText('Bin 5 is too large to clear the corner the printer keeps free.')
  ).toBeVisible()
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()

  await leftOut.getByRole('button', { name: 'Split Bin 5 in Design' }).click()
  await page.getByRole('button', { name: 'Split into 2 pieces that fit' }).click()
  await app.expectBinCount(CUPS.length + 1)
  await app.switchTo('preview')
  await expect(binsOnPlates()).toHaveCount(CUPS.length + 1)
  await expect(leftOut).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a printer that keeps a corner of its bed free gets no bin in it', async () => {
  await startWithBins(CUPS, { ...CLOSE, ...A1 })
  const { page } = app
  await app.save(join(app.dir, 'kit.gfstudio'))
  await app.switchTo('preview')
  await show('Plates')
  await expect(page.getByText(/\bReady$/)).toHaveCount(CUPS.length, { timeout: 30_000 })
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()
  await expect(leftOutList()).toHaveCount(0)

  // The large bin is left out, and the others are laid out and exported without it.
  await choosePrinter('Bambu Lab P1, X1')
  await page.keyboard.press('Escape')
  await expect(
    leftOutList().getByText('Bin 5 is too large to clear the corner the printer keeps free.')
  ).toBeVisible()
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()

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
  await page.getByRole('button', { name: 'New project' }).click()
  for (const [i, [width, depth]] of [
    [5, 5],
    [5, 5],
    [5, 6]
  ].entries()) {
    await app.addBin(width, depth)
    await app.expectBinCount(i + 1)
  }
  await app.switchTo('preview')
  await page.getByRole('radio', { name: 'Plates', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(3, { timeout: 30_000 })

  // Bins 1 and 2 are 209 mm of 210, so they fit no plate at 2 mm.
  const leftOut = page.getByRole('list', { name: 'Not on a plate' })
  await expect(page.getByText('Plates (0)', { exact: true })).toBeVisible()
  const setMargin = leftOut.getByRole('button', { name: 'Set margin to 0.5 mm' })
  await expect(setMargin).toHaveCount(2)
  // Bin 3 is 251 mm long, so no margin helps it.
  await expect(leftOut.getByRole('button', { name: /^Split/ })).toHaveText(['Split in Design'])
  await expect(leftOut.getByRole('button', { name: 'Split Bin 3 in Design' })).toBeVisible()

  await setMargin.first().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Plates (2)', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plate margin' })).toHaveText(/0\.5/)
  await expect(setMargin).toHaveCount(0)
  await expect(leftOut.getByRole('listitem')).toHaveCount(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})
