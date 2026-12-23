import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect, readWhenComplete } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** The X of every corner in a binary STL at one height. */
async function cornersAt(path: string, height: number): Promise<number[]> {
  return readWhenComplete(path, async (bytes) => {
    const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1
    if (bytes.length !== 84 + count * 50) throw new Error(`STL is ${bytes.length} bytes`)
    const found: number[] = []
    for (let triangle = 84; triangle < bytes.length; triangle += 50) {
      for (let at = triangle + 12; at < triangle + 48; at += 12) {
        if (Math.abs(bytes.readFloatLE(at + 8) - height) < 1e-3) found.push(bytes.readFloatLE(at))
      }
    }
    return found
  })
}

test('a pocket gets a chamfer or fillet around its top, down to the exported file', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'edge.gfstudio')
  const properties = page.getByRole('region', { name: 'Properties' })
  const style = (name: string): ReturnType<typeof page.getByRole> =>
    properties.getByRole('radiogroup', { name: 'Top edge' }).getByRole('radio', { name })
  const setNumber = async (label: string, value: string): Promise<void> => {
    await properties.getByRole('button', { name: new RegExp(`^${label}, [\\d.]+mm$`) }).click()
    const input = properties.getByRole('textbox', { name: label, exact: true })
    await input.fill(value)
    await input.press('Enter')
  }
  const lastStep = async (): Promise<string | null> => {
    await page.getByRole('button', { name: 'History', exact: true }).click()
    const steps = page.getByRole('region', { name: 'History' }).locator('ol button')
    const text = await steps.first().textContent()
    await page.getByRole('button', { name: 'History', exact: true }).click()
    return text
  }

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await page.keyboard.press('Escape')

  // Draw a rectangle outside the bin first, to find where the bin is on the page.
  const from = { x: 820, y: 180 }
  const to = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const toPage = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  const [bin] = saved.layoutSnapshot.groups
  const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
  await app.selectTool('Rectangle')
  await app.drag(
    toPage({ x: center.x - 12, y: center.y - 9 }),
    toPage({ x: center.x + 12, y: center.y + 9 })
  )
  const pocket = async (): Promise<(typeof saved)['layoutSnapshot']['shapes'][0]> => {
    saved = await app.save(file)
    return saved.layoutSnapshot.shapes[0]
  }
  const drawn = await pocket()
  expect(drawn.groupId, 'drawn in the bin').toBe(bin.id)
  expect(drawn.metadata?.pocket, 'starts sharp').not.toHaveProperty('edge')
  await page.mouse.click(toPage(center).x, toPage(center).y)

  // A chamfer starts at 1 mm. Style and size are a step each, and a new depth keeps both.
  await expect(style('Sharp')).toBeChecked()
  await style('Chamfer').click()
  await expect(style('Chamfer')).toBeChecked()
  expect((await pocket()).metadata?.pocket?.edge).toEqual({ style: 'chamfer', size: 1 })
  expect(await lastStep()).toMatch(/^Change top edge of /)
  await setNumber('Edge size', '2')
  expect((await pocket()).metadata?.pocket?.edge).toEqual({ style: 'chamfer', size: 2 })
  await properties.getByRole('switch', { name: 'Auto' }).click()
  await setNumber('Depth', '6')
  expect((await pocket()).metadata?.pocket).toMatchObject({
    depth: 6,
    edge: { style: 'chamfer', size: 2 }
  })

  // The exported pocket is its own size 2 mm down, and 2 mm larger all around at the top.
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  const stl = join(app.dir, 'edge.stl')
  await app.stubSaveDialog(stl)
  await app.exportAs('STL')
  const top = bin.metadata!.heightUnits! * 7
  const walls = await cornersAt(stl, top - 2)
  const [left, right] = [Math.min(...walls), Math.max(...walls)]
  expect(right - left, 'the pocket and its clearance').toBeCloseTo(drawn.width! + 0.5, 1)
  const rim = await cornersAt(stl, top)
  for (const x of [left - 2, right + 2]) {
    expect(Math.min(...rim.map((each) => Math.abs(each - x)))).toBeLessThan(0.01)
  }

  // More than fits is cut smaller, and Preview says so.
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await page.mouse.click(toPage(center).x, toPage(center).y)
  await style('Fillet').click()
  await setNumber('Edge size', '8')
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(
    page.getByText(/is too shallow for its 8 mm fillet\. The top edge is cut at 5\.9 mm\.$/)
  ).toBeVisible({ timeout: 30_000 })

  // One undo takes back the size, another the style.
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await app.menu('Edit', /^Undo/)
  expect((await pocket()).metadata?.pocket?.edge).toEqual({ style: 'fillet', size: 2 })
  await app.menu('Edit', /^Undo/)
  expect((await pocket()).metadata?.pocket?.edge).toEqual({ style: 'chamfer', size: 2 })

  // The 6 mm deep pocket has no room in a bin 1 unit high: said at the height and in Preview.
  await page.getByRole('button', { name: /^Bin 1/ }).click()
  await properties.getByRole('button', { name: /^Height, \d+u$/ }).click()
  const height = properties.getByRole('textbox', { name: 'Height', exact: true })
  await height.fill('1')
  await height.press('Enter')
  const tooDeep = /cuts into the base\. Max depth 1\.0 mm\.$/
  await expect(properties.getByText(tooDeep)).toBeVisible()
  await expect(properties.getByRole('button', { name: 'Height, 1u' })).toHaveAccessibleDescription(
    tooDeep
  )
  expect((await pocket()).metadata?.pocket?.depth, 'the depth is kept').toBe(6)
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(tooDeep)).toBeVisible({ timeout: 30_000 })
})
