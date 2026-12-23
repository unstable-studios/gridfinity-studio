import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

const BINS_ONLY = 'Only bins have these. Select only bins to change them.'
const SHAPES_ONLY = 'Only shapes have these. Select only shapes to change them.'
const DEPTH_ONLY =
  'Only pockets in a bin have a depth and top edge. Select only those, or move the others into a bin.'

test('the properties of the selection open beside the canvas, for one item or several', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'properties.gfstudio')
  const properties = page.getByRole('region', { name: 'Properties' })
  const row = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('complementary').getByRole('button', { name: new RegExp(`^${name}`) })
  const field = (label: string): ReturnType<typeof page.locator> =>
    properties.locator(`xpath=.//span[normalize-space(.)="${label}"]/following-sibling::div[1]`)
  const toggle = process.platform === 'darwin' ? 'Meta' : 'Control'
  const binNamed = (
    saved: SavedProject,
    name: string
  ): SavedProject['layoutSnapshot']['groups'][0] =>
    saved.layoutSnapshot.groups.find((bin) => bin.metadata?.name === name)!

  await page.getByRole('button', { name: 'New project' }).click()
  await expect(properties, 'nothing selected, no properties').toHaveCount(0)

  // ── One bin: adding it selects it, and its properties open with nothing moved. ──
  const canvasBefore = await page.locator('canvas').first().boundingBox()
  await page.getByRole('button', { name: '2×2', exact: true }).first().click()
  await app.expectBinCount(1)
  await expect(properties).toBeVisible()
  await expect(properties.getByText('Bin properties')).toBeVisible()
  expect(await page.locator('canvas').first().boundingBox(), 'the canvas stays put').toEqual(
    canvasBefore
  )

  // Edit its height there. Its H is the first H: a pocket's size has one too.
  const binH = field('H').first()
  let saved = await app.save(file)
  const height = saved.layoutSnapshot.groups[0].metadata!.heightUnits!
  // A few typed on the way, so History has more steps than fit beside the properties.
  for (const units of [height + 1, height + 4, height + 3, height + 2]) {
    await binH.getByRole('button').click()
    await binH.locator('input').fill(String(units))
    await binH.locator('input').press('Enter')
    await expect(binH.getByRole('button'), 'Enter leaves the keyboard on the field').toBeFocused()
  }
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups[0].metadata?.heightUnits, 'typed height').toBe(height + 2)

  // ── Two bins of different heights: a step moves each by one, as one undo step. ──
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await app.expectBinCount(2)
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: [toggle] })
  await expect(properties.getByText('2 bins selected')).toBeVisible()
  await expect(binH.getByRole('button')).toHaveText('Mixed')
  await binH.getByRole('button').hover()
  await page.mouse.wheel(0, -100)
  await expect(binH.getByRole('button')).toHaveText('Mixed')
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'Bin 1 one higher').toBe(height + 3)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'Bin 2 one higher').toBe(height + 1)

  // Undo from the keyboard, in the properties: both go back, the properties close, and the
  // keyboard goes back to the row it was on before.
  await row('Bin 2').focus()
  await binH.getByRole('button').focus()
  await page.keyboard.press(`${toggle}+z`)
  await expect(properties).toHaveCount(0)
  await expect(row('Bin 2'), 'focus goes back to the row').toBeFocused()
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'undo, Bin 1').toBe(height + 2)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'undo, Bin 2').toBe(height)

  // ── A bin at the lowest height doesn't hold the others back: each stops at its own. ──
  await row('Bin 2').click()
  await binH.getByRole('button').click()
  await binH.locator('input').fill('1')
  await binH.locator('input').press('Enter')
  await row('Bin 1').click({ modifiers: [toggle] })
  await expect(properties.getByText('2 bins selected')).toBeVisible()
  await binH.getByRole('button').hover()
  await page.mouse.wheel(0, 100)
  await page.mouse.wheel(0, 100)
  await expect
    .poll(async () => binNamed(await app.save(file), 'Bin 1').metadata?.heightUnits)
    .toBe(height)
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'Bin 2 stays at 1').toBe(1)
  // A step at a time for bins: two steps and the typed height.
  for (let i = 0; i < 3; i++) await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'undone, Bin 1').toBe(height + 2)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'undone, Bin 2').toBe(height)

  // ── A loose rectangle to find the canvas by, and a pocket in Bin 1. ──
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('Rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  const bin1 = binNamed(saved, 'Bin 1')
  await app.selectTool('Rectangle')
  await app.drag(
    toScreen({ x: bin1.x + bin1.width * 0.3, y: bin1.y - bin1.height * 0.7 }),
    toScreen({ x: bin1.x + bin1.width * 0.6, y: bin1.y - bin1.height * 0.4 })
  )
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocket = saved.layoutSnapshot.shapes.find((shape) => shape.groupId === bin1.id)!
  expect(pocket, 'the pocket is in Bin 1').toBeDefined()
  await app.selectTool('Select')

  // ── Selecting from the keyboard keeps the keyboard on the row. ──
  await row('Bin 2').focus()
  await page.keyboard.press('Enter')
  await expect(properties.getByText('Bin properties')).toBeVisible()
  await expect(row('Bin 2'), 'focus stays on the row').toBeFocused()

  // ── A bin and a pocket: the name is shared, the rest is disabled with a note. ──
  await row('Rectangle 2').click({ modifiers: [toggle] })
  await expect(properties.getByText('2 items selected')).toBeVisible()
  const name = properties.getByRole('textbox', { name: 'Name' })
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', 'Mixed')
  await expect(name).toBeEnabled()
  const binFields = properties.getByRole('group', { name: 'Bins' })
  const shapeFields = properties.getByRole('group', { name: 'Shapes' })
  await expect(binFields).toHaveAccessibleDescription(BINS_ONLY)
  await expect(shapeFields).toHaveAccessibleDescription(SHAPES_ONLY)
  await expect(properties.getByText(BINS_ONLY)).toBeVisible()
  await expect(properties.getByText(SHAPES_ONLY)).toBeVisible()
  await expect(
    binFields.getByRole('switch', { name: 'Stacking lip' }),
    'a bin field'
  ).toBeDisabled()
  await expect(binFields.getByRole('switch', { name: 'Hollow' }), 'a bin field').toBeDisabled()
  await expect(binH.getByRole('button'), 'height is a bin field').toBeDisabled()
  await expect(field('X').getByRole('button'), 'X is a shape field').toBeDisabled()
  await expect(shapeFields.getByRole('switch', { name: 'Auto' })).toBeDisabled()

  // Rename both at once: one step, named for both.
  await name.fill('Tools')
  await name.press('Enter')
  saved = await app.save(file)
  const bin2Id = saved.layoutSnapshot.groups.find((bin) => bin.id !== bin1.id)!.id
  const nameOf = (s: SavedProject, id: string): unknown =>
    (s.layoutSnapshot.groups.find((bin) => bin.id === id) ??
      s.layoutSnapshot.shapes.find((shape) => shape.id === id))!.metadata?.name
  expect(nameOf(saved, bin2Id), 'the bin takes the name').toBe('Tools')
  expect(nameOf(saved, pocket.id), 'the pocket takes the name').toBe('Tools')
  expect(nameOf(saved, bin1.id), 'Bin 1 was not selected').toBe('Bin 1')
  // The History list opens over the properties, which are tall with a bin selected: its
  // newest step and Close can be clicked.
  await page.getByRole('button', { name: 'History', exact: true }).click()
  const history = page.getByRole('region', { name: 'History' })
  expect(await history.locator('ol button').count(), 'more steps than fit').toBeGreaterThan(8)
  const listBox = (await history.locator('ol').boundingBox())!
  const propsBox = (await page.getByRole('region', { name: 'Properties' }).boundingBox())!
  expect(
    listBox.x < propsBox.x + propsBox.width &&
      propsBox.x < listBox.x + listBox.width &&
      listBox.y < propsBox.y + propsBox.height &&
      propsBox.y < listBox.y + listBox.height,
    'the list reaches over the properties'
  ).toBe(true)
  const newest = history.locator('ol button').first()
  await expect(newest).toHaveText('Rename 2 items')
  await newest.click()
  await history.getByRole('button', { name: 'Close history' }).click()
  await expect(history).toHaveCount(0)

  // ── Two shapes, one in no bin: they share X and Y, and only the pocket has a depth. ──
  await row('Rectangle 1').click()
  await row('Tools')
    .last()
    .click({ modifiers: [toggle] })
  await expect(properties.getByText('2 shapes selected')).toBeVisible()
  await expect(field('X').getByRole('button')).toBeEnabled()
  await expect(properties.getByText(DEPTH_ONLY)).toBeVisible()
  await expect(properties.getByRole('switch', { name: 'Auto' })).toBeDisabled()
  await expect(properties.getByRole('switch', { name: 'Auto' })).toHaveAccessibleDescription(
    DEPTH_ONLY
  )
  await expect(
    properties.getByRole('radiogroup', { name: 'Top edge' })
  ).toHaveAccessibleDescription(DEPTH_ONLY)

  // Escape gives up a number being typed: nothing changes, and the keyboard stays on the field.
  const width = (): ReturnType<typeof page.getByRole> =>
    properties.getByRole('button', { name: /^Width, / })
  await width().click()
  await properties.getByRole('textbox', { name: 'Width' }).fill('11')
  await properties.getByRole('textbox', { name: 'Width' }).press('Escape')
  await expect(properties, 'Escape in the field leaves the properties open').toBeVisible()
  await expect(width()).toBeFocused()
  const beforeWidth = await app.save(file)
  expect(beforeWidth.layoutSnapshot.shapes.map((shape) => shape.width)).not.toContain(11)

  // A width typed for both: each takes it, in one undo step.
  await width().click()
  await properties.getByRole('textbox', { name: 'Width' }).fill('11')
  await properties.getByRole('textbox', { name: 'Width' }).press('Enter')
  await expect(width()).toHaveAccessibleName('Width, 11.0mm')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes.map((shape) => shape.width)).toEqual([11, 11])
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes).toEqual(beforeWidth.layoutSnapshot.shapes)

  // ── Nothing selected: the properties close. ──
  await page.mouse.click(900, 300)
  await expect(page.getByRole('complementary').locator('button[aria-pressed="true"]')).toHaveCount(
    0
  )
  await expect(properties).toHaveCount(0)

  // One undo takes back the rename of both, and nothing before it.
  await app.menu('Edit', /^Undo/)
  saved = await app.save(file)
  expect(nameOf(saved, bin2Id), 'undo gives the bin its name back').toBe('Bin 2')
  expect(nameOf(saved, pocket.id), 'and the pocket').toBe('Rectangle 2')
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'the height edit stays').toBe(height + 2)
  await expect(properties, 'undo selects nothing').toHaveCount(0)

  // ── Deleting from the properties by keyboard leaves the keyboard in the sidebar. ──
  await row('Bin 2').click()
  await properties.getByRole('button', { name: 'Delete selected' }).focus()
  await page.keyboard.press('Enter')
  await app.expectBinCount(1)
  await expect(properties).toHaveCount(0)
  const focusInSidebar = await page.evaluate(
    () => document.querySelector('aside')?.contains(document.activeElement) ?? false
  )
  expect(focusInSidebar, 'focus goes to the sidebar, not lost').toBe(true)

  expect(app.errors, 'no renderer errors').toEqual([])
})
