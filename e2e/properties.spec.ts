import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** How many steps History lists. */
const stepCount = async (): Promise<number> => {
  await app.historyButton.click()
  const count = await app.historySteps.count()
  await app.historyButton.click()
  await expect(app.history).toHaveCount(0)
  return count
}

/** Less than the 4 s a notice stays up when nothing takes it down. */
const GONE_AT_ONCE = 1500

const BINS_ONLY = 'Only bins have these. Select only bins to change them.'
const SHAPES_ONLY = 'Only shapes have these. Select only shapes to change them.'
const DEPTH_ONLY =
  'Only pockets in a bin have a depth and top edge. Select only those, or move the others into a bin.'

test('the properties of the selection open beside the canvas, for one item or several', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'properties.gfstudio')
  const properties = app.properties
  const row = (name: string): ReturnType<typeof page.getByRole> => app.row(name)
  const field = (label: string): ReturnType<typeof page.locator> => app.propertyField(label)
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
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await expect(properties).toBeVisible()
  await expect(app.sectionTitle('binProperties')).toBeVisible()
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
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await row('Bin 1').click()
  await row('Bin 2').click({ modifiers: [toggle] })
  await expect(properties.getByText('2 bins selected')).toBeVisible()
  await expect(binH.getByRole('button')).toHaveText('Mixed')
  await app.dragField(binH.getByRole('button'), 4)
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
  await app.dragField(binH.getByRole('button'), -4)
  await app.dragField(binH.getByRole('button'), -4)
  await expect
    .poll(async () => binNamed(await app.save(file), 'Bin 1').metadata?.heightUnits)
    .toBe(height)
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'Bin 2 stays at 1').toBe(1)
  // A step for each drag: the two drags and the typed height.
  for (let i = 0; i < 3; i++) await app.menu('undo')
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'undone, Bin 1').toBe(height + 2)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'undone, Bin 2').toBe(height)

  // ── A loose rectangle to find the canvas by, and a pocket in Bin 1. ──
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  const bin1 = binNamed(saved, 'Bin 1')
  await app.selectTool('rectangle')
  await app.drag(
    toScreen({ x: bin1.x + bin1.width * 0.3, y: bin1.y - bin1.height * 0.7 }),
    toScreen({ x: bin1.x + bin1.width * 0.6, y: bin1.y - bin1.height * 0.4 })
  )
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocket = saved.layoutSnapshot.shapes.find((shape) => shape.groupId === bin1.id)!
  expect(pocket, 'the pocket is in Bin 1').toBeDefined()
  await app.selectTool('select')

  // ── Selecting from the keyboard keeps the keyboard on the row. ──
  await row('Bin 2').focus()
  await page.keyboard.press('Enter')
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  await expect(row('Bin 2'), 'focus stays on the row').toBeFocused()

  // ── A bin and a pocket: the name is shared, the rest is disabled with a note. ──
  await row('Rectangle 2').click({ modifiers: [toggle] })
  await expect(properties.getByText('2 items selected')).toBeVisible()
  const name = properties.getByRole('textbox', { name: 'Name' })
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder', 'Mixed')
  await expect(name).toBeEnabled()
  const binFields = app.propertyGroup('bins')
  const shapeFields = app.propertyGroup('shapes')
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
  // A field that is disabled is not dragged, and the pointer over it says so.
  await expect(binH.getByRole('button')).toHaveCSS('cursor', 'default')
  await app.dragField(binH.getByRole('button'), 12)
  saved = await app.save(file)
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'not dragged').toBe(height + 2)
  expect(binNamed(saved, 'Bin 2').metadata?.heightUnits, 'not dragged').toBe(height)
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
  // The History list opens under the properties, which are tall with a bin selected and end
  // above it: its newest step and Close can be clicked.
  await app.historyButton.click()
  const history = app.history
  expect(await app.historySteps.count(), 'more steps than fit').toBeGreaterThan(8)
  const listBox = (await app.historyList.boundingBox())!
  const historyBox = (await history.boundingBox())!
  const propsBox = (await app.properties.boundingBox())!
  expect(
    listBox.x < propsBox.x + propsBox.width && propsBox.x < listBox.x + listBox.width,
    'the list is under the properties'
  ).toBe(true)
  expect(propsBox.y + propsBox.height, 'which end above it').toBeLessThanOrEqual(historyBox.y)
  const newest = app.historySteps.first()
  await expect(newest).toHaveText('Rename 2 items')
  await newest.click()
  await history.getByRole('button', { name: 'Close history' }).click()
  await expect(history).toHaveCount(0)

  // ── Two shapes, one in no bin: they share X and Y, and only the pocket has a depth. ──
  await row('Rectangle 1').click()
  // The pocket named Tools is under Bin 1, so its row comes before that of the bin named Tools.
  await row('Tools')
    .first()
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
  await app.menu('undo')
  saved = await app.save(file)
  expect(saved.layoutSnapshot.shapes).toEqual(beforeWidth.layoutSnapshot.shapes)

  // ── Nothing selected: the properties close. ──
  await page.mouse.click(900, 300)
  await expect(app.selectedRows).toHaveCount(0)
  await expect(properties).toHaveCount(0)

  // One undo takes back the rename of both, and nothing before it.
  await app.menu('undo')
  saved = await app.save(file)
  expect(nameOf(saved, bin2Id), 'undo gives the bin its name back').toBe('Bin 2')
  expect(nameOf(saved, pocket.id), 'and the pocket').toBe('Rectangle 2')
  expect(binNamed(saved, 'Bin 1').metadata?.heightUnits, 'the height edit stays').toBe(height + 2)
  await expect(properties, 'undo selects nothing').toHaveCount(0)

  // ── Deleting from the properties by keyboard leaves the keyboard in the sidebar. ──
  await row('Bin 2').click()
  await properties.getByRole('button', { name: app.commandName('deleteSelected') }).focus()
  await page.keyboard.press('Enter')
  await app.expectBinCount(1)
  await expect(properties).toHaveCount(0)
  const focusInSidebar = await app.leftPanel.evaluate((panel) =>
    panel.contains(document.activeElement)
  )
  expect(focusInSidebar, 'focus goes to the sidebar, not lost').toBe(true)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a number in the properties changes by a drag on it, and never by the wheel', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'drag-a-field.gfstudio')
  /** The bin's width, in grid units, as a save writes it. */
  const widthUnits = async (): Promise<unknown> =>
    (await app.save(file)).layoutSnapshot.groups[0].metadata?.widthUnits
  const steps = stepCount

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  const width = app.properties.getByRole('button', { name: /^Width, / })
  const typing = app.properties.getByRole('textbox', { name: 'Width', exact: true })
  await expect(width).toHaveAccessibleName('Width, 2u')
  await expect(width, 'the pointer says the value can be dragged').toHaveCSS('cursor', 'ew-resize')
  const before = await steps()

  // ── A drag on the value: a unit for every 4 pixels, shown as it goes, and one step to undo ──
  const at = await app.pressField(width)
  for (const [by, units] of [
    [4, 3],
    [8, 4],
    [12, 5]
  ]) {
    // prettier-ignore
    await page.mouse.move(at.x + by, at.y)
    await expect(width).toHaveAccessibleName(`Width, ${units}u`)
  }
  await page.mouse.up()
  await expect(typing, 'a drag does not open the field').toHaveCount(0)
  expect(await widthUnits()).toBe(5)
  expect(await steps(), 'the whole drag is one step').toBe(before + 1)
  await app.menu('undo')
  expect(await widthUnits(), 'one undo takes it all back').toBe(2)
  await app.menu('redo')
  expect(await widthUnits()).toBe(5)
  // Undo and redo select nothing: select the bin again.
  await app.row('Bin 1').click()
  await expect(width).toHaveAccessibleName('Width, 5u')

  // ── The same from the label, to the left ──
  await app.dragField(app.properties.locator('xpath=.//span[normalize-space(.)="W"]').first(), -8)
  await expect(width).toHaveAccessibleName('Width, 3u')
  expect(await widthUnits()).toBe(3)
  expect(await steps()).toBe(before + 2)

  // ── Esc in the middle of a drag puts the value back, and nothing is recorded ──
  const held = await app.pressField(width)
  await page.mouse.move(held.x + 20, held.y, { steps: 5 })
  await expect(width).toHaveAccessibleName('Width, 8u')
  await page.keyboard.press('Escape')
  await expect(width).toHaveAccessibleName('Width, 3u')
  await page.mouse.move(held.x + 40, held.y, { steps: 5 })
  await page.mouse.up()
  await expect(width, 'the rest of the drag changes nothing').toHaveAccessibleName('Width, 3u')
  await expect(app.selectedRows, 'Esc went to the drag, not to the selection').toHaveCount(1)
  await expect(typing).toHaveCount(0)
  expect(await widthUnits()).toBe(3)
  expect(await steps(), 'no step').toBe(before + 2)

  // ── A press that is let go where it was, or within 3 pixels, opens the field for typing ──
  const pressed = await app.pressField(width)
  await page.mouse.move(pressed.x + 2, pressed.y)
  await page.mouse.up()
  await expect(typing).toBeFocused()
  await expect(typing).toHaveValue('3')
  await expect(typing, 'an open field has the text pointer').toHaveCSS('cursor', 'text')

  // ── The wheel over a field leaves it as it is, open or not ──
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, -100)
  await expect(typing).toHaveValue('3')
  await page.keyboard.press('Escape')
  await expect(typing).toHaveCount(0)
  await width.hover()
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, 100)
  await page.mouse.wheel(0, 100)
  // Longer than a field waits for the arrow keys to go still.
  await page.waitForTimeout(700)
  await expect(width).toHaveAccessibleName('Width, 3u')
  expect(await widthUnits()).toBe(3)
  expect(await steps(), 'the wheel is no step').toBe(before + 2)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a drag on a bin’s size works out each step from the layout it began with', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'drag-a-size.gfstudio')
  const layout = async (): Promise<SavedProject['layoutSnapshot']> =>
    (await app.save(file)).layoutSnapshot
  /** Bin 1: where it is and how wide, in grid units. */
  const bin1 = async (): Promise<{ x: number; wide: unknown }> => {
    const bin = (await layout()).groups.find((group) => group.metadata?.name === 'Bin 1')!
    return { x: bin.x, wide: bin.metadata?.widthUnits }
  }
  const moved = page.getByText('Bin 1 moved to make room')
  const width = app.properties.getByRole('button', { name: /^Width, / })

  // Two 1×1 bins with a unit between them. Three wide, the first has to move to the left.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.row('Bin 1').click()
  await expect(width).toHaveAccessibleName('Width, 1u')
  const start = await layout()
  const startX = (await bin1()).x
  const before = await stepCount()

  // ── Out and back: the bin that moved to make room is where it was, and nothing is recorded ──
  let at = await app.pressField(width)
  await page.mouse.move(at.x + 8, at.y, { steps: 2 })
  await expect(width).toHaveAccessibleName('Width, 3u')
  await expect(moved).toBeVisible()
  await page.mouse.move(at.x, at.y, { steps: 2 })
  await expect(width).toHaveAccessibleName('Width, 1u')
  // The notice goes with the move it told of, well before it would by itself.
  await expect(moved).toHaveCount(0, { timeout: GONE_AT_ONCE })
  await page.mouse.up()
  expect(await layout(), 'the layout it began with').toEqual(start)
  expect(await stepCount(), 'no step').toBe(before)

  // ── Out and Esc: the same ──
  at = await app.pressField(width)
  await page.mouse.move(at.x + 8, at.y, { steps: 2 })
  await expect(width).toHaveAccessibleName('Width, 3u')
  await expect(moved).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(width).toHaveAccessibleName('Width, 1u')
  await expect(moved).toHaveCount(0, { timeout: GONE_AT_ONCE })
  await page.mouse.up()
  expect(await layout()).toEqual(start)
  expect(await stepCount(), 'no step').toBe(before)
  await expect(app.selectedRows, 'the bin stays selected throughout').toHaveText([/^Bin 1/])

  // ── Two wide by way of three is two wide: it grows where it stands, as it would at once ──
  at = await app.pressField(width)
  await page.mouse.move(at.x + 8, at.y, { steps: 2 })
  await expect(width).toHaveAccessibleName('Width, 3u')
  await page.mouse.move(at.x + 4, at.y)
  await expect(width).toHaveAccessibleName('Width, 2u')
  await page.mouse.up()
  expect(await bin1()).toEqual({ x: startX, wide: 2 })
  expect(await stepCount(), 'one step').toBe(before + 1)

  // ── A command given by a key during a drag ends the drag, and is a step of its own ──
  await page.keyboard.press('ControlOrMeta+c')
  at = await app.pressField(width)
  await page.mouse.move(at.x - 4, at.y)
  await expect(width).toHaveAccessibleName('Width, 1u')
  await page.keyboard.press('ControlOrMeta+v')
  await app.expectBinCount(3)
  // The rest of the press does nothing more.
  await page.mouse.move(at.x + 40, at.y, { steps: 5 })
  await page.mouse.up()
  expect(await bin1()).toEqual({ x: startX, wide: 1 })
  expect(await stepCount(), 'the size and the paste are a step each').toBe(before + 3)
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectBinCount(2)
  expect(await bin1(), 'the first undo takes back only the paste').toEqual({ x: startX, wide: 1 })
  await page.keyboard.press('ControlOrMeta+z')
  expect(await bin1(), 'and the second the size').toEqual({ x: startX, wide: 2 })

  // ── So is a command chosen right after an arrow key stepped the size ──
  await app.row('Bin 1').click()
  await width.click()
  await page.keyboard.press('ArrowDown')
  await app.row('Bin 1').click({ button: 'right' })
  await app.menuItem('duplicate', { exact: true }).click()
  await app.expectBinCount(3)
  expect(await bin1()).toEqual({ x: startX, wide: 1 })
  expect(await stepCount(), 'a step each again').toBe(before + 3)
  await page.keyboard.press('ControlOrMeta+z')
  await app.expectBinCount(2)
  expect(await bin1()).toEqual({ x: startX, wide: 1 })

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin dragged wider than it has room for stops at the widest that fits', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'walled-in.gfstudio')
  const width = app.properties.getByRole('button', { name: /^Width, / })
  const noRoom = page.getByText('Not enough room to resize')
  const widthUnits = async (): Promise<unknown> =>
    (await app.save(file)).layoutSnapshot.groups.find((bin) => bin.metadata?.name === 'Bin 1')
      ?.metadata?.widthUnits

  // A 2×2 bin walled in on every side but for two units to its right: it has room to be four
  // wide and no wider, where it stands or anywhere near.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.save(file)
  const project = JSON.parse(await readFile(file, 'utf8')) as SavedProject
  const [bin] = project.layoutSnapshot.groups
  const unit = bin.width / 2
  const wall = (name: string, column: number, row: number, wide: number, deep: number): void => {
    project.layoutSnapshot.groups.push({
      ...structuredClone(bin),
      id: name,
      x: bin.x + column * unit,
      y: bin.y + row * unit,
      width: wide * unit,
      height: deep * unit,
      metadata: { ...bin.metadata, name, widthUnits: wide, depthUnits: deep }
    })
  }
  wall('West', -10, 10, 10, 20)
  wall('East', 4, 10, 10, 20)
  wall('North', 0, -2, 4, 9)
  wall('South', 0, 10, 4, 9)
  await writeFile(file, JSON.stringify(project))
  await app.stubOpenDialog(file)
  await app.menu('openProject')
  await app.expectBinCount(5)
  await app.row('Bin 1').click()
  await expect(width).toHaveAccessibleName('Width, 2u')
  const before = await stepCount()

  // ── Dragged out to six wide, it holds at four, and says why ──
  let at = await app.pressField(width)
  await page.mouse.move(at.x + 8, at.y, { steps: 2 })
  await expect(width).toHaveAccessibleName('Width, 4u')
  await expect(noRoom, 'four wide fits').toHaveCount(0)
  await page.mouse.move(at.x + 12, at.y)
  await expect(width, 'not back to the two it began with').toHaveAccessibleName('Width, 4u')
  await expect(noRoom).toBeVisible()
  await expect(page.getByText('East is in the way. Move it, then try again.')).toBeVisible()
  await page.mouse.move(at.x + 16, at.y)
  await expect(width).toHaveAccessibleName('Width, 4u')
  await expect(noRoom, 'one notice, not one for each size').toHaveCount(1)

  // ── Esc puts the bin back, and the notice goes with the size it was about ──
  await page.keyboard.press('Escape')
  await expect(width).toHaveAccessibleName('Width, 2u')
  await expect(noRoom).toHaveCount(0, { timeout: GONE_AT_ONCE })
  await page.mouse.up()
  expect(await widthUnits()).toBe(2)
  expect(await stepCount(), 'no step').toBe(before)

  // ── Back within its room the notice goes too, and what is let go is one step ──
  at = await app.pressField(width)
  await page.mouse.move(at.x + 16, at.y, { steps: 4 })
  await expect(width).toHaveAccessibleName('Width, 4u')
  await expect(noRoom).toBeVisible()
  await page.mouse.move(at.x + 4, at.y)
  await expect(width).toHaveAccessibleName('Width, 3u')
  await expect(noRoom).toHaveCount(0, { timeout: GONE_AT_ONCE })
  await page.mouse.move(at.x + 20, at.y, { steps: 4 })
  await page.mouse.up()
  await expect(width).toHaveAccessibleName('Width, 4u')
  expect(await widthUnits()).toBe(4)
  expect(await stepCount(), 'one step').toBe(before + 1)

  // ── The arrow keys stop there as well ──
  await page.keyboard.press('ControlOrMeta+z')
  // An undo leaves nothing selected.
  await app.row('Bin 1').click()
  await expect(width).toHaveAccessibleName('Width, 2u')
  await width.click()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(width).toHaveAccessibleName('Width, 4u')
  expect(await widthUnits()).toBe(4)

  expect(app.errors, 'no renderer errors').toEqual([])
})
