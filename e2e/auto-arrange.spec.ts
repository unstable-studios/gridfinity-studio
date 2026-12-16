import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp } from './app'
import type { SavedGroup, SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

const UNIT = 42

/** A bin's box in grid cells: left, right, top and bottom, with y down. */
function cells(bin: SavedGroup): { left: number; right: number; top: number; bottom: number } {
  return {
    left: bin.x / UNIT,
    right: (bin.x + bin.width) / UNIT,
    top: (bin.y - bin.height) / UNIT,
    bottom: bin.y / UNIT
  }
}

/** The bins named, which tile a box of `width` × `depth` cells with no gaps or overlaps. */
function expectTiling(bins: SavedGroup[], width: number, depth: number): void {
  const boxes = bins.map(cells)
  for (const box of boxes) {
    for (const side of Object.values(box)) expect(Number.isInteger(side), 'on the grid').toBe(true)
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]]
      const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
      expect(apart, `bins ${i} and ${j} don't overlap`).toBe(true)
    }
  }
  const area = boxes.reduce((sum, b) => sum + (b.right - b.left) * (b.bottom - b.top), 0)
  const spanX = Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left))
  const spanY = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top))
  expect(
    [spanX, spanY].sort((a, b) => a - b),
    'packed into the box'
  ).toEqual([width, depth].sort((a, b) => a - b))
  expect(area, 'no gaps').toBe(width * depth)
}

test('auto-arrange packs bins with no gaps, into the smallest area or a drawer', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'auto-arrange.gfstudio')
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    // A row's name runs on into its size: "Bin 12×2 (3u)".
    page.getByRole('button', { name: new RegExp(`^${name}\\d+×\\d+ \\(`) })
  const named = (saved: SavedProject, name: string): SavedGroup =>
    saved.layoutSnapshot.groups.find((g) => g.metadata?.name === name)!
  const dialog = page.getByRole('dialog', { name: 'Auto-arrange bins' })

  // Four bins, added a grid unit apart: 2×2, 1×1, 1×1 and a long 1×4.
  await page.getByRole('button', { name: 'New project' }).click()
  for (const size of ['2×2', '1×1', '1×1', '1×4']) {
    await page.getByRole('button', { name: size, exact: true }).first().click()
  }
  await app.expectBinCount(4)
  const start = await app.save(file)

  // ── The three small bins, selected, into the smallest area: 3 × 2 with no gaps. ──
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: ['ControlOrMeta'] })
  await row('Bin 3').click({ modifiers: ['ControlOrMeta'] })
  await app.menu('Arrange', 'Auto-arrange bins…')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(/^The 3 selected bins go side by side/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Arrange', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  let saved = await app.save(file)
  expectTiling(
    ['Bin 1', 'Bin 2', 'Bin 3'].map((name) => named(saved, name)),
    3,
    2
  )
  expect(named(saved, 'Bin 4'), 'the bin not selected stays').toEqual(named(start, 'Bin 4'))

  // One undo puts every bin back.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups).toEqual(start.layoutSnapshot.groups)

  // ── None selected: all four, into a 3 × 2 drawer. The long bin doesn't fit, even turned,
  // and is named and left where it is. ──
  for (const name of ['Bin 1', 'Bin 2', 'Bin 3', 'Bin 4']) {
    if ((await row(name).getAttribute('aria-pressed')) === 'true') {
      await row(name).click({ modifiers: ['ControlOrMeta'] })
    }
    await expect(row(name)).toHaveAttribute('aria-pressed', 'false')
  }
  await app.menu('Arrange', 'Auto-arrange bins…')
  await expect(dialog.getByText(/^All 4 bins go side by side/)).toBeVisible()
  await dialog.getByText('Drawer', { exact: true }).click()
  for (const [side, mm] of [
    ['Drawer width', 3 * UNIT],
    ['Drawer depth', 2 * UNIT]
  ] as const) {
    await dialog.getByRole('button', { name: new RegExp(`^${side}`) }).click()
    const input = dialog.getByRole('textbox', { name: side })
    await input.fill(String(mm))
    await input.press('Enter')
    await expect(dialog.getByRole('button', { name: `${side}, ${mm}mm` })).toBeVisible()
  }
  await dialog.getByRole('checkbox', { name: 'Allow rotation' }).check()
  await dialog.getByRole('button', { name: 'Arrange', exact: true }).click()
  await expect(page.getByText('Bin 4 doesn’t fit in the drawer')).toBeVisible()
  saved = await app.save(file)
  expect(named(saved, 'Bin 4')).toEqual(named(start, 'Bin 4'))
  expectTiling(
    ['Bin 1', 'Bin 2', 'Bin 3'].map((name) => named(saved, name)),
    3,
    2
  )

  expect(app.errors, 'no renderer errors').toEqual([])
})
