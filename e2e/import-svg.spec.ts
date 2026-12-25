import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { LIBRECAD } from '../src/renderer/src/lib/__tests__/cad-svg-files'
import { StudioApp, readWhenComplete } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.beforeEach(async () => {
  app = await StudioApp.launch()
})

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

/**
 * A washer 40 mm across with a 20 mm hole, in a file that also tries to run a script and to
 * load things from elsewhere.
 */
const WASHER = `<?xml version="1.0"?>
<?xml-stylesheet href="https://outside.invalid/sheet.css"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "https://outside.invalid/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" width="5cm" height="5cm" viewBox="0 0 100 100"
  onload="window.svgRan = true">
  <script>window.svgRan = true</script>
  <style>@import url(https://outside.invalid/fonts.css); .washer { fill-rule: evenodd }</style>
  <image href="https://outside.invalid/photo.png" width="10" height="10"/>
  <text x="5" y="5">M20</text>
  <g transform="translate(50 50) scale(2)">
    <path class="washer" d="M20 0a20 20 0 1 1-40 0a20 20 0 1 1 40 0zM10 0a10 10 0 1 1-20 0a10 10 0 1 1 20 0z"/>
  </g>
</svg>`

async function importFile(name: string, text: string): Promise<void> {
  const path = join(app.dir, name)
  await writeFile(path, text)
  await app.stubOpenDialog(path)
  await app.menu('File', 'Import SVG…')
}

/** The highest surface over a point of a binary STL, measured from the middle of the solid. */
function heightAt(stl: Buffer, x: number, y: number): number {
  const count = stl.readUInt32LE(80)
  const triangles = Array.from({ length: count }, (_, t) =>
    [0, 1, 2].map((corner) =>
      [0, 1, 2].map((axis) => stl.readFloatLE(84 + t * 50 + 12 + corner * 12 + axis * 4))
    )
  )
  const middle = [0, 1].map((axis) => {
    let [min, max] = [Infinity, -Infinity]
    for (const corner of triangles.flat()) {
      min = Math.min(min, corner[axis])
      max = Math.max(max, corner[axis])
    }
    return (min + max) / 2
  })
  const [px, py] = [middle[0] + x, middle[1] + y]
  let highest = -Infinity
  for (const [a, b, c] of triangles) {
    const side = (p: number[], q: number[]): number =>
      (q[0] - p[0]) * (py - p[1]) - (q[1] - p[1]) * (px - p[0])
    const [u, v, w] = [side(b, c), side(c, a), side(a, b)]
    if (u + v + w <= 1e-9 || u < 0 || v < 0 || w < 0) continue
    highest = Math.max(highest, (u * a[2] + v * b[2] + w * c[2]) / (u + v + w))
  }
  return highest
}

// eslint-disable-next-line no-empty-pattern
test('an outline from an SVG file becomes a pocket, hole and all', async ({}, testInfo) => {
  const { page } = app
  const outside: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('outside.invalid')) outside.push(request.url())
  })

  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await page.getByRole('button', { name: /^Bin 1/ }).click()

  // ── Import into the selected bin ────────────────────────────────────────
  await importFile('washer.svg', WASHER)
  await app.expectShapeCount(1)
  await expect(page.getByText('Imported washer.svg')).toBeVisible()
  await expect(page.getByText('1 outline, 40 × 40 mm. Left out: text and 1 image.')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('imported.png') })

  // ── One step to undo ────────────────────────────────────────────────────
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(0)
  await app.expectBinCount(1)
  await app.menu('Edit', /^Redo/)
  await app.expectShapeCount(1)

  // Not in app.dir: closing the app removes that, and the project is reopened afterwards.
  const projectPath = testInfo.outputPath('washer.gfstudio')
  const saved = await app.save(projectPath)
  const [washer] = saved.layoutSnapshot.shapes
  expect(washer).toMatchObject({
    type: 'svgPath',
    groupId: saved.layoutSnapshot.groups[0].id,
    metadata: { name: 'washer' }
  })
  expect(washer.x).toBeCloseTo(0, 3)
  expect(washer.y).toBeCloseTo(0, 3)

  // ── Cut in Preview and in the export ────────────────────────────────────
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: testInfo.outputPath('preview.png') })
  const stlPath = join(app.dir, 'washer.stl')
  await app.stubSaveDialog(stlPath)
  await app.exportAs('STL')
  const stl = await readWhenComplete(stlPath, async (bytes) => {
    if (bytes.length < 84 || bytes.length !== 84 + bytes.readUInt32LE(80) * 50) {
      throw new Error(`STL is ${bytes.length} bytes`)
    }
    return bytes
  })
  const top = heightAt(stl, 28, 1)
  expect(top).toBeCloseTo(21, 1)
  expect(heightAt(stl, 1, 2), 'the hole is left standing').toBeCloseTo(top, 3)
  expect(heightAt(stl, 15, 1), 'the washer is cut').toBeLessThan(top - 10)

  expect(outside, 'nothing outside the file is loaded').toEqual([])
  expect(await page.evaluate(() => 'svgRan' in window), 'no script in it runs').toBe(false)
  expect(app.errors).toEqual([])

  // ── Reopen ──────────────────────────────────────────────────────────────
  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(projectPath)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectShapeCount(1)
  const reopenedPath = join(app.dir, 'reopened.gfstudio')
  await app.stubSaveDialog(reopenedPath)
  await app.menu('File', /^Save as/)
  await expect.poll(() => readFile(reopenedPath, 'utf8').catch(() => '')).not.toBe('')
  const reopened = JSON.parse(await readFile(reopenedPath, 'utf8')) as SavedProject
  expect(reopened.layoutSnapshot).toEqual(saved.layoutSnapshot)
  expect(app.errors).toEqual([])
})

