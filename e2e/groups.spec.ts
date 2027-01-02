import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, escapeRegExp, mappingFromDrawnRect, readWhenComplete } from './app'
import type { Point, SavedProject, SavedShape, WorldToScreen } from './app'

type Layout = Omit<SavedProject['layoutSnapshot'], 'shapes'> & {
  shapes: Array<SavedShape & { itemGroupId?: string }>
  itemGroups: Array<{ id: string; name?: string; kind: string }>
}

let app: StudioApp
let toScreen: WorldToScreen
let file: string

test.afterEach(async () => {
  await app.close()
})

const layout = async (): Promise<Layout> => (await app.save(file)).layoutSnapshot as Layout

/** Where each shape is on the canvas, by its name. */
const places = (saved: Layout): Record<string, Point> =>
  Object.fromEntries(
    saved.shapes.map(({ metadata, x, y, groupId }) => {
      const bin = saved.groups.find(({ id }) => id === groupId)
      const from = bin ? { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 } : { x: 0, y: 0 }
      const name = (metadata as { name: string }).name
      return [name, { x: Math.round(from.x + x), y: Math.round(from.y + y) }]
    })
  )

const at = async (name: string): Promise<Point> => toScreen(places(await layout())[name])

/** Drag what is at one place on the canvas by this much, in mm. */
const dragBy = async (from: Point, dx: number, dy: number): Promise<void> => {
  const zero = toScreen({ x: 0, y: 0 })
  const by = toScreen({ x: dx, y: dy })
  await app.drag(from, { x: from.x + by.x - zero.x, y: from.y + by.y - zero.y })
}

const click = async ({ x, y }: Point): Promise<void> => {
  // Far enough apart in time from the last click not to be a double-click.
  await app.page.waitForTimeout(500)
  await app.page.mouse.click(x, y)
}

