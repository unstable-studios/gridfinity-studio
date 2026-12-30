import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import JSZip from 'jszip'
import { StudioApp, mappingFromDrawnRect, readWhenComplete } from './app'
import type { Point, SavedProject, SavedShape } from './app'

interface SavedPattern {
  id: string
  sourceId: string
  axes: Array<{
    direction: { x: number; y: number }
    count: number
    spacing: { mode: string; value: number; values?: number[]; measure: string }
  }>
}

type PatternProject = SavedProject & {
  layoutSnapshot: SavedProject['layoutSnapshot'] & { patterns: SavedPattern[] }
}

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** Type a value into a number field: its button is named with the value, as "Count X, 2". */
async function setField(scope: Locator, name: string, value: number): Promise<void> {
  await scope.getByRole('button', { name: new RegExp(`^${name}, `) }).click()
  const input = scope.getByRole('textbox', { name, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

const rectFrom = { x: 600, y: 450 }
const rectTo = { x: 640, y: 480 }
/** Clear of the rectangle and of every copy, which go right and up from it. */
const emptyCanvas = { x: 900, y: 700 }

/** Start a project with one rectangle, and the mapping from world to window it gives. */
async function drawSource(file: string): Promise<{
  shape: SavedShape
  toScreen: ReturnType<typeof mappingFromDrawnRect>
}> {
  await app.page.getByRole('button', { name: 'New project' }).click()
  await app.selectTool('Rectangle')
  await app.drag(rectFrom, rectTo)
  await app.expectShapeCount(1)
  const shape = (await app.save(file)).layoutSnapshot.shapes[0]
  return { shape, toScreen: mappingFromDrawnRect(shape, rectFrom, rectTo) }
}

async function savePatterns(file: string): Promise<PatternProject['layoutSnapshot']> {
  return ((await app.save(file)) as PatternProject).layoutSnapshot
}

/** Make a pattern of the selection through the dialog. */
async function pattern(counts: { x: number; y: number }): Promise<void> {
  await app.menu('Edit', /^Pattern…/)
  const dialog = app.page.getByRole('dialog', { name: 'Pattern' })
  await expect(dialog).toBeVisible()
  await setField(dialog, 'Count X', counts.x)
  await setField(dialog, 'Count Y', counts.y)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('pattern a pocket, select it by any copy, edit its source, undo it', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'pattern.gfstudio')
  const selectedRows = page.locator('aside button[aria-pressed="true"]')
  const { shape, toScreen } = await drawSource(file)

  // Cancel leaves the layout and the history as they were.
  await app.menu('Edit', /^Pattern…/)
  const dialog = page.getByRole('dialog', { name: 'Pattern' })
  await setField(dialog, 'Count X', 4)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('aside').getByRole('button', { name: /^Pattern/ })).toHaveCount(0)
  expect((await savePatterns(file)).patterns, 'nothing made on Cancel').toEqual([])
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('region', { name: 'History' }).locator('ol button')
  await expect(history).toHaveText(['Add Rectangle 1', 'Start'])

  // Four copies along X, center to center.
  await pattern({ x: 4, y: 1 })
  let saved = await savePatterns(file)
  expect(saved.patterns).toHaveLength(1)
  const [made] = saved.patterns
  expect(made.sourceId).toBe(shape.id)
  expect(made.axes).toHaveLength(1)
  expect(made.axes[0]).toMatchObject({
    direction: { x: 1, y: 0 },
    count: 4,
    spacing: { mode: 'pitch', measure: 'center' }
  })
  const pitch = made.axes[0].spacing.value
  expect(pitch, 'the default spacing leaves a gap').toBeGreaterThan(shape.width!)
  await expect(selectedRows).toHaveText(/^Pattern/)
  await expect(history).toHaveText(['Add pattern', 'Add Rectangle 1', 'Start'])

  // A click on the third copy, not the source, selects the pattern.
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y)
  await expect(selectedRows).toHaveCount(0)
  const third = toScreen({ x: shape.x + 2 * pitch, y: shape.y })
  await page.mouse.click(third.x, third.y)
  await expect(selectedRows).toHaveText(/^Pattern/)
  await expect(page.getByText('Pattern properties', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Count X, 4', exact: true })).toBeVisible()

  // A double-click steps in to the source, whose size every copy takes.
  await page.waitForTimeout(500)
  await page.mouse.dblclick(third.x, third.y)
  await expect(selectedRows).toHaveText(/^Rectangle 1/)

  // Esc in the middle of a drag only calls the drag off. The next one steps back out.
  await page.mouse.move(third.x, third.y)
  await page.mouse.down()
  await page.mouse.move(third.x + 40, third.y + 40, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(selectedRows).toHaveText(/^Rectangle 1/)
  expect((await savePatterns(file)).shapes[0]).toMatchObject({ x: shape.x, y: shape.y })
  await page.keyboard.press('Escape')
  await expect(selectedRows).toHaveText(/^Pattern/)
  await page.waitForTimeout(500)
  await page.mouse.dblclick(third.x, third.y)
  await expect(selectedRows).toHaveText(/^Rectangle 1/)
  const width = Math.round(shape.width!) + 2
  await setField(page.getByRole('region', { name: 'Properties' }), 'Width', width)
  saved = await savePatterns(file)
  expect(saved.shapes[0].width, 'the source resized').toBeCloseTo(width, 3)
  expect(saved.patterns, 'the pattern kept').toEqual([made])
  await expect(history).toHaveText([
    'Resize Rectangle 1',
    'Add pattern',
    'Add Rectangle 1',
    'Start'
  ])

  // Undo takes back the resize, and then the pattern, whole.
  await app.menu('Edit', /^Undo/)
  saved = await savePatterns(file)
  expect(saved.shapes[0].width).toBeCloseTo(shape.width!, 3)
  expect(saved.patterns).toHaveLength(1)
  await app.menu('Edit', /^Undo/)
  saved = await savePatterns(file)
  expect(saved.patterns, 'one undo removes the pattern').toEqual([])
  expect(saved.shapes).toHaveLength(1)
  expect(saved.shapes[0]).toMatchObject({ id: shape.id, x: shape.x, y: shape.y })

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('pattern a pattern, step in level by level, undo only the outer one', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'nested.gfstudio')
  const selectedRows = page.locator('aside button[aria-pressed="true"]')
  const { shape, toScreen } = await drawSource(file)

  // A row of four, then that row three times up.
  await pattern({ x: 4, y: 1 })
  const [inner] = (await savePatterns(file)).patterns
  await pattern({ x: 1, y: 3 })
  let saved = await savePatterns(file)
  expect(saved.patterns).toHaveLength(2)
  const outer = saved.patterns.find((p) => p.id !== inner.id)!
  expect(outer.sourceId, 'the new pattern repeats the first').toBe(inner.id)
  expect(outer.axes).toHaveLength(1)
  expect(outer.axes[0]).toMatchObject({ direction: { x: 0, y: 1 }, count: 3 })

  // A click on a copy in the second row selects the outer pattern.
  const pitchX = inner.axes[0].spacing.value
  const pitchY = outer.axes[0].spacing.value
  // Up is toward smaller stored y.
  const copy = toScreen({ x: shape.x + pitchX, y: shape.y - pitchY })
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y)
  await expect(selectedRows).toHaveCount(0)
  await page.mouse.click(copy.x, copy.y)
  await expect(selectedRows).toHaveText(/^Pattern/)
  await expect(page.getByRole('button', { name: 'Count Y, 3', exact: true })).toBeVisible()

  // One double-click steps to the inner pattern, a second to the source.
  await page.waitForTimeout(500)
  await page.mouse.dblclick(copy.x, copy.y)
  await expect(page.getByRole('button', { name: 'Count X, 4', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Count Y, 1', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  await page.mouse.dblclick(copy.x, copy.y)
  await expect(selectedRows).toHaveText(/^Rectangle 1/)

  // Esc steps back out, one level at a time.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Count X, 4', exact: true })).toBeVisible()

  // One undo removes only the outer pattern.
  await app.menu('Edit', /^Undo/)
  saved = await savePatterns(file)
  expect(saved.patterns).toEqual([inner])
  expect(saved.shapes).toHaveLength(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the right-click menu moves a pocket with all its copies into and out of a bin', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'moved.gfstudio')
  const menuItem = (name: string): Locator => page.getByRole('menuitem', { name, exact: true })
  await drawSource(file)
  // Small enough that three of them fit in the bin.
  const properties = page.getByRole('region', { name: 'Properties' })
  await setField(properties, 'Width', 10)
  await setField(properties, 'Height', 10)
  await pattern({ x: 3, y: 1 })
  const [shape] = (await savePatterns(file)).shapes
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const row = page.locator('aside').getByRole('button', { name: /^Pattern/ })
  await row.click()

  await row.click({ button: 'right' })
  await menuItem('Move to bin').hover()
  await menuItem('Bin 1').click()
  let saved = await savePatterns(file)
  const [bin] = saved.groups
  const reach = 2 * saved.patterns[0].axes[0].spacing.value
  expect(saved.shapes[0].groupId).toBe(bin.id)
  // The middle copy is in the middle of the bin, which a pocket in it is saved relative to.
  expect(saved.shapes[0].x + reach / 2).toBeCloseTo(0, 3)
  expect(saved.shapes[0].y).toBeCloseTo(0, 3)

  await row.click({ button: 'right' })
  await menuItem('Take out of bin').click()
  saved = await savePatterns(file)
  expect(saved.shapes[0].groupId, 'in no bin').toBeNull()
  expect(saved.shapes[0].x - shape.width! / 2).toBeGreaterThan(bin.x + bin.width)

  // Each was one step.
  await app.menu('Edit', /^Undo/)
  await app.menu('Edit', /^Undo/)
  saved = await savePatterns(file)
  expect(saved.shapes[0]).toMatchObject({ groupId: null, x: shape.x, y: shape.y })
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('place copies by a list, in the dialog and in properties, and reopen the file', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // Not in app.dir: closing the app removes that, and the file is reopened afterwards.
  const file = test.info().outputPath('list.gfstudio')
  const { shape, toScreen } = await drawSource(file)

  await app.menu('Edit', /^Pattern…/)
  const dialog = page.getByRole('dialog', { name: 'Pattern' })
  const modeX = dialog.getByRole('radiogroup', { name: 'Spacing mode X' })
  await modeX.getByRole('radio', { name: 'List', exact: true }).click()
  const rows = dialog.getByRole('list', { name: 'Copies X' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: 'Offset X 1, 0.0mm' })).toBeDisabled()
  await setField(dialog, 'Offset X 2', 40)
  await dialog.getByRole('button', { name: 'Add copy X', exact: true }).click()
  await setField(dialog, 'Offset X 3', 100)
  // The count follows the rows, and can't be typed.
  await expect(dialog.getByRole('button', { name: 'Count X, 3', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  let [made] = (await savePatterns(file)).patterns
  expect(made.axes).toEqual([
    {
      direction: { x: 1, y: 0 },
      count: 3,
      spacing: { mode: 'array', values: [0, 40, 100], measure: 'offset' }
    }
  ])

  // The third copy is where its row says: a click there takes the pattern.
  const selectedRows = page.locator('aside button[aria-pressed="true"]')
  await page.mouse.click(emptyCanvas.x, emptyCanvas.y)
  await expect(selectedRows).toHaveCount(0)
  const third = toScreen({ x: shape.x + 100, y: shape.y })
  await page.mouse.click(third.x, third.y)
  await expect(selectedRows).toHaveText(/^Pattern/)

  // In properties each change is one step. Gaps keep the copies where they are.
  const properties = page.getByRole('region', { name: 'Properties' })
  await properties
    .getByRole('radiogroup', { name: 'Measure X' })
    .getByRole('radio', { name: 'Gap', exact: true })
    .click()
  ;[made] = (await savePatterns(file)).patterns
  expect(made.axes[0].spacing.measure).toBe('gap')
  const [, near, far] = made.axes[0].spacing.values!
  expect(near).toBeCloseTo(40 - shape.width!, 3)
  expect(far).toBeCloseTo(60 - shape.width!, 3)
  await properties.getByRole('button', { name: 'Remove copy 2 X', exact: true }).click()
  expect((await savePatterns(file)).patterns[0].axes[0]).toMatchObject({ count: 2 })
  await app.menu('Edit', /^Undo/)
  expect((await savePatterns(file)).patterns).toEqual([made])
  expect(app.errors, 'no renderer errors').toEqual([])

  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(file)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectShapeCount(1)
  await app.page
    .locator('aside')
    .getByRole('button', { name: /^Pattern/ })
    .click()
  const reopened = app.page.getByRole('region', { name: 'Properties' })
  await expect(reopened.getByRole('button', { name: /^Gap X 3, / })).toBeVisible()
  expect(app.errors, 'no renderer errors after reopening').toEqual([])
})

test('unlock a pattern into separate pockets, undo it, and reopen the file', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // Not in app.dir: closing the app removes that, and the file is reopened afterwards.
  const file = test.info().outputPath('unlocked.gfstudio')
  const selectedRows = page.locator('aside button[aria-pressed="true"]')
  const { shape } = await drawSource(file)

  // With no pattern selected the command is there, and says what to select.
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /^Unlock pattern/ })).toBeDisabled()
  await expect(page.getByText('Select one pattern.', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')

  await pattern({ x: 3, y: 1 })
  const [made] = (await savePatterns(file)).patterns
  const pitch = made.axes[0].spacing.value
  await app.menu('Edit', /^Unlock pattern/)
  await expect(selectedRows).toHaveText([/^Rectangle 1 R/, /^Rectangle 1 2/, /^Rectangle 1 3/])
  let saved = await savePatterns(file)
  expect(saved.patterns).toEqual([])
  expect(saved.shapes).toHaveLength(3)
  saved.shapes.forEach((pocket, i) => {
    expect(pocket.x).toBeCloseTo(shape.x + i * pitch, 6)
    expect(pocket.y).toBeCloseTo(shape.y, 6)
  })
  expect(saved.shapes[0].id, 'the source is still itself').toBe(shape.id)

  // The source is on its own now: a new size is only its own.
  await selectedRows.filter({ hasText: /^Rectangle 1 R/ }).click()
  const width = Math.round(shape.width!) + 2
  await setField(page.getByRole('region', { name: 'Properties' }), 'Width', width)
  saved = await savePatterns(file)
  expect(saved.shapes.map((s) => Math.abs(s.width! - width) < 1e-3)).toEqual([true, false, false])

  // Two undos: the resize, then the unlock as one step.
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('region', { name: 'History' }).locator('ol button')
  await expect(history).toHaveText([
    'Resize Rectangle 1',
    'Unlock pattern',
    'Add pattern',
    'Add Rectangle 1',
    'Start'
  ])
  await app.menu('Edit', /^Undo/)
  await app.menu('Edit', /^Undo/)
  saved = await savePatterns(file)
  expect(saved.patterns).toEqual([made])
  expect(saved.shapes).toHaveLength(1)
  await app.menu('Edit', /^Redo/)
  expect((await savePatterns(file)).shapes).toHaveLength(3)
  expect(app.errors, 'no renderer errors').toEqual([])

  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(file)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectShapeCount(3)
  expect(app.errors, 'no renderer errors after reopening').toEqual([])
})

test('unlock the outer of two patterns, leaving a separate pattern in each place', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'unlocked-nested.gfstudio')
  await drawSource(file)
  await pattern({ x: 4, y: 1 })
  await pattern({ x: 1, y: 3 })

  // The inner pattern can't be unlocked while it is repeated.
  const rows = page.locator('aside').getByRole('button', { name: /^Pattern/ })
  await rows.nth(1).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: /^Unlock pattern/ })).toBeDisabled()
  await expect(page.getByText('Unlock the outer pattern first.', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')

  await rows.nth(0).click({ button: 'right' })
  await page.getByRole('menuitem', { name: /^Unlock pattern/ }).click()
  await expect(rows).toHaveCount(3)
  const saved = await savePatterns(file)
  expect(saved.shapes).toHaveLength(3)
  expect(new Set(saved.patterns.map((p) => p.sourceId))).toEqual(
    new Set(saved.shapes.map((s) => s.id))
  )
  expect(app.errors, 'no renderer errors').toEqual([])
})

let exportCount = 0

/** Export the layout in a new file, and count the triangles in the file. */
async function exportedTriangles(format: '3MF' | 'STL'): Promise<number> {
  exportCount += 1
  const path = join(app.dir, `cut-${exportCount}.${format.toLowerCase()}`)
  await app.stubSaveDialog(path)
  await app.exportAs(format)
  return readWhenComplete(path, (bytes) => countTriangles(format, bytes))
}

/** The triangles in an exported file: a binary STL, or the model part of a 3MF. */
async function countTriangles(format: '3MF' | 'STL', bytes: Buffer): Promise<number> {
  if (format === 'STL') {
    // Binary STL: an 80-byte header, the count, then 50 bytes per triangle.
    const count = bytes.length >= 84 ? bytes.readUInt32LE(80) : -1
    if (bytes.length !== 84 + count * 50) throw new Error(`STL is ${bytes.length} bytes`)
    return count
  }
  const zip = await JSZip.loadAsync(bytes)
  const modelFile = Object.keys(zip.files).find((name) => name.endsWith('.model'))
  if (!modelFile) throw new Error('3MF has no .model part')
  const model = await zip.file(modelFile)!.async('string')
  return (model.match(/<triangle /g) ?? []).length
}

/** Go to Preview and export both formats, once the bin is cut. */
async function previewAndExport(): Promise<{ stl: number; threeMf: number }> {
  await app.page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(app.page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  return { stl: await exportedTriangles('STL'), threeMf: await exportedTriangles('3MF') }
}

/**
 * Start a project with a 2×2 bin holding one 15 mm pocket, "Rectangle 2", which is left
 * selected. The bin is found on screen through a loose rectangle, "Rectangle 1".
 */
async function drawBinWithPocket(file: string): Promise<{
  bin: SavedProject['layoutSnapshot']['groups'][number]
  toScreen: ReturnType<typeof mappingFromDrawnRect>
}> {
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  const { layoutSnapshot } = await app.save(file)
  const toScreen = mappingFromDrawnRect(layoutSnapshot.shapes[0], looseFrom, looseTo)
  const bin = layoutSnapshot.groups[0]

  // The pocket is 3 mm from the bin's left and front edges: copies go right and up from it,
  // about 20 mm apart, the default 5 mm gap. A copy sent the wrong way would end short of the
  // bin, wholly outside it, and cut nothing, so the counts below would not grow.
  await app.selectTool('Rectangle')
  await app.drag(
    toScreen({ x: bin.x + 3, y: bin.y - 18 }),
    toScreen({ x: bin.x + 18, y: bin.y - 3 })
  )
  await app.expectShapeCount(2)
  return { bin, toScreen }
}

/**
 * Make a pattern of what the pocket at `at` is part of: "Rectangle 2", or a pattern of it. The
 * Select tool has to be chosen, and stays so in Preview.
 */
async function patternPocketAt(
  at: Point,
  source: RegExp,
  counts: { x: number; y: number }
): Promise<void> {
  const { page } = app
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  await page.mouse.click(at.x, at.y)
  await expect(page.locator('aside button[aria-pressed="true"]')).toHaveText(source)
  await pattern(counts)
}

test('Preview and both exports cut every copy of a pattern', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // The loose rectangle is not exported.
  const { bin, toScreen } = await drawBinWithPocket(join(app.dir, 'cut.gfstudio'))
  await app.selectTool('Select')
  const one = await previewAndExport()

  // A row of three.
  const pocket = toScreen({ x: bin.x + 10, y: bin.y - 10 })
  await patternPocketAt(pocket, /^Rectangle 2/, { x: 3, y: 1 })
  // Export at once in Preview: it waits for the row to be cut, never writing the last mesh.
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  expect(await exportedTriangles('STL'), 'an export at once has the row').toBeGreaterThan(one.stl)
  const row = await previewAndExport()
  expect(row.threeMf, 'the 3MF has the row').toBeGreaterThan(one.threeMf)
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Preview and both exports cut every copy of a pattern in a pattern', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const { bin, toScreen } = await drawBinWithPocket(join(app.dir, 'cut.gfstudio'))
  await app.selectTool('Select')
  const pocket = toScreen({ x: bin.x + 10, y: bin.y - 10 })
  await patternPocketAt(pocket, /^Rectangle 2/, { x: 3, y: 1 })
  const row = await previewAndExport()

  // That row twice up: six pockets.
  await patternPocketAt(pocket, /^Pattern/, { x: 1, y: 2 })
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  expect(await exportedTriangles('STL'), 'an export at once has both rows').toBeGreaterThan(row.stl)
  const grid = await previewAndExport()
  expect(grid.threeMf, 'the 3MF has both rows').toBeGreaterThan(row.threeMf)
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a file keeps a pattern in a pattern, and cuts the same when it is opened again', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // Not in app.dir: closing the app removes that, and the file is reopened afterwards.
  const file = test.info().outputPath('cut.gfstudio')
  const { bin, toScreen } = await drawBinWithPocket(file)
  const pocket = toScreen({ x: bin.x + 10, y: bin.y - 10 })
  await app.selectTool('Select')
  await patternPocketAt(pocket, /^Rectangle 2/, { x: 3, y: 1 })
  await page.getByRole('radio', { name: 'Preview', exact: true }).click()
  await expect(page.getByText(/\bReady$/)).toBeVisible({ timeout: 30_000 })
  const row = await exportedTriangles('STL')
  await patternPocketAt(pocket, /^Pattern/, { x: 1, y: 2 })
  const grid = await previewAndExport()
  expect(grid.stl, 'both rows are cut').toBeGreaterThan(row)

  // The file keeps the two patterns and the one pocket, not the copies.
  await page.getByRole('radio', { name: 'Design', exact: true }).click()
  const saved = (await app.save(file)) as PatternProject
  expect(saved.layoutSnapshot.patterns).toHaveLength(2)
  expect(saved.layoutSnapshot.shapes.filter((s) => s.groupId === bin.id)).toHaveLength(1)
  expect(app.errors, 'no renderer errors').toEqual([])

  // Opened again in a new session, it is cut the same.
  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(file)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectBinCount(1)
  expect(await previewAndExport(), 'the reopened file cuts the same').toEqual(grid)
  expect(app.errors, 'no renderer errors after reopening').toEqual([])
})

test('auto-arrange rotates a bin with the pattern in it', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'rotated.gfstudio')

  // A 1×4 bin, found on screen through a loose rectangle.
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×4', exact: true }).first().click()
  await app.expectBinCount(1)
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await savePatterns(file)
  const toScreen = mappingFromDrawnRect(saved.shapes[0], looseFrom, looseTo)
  const bin = saved.groups[0]

  // A pocket near its lower left, repeated two across and three up.
  await app.selectTool('Rectangle')
  await app.drag(
    toScreen({ x: bin.x + 4, y: bin.y - 14 }),
    toScreen({ x: bin.x + 14, y: bin.y - 4 })
  )
  await app.expectShapeCount(2)
  await pattern({ x: 2, y: 3 })
  const [before] = (await savePatterns(file)).patterns

  // The bin only fits a drawer 4 units wide and 1 deep rotated.
  await app.menu('Arrange', 'Auto-arrange bins…')
  const dialog = page.getByRole('dialog', { name: 'Auto-arrange bins' })
  await dialog.getByText('Drawer', { exact: true }).click()
  await setField(dialog, 'Drawer width', 4 * 42)
  await setField(dialog, 'Drawer depth', 42)
  await dialog.getByRole('checkbox', { name: 'Allow rotation' }).check()
  await dialog.getByRole('button', { name: 'Arrange', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  // Clockwise: what ran right runs down, and what ran up runs right.
  saved = await savePatterns(file)
  expect([saved.groups[0].width, saved.groups[0].height]).toEqual([4 * 42, 42])
  expect(saved.patterns[0].axes).toEqual([
    { ...before.axes[0], direction: { x: 0, y: -1 } },
    { ...before.axes[1], direction: { x: 1, y: 0 } }
  ])
  // The fields still show it, and still change it.
  await expect(page.getByRole('button', { name: 'Count X, 3', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Count Y, 2', exact: true })).toBeVisible()
  await setField(page.locator('body'), 'Count X', 4)
  const changed = (await savePatterns(file)).patterns[0].axes
  expect(changed.map((axis) => [axis.direction, axis.count])).toEqual([
    [{ x: 1, y: 0 }, 4],
    [{ x: 0, y: -1 }, 2]
  ])
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('splitting a bin keeps a pattern in one piece, and unlocks one that runs across', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // Not in app.dir: closing the app removes that, and the file is reopened afterwards.
  const file = test.info().outputPath('split.gfstudio')

  // A 2×2 bin, found on screen through a loose rectangle.
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await savePatterns(file)
  const toScreen = mappingFromDrawnRect(saved.shapes[0], looseFrom, looseTo)
  const bin = saved.groups[0]

  // Two pockets at the left: one repeated up, and one across the whole bin.
  const pocketAt = async (up: number, shapes: number): Promise<void> => {
    await app.selectTool('Rectangle')
    await app.drag(
      toScreen({ x: bin.x + 6, y: bin.y - up - 10 }),
      toScreen({ x: bin.x + 16, y: bin.y - up })
    )
    await app.expectShapeCount(shapes)
  }
  await pocketAt(6, 2)
  await pattern({ x: 1, y: 2 })
  await pocketAt(60, 3)
  await pattern({ x: 4, y: 1 })
  const before = await savePatterns(file)
  const [kept, across] = before.patterns
  const pocketOf = (made: SavedPattern): SavedShape =>
    before.shapes.find((shape) => shape.id === made.sourceId)!

  await page.getByRole('button', { name: /^Bin 1/ }).click()
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await page.getByRole('button', { name: 'Split into 2 pieces', exact: true }).click()
  await app.expectBinCount(2)
  const notice = page.locator('[data-sonner-toast]').getByText(/^The pattern of .* was unlocked$/)
  await expect(notice).toHaveText(`The pattern of ${pocketOf(across).metadata?.name} was unlocked`)

  saved = await savePatterns(file)
  expect(saved.patterns.map(({ id, sourceId, axes }) => ({ id, sourceId, axes }))).toEqual([
    { id: kept.id, sourceId: kept.sourceId, axes: kept.axes }
  ])
  const left = saved.groups.find((group) => Math.abs(group.x - bin.x) < 1e-6)!
  expect(saved.shapes.find((shape) => shape.id === kept.sourceId)?.groupId).toBe(left.id)
  // The other's copies are pockets in both pieces.
  const pockets = saved.shapes.filter(({ id, groupId }) => groupId && id !== kept.sourceId)
  expect(new Set(pockets.map((pocket) => pocket.groupId)).size).toBe(2)
  expect(pockets.length).toBeGreaterThanOrEqual(4)

  // One undo brings back the bin exactly as it was.
  await app.menu('Edit', /^Undo/)
  await app.expectBinCount(1)
  expect(await savePatterns(file)).toEqual(before)
  await app.menu('Edit', /^Redo/)
  await app.expectBinCount(2)
  expect(await savePatterns(file)).toEqual(saved)
  expect(app.errors, 'no renderer errors').toEqual([])

  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(file)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectBinCount(2)
  expect(await savePatterns(file)).toEqual(saved)
  expect(app.errors, 'no renderer errors after reopening').toEqual([])
})

test('cut, copy and paste a pattern, and a bin with one', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // Not in app.dir: closing the app removes that, and the file is reopened afterwards.
  const file = test.info().outputPath('paste.gfstudio')
  const selectedRows = page.locator('aside button[aria-pressed="true"]')
  const { bin } = await drawBinWithPocket(file)
  await pattern({ x: 3, y: 1 })
  const before = await savePatterns(file)
  const pocket = before.shapes.find((s) => s.groupId === bin.id)!

  // Cut takes the pocket and its pattern, and a paste puts both back where they were.
  await app.menu('Edit', /^Cut/)
  await app.expectShapeCount(1)
  expect((await savePatterns(file)).patterns).toEqual([])
  await app.menu('Edit', /^Paste/)
  await app.expectShapeCount(2)
  await expect(selectedRows).toHaveText(/^Pattern/)
  let saved = await savePatterns(file)
  const back = saved.shapes.find((s) => s.groupId === bin.id)!
  expect(back.x).toBeCloseTo(pocket.x, 3)
  expect(back.y).toBeCloseTo(pocket.y, 3)
  expect(saved.patterns).toHaveLength(1)
  expect(saved.patterns[0]).toMatchObject({ sourceId: back.id, axes: before.patterns[0].axes })

  // Copied and pasted, it is a second pattern in the bin, of a pocket of its own.
  await app.menu('Edit', /^Copy/)
  await app.menu('Edit', /^Paste/)
  await app.expectShapeCount(3)
  await expect(selectedRows).toHaveText(/^Pattern/)
  saved = await savePatterns(file)
  expect(saved.patterns).toHaveLength(2)
  expect(new Set(saved.patterns.map((p) => p.sourceId)).size).toBe(2)
  expect(saved.shapes.filter((s) => s.groupId === bin.id)).toHaveLength(2)

  // The paste is one step.
  await app.menu('Edit', /^Undo/)
  await app.expectShapeCount(2)
  expect((await savePatterns(file)).patterns).toHaveLength(1)

  // The bin's copy has its own pattern, and a reopened file has both.
  await page.getByRole('button', { name: /^Bin 1/ }).click()
  await app.menu('Edit', /^Copy/)
  await app.menu('Edit', /^Paste/)
  await app.expectBinCount(2)
  saved = await savePatterns(file)
  expect(saved.patterns).toHaveLength(2)
  const pasted = saved.shapes.find((s) => s.groupId !== null && s.groupId !== bin.id)!
  expect(saved.patterns.map((p) => p.sourceId).sort()).toEqual([back.id, pasted.id].sort())
  expect(app.errors, 'no renderer errors').toEqual([])

  await app.close()
  app = await StudioApp.launch()
  await app.stubOpenDialog(file)
  await app.page.getByRole('button', { name: 'Open project' }).click()
  await app.expectBinCount(2)
  expect((await savePatterns(file)).patterns).toEqual(saved.patterns)
  expect(app.errors, 'no renderer errors after reopening').toEqual([])
})
