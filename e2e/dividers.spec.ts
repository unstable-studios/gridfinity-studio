import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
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

/** The volume a closed mesh holds, from its triangles. */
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

/** The triangles of a binary STL: an 80-byte header, the count, then 50 bytes each. */
async function stlTriangles(path: string): Promise<Array<[Corner, Corner, Corner]>> {
  return readWhenComplete(path, async (bytes) => {
    const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1
    if (bytes.length !== 84 + count * 50) throw new Error(`STL is ${bytes.length} bytes`)
    const triangles: Array<[Corner, Corner, Corner]> = []
    for (let at = 84; at < bytes.length; at += 50) {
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

/** The triangles of a 3MF file's model: vertices listed once, triangles by vertex number. */
async function threeMfTriangles(path: string): Promise<Array<[Corner, Corner, Corner]>> {
  const model = await readWhenComplete(path, async (bytes) => {
    const zip = await JSZip.loadAsync(bytes)
    const modelFile = Object.keys(zip.files).find((name) => name.endsWith('.model'))
    if (!modelFile) throw new Error('3MF has no .model part')
    return zip.file(modelFile)!.async('string')
  })
  const vertices = [...model.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map(
    ([, x, y, z]): Corner => [Number(x), Number(y), Number(z)]
  )
  return [...model.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].map(([, a, b, c]) => [
    vertices[Number(a)],
    vertices[Number(b)],
    vertices[Number(c)]
  ])
}

test('dividers drawn in a hollow bin are saved and exported as walls', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'dividers.gfstudio')
  const binRow = app.row('Bin 1')
  const hollow = page.getByRole('switch', { name: 'Hollow' })
  const history = app.historySteps
  const properties = app.properties
  const topStep = async (): Promise<string | null> => {
    await app.historyButton.click()
    const text = await history.first().textContent()
    await app.historyButton.click()
    return text
  }

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 1)
  await app.expectBinCount(1)

  // A loose rectangle off the bin, to find the bin on screen from the saved file.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const [loose] = saved.layoutSnapshot.shapes
  const [bin] = saved.layoutSnapshot.groups
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const top = bin.y - bin.height
  const middle = bin.y - bin.height / 2

  // ── With no hollow bin, the tool is offered but can't be chosen ────────────
  // The loose rectangle is selected, so the tool is not on the rail but under More. It follows
  // the whole layout there.
  await app.expectRail([
    'select',
    'rectangle',
    'circle',
    'polygon',
    'addPocketFromLibrary',
    'pattern',
    'group',
    'more'
  ])
  await app.expectMore(['baseplate', 'bin', 'divider'], ['autoArrange'])
  await app.expectToolDimmed('divider', 'Make a bin hollow to add dividers to it.')
  // Clicked anyway, past Playwright's wait for it to be enabled.
  await app.selectTool('divider', { force: true })
  await app.expectToolPressed('divider', false)

  // With the bin selected the tool is on the rail, and follows that bin.
  await binRow.click()
  await app.expectRail([
    'select',
    'rectangle',
    'circle',
    'polygon',
    'addPocketFromLibrary',
    'divider',
    'more'
  ])
  const reason = 'Make this bin hollow to add dividers to it.'
  await app.expectToolDimmed('divider', reason)
  // Pointed at, it says so beside itself.
  await app.tool('divider').hover()
  await expect(app.tooltipLines).toHaveText(['Divider', reason])
  await app.selectTool('divider', { force: true })
  await app.expectToolPressed('divider', false)
  await hollow.click()
  await expect(hollow).toBeChecked()
  await app.expectToolDimmed('divider', null)

  // The bin with no dividers, to compare the export with.
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  const emptyPath = join(app.dir, 'empty.stl')
  await app.stubSaveDialog(emptyPath)
  await app.exportAs('STL')
  const empty = volume(await stlTriangles(emptyPath))
  await app.switchTo('layout')

  // ── Two dividers: one wall to wall, one from the back wall to the first ───
  // Each starts and ends over a wall, so each end is held at the inside of the wall.
  await app.selectTool('divider')
  await app.drag(toScreen({ x: bin.x + 0.5, y: middle }), toScreen({ x: bin.x + 83.5, y: middle }))
  await app.expectShapeCount(2)
  expect(await topStep()).toBe('Add Divider 1')
  // Ending on the first divider's line snaps to it.
  await app.selectTool('divider')
  await app.drag(
    toScreen({ x: bin.x + bin.width * 0.3, y: top + 0.5 }),
    toScreen({ x: bin.x + bin.width * 0.3, y: middle })
  )
  await app.expectShapeCount(3)
  expect(await topStep()).toBe('Add Divider 2')

  // ── A typed thickness is one named step ───────────────────────────────────
  await expect(app.sectionTitle('dividerProperties')).toBeVisible()
  const thickness = (): ReturnType<typeof page.getByRole> =>
    properties.getByRole('button', { name: /^Thickness, / })
  await expect(thickness()).toHaveAccessibleName('Thickness, 0.95mm')
  await thickness().click()
  await properties.getByRole('textbox', { name: 'Thickness' }).fill('2')
  await properties.getByRole('textbox', { name: 'Thickness' }).press('Enter')
  await expect(thickness()).toHaveAccessibleName('Thickness, 2.00mm')
  expect(await topStep()).toBe('Resize Divider 2')

  // ── With dividers, the bin can't be made solid, and says why ──────────────
  await binRow.click()
  await expect(hollow).toBeDisabled()
  await expect(hollow).toHaveAccessibleDescription('Remove the bin’s dividers to make it solid.')
  await hollow.focus()
  await page.keyboard.press('Space')
  await expect(hollow).toBeChecked()

  // ── The saved file has both dividers in the bin, at the new version ───────
  saved = await app.save(file)
  expect(saved.schemaVersion).toBe('0.13.0')
  const dividers = saved.layoutSnapshot.shapes.filter((shape) => shape.type === 'divider')
  expect(dividers.map((shape) => shape.metadata?.name)).toEqual(['Divider 1', 'Divider 2'])
  const [across, back] = dividers
  const [savedBin] = saved.layoutSnapshot.groups
  expect(savedBin.metadata?.hollow).toBe(true)
  expect(savedBin.childIds.sort()).toEqual([across.id, back.id].sort())
  for (const shape of dividers) expect(shape.groupId).toBe(bin.id)
  // The bin's walls are 1.45 mm in from its 84 by 42 outline on the canvas: the tolerance and
  // the wall.
  expect(Math.abs(across.length! - 81.1)).toBeLessThan(0.01)
  expect(Math.abs(across.y)).toBeLessThan(0.01)
  expect(across.thickness).toBe(0.95)
  expect(Math.abs(back.length! - 19.55)).toBeLessThan(0.01)
  expect(back.thickness).toBe(2)

  // ── Exported, each is a wall from the floor to the top ────────────────────
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  const stlPath = join(app.dir, 'divided.stl')
  await app.stubSaveDialog(stlPath)
  await app.exportAs('STL')
  const stl = volume(await stlTriangles(stlPath))
  const threeMfPath = join(app.dir, 'divided.3mf')
  await app.stubSaveDialog(threeMfPath)
  await app.exportAs('3MF')
  const threeMf = volume(await threeMfTriangles(threeMfPath))

  // From the 5.95 mm floor to the 21 mm top: the first across the 81.1 mm inside, the
  // second from the back wall to the first divider.
  const wallHeight = 21 - 5.95
  const expected = (81.1 * 0.95 + (19.55 - 0.95 / 2) * 2) * wallHeight
  expect((stl - empty) / expected).toBeGreaterThan(0.95)
  expect((stl - empty) / expected).toBeLessThan(1.05)
  expect(threeMf / stl, '3MF volume').toBeCloseTo(1, 3)

  // ── Back in Design, a divider can still be edited ─────────────────────────
  await app.switchTo('layout')
  await app.row('Divider 1').click()
  await expect(thickness()).toHaveAccessibleName('Thickness, 0.95mm')
  await thickness().click()
  await properties.getByRole('textbox', { name: 'Thickness' }).fill('3')
  await properties.getByRole('textbox', { name: 'Thickness' }).press('Enter')
  await expect(thickness()).toHaveAccessibleName('Thickness, 3.00mm')
  expect(await topStep()).toBe('Resize Divider 1')

  expect(app.errors, 'no renderer errors').toEqual([])
})