/** A 3 by 3 bin with two 12 mm pockets in it. */
async function startWithPockets(): Promise<void> {
  app = await StudioApp.launch()
  file = join(app.dir, 'groups.gfstudio')
  await app.startProject()
  await app.addBin(3, 3)
  await app.expectBinCount(1)
  // A rectangle drawn first, and undone, says where the canvas is.
  const [from, to] = [
    { x: 820, y: 180 },
    { x: 880, y: 230 }
  ]
  await app.selectTool('rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const drawn = await layout()
  const [shape] = drawn.shapes
  const [bin] = drawn.groups
  expect(shape.groupId, 'drawn outside the bin').toBeNull()
  toScreen = mappingFromDrawnRect(shape, from, to)
  await app.menu('undo')
  await app.expectShapeCount(0)
  const top = bin.y - bin.height
  const centers = [
    { x: bin.x + 25, y: top + 40 },
    { x: bin.x + 60, y: top + 60 }
  ]
  for (const [i, { x, y }] of centers.entries()) {
    await app.selectTool('rectangle')
    await app.drag(toScreen({ x: x - 6, y: y - 6 }), toScreen({ x: x + 6, y: y + 6 }))
    await app.expectShapeCount(i + 1)
  }
}

/** Export the STL of the design as it is, and return its bytes. */
async function stl(name: string): Promise<Buffer> {
  const { page } = app
  const path = join(app.dir, name)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await app.stubSaveDialog(path)
  await app.exportAs('STL')
  await readWhenComplete(path, async (bytes) => {
    if (bytes.length < 84 || bytes.length !== 84 + bytes.readUInt32LE(80) * 50) {
      throw new Error(`STL is ${bytes.length} bytes`)
    }
    return bytes
  })
  await app.switchTo('layout')
  return readFile(path)
}

test('group pockets, move and enter the group, open it again and ungroup it', async () => {
  await startWithPockets()
  const { page } = app
  const { keyboard, mouse } = page
  const rows = app.selectedRows
  const before = places(await layout())
  const [one, two] = Object.keys(before)
  const ungrouped = await stl('ungrouped.stl')

  await click(toScreen(before[one]))
  await keyboard.down('Shift')
  await click(toScreen(before[two]))
  await keyboard.up('Shift')
  await keyboard.press('ControlOrMeta+g')
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  let saved = await layout()
  expect(saved.itemGroups).toMatchObject([{ name: 'Group 1', kind: 'pockets' }])
  const [{ id }] = saved.itemGroups
  expect(saved.shapes.map((shape) => shape.itemGroupId)).toEqual([id, id])
  expect(await stl('grouped.stl'), 'the group changes nothing in the file').toEqual(ungrouped)

  // One click takes both, and a drag of one moves both.
  await click({ x: 900, y: 700 })
  await expect(rows).toHaveCount(0)
  await click(toScreen(before[one]))
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  await dragBy(toScreen(before[one]), 20, 20)
  const moved = places(await layout())
  const step = { x: moved[one].x - before[one].x, y: moved[one].y - before[one].y }
  expect(step.x).toBeGreaterThan(15)
  expect({ x: moved[two].x - before[two].x, y: moved[two].y - before[two].y }).toEqual(step)
  await app.menu('undo')
  expect(places(await layout()), 'one step to undo').toEqual(before)

  // A member selected in the sidebar isn't pulled out of the group by a drag.
  await app.row(one).click()
  await dragBy(await at(one), 20, 20)
  expect(places(await layout())).toEqual(moved)

  // After a double-click it moves alone. Esc goes back to the whole group.
  const inside = await at(one)
  await page.waitForTimeout(500)
  await mouse.dblclick(inside.x, inside.y)
  await dragBy(inside, 0, 20)
  const apart = places(await layout())
  expect(apart[two]).toEqual(moved[two])
  expect(apart[one].y).toBeGreaterThan(moved[one].y + 15)
  await keyboard.press('Escape')
  await expect(app.sectionTitle('groupProperties')).toBeVisible()

  // Saved and opened again, it is still a group.
  await layout()
  const kept = test.info().outputPath('kept.gfstudio')
  await copyFile(file, kept)
  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(kept)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectShapeCount(2)
  file = kept
  saved = await layout()
  expect(saved.itemGroups).toMatchObject([{ id, name: 'Group 1' }])
  expect(places(saved)).toEqual(apart)

  await app.row('Group 1').click()
  await app.page.keyboard.press('ControlOrMeta+Shift+g')
  saved = await layout()
  expect(saved.itemGroups).toEqual([])
  expect(saved.shapes.some((shape) => shape.itemGroupId)).toBe(false)
  expect(places(saved)).toEqual(apart)
})

test('Y of a group goes back to a value it just had, with its middle outside the bin', async () => {
  await startWithPockets()
  const y = app.propertyField('Y')
  const type = async (value: string): Promise<void> => {
    await y.getByRole('button').click()
    await y.locator('input').fill(value)
    await y.locator('input').press('Enter')
  }
  const drawn = await layout()
  const [one, two] = Object.keys(places(drawn))
  await app.row(one).click()
  await app.row(two).click({ modifiers: ['Shift'] })
  await app.menu('group')
  await expect(app.sectionTitle('groupProperties')).toBeVisible()

  // One pocket goes so far below the bin that the middle of the two is below it as well. The file
  // has Y down, and the field up.
  await app.row(two).click()
  await type(String(-(drawn.groups[0].y + 110)))
  await app.row('Group 1').click()
  await app.properties.getByRole('radio', { name: 'Bin', exact: true }).click()
  const before = await layout()
  expect(before.shapes.map(({ groupId }) => groupId)).toEqual([drawn.groups[0].id, null])
  const start = (await y.getByRole('button').textContent())!
  expect(Number(start), 'below the bin').toBeLessThan(0)

  await type('10')
  await expect(y.getByRole('button')).toHaveText('10.0')
  await type(start)
  await expect(y.getByRole('button')).toHaveText(start)
  const after = await layout()
  expect(places(after)).toEqual(places(before))
  expect(after.shapes.map(({ groupId }) => groupId)).toEqual([drawn.groups[0].id, null])
  expect(app.errors).toEqual([])
})

test('Group, Pattern and Unlock pattern say why they can’t be used', async () => {
  await startWithPockets()
  const { page } = app
  const before = await layout()
  // Selects the bin.
  await app.menu('selectAll')
  await app.openMenu('edit')
  // Each can be reached with the arrow keys, is read with its reason, and does nothing when chosen.
  for (const [id, reason] of [
    ['pattern', 'Select a pocket. Bins can’t be patterned yet.'],
    ['unlockPattern', 'Select one pattern.'],
    ['group', 'Select two or more pockets, or two or more bins.']
  ] as const) {
    const item = app.menuItem(id)
    const name = app.commandName(id)
    await expect(item).toBeDisabled()
    // Its name alone, without the reason. Group has its shortcut after it.
    await expect(item).toHaveAccessibleName(
      id === 'group' ? new RegExp(`^${escapeRegExp(name)}\\s*\\S+G$`) : name
    )
    await expect(item).toHaveAccessibleDescription(reason)
    // The menu moves the focus a moment after each key.
    const focused = (): Promise<string | null | undefined> =>
      page.evaluate(() => document.activeElement?.textContent)
    const label = await item.textContent()
    for (let now = await focused(); now !== label; now = await focused()) {
      await page.keyboard.press('ArrowDown')
      await expect.poll(focused, 'there is an item further down').not.toBe(now)
    }
    await page.keyboard.press('Enter')
    await page.keyboard.press('Space')
    await item.click({ force: true })
    await expect(item).toBeFocused()
  }
  await page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)
  expect((await layout()).shapes).toEqual(before.shapes)
  await click(toScreen(Object.values(places(before))[0]))
  await page.keyboard.press('ControlOrMeta+g')
  // The notice, and not the same words on the rail's dimmed Group, which are there before the key.
  await expect(
    page
      .locator('[data-sonner-toast]')
      .getByText('Select two or more pockets, or two or more bins.')
  ).toBeVisible()
  expect((await layout()).itemGroups).toEqual([])
})
