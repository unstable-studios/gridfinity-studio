import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect, readWhenComplete } from './app'

let app: StudioApp

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

type Corner = [number, number, number]

/** The triangles of a binary STL: an 80-byte header, the count, then 50 bytes each. */
async function stlTriangles(path: string): Promise<Array<[Corner, Corner, Corner]>> {
  return readWhenComplete(path, async (bytes) => {
    const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1
    if (bytes.length !== 84 + count * 50) throw new Error(`STL is ${bytes.length} bytes`)
    const triangles: Array<[Corner, Corner, Corner]> = []
    for (let at = 84; at < bytes.length; at += 50) {
      // Each triangle is a normal, then three corners of three floats.
      const corner = (i: number): Corner => [
        bytes.readFloatLE(at + 12 + i * 12),
        bytes.readFloatLE(at + 16 + i * 12),
        bytes.readFloatLE(at + 20 + i * 12)
      ]
      triangles.push([corner(0), corner(1), corner(2)])
    }
    return triangles
  })
}

/** The volume a closed mesh holds. */
function volume(triangles: Array<[Corner, Corner, Corner]>): number {
  let sum = 0
  for (const [a, b, c] of triangles) {
    sum +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6
  }
  return sum
}

/** How much of a mesh faces straight up at height z, in mm². */
function upwardAreaAt(triangles: Array<[Corner, Corner, Corner]>, z: number): number {
  let area = 0
  for (const [a, b, c] of triangles) {
    if (![a, b, c].every((corner) => Math.abs(corner[2] - z) < 1e-3)) continue
    const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (up > 0) area += up / 2
  }
  return area
}

// eslint-disable-next-line no-empty-pattern
test('a hollow bin has no pockets and exports as walls and a floor', async ({}, testInfo) => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'hollow.gfstudio')
  const hollow = page.getByRole('switch', { name: 'Hollow' })
  const binRow = page.getByRole('button', { name: /^Bin 1/ })
  const refusal = page.getByText('Hollow bins have no pockets')
  const history = page.getByRole('region', { name: 'History' }).locator('ol button')
  const dismissNotices = async (): Promise<void> => {
    for (const close of await page.getByRole('button', { name: 'Close toast' }).all()) {
      await close.click()
    }
    await expect(refusal).toHaveCount(0)
  }

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×1', exact: true }).first().click()
  await app.expectBinCount(1)

  // A loose rectangle off the bin, to find the bin on screen from the saved file.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const [loose] = saved.layoutSnapshot.shapes
  const [bin] = saved.layoutSnapshot.groups
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const pocketFrom = toScreen({ x: bin.x + bin.width * 0.3, y: bin.y - bin.height * 0.7 })
  const pocketTo = toScreen({ x: bin.x + bin.width * 0.6, y: bin.y - bin.height * 0.3 })
  const binCenter = toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })

  // ── While the bin has a pocket, it can't be made hollow, and says why ─────
  await app.selectTool('Rectangle')
  await app.drag(pocketFrom, pocketTo)
  await app.expectShapeCount(2)
  await binRow.click()
  await expect(hollow).toBeDisabled()
  await expect(hollow).toHaveAccessibleDescription('Remove the bin’s pockets to make it hollow.')

  // ── With the pocket cut, Hollow turns on: one step, undone in one ─────────
  await page.getByRole('button', { name: /^Rectangle 2/ }).click()
  await app.menu('Edit', /^Cut/)
  await app.expectShapeCount(1)
  await binRow.click()
  await expect(hollow).toBeEnabled()
  await expect(page.getByText('Remove the bin’s pockets to make it hollow.')).toHaveCount(0)
  await hollow.click()
  await expect(hollow).toBeChecked()
  await expect(binRow).toContainText('hollow')
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(history.first()).toHaveText('Change Bin 1')
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await app.menu('Edit', /^Undo/)
  await binRow.click()
  await expect(hollow).not.toBeChecked()
  expect((await app.save(file)).layoutSnapshot.groups[0].metadata?.hollow ?? false).toBe(false)
  await app.menu('Edit', /^Redo/)
  await binRow.click()
  await expect(hollow).toBeChecked()

  // ── The cut pocket, pasted back where it was, is refused ──────────────────
  await app.menu('Edit', /^Paste/)
  await expect(refusal).toBeVisible()
  await expect(page.getByText('Turn off Hollow for Bin 1 to add pockets to it.')).toBeVisible()
  await app.expectShapeCount(1)
  await dismissNotices()

  // ── A pocket drawn in it is refused ────────────────────────────────────────
  await app.selectTool('Rectangle')
  await app.drag(pocketFrom, pocketTo)
  await expect(refusal).toBeVisible()
  await app.expectShapeCount(1)
  await dismissNotices()

  // ── A shape dropped on it is refused, and goes back ───────────────────────
  await app.selectTool('Select')
  await app.drag(toScreen({ x: loose.x, y: loose.y }), binCenter)
  await expect(refusal).toBeVisible()
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups[0].metadata).toMatchObject({ hollow: true })
  expect(saved.layoutSnapshot.groups[0].childIds).toEqual([])
  expect(saved.layoutSnapshot.shapes).toEqual([loose])
  await dismissNotices()

  // ── It is not offered as a bin to move shapes to ──────────────────────────
  const looseCenter = toScreen({ x: loose.x, y: loose.y })
  await page.mouse.click(looseCenter.x, looseCenter.y, { button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Put in a bin' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Move to bin' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // ── Preview and export: walls and a floor inside, beside the same bin solid ─
  await page.getByRole('button', { name: '2×1', exact: true }).first().click()
  await app.expectBinCount(2)
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await page.screenshot({ path: testInfo.outputPath('hollow-preview.png') })
  const exportOne = async (name: string): Promise<Array<[Corner, Corner, Corner]>> => {
    const path = join(app.dir, `${name}.stl`)
    await app.stubSaveDialog(path)
    await app.exportAs('STL')
    expect(await app.lastSaveDialogDefault()).toBe(`${name}.stl`)
    return stlTriangles(path)
  }
  await page.getByRole('checkbox', { name: 'Export Bin 2' }).click()
  const hollowMesh = await exportOne('Bin 1')
  await page.getByRole('checkbox', { name: 'Export Bin 2' }).click()
  await page.getByRole('checkbox', { name: 'Export Bin 1' }).click()
  const solidMesh = await exportOne('Bin 2')

  // The floor is 1 mm thick, on top of the 4.95 mm feet, and reaches the 0.95 mm wall: a
  // 2×1 bin with 0.5 mm tolerance is 83 by 41 mm, with corners rounded 3.75 mm.
  const insideWall = 81.1 * 39.1 - (4 - Math.PI) * 2.8 * 2.8
  expect(upwardAreaAt(hollowMesh, 5.95) / insideWall).toBeCloseTo(1, 2)
  expect(upwardAreaAt(solidMesh, 5.95), 'a solid bin has no floor inside').toBe(0)
  // What was taken out is everything inside the wall from the floor up to the 21 mm top,
  // less the support under the lip, which starts 1.9 mm below it.
  const removed = volume(solidMesh) - volume(hollowMesh)
  expect(removed).toBeGreaterThan(insideWall * (21 - 1.9 - 5.95) * 0.99)
  expect(removed).toBeLessThan(insideWall * (21 - 5.95))

  expect(app.errors, 'no renderer errors').toEqual([])
})
