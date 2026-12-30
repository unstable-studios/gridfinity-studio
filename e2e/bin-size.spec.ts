import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('a bin stops at the size limit, and a file with a larger one opens or is refused', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const properties = page.getByRole('region', { name: 'Properties' })
  const toasts = page.locator('[data-sonner-toast]')
  const field = (name: string): ReturnType<typeof page.getByRole> =>
    properties.getByRole('button', { name: new RegExp(`^${name}, `) })
  const type = async (name: string, value: string): Promise<void> => {
    await field(name).click()
    const input = properties.getByRole('textbox', { name, exact: true })
    await input.fill(value)
    await input.press('Enter')
  }
  const note = 'A bin can be up to 100 × 100 units, 1,000 units high.'

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await expect(properties.getByText(note)).toHaveCount(0)

  // ── Typing far too much ─────────────────────────────────────────────────
  await type('Width', '1000000000000')
  await expect(field('Width')).toHaveAccessibleName('Width, 100u')
  await expect(field('Width')).toHaveAccessibleDescription(note)
  await expect(field('Depth')).toHaveAccessibleDescription('')
  await type('Depth', '1000000000000')
  await expect(field('Depth')).toHaveAccessibleName('Depth, 100u')
  await type('Height', '1000000000000')
  await expect(field('Height')).toHaveAccessibleName('Height, 1000u')
  await expect(properties.getByText(note)).toBeVisible()

  // Another bin still finds its place, and the project saves.
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await app.expectBinCount(2)
  const file = join(app.dir, 'large.gfstudio')
  const saved = await app.save(file)
  expect(saved.layoutSnapshot.groups[0].metadata).toMatchObject({
    widthUnits: 100,
    depthUnits: 100,
    heightUnits: 1000
  })

  // ── Files with larger bins, as they could be made before ────────────────
  const project = JSON.parse(await readFile(file, 'utf8')) as typeof saved
  const [large, small] = project.layoutSnapshot.groups
  const openWith = async (units: number): Promise<void> => {
    Object.assign(large, { width: units * 42, height: units * 42 })
    Object.assign(large.metadata!, { name: 'Tray', widthUnits: units, depthUnits: units })
    await writeFile(file, JSON.stringify(project))
    await app.stubOpenDialog(file)
    await app.menu('File', /^Open project/)
  }
  // The width typed below is unsaved when the next file opens.
  await app.answerUnsavedPrompt('discard')
  // It has magnet holes, a million times four of them.
  await openWith(1000)
  await expect(toasts.getByText('Tray is over the size limit')).toBeVisible()
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^Tray/ }).click()
  await expect(field('Width')).toHaveAccessibleName('Width, 1000u')
  await type('Width', '1001')
  await expect(field('Width')).toHaveAccessibleName('Width, 1000u')
  await type('Width', '3')
  await expect(field('Width')).toHaveAccessibleName('Width, 3u')

  // ── Many large bins in one file ─────────────────────────────────────────
  // Each is as large as the app makes. Together they have 4 million magnet holes.
  const many = structuredClone(project)
  many.layoutSnapshot.groups = Array.from({ length: 100 }, (_, i) => ({
    ...structuredClone(large),
    id: `bin-${i}`,
    x: (i % 10) * 4200,
    y: Math.floor(i / 10) * 4200,
    width: 4200,
    height: 4200,
    metadata: { ...large.metadata, name: `Drawer ${i}`, widthUnits: 100, depthUnits: 100 }
  }))
  many.layoutSnapshot.groups.push({ ...structuredClone(small), x: -420, y: 0 })
  await writeFile(file, JSON.stringify(many))
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  await app.expectBinCount(101)

  // Preview leaves out those too large to build, says so, and still builds the rest.
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await expect(page.getByText(/\bToo large$/)).toHaveCount(100)
  const tooLarge = 'Drawer 0, Drawer 1, Drawer 2 and 97 more are too large to build.'
  await expect(page.getByText(tooLarge)).toBeVisible()
  await app.openExport()
  await expect(page.getByText(tooLarge)).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Export STL…' })).toBeDisabled()
  await app.closeExport()
  await page.getByRole('radio', { name: 'Design', exact: true }).click()

  await openWith(1_000_000_000_000)
  await expect(toasts.getByText('Couldn’t open that file')).toBeVisible()
  await expect(toasts.getByText(/widthUnits must be at most 1,000,000/)).toBeVisible()
  await app.expectBinCount(101)
  expect(app.errors).toEqual([])
})
