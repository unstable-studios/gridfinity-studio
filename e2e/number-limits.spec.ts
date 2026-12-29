import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp, readWhenComplete } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('a file with a number past its limit is refused, and piled-up copies build', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const toasts = page.locator('[data-sonner-toast]')
  const file = join(app.dir, 'numbers.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const saved = await app.save(file)
  const open = async (project: unknown): Promise<void> => {
    await writeFile(file, JSON.stringify(project))
    await app.stubOpenDialog(file)
    await app.menu('File', /^Open project/)
  }

  // A grid with a hundred billion lines to a square meter.
  await open({ ...saved, gridfinity: { ...saved.gridfinity, baseUnit: 1e-9 } })
  await expect(toasts.getByText('Couldn’t open that file')).toBeVisible()
  await expect(
    toasts.getByText(/Base unit must be from 1 to 100,000 mm, not 1e-9 mm/)
  ).toBeVisible()
  await app.expectBinCount(1)

  // 2,000 copies 0.01 mm apart, in a file that is sound.
  const [bin] = saved.layoutSnapshot.groups
  const pocket = {
    id: 'cup',
    type: 'circle',
    x: -20,
    y: 0,
    radiusX: 5,
    radiusY: 5,
    rotation: 0,
    fill: 'rgba(168, 85, 247, 0.12)',
    stroke: '#a855f7',
    strokeWidth: 1,
    groupId: bin.id,
    metadata: { name: 'Cup', pocket: { clearance: 0.25, depth: 8 } }
  }
  const spacing = { mode: 'pitch', value: 0.01, measure: 'center' }
  const axes = [{ direction: { x: 1, y: 0 }, count: 2000, spacing }]
  await open({
    ...saved,
    layoutSnapshot: {
      ...saved.layoutSnapshot,
      shapes: [pocket],
      groups: [{ ...bin, childIds: ['cup'] }],
      patterns: [{ id: 'pile', sourceId: 'cup', groupId: bin.id, axes }]
    }
  })
  await expect(page.locator('aside').getByRole('button', { name: /^Pattern 2000/ })).toBeVisible()
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await app.openExport()
  await expect(page.getByRole('button', { name: 'Export STL…' })).toBeEnabled()
  expect(app.errors).toEqual([])
})

test('a hole with a size of 0 in a file is no hole, and the bin builds', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'holes.gfstudio')

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const saved = await app.save(file)
  const [bin] = saved.layoutSnapshot.groups
  const holes = {
    magnetHoles: { enabled: true, diameter: 6.5, depth: 6 },
    // Deeper than the magnets, if it were a hole.
    screwHoles: { enabled: true, diameter: 0, depth: 8 }
  }
  await writeFile(
    file,
    JSON.stringify({
      ...saved,
      gridfinity: { ...saved.gridfinity, ...holes },
      layoutSnapshot: {
        ...saved.layoutSnapshot,
        groups: [{ ...bin, metadata: { ...bin.metadata, name: 'Low', heightUnits: 1 } }]
      }
    })
  )
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  // Named, so this is the bin in the file and not the one that was open.
  await page.locator('aside').getByRole('button', { name: /^Low/ }).click()
  await expect(page.getByText(/too low for a floor over its magnet holes\./)).toBeVisible()
  // To a file of its own: this one holds these values already.
  const copy = join(app.dir, 'copy.gfstudio')
  await app.stubSaveDialog(copy)
  await app.menu('File', /^Save as/)
  const kept = await readWhenComplete(
    copy,
    async (bytes) => JSON.parse(bytes.toString('utf8')) as SavedProject
  )
  expect(kept.gridfinity).toMatchObject(holes)

  // Preferences says so, and a screen reader hears it with the switch.
  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  const toggle = (name: string): Locator =>
    page.getByRole('tabpanel').getByRole('switch', { name, exact: true })
  await expect(toggle('Magnet holes')).toBeChecked()
  await expect(toggle('Magnet holes')).toHaveAccessibleDescription('6.5 mm diameter, 6 mm deep')
  await expect(toggle('Screw holes')).toBeChecked()
  await expect(toggle('Screw holes')).toHaveAccessibleDescription(
    'No holes are cut: the diameter is 0 mm.'
  )
  await expect(toggle('Stacking lip')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await app.openExport()
  await expect(page.getByRole('button', { name: 'Export STL…' })).toBeEnabled()
  expect(app.errors).toEqual([])
})

test('settings past a limit stop at it, and a project with them saves and opens', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'settings.gfstudio')
  const panel = page.getByRole('tabpanel')
  const field = (name: string): Locator => panel.getByRole('spinbutton', { name, exact: true })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.menu('Edit', /^Preferences/)
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  await field('Base unit').fill('0.5')
  await expect(panel.getByText('Base unit can be from 1 to 100,000 mm.')).toBeVisible()
  await field('Unit height').fill('1e9')
  await expect(field('Base unit')).toHaveValue('1')
  await field('Tolerance').fill('-500')
  await field('Tolerance').press('Tab')
  await expect(field('Unit height')).toHaveValue('100000')
  await expect(field('Tolerance')).toHaveValue('-100')
  await panel.getByRole('button', { name: 'Reset to defaults' }).click()
  await field('Base unit').fill('0.5')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await app.save(file)
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  await app.expectBinCount(1)
  await expect(page.locator('[data-sonner-toast]').getByText(/^Couldn’t/)).toHaveCount(0)
  expect(app.errors).toEqual([])
})

test('defaults saved past the limits are changed, and said, after an update', async () => {
  app = await StudioApp.launch()
  // As an earlier version left them: a project open, and defaults that took any number.
  await app.page.getByRole('button', { name: 'New project' }).click()
  await app.page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await app.page.evaluate(() => {
    const hole = { enabled: false, diameter: 6.5, depth: 2.4 }
    const saved = {
      baseUnit: 0.5,
      gridSpacing: 0.5,
      unitHeight: 7,
      tolerance: 0.5,
      magnetHoles: hole,
      screwHoles: hole,
      newBin: { heightUnits: 3, hasLip: true }
    }
    localStorage.setItem('gfstudio:newProjectDefaults', JSON.stringify(saved))
  })

  const session = (): Promise<string | null> =>
    app.page.evaluate(() => sessionStorage.getItem('gfstudio:session'))
  await expect.poll(session).toContain('widthUnits')

  app = await app.restart()
  const { page } = app
  // The project that was open is not kept, so none can come from before the update.
  await expect.poll(session).toContain('"project":null')
  await app.expectBinCount(0)
  await page.getByRole('button', { name: 'New project' }).click()
  const said = page.getByText(
    'Base unit 0.5 mm is now 1 mm. To change it, choose Edit > Preferences.'
  )
  await expect(said).toBeVisible()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const saved = await app.save(join(app.dir, 'updated.gfstudio'))
  expect(saved.gridfinity).toMatchObject({ baseUnit: 1, gridSpacing: 1 })
  expect(app.errors).toEqual([])
})
