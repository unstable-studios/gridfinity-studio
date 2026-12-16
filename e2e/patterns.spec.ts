import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { SavedProject, SavedShape } from './app'

interface SavedPattern {
  id: string
  sourceId: string
  axes: Array<{
    direction: { x: number; y: number }
    count: number
    spacing: { mode: string; value: number; measure: string }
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
