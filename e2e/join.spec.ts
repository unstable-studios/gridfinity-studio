import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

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
    widthUnits: number
    depthUnits: number
    heightUnits: number
  }
}

test('join bins that differ, choosing what to keep', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'join.gfstudio')
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.locator('aside').getByRole('button', { name: new RegExp(`^${name}\\b`) })
  const bins = async (): Promise<SavedBin[]> =>
    (await app.save(file)).layoutSnapshot.groups as unknown as SavedBin[]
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
  await page.locator('aside').getByRole('switch', { name: 'Stacking lip' }).click()
  await row('Screws').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Size' }).hover()
  await page.getByRole('menuitem', { name: 'Taller' }).click()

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
  await dialog.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await app.expectBinCount(2)

  // The saved file has one bin over both and the gap between them, as tall as Screws was.
  let saved = await bins()
  const joined = saved.find((bin) => bin.metadata.name === 'Screws')!
  expect(joined.x).toBeCloseTo(first.x, 3)
  expect(joined.y).toBeCloseTo(first.y, 3)
  expect(joined.width).toBeCloseTo(second.x + second.width - first.x, 3)
  expect(joined.metadata).toMatchObject({
    name: 'Screws',
    hasLip: true,
    widthUnits: 3,
    depthUnits: 1,
    heightUnits: first.metadata.heightUnits + 1
  })
  expect(saved.find((bin) => bin.id !== joined.id)!.x).toBeCloseTo(third.x, 3)

  // One step, named for the bins, and Undo puts both back as they were.
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(
    page.getByRole('region', { name: 'History' }).locator('ol button').first()
  ).toHaveText('Join Bin 1 and Screws')
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(3)
  saved = await bins()
  expect(saved.find((bin) => bin.metadata.name === 'Screws')!.metadata).toMatchObject({
    hasLip: false,
    widthUnits: 1
  })

  // From the sidebar: the last two, keeping what Screws has.
  await row('Screws').click()
  await row('Bin 3').click({ modifiers: ['ControlOrMeta'] })
  await page.locator('aside').getByRole('button', { name: 'Join bins' }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Join', exact: true }).click()
  await app.expectBinCount(2)
  // The button went with the selection: the joined bin's row has the keyboard.
  await expect(row('Screws')).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})
