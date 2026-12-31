import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { SavedGroup } from './app'
import type { CommandId, MenuId } from '../src/shared/names'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** Whether two bins overlap by more than touching. Stored y is the bottom edge. */
const overlap = (a: SavedGroup, b: SavedGroup): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y - a.height < b.y && b.y - b.height < a.y

test('loose shapes go in a bin per cluster, as one undo step', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'wrap.gfstudio')
  const menuItem = (id: CommandId | MenuId): ReturnType<typeof page.getByRole> =>
    app.menuItem(id, { exact: true })

  // Three shapes on empty canvas: two side by side, and one far to the right.
  await page.getByRole('button', { name: 'New project' }).click()
  // The tool goes back to Select after each shape.
  for (const left of [400, 450, 900]) {
    await app.selectTool('rectangle')
    await app.drag({ x: left, y: 500 }, { x: left + 30, y: 530 })
  }
  await app.expectShapeCount(3)
  await app.expectBinCount(0)
  // Where world positions are on screen, from the first square while it is loose.
  const toScreen = mappingFromDrawnRect(
    (await app.save(file)).layoutSnapshot.shapes[0],
    { x: 400, y: 500 },
    { x: 430, y: 530 }
  )

  // Select them all, then right-click one.
  await page.mouse.click(700, 300)
  await page.keyboard.press('ControlOrMeta+a')
  await page.mouse.click(415, 515, { button: 'right' })
  await app.menuItemNamed('Put in 2 bins', { exact: true }).click()
  await app.expectBinCount(2)

  const { shapes, groups } = (await app.save(file)).layoutSnapshot
  expect(groups).toHaveLength(2)
  expect(overlap(groups[0], groups[1])).toBe(false)
  expect(
    shapes.every((shape) => shape.groupId !== null),
    'every shape is in a bin'
  ).toBe(true)
  const [first, second, far] = shapes
  expect(first.groupId, 'the two close shapes share a bin').toBe(second.groupId)
  expect(far.groupId).not.toBe(first.groupId)
  // Each bin is sized to its shapes: the lone square, about 20 mm, needs one grid unit, or
  // two where it sits across a grid line.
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
  await menuItem('putInBin').click()
  await app.expectBinCount(1)

  // A shape just outside that bin: its own bin would land on it, so it moves with the shape.
  const [bin] = (await app.save(file)).layoutSnapshot.groups
  const edge = toScreen({ x: bin.x + bin.width, y: bin.y - bin.height / 2 })
  await app.selectTool('rectangle')
  await app.drag({ x: edge.x + 3, y: edge.y - 10 }, { x: edge.x + 23, y: edge.y + 10 })
  await app.expectShapeCount(4)
  // Its row in the sidebar: loose shapes are listed there.
  const row = app.row('Rectangle 4')
  await row.click()
  await row.click({ button: 'right' })
  await menuItem('putInBin').click()
  await app.expectBinCount(2)
  await expect(page.getByText('A shape moved to make room for its bin')).toBeVisible()

  const moved = (await app.save(file)).layoutSnapshot
  const newBin = moved.groups.find((group) => group.id !== bin.id)!
  expect(overlap(newBin, bin), 'the new bin is off the other').toBe(false)
  const fourth = (layout: typeof moved): (typeof moved.shapes)[number] =>
    layout.shapes.find((shape) => shape.metadata?.name === 'Rectangle 4')!
  expect(fourth(moved).groupId, 'the shape went with its bin').toBe(newBin.id)

  await page.keyboard.press('ControlOrMeta+z')
  await app.expectBinCount(1)
  const undone = (await app.save(file)).layoutSnapshot
  expect(fourth(undone).groupId, 'loose again').toBeNull()

  expect(app.errors, 'no renderer errors').toEqual([])
})
