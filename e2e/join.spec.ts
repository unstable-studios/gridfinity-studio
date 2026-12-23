import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point, SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

interface SavedBin {
  id: string
  x: number
  y: number
  width: number
  height: number
  metadata: {
    name?: string
    hasLip: boolean
    hollow?: boolean
    widthUnits: number
    depthUnits: number
    heightUnits: number
  }
}

test('join bins that differ, choosing what to keep', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'join.gfstudio')
  // A bin's row is its name, then its size.
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.locator('aside').getByRole('button', { name: new RegExp(`^${name} \\d+×\\d+`) })
  let project: SavedProject
  const bins = async (): Promise<SavedBin[]> => {
    project = await app.save(file)
    return project.layoutSnapshot.groups as unknown as SavedBin[]
  }
  const center = (bin: SavedBin): Point => ({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })
  /** Where the only pocket is on the canvas, and its bin. A pocket is saved from its bin's center. */
  const pocket = (saved: SavedBin[]): Point & { groupId: string | null } => {
    const shape = project.layoutSnapshot.shapes[0]
    const bin = saved.find((b) => b.id === shape.groupId)!
    return { x: center(bin).x + shape.x, y: center(bin).y + shape.y, groupId: shape.groupId }
  }
  const dialog = page.getByRole('dialog', { name: 'Join 2 bins' })

  // Three 1×1 bins in a row, a square apart.
  await page.getByRole('button', { name: 'New project' }).click()
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  }
  await app.expectBinCount(3)
  const [first, second, third] = [...(await bins())].sort((a, b) => a.x - b.x)
  expect(second.x - first.x, 'a square between the first two').toBeCloseTo(2 * first.width, 3)

  // The middle one gets a name, no stacking lip, and a unit more height.
  await row('Bin 2').click()
  const binName = page.getByRole('textbox', { name: 'Bin name' })
  await binName.fill('Screws')
  await binName.press('Enter')
  await page
    .getByRole('region', { name: 'Properties' })
    .getByRole('switch', { name: 'Stacking lip' })
    .click()
  await row('Screws').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Size' }).hover()
  await page.getByRole('menuitem', { name: 'Taller' }).click()

  // A pocket in Screws. A rectangle drawn first, and deleted, says where the canvas is.
  const from = { x: 820, y: 180 }
  const to = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  let saved = await bins()
  const drawn = project!.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(
    drawn.groupId ? { ...drawn, ...pocket(saved), groupId: null } : drawn,
    from,
    to
  )
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  const middle = center(second)
  await app.selectTool('Rectangle')
  await app.drag(
    toScreen({ x: middle.x - 8, y: middle.y - 6 }),
    toScreen({ x: middle.x + 8, y: middle.y + 6 })
  )
  await app.expectShapeCount(1)
  saved = await bins()
  const before = pocket(saved)
  expect(before.groupId, 'the pocket is in Screws').toBe(second.id)

  // The outer two have Screws between them: it is in the way, and nothing changes.
  await row('Bin 1').click()
  await row('Bin 3').click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('ControlOrMeta+J')
  await expect(page.getByText('Screws is in the way', { exact: false })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await app.expectBinCount(3)

  // Bin 1 and Screws differ in name and lip: the prompt asks which to keep, the first
  // selected bin's to start with.
  await row('Bin 1').click()
  await row('Screws').click({ modifiers: ['ControlOrMeta'] })
  await app.menu('Arrange', /^Join bins/)
  await expect(dialog).toBeVisible()
  const lip = dialog.getByRole('group', { name: 'Stacking lip' })
  const name = dialog.getByRole('group', { name: 'Name' })
  await expect(lip.getByRole('radio', { name: /^On/ })).toBeChecked()
  await expect(name.getByRole('radio', { name: 'Bin 1', exact: true })).toBeChecked()
  // Height is not asked: the joined bin is as tall as the tallest.
  await expect(dialog.getByRole('group')).toHaveCount(2)

  // Cancel changes nothing.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await app.expectBinCount(3)

  // From the right-click menu this time: keep Screws's name and Bin 1's lip.
  await row('Screws').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Join bins' }).click()
  await expect(dialog).toBeVisible()
  await name.getByRole('radio', { name: 'Screws', exact: true }).check()
  await lip.getByRole('radio', { name: /^Off/ }).check()
  await dialog.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await app.expectBinCount(2)

  // The saved file has one bin over both and the gap between them, as tall as Screws was.
  saved = await bins()
  const joined = saved.find((bin) => bin.metadata.name === 'Screws')!
  expect(joined.x).toBeCloseTo(first.x, 3)
  expect(joined.y).toBeCloseTo(first.y, 3)
  expect(joined.width).toBeCloseTo(second.x + second.width - first.x, 3)
  expect(joined.metadata).toMatchObject({
    name: 'Screws',
    hasLip: false,
    widthUnits: 3,
    depthUnits: 1,
    heightUnits: first.metadata.heightUnits + 1
  })
  // The pocket is in the joined bin, where it was on the canvas.
  const after = pocket(saved)
  expect(after.groupId).toBe(joined.id)
  expect(after.x).toBeCloseTo(before.x, 3)
  expect(after.y).toBeCloseTo(before.y, 3)
  expect(saved.find((bin) => bin.id !== joined.id)!.x).toBeCloseTo(third.x, 3)

  // One step, named for the bins, and Undo puts both back as they were.
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'History' }).locator('ol button').first()
  ).toHaveText('Join Bin 1 and Screws')
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(3)
  saved = await bins()
  expect(saved.map((bin) => bin.id).sort()).toEqual([first.id, second.id, third.id].sort())
  expect(saved.find((bin) => bin.metadata.name === 'Screws')!.metadata).toMatchObject({
    hasLip: false,
    widthUnits: 1
  })
  const restored = pocket(saved)
  expect(restored.groupId, 'the pocket is back in Screws').toBe(second.id)
  expect(restored.x).toBeCloseTo(before.x, 3)
  expect(restored.y).toBeCloseTo(before.y, 3)

  // Bin 3 is made hollow. Screws has a pocket, so a bin joined from the two can't be hollow,
  // and the prompt doesn't ask.
  await row('Bin 3').click()
  const hollow = page
    .getByRole('region', { name: 'Properties' })
    .getByRole('switch', { name: 'Hollow' })
  await hollow.click()
  await expect(hollow).toBeChecked()

  // From the properties: the last two, keeping what Screws has.
  await row('Screws').click()
  await row('Bin 3').click({ modifiers: ['ControlOrMeta'] })
  await page
    .getByRole('region', { name: 'Properties' })
    .getByRole('button', { name: 'Join bins' })
    .click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'Hollow' })).toHaveCount(0)
  await expect(dialog.getByRole('group')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Join', exact: true }).click()
  await app.expectBinCount(2)
  // The button went with the selection: the joined bin's row has the keyboard.
  await expect(row('Screws')).toBeFocused()
  saved = await bins()
  const right = saved.find((bin) => bin.metadata.name === 'Screws')!
  expect(right.x).toBeCloseTo(second.x, 3)
  expect(right.metadata).toMatchObject({ hasLip: false, widthUnits: 3 })
  expect(right.metadata.hollow ?? false, 'solid, with its pocket').toBe(false)
  expect(pocket(saved)).toMatchObject({ groupId: right.id })
  expect(pocket(saved).x).toBeCloseTo(before.x, 3)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('hollow bins join into a hollow bin, and a loose shape between them stays loose', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'join-hollow.gfstudio')
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.locator('aside').getByRole('button', { name: new RegExp(`^${name} \\d+×\\d+`) })
  let project: SavedProject
  const bins = async (): Promise<SavedBin[]> => {
    project = await app.save(file)
    return project.layoutSnapshot.groups as unknown as SavedBin[]
  }
  const center = (bin: SavedBin): Point => ({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })

  // Two 1×1 bins, a square apart.
  await page.getByRole('button', { name: 'New project' }).click()
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  }
  await app.expectBinCount(2)
  const [first, second] = [...(await bins())].sort((a, b) => a.x - b.x)
  expect(second.x - first.x, 'a square between them').toBeCloseTo(2 * first.width, 3)

  // A loose shape in the gap. A rectangle drawn first, and deleted, says where the canvas is.
  const from = { x: 820, y: 180 }
  const to = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  let saved = await bins()
  const drawn = project!.layoutSnapshot.shapes[0]
  const owner = saved.find((bin) => bin.id === drawn.groupId)
  const toScreen = mappingFromDrawnRect(
    owner
      ? { ...drawn, x: center(owner).x + drawn.x, y: center(owner).y + drawn.y, groupId: null }
      : drawn,
    from,
    to
  )
  await page.keyboard.press('Delete')
  await app.expectShapeCount(0)
  const gap = { x: (first.x + first.width + second.x) / 2, y: center(first).y }
  await app.selectTool('Rectangle')
  await app.drag(toScreen({ x: gap.x - 8, y: gap.y - 6 }), toScreen({ x: gap.x + 8, y: gap.y + 6 }))
  await app.expectShapeCount(1)
  await bins()
  expect(project!.layoutSnapshot.shapes[0].groupId, 'loose, between the bins').toBeNull()

  // Both are made hollow.
  const hollow = page
    .getByRole('region', { name: 'Properties' })
    .getByRole('switch', { name: 'Hollow' })
  for (const name of ['Bin 1', 'Bin 2']) {
    await row(name).click()
    await hollow.click()
    await expect(hollow).toBeChecked()
  }

  // Command+J as Dvorak types it: J is on the key QWERTY calls C. It joins, and copies nothing.
  // They differ only in name, so the prompt asks which to keep, Bin 1's to start with. Hollow
  // isn't asked: both are hollow.
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: ['ControlOrMeta'] })
  await page.evaluate(() => {
    const init = { key: 'j', code: 'KeyC', metaKey: true, bubbles: true, cancelable: true }
    window.dispatchEvent(new KeyboardEvent('keydown', init))
  })
  const dialog = page.getByRole('dialog', { name: 'Join 2 bins' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('group')).toHaveCount(1)
  await expect(dialog.getByRole('group', { name: 'Name' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Join', exact: true }).click()
  await app.expectBinCount(1)
  await expect(page.getByText('Not added: Bin 1 is hollow')).toBeVisible()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Paste/ }), 'nothing was copied').toBeDisabled()
  await page.keyboard.press('Escape')

  saved = await bins()
  expect(saved).toHaveLength(1)
  expect(saved[0].metadata).toMatchObject({ name: 'Bin 1', hollow: true, widthUnits: 3 })
  expect(project!.layoutSnapshot.shapes).toHaveLength(1)
  expect(project!.layoutSnapshot.shapes[0].groupId).toBeNull()

  expect(app.errors, 'no renderer errors').toEqual([])
})
