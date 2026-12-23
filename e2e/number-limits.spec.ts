import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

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
  await expect(toasts.getByText(/Base unit must be from 1 to 100,000 mm/)).toBeVisible()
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
