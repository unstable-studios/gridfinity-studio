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

/** Drag, press the keys before letting go, and move on a little before the release. */
async function dragAndPress(from: Point, to: Point, keys: string): Promise<void> {
  const { mouse, keyboard } = app.page
  await mouse.move(from.x, from.y)
  await mouse.down()
  await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
  await mouse.move(to.x, to.y, { steps: 4 })
  await keyboard.press(keys)
  await mouse.move(to.x + 6, to.y + 6, { steps: 3 })
  await mouse.up()
}

test.describe('a command in the middle of a drag works from where things were', () => {
  type Layout = SavedProject['layoutSnapshot']
  let start: Layout
  let left: Layout['groups'][number]
  let right: Layout['groups'][number]
  /** The middle of the left bin and of the pocket, on the screen. */
  let leftAt: Point
  let pocketAt: Point

  const layout = async (): Promise<Layout> =>
    (await app.save(join(app.dir, 'command-while-dragging.gfstudio'))).layoutSnapshot
  const undo = (): Promise<void> => app.menu('Edit', /^Undo/)
  const selectPocket = async (): Promise<void> => {
    await app.page.mouse.click(pocketAt.x, pocketAt.y)
    await expect(app.page.getByText('Shape properties')).toBeVisible()
  }

  // Two bins of the same name, a square apart, and a pocket between them.
  test.beforeEach(async () => {
    app = await StudioApp.launch()
    const { page } = app
    await page.getByRole('button', { name: 'New project' }).click()
    for (const count of [1, 2]) {
      await page.getByRole('button', { name: '1×1', exact: true }).first().click()
      await app.expectBinCount(count)
    }
    const binName = page.getByRole('textbox', { name: 'Bin name' })
    await binName.fill('Bin 1')
    await binName.press('Enter')
    // A rectangle drawn first, and undone, says where the canvas is.
    const from = { x: 820, y: 180 }
    const to = { x: 880, y: 230 }
    await app.selectTool('Rectangle')
    await app.drag(from, to)
    await app.expectShapeCount(1)
    const drawn = await layout()
    const toScreen = mappingFromDrawnRect(drawn.shapes[0], from, to)
    ;[left, right] = [...drawn.groups].sort((a, b) => a.x - b.x)
    await undo()
    await app.expectShapeCount(0)
    const y = left.y - left.height / 2
    const x = (left.x + right.x + right.width) / 2
    await app.selectTool('Rectangle')
    await app.drag(toScreen({ x: x - 6, y: y - 6 }), toScreen({ x: x + 6, y: y + 6 }))
    await app.expectShapeCount(1)
    start = await layout()
    expect(start.shapes[0].groupId).toBeNull()
    leftAt = toScreen({ x: left.x + left.width / 2, y })
    pocketAt = toScreen({ x, y })
  })

  test('join: the joined bin is on the grid, with the pocket in it', async () => {
    const [pocket] = start.shapes
    await app.page.keyboard.press('ControlOrMeta+a')
    await dragAndPress(leftAt, { x: leftAt.x + 90, y: leftAt.y - 70 }, 'ControlOrMeta+j')
    await app.expectBinCount(1)
    const joined = await layout()
    const [bin] = joined.groups
    expect(bin).toMatchObject({ x: left.x, y: left.y, width: right.x + right.width - left.x })
    expect(joined.shapes[0].groupId).toBe(bin.id)
    expect(bin.x + bin.width / 2 + joined.shapes[0].x).toBeCloseTo(pocket.x, 3)
    expect(bin.y - bin.height / 2 + joined.shapes[0].y).toBeCloseTo(pocket.y, 3)
    await undo()
    expect(await layout()).toEqual(start)
  })

  test('cut: the pocket is pasted where it was, not in the bin it was over', async () => {
    const [{ x, y }] = start.shapes
    await selectPocket()
    await dragAndPress(pocketAt, leftAt, 'ControlOrMeta+x')
    await app.expectShapeCount(0)
    await app.page.keyboard.press('ControlOrMeta+v')
    await app.expectShapeCount(1)
    const pasted = await layout()
    expect(pasted.shapes[0]).toMatchObject({ x, y, groupId: null })
    expect(pasted.groups).toEqual(start.groups)
  })

  test('paste: undoing it leaves the pocket that was dragged where it was', async () => {
    await selectPocket()
    await app.page.keyboard.press('ControlOrMeta+c')
    await dragAndPress(pocketAt, leftAt, 'ControlOrMeta+v')
    await app.expectShapeCount(2)
    await undo()
    await app.expectShapeCount(1)
    expect(await layout()).toEqual(start)
  })

  test('save: nothing is saved half way', async () => {
    await selectPocket()
    await dragAndPress(pocketAt, leftAt, 'ControlOrMeta+s')
    expect(await layout()).toEqual(start)
  })

  test('Esc: a bin whose handle was pulled past its other side is not turned', async () => {
    const perMm = (pocketAt.x - leftAt.x) / (start.shapes[0].x - (left.x + left.width / 2))
    await app.page.mouse.click(leftAt.x, leftAt.y)
    await expect(app.page.getByRole('textbox', { name: 'Bin name' })).toHaveValue('Bin 1')
    // Just outside the edge, where the frame is.
    const handle = { x: leftAt.x + (left.width / 2) * perMm + 2, y: leftAt.y }
    const past = { x: leftAt.x - left.width * 2.2 * perMm, y: leftAt.y }
    await dragAndPress(handle, past, 'Escape')
    expect(await layout()).toEqual(start)
    // Let go there it is resized, and never turned.
    await app.drag(handle, past)
    const [resized] = (await layout()).groups
    expect(resized.width).toBeGreaterThan(left.width)
    expect(resized).toMatchObject({ rotation: 0, height: left.height })
    await undo()
    expect(await layout()).toEqual(start)
  })

  for (const keys of ['Escape', 'ControlOrMeta+c']) {
    test(`${keys}: a pocket dragged with everything selected goes back`, async () => {
      // Into the left bin, which is then selected along with it.
      await app.drag(pocketAt, leftAt)
      const inBin = await layout()
      expect(inBin.shapes[0].groupId).toBe(left.id)
      await app.page.keyboard.press('ControlOrMeta+a')
      await dragAndPress(leftAt, { x: leftAt.x + 90, y: leftAt.y - 70 }, keys)
      expect(await layout()).toEqual(inBin)
      await undo()
      expect(await layout()).toEqual(start)
    })
  }

  test('scrolling a field with a pocket held over it steps from where the pocket was', async () => {
    const { mouse } = app.page
    await selectPocket()
    const field = app.page
      .getByRole('region', { name: 'Properties' })
      .locator('[data-numeric-field]')
    const box = (await field.first().boundingBox())!
    await mouse.move(pocketAt.x, pocketAt.y)
    await mouse.down()
    await mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
    await mouse.wheel(0, -100)
    await mouse.up()
    const [scrolled] = (await layout()).shapes
    const [{ x, y, ...rest }] = start.shapes
    expect(scrolled).toMatchObject(rest)
    expect(Math.abs(scrolled.x - x)).toBeLessThan(3)
    expect(Math.abs(scrolled.y - y)).toBeLessThan(3)
    expect(scrolled).not.toEqual(start.shapes[0])
    await undo()
    expect(await layout()).toEqual(start)
  })

  test('letting go over a menu that is fading out drops the pocket, and runs nothing', async () => {
    const { page } = app
    // It fades for long enough to be there when the pocket is let go of.
    await page.addStyleTag({
      content: '[role="menu"][data-state="closed"] { animation-duration: 5s !important }'
    })
    await page.mouse.click(pocketAt.x + 60, pocketAt.y + 60, { button: 'right' })
    const item = page.getByRole('menuitem', { name: 'Select all', exact: true })
    const box = (await item.boundingBox())!
    await page.keyboard.press('Escape')
    await app.drag(pocketAt, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    await expect(page.locator('[role="menu"][data-state="closed"]')).toHaveCount(1)
    await expect(page.locator('aside button[aria-pressed="true"]')).toHaveCount(0)
    const [dropped] = (await layout()).shapes
    expect(dropped.x).toBeGreaterThan(start.shapes[0].x)
    await undo()
    expect(await layout()).toEqual(start)
  })

  test('a value typed after an arrow key is one step when the canvas is pressed', async () => {
    const { page } = app
    await selectPocket()
    const properties = page.getByRole('region', { name: 'Properties' })
    await properties.getByRole('button', { name: /^Width,/ }).click()
    const field = properties.getByRole('textbox', { name: 'Width', exact: true })
    await field.press('ArrowUp')
    await field.fill('17')
    await page.mouse.click(pocketAt.x + 60, pocketAt.y + 60)
    expect((await layout()).shapes[0].width).toBeCloseTo(17, 3)
    await undo()
    expect(await layout()).toEqual(start)
  })

  test('scrolling a field just before the drag is a step of its own', async () => {
    const { mouse } = app.page
    await selectPocket()
    const field = app.page
      .getByRole('region', { name: 'Properties' })
      .locator('[data-numeric-field]')
    const box = (await field.first().boundingBox())!
    await mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await mouse.wheel(0, -100)
    await mouse.move(pocketAt.x, pocketAt.y)
    await mouse.down()
    await mouse.move(leftAt.x, leftAt.y, { steps: 3 })
    // Longer than a field waits for the wheel to go still.
    await app.page.waitForTimeout(700)
    await mouse.up()
    await undo()
    const scrolled = (await layout()).shapes[0]
    expect(scrolled.groupId).toBeNull()
    expect(Math.abs(scrolled.x - start.shapes[0].x)).toBeLessThan(3)
    expect(Math.abs(scrolled.y - start.shapes[0].y)).toBeLessThan(3)
    expect(scrolled).not.toEqual(start.shapes[0])
    await undo()
    expect(await layout()).toEqual(start)
  })
})
