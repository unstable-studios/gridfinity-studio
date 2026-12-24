import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, readWhenComplete } from './app'

/**
 * A bin saved upside down by 1.34.0 or earlier (#779). The canvas of that version showed the
 * pocket below in the right half of its bin.
 */

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** Write a project whose one bin, 2×1, is at `rotation`, with a pocket stored in its left half. */
async function writeProject(path: string, rotation: number): Promise<void> {
  await app.page.getByRole('button', { name: 'New project' }).click()
  await app.save(path)
  const project = JSON.parse(await readFile(path, 'utf8'))
  project.layoutSnapshot.groups = [
    {
      id: 'bin',
      x: 0,
      y: 0,
      width: 84,
      height: 42,
      rotation,
      childIds: ['pocket'],
      style: { fill: 'rgba(96, 165, 250, 0.05)', stroke: '#60a5fa', strokeWidth: 1 },
      metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: false, name: 'Bin 1' }
    }
  ]
  project.layoutSnapshot.shapes = [
    {
      id: 'pocket',
      type: 'rect',
      x: -20,
      y: -6,
      width: 16,
      height: 10,
      rotation: 0,
      fill: 'rgba(168, 85, 247, 0.12)',
      stroke: '#a855f7',
      strokeWidth: 1,
      groupId: 'bin',
      metadata: { name: 'Rectangle 1', pocket: { depth: 8, clearance: 0 } }
    }
  ]
  await writeFile(path, JSON.stringify(project))
}

test('a bin saved upside down opens upright, with its pocket where it was shown', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'turned.gfstudio')
  await writeProject(file, -180)
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  await app.expectBinCount(1)
  // As for any file brought up to date on open, there is nothing of the person's to save.
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)

  await page.getByRole('radio', { name: 'Preview' }).click()
  const stl = join(app.dir, 'turned.stl')
  await app.stubSaveDialog(stl)
  await app.exportAs('STL')
  const floor = await readWhenComplete(stl, async (bytes) => {
    const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1
    if (bytes.length !== 84 + count * 50) throw new Error(`STL is ${bytes.length} bytes`)
    const corners = Array.from({ length: count * 3 }, (_, i) => {
      const at = 84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12
      return [0, 4, 8].map((axis) => bytes.readFloatLE(at + axis))
    })
    const [xs, ys] = [0, 1].map((axis) => corners.map((corner) => corner[axis]))
    const [midX, midY] = [xs, ys].map(
      (values) =>
        (values.reduce((a, b) => Math.min(a, b)) + values.reduce((a, b) => Math.max(a, b))) / 2
    )
    // The pocket's floor, 8 mm under the top of a bin 21 mm high.
    return corners
      .filter(([, , z]) => Math.abs(z - 13) < 0.01)
      .map(([x, y]) => [x - midX, y - midY])
  })
  expect(floor.length, 'the pocket is cut').toBeGreaterThan(0)
  // Right of the middle and below it, where the canvas showed it. Y is up in the STL.
  expect(Math.min(...floor.map(([x]) => x))).toBeCloseTo(12, 1)
  expect(Math.max(...floor.map(([x]) => x))).toBeCloseTo(28, 1)
  expect(Math.min(...floor.map(([, y]) => y))).toBeCloseTo(-11, 1)
  expect(Math.max(...floor.map(([, y]) => y))).toBeCloseTo(-1, 1)

  await page.getByRole('radio', { name: 'Design' }).click()
  const { groups, shapes } = (await app.save(file)).layoutSnapshot
  expect(groups[0]).toMatchObject({ x: 0, y: 0, width: 84, height: 42, rotation: 0 })
  expect(shapes[0]).toMatchObject({ x: 20, y: 6, rotation: 0, groupId: 'bin' })
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin at another angle is refused, saying what to change', async () => {
  app = await StudioApp.launch()
  const file = join(app.dir, 'tilted.gfstudio')
  await writeProject(file, 45)
  await app.stubOpenDialog(file)
  await app.menu('File', /^Open project/)
  await expect(app.page.getByText(/A bin can't be turned\. Set its rotation to 0, not 45/)).toBeVisible() // prettier-ignore
})
