import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('a pocket on Auto stops above a screw hole, and what that changes is said', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const properties = page.getByRole('region', { name: 'Properties' })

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
  const file = join(app.dir, 'holes.gfstudio')
  const { layoutSnapshot } = await app.save(file)
  const toPage = mappingFromDrawnRect(layoutSnapshot.shapes[0], from, to)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)

  // Over the holes 8 mm from the bin's middle each way. A new bin is 3 units, 21 mm, high.
  const [bin] = layoutSnapshot.groups
  const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
  const middle = toPage(center)
  await app.selectTool('Rectangle')
  await app.drag(
    toPage({ x: center.x - 14, y: center.y - 12 }),
    toPage({ x: center.x + 14, y: center.y + 12 })
  )
  await app.expectShapeCount(1)
  expect((await app.save(file)).layoutSnapshot.shapes[0].groupId, 'in the bin').toBe(bin.id)

  const hover = async (): Promise<void> => {
    await page.mouse.move(middle.x + 4, middle.y + 4)
    await page.mouse.move(middle.x, middle.y)
  }
  await hover()
  await expect(page.getByText('Depth: Auto (15.1 mm)')).toBeVisible()

  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  await page.getByRole('switch', { name: 'Screw holes' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await hover()
  await expect(page.getByText('Depth: Auto (14 mm)')).toBeVisible()

  // Without Auto it keeps that depth, and can be set deeper.
  await page.mouse.click(middle.x, middle.y)
  await properties.getByRole('switch', { name: 'Auto' }).click()
  await properties.getByRole('button', { name: 'Depth, 14.0mm' }).click()
  const depth = properties.getByRole('textbox', { name: 'Depth', exact: true })
  await depth.fill('15.1')
  await depth.press('Enter')
  await expect(properties.getByText('Opens into a hole under it. Max depth 14.0 mm.')).toBeVisible()

  // Preferences says what a lower unit height does to it: the bin is then 15 mm high.
  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  const unitHeight = page.getByRole('spinbutton', { name: 'Unit height', exact: true })
  await unitHeight.fill('5')
  await expect(unitHeight).toHaveAccessibleDescription(
    /Bin 1: .+ cuts through the bottom\. Max depth 8\.0 mm\.$/
  )
  await unitHeight.fill('7')
  await expect(unitHeight).toHaveAccessibleDescription(
    /Bin 1: .+ opens into a hole under it\. Max depth 14\.0 mm\.$/
  )
  // It says so about the holes too, which are what is under the pocket.
  await expect(page.getByRole('switch', { name: 'Screw holes' })).toHaveAccessibleDescription(
    /opens into a hole under it\. Max depth 14\.0 mm\.$/
  )
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/opens into a hole under it\. Max depth 14\.0 mm\.$/)).toBeVisible({
    timeout: 30_000
  })

  // In a bin 1 unit high there is no room above the holes: the pocket's properties say so.
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await page.mouse.click(middle.x, middle.y)
  await properties.getByRole('switch', { name: 'Auto' }).click()
  const setHeight = async (units: string): Promise<void> => {
    await page.getByRole('button', { name: /^Bin 1/ }).click()
    await properties.getByRole('button', { name: /^Height, \d+u$/ }).click()
    const height = properties.getByRole('textbox', { name: 'Height', exact: true })
    await height.fill(units)
    await height.press('Enter')
  }
  await setHeight('1')
  await page.mouse.click(middle.x, middle.y)
  const noRoom = 'Goes only 0.1 mm deep over a hole. Make the bin taller.'
  await expect(properties.getByText(noRoom)).toBeVisible()
  await setHeight('3')

  // A pocket between the holes, inside the first, goes deeper than it. Preview says so.
  await app.selectTool('Rectangle')
  await app.drag(
    toPage({ x: center.x - 4, y: center.y - 4 }),
    toPage({ x: center.x + 4, y: center.y + 4 })
  )
  await app.expectShapeCount(2)
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  const uneven = 'Bin 1: Some pockets are shallower than others, to clear the holes under them.'
  await expect(page.getByText(uneven)).toBeVisible({ timeout: 30_000 })
  expect(app.errors).toEqual([])
})

test('a split that takes a pocket off Auto says so, and undo puts it back', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const properties = page.getByRole('region', { name: 'Properties' })
  const file = join(app.dir, 'split.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await page.keyboard.press('Escape')
  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  await page.getByRole('switch', { name: 'Screw holes' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const from = { x: 820, y: 180 }
  const to = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const { layoutSnapshot } = await app.save(file)
  const toPage = mappingFromDrawnRect(layoutSnapshot.shapes[0], from, to)
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)

  // Across the middle, where the cut goes, and over the holes on its right only.
  const [bin] = layoutSnapshot.groups
  const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
  await app.selectTool('Rectangle')
  await app.drag(
    toPage({ x: center.x - 4, y: center.y - 12 }),
    toPage({ x: center.x + 14, y: center.y + 12 })
  )
  await app.expectShapeCount(1)
  const depths = async (): Promise<unknown[]> =>
    (await app.save(file)).layoutSnapshot.shapes.map((shape) => shape.metadata?.pocket?.depth)
  expect(await depths()).toEqual([undefined])

  const split = async (): Promise<void> => {
    await page.getByRole('button', { name: /^Bin 1/ }).click()
    await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
    await page.getByRole('button', { name: 'Split into 2 pieces', exact: true }).click()
    await app.expectBinCount(2)
  }
  await split()
  const toast = page.locator('[data-sonner-toast]')
  await expect(toast.getByText(/^.+ is no longer on Auto depth$/)).toBeVisible()
  await expect(toast.getByText(/no longer follow the bin’s height/)).toBeVisible()
  expect(await depths()).toEqual([14, 14])

  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(1)
  expect(await depths()).toEqual([undefined])

  // Set back as the notice says.
  await split()
  const parts = page.locator('aside').getByRole('button', { name: /^Rectangle \d/ })
  await expect(parts).toHaveCount(2)
  await parts.first().click()
  await parts.last().click({ modifiers: ['Shift'] })
  await properties.getByRole('switch', { name: 'Auto' }).click()
  expect(await depths()).toEqual([undefined, undefined])
  expect(app.errors).toEqual([])
})