test('a file that can’t be imported says why and changes nothing', async () => {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()

  await importFile('broken.svg', '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0')
  await expect(page.getByText('Couldn’t import broken.svg')).toBeVisible()
  await importFile(
    'entities.svg',
    '<!DOCTYPE svg [<!ENTITY a "x">]><svg xmlns="http://www.w3.org/2000/svg"><text>&a;</text></svg>'
  )
  await expect(page.getByText('Couldn’t import entities.svg')).toBeVisible()
  await importFile(
    'label.svg',
    '<svg xmlns="http://www.w3.org/2000/svg"><text>Hex keys</text></svg>'
  )
  await expect(page.getByText(/It has no closed outlines\. Left out: text\./)).toBeVisible()

  await app.expectShapeCount(0)
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Undo/ })).toBeDisabled()
  expect(app.errors).toEqual([])
})

test('lines drawn one by one become one pocket with its hole', async () => {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await page.getByRole('button', { name: /^Bin 1/ }).click()

  await importFile('plate.svg', LIBRECAD)
  await app.expectShapeCount(1)
  await expect(
    page.getByText(
      '1 outline, 60 × 40 mm. 1 inner outline became a hole. Left out: 1 hidden shape.'
    )
  ).toBeVisible()

  // ── Sized by its fields ─────────────────────────────────────────────────
  await page.getByRole('button', { name: 'Width, 60.0mm' }).click()
  const width = page.getByRole('textbox', { name: 'Width' })
  await width.fill('45')
  await width.press('Enter')
  await expect(page.getByRole('button', { name: 'Width, 45.0mm' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Height, 40.0mm' })).toBeVisible()
  const saved = await app.save(join(app.dir, 'plate.gfstudio'))
  expect(saved.layoutSnapshot.shapes[0]).toMatchObject({ scaleX: 0.75, scaleY: 1 })

  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  expect(app.errors).toEqual([])
})

test('holes that overlap and white over the edge are cut out of the pocket', async () => {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await page.getByRole('button', { name: /^Bin 1/ }).click()

  // A black plate, 60 × 40 mm. Two white circles share 4 mm at its middle, and a white
  // square is drawn over its right edge.
  await importFile(
    'plate.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="60mm" viewBox="0 0 80 60">
      <rect x="10" y="10" width="60" height="40"/>
      <g fill="#fefefe">
        <circle cx="32" cy="30" r="10"/><circle cx="48" cy="30" r="10"/>
        <rect x="62" y="22" width="16" height="16"/>
      </g>
    </svg>`
  )
  await app.expectShapeCount(1)
  await expect(
    page.getByText('1 outline, 60 × 40 mm. 2 inner outlines became holes. 1 white shape became a notch.') // prettier-ignore
  ).toBeVisible()

  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  const stlPath = join(app.dir, 'plate.stl')
  await app.stubSaveDialog(stlPath)
  await app.exportAs('STL')
  const stl = await readWhenComplete(stlPath, async (bytes) => {
    if (bytes.length < 84 || bytes.length !== 84 + bytes.readUInt32LE(80) * 50) {
      throw new Error(`STL is ${bytes.length} bytes`)
    }
    return bytes
  })
  const top = heightAt(stl, 38, 0.5)
  expect(heightAt(stl, 0, 0.5), 'where the holes overlap').toBeCloseTo(top, 3)
  expect(heightAt(stl, -8, 0.5), 'in a hole').toBeCloseTo(top, 3)
  expect(heightAt(stl, 26, 0.5), 'in the notch').toBeCloseTo(top, 3)
  expect(heightAt(stl, 0, 15), 'the plate is cut').toBeLessThan(top - 10)
  expect(app.errors).toEqual([])
})

test('an import that takes long can be canceled, and the window works meanwhile', async () => {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  // Far more work than its size: one long value, read again for each of many elements.
  const slow = `<svg xmlns="http://www.w3.org/2000/svg"><style>.a{transform:${'translate(0)'.repeat(17_000)}}</style>${'<g class="a"/>'.repeat(40_000)}</svg>`

  await importFile('slow.svg', slow)
  const notice = page.getByText('Importing slow.svg…')
  await expect(notice).toBeVisible()
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(notice).toBeHidden()

  // A new project in place of this one ends it too.
  await importFile('slow.svg', slow)
  await expect(notice).toBeVisible()
  await app.menu('File', /^New project/)
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(notice).toBeHidden()

  // Both are over: a file is only taken when no other is being read.
  await importFile('washer.svg', WASHER)
  await app.expectShapeCount(1)
  await expect(page.getByText('Couldn’t import slow.svg')).toBeHidden()
  expect(app.errors).toEqual([])
})
