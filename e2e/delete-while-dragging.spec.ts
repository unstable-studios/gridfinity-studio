import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point, SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('deleting, cutting or undoing in the middle of a drag leaves nothing behind', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'delete-while-dragging.gfstudio')
  const history = page.getByRole('region', { name: 'History' }).locator('ol button')
  const steps = async (): Promise<number> => {
    await page.getByRole('button', { name: 'History', exact: true }).click()
    const count = await history.count()
    await page.getByRole('button', { name: 'History', exact: true }).click()
    return count
  }
  const layout = async (): Promise<SavedProject['layoutSnapshot']> =>
    (await app.save(file)).layoutSnapshot
  /** Drag, press the keys before letting go, and move on a little before the release. */
  const dragAndPress = async (from: Point, to: Point, keys: string): Promise<void> => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
    await page.mouse.move(to.x, to.y, { steps: 4 })
    await page.keyboard.press(keys)
    await page.mouse.move(to.x + 6, to.y + 6, { steps: 3 })
    await page.mouse.up()
  }

  // A bin, and a pocket beside it.
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  const from = { x: 820, y: 180 }
  const to = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const pocketAt = { x: 850, y: 205 }
  const selectPocket = async (): Promise<void> => {
    await page.mouse.click(pocketAt.x, pocketAt.y)
    await expect(page.getByText('Shape properties')).toBeVisible()
  }
  const start = await layout()
  const [bin] = start.groups
  const inBin = mappingFromDrawnRect(
    start.shapes[0],
    from,
    to
  )({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })
  const stepsAtStart = await steps()

  // ── Delete, and one undo puts the pocket back where it was ─────────────────
  await selectPocket()
  await dragAndPress(pocketAt, inBin, 'Delete')
  await app.expectShapeCount(0)
  expect(await layout()).toEqual({ ...start, shapes: [] })
  expect(await steps()).toBe(stepsAtStart + 1)
  await app.menu('Edit', /^Undo/)
  expect(await layout()).toEqual(start)

  // ── Undo: the pocket drawn last goes, and the one dragged stays where it was ─
  await app.selectTool('Rectangle')
  await app.drag({ x: 820, y: 280 }, { x: 880, y: 330 })
  await app.expectShapeCount(2)
  await selectPocket()
  await dragAndPress(pocketAt, inBin, 'ControlOrMeta+z')
  await app.expectShapeCount(1)
  expect(await layout()).toEqual(start)

  // ── Cut, and the bin has no pockets that keep it from being made hollow ────
  await selectPocket()
  await dragAndPress(pocketAt, inBin, 'ControlOrMeta+x')
  await app.expectShapeCount(0)
  expect(await layout()).toEqual({ ...start, shapes: [] })
  await page.mouse.click(inBin.x, inBin.y)
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await expect(page.getByRole('switch', { name: 'Hollow' })).toBeChecked()
})
