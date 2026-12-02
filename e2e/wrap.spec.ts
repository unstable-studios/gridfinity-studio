import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('loose shapes go in a bin per cluster, as one undo step', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'wrap.gfstudio')
  const menuItem = (name: string | RegExp): ReturnType<typeof page.getByRole> =>
    page.getByRole('menuitem', { name, exact: true })

  // Three shapes on empty canvas: two side by side, and one far to the right.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag({ x: 400, y: 500 }, { x: 430, y: 530 })
  await app.drag({ x: 450, y: 500 }, { x: 480, y: 530 })
  await app.drag({ x: 900, y: 500 }, { x: 930, y: 530 })
  await app.expectShapeCount(3)
  await app.expectBinCount(0)

  // Select them all, then right-click one.
  await app.selectTool('Select')
  await page.mouse.click(700, 300)
  await page.keyboard.press('ControlOrMeta+a')
  await page.mouse.click(415, 515, { button: 'right' })
  await menuItem('Put in 2 bins').click()
  await app.expectBinCount(2)

  const { shapes, groups } = (await app.save(file)).layoutSnapshot
  expect(groups).toHaveLength(2)
  expect(
    shapes.every((shape) => shape.groupId !== null),
    'every shape is in a bin'
  ).toBe(true)
  const [first, second, far] = shapes
  expect(first.groupId, 'the two close shapes share a bin').toBe(second.groupId)
  expect(far.groupId).not.toBe(first.groupId)
  // Each bin is sized to its shapes: the lone 30-pixel square needs one grid unit, or two
  // where it sits across a grid line.
  const farBin = groups.find((group) => group.id === far.groupId)!
  for (const size of [farBin.width, farBin.height]) {
    expect([42, 84]).toContain(size)
  }

  // One step undoes it.
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectBinCount(0)
  await app.expectShapeCount(3)

  // Shapes close together share one bin.
  await page.mouse.click(700, 300)
  await page.mouse.click(415, 515)
  await page.keyboard.down('Shift')
  await page.mouse.click(465, 515)
  await page.keyboard.up('Shift')
  await page.mouse.click(465, 515, { button: 'right' })
  await menuItem('Put in a bin').click()
  await app.expectBinCount(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})
