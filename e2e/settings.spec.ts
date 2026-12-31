import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

test('base unit is locked while the project has bins', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const openGridfinitySettings = async (): Promise<void> => {
    await app.menu('preferences')
    await page.getByRole('tab', { name: 'Gridfinity' }).click()
  }
  // The first number field in the tab is the base unit.
  const baseUnit = page.getByRole('tabpanel').getByRole('spinbutton').first()

  await page.getByRole('button', { name: 'New project' }).click()

  await openGridfinitySettings()
  await expect(baseUnit).toBeEnabled()
  await expect(
    page.getByText('Remove all bins and baseplates to change the base unit.')
  ).toHaveCount(0)
  await page.keyboard.press('Escape')

  await app.addBin(2, 2)
  await app.expectBinCount(1)

  await openGridfinitySettings()
  await expect(baseUnit).toBeDisabled()
  await expect(
    page.getByText('Remove all bins and baseplates to change the base unit.')
  ).toBeVisible()
  await expect(baseUnit).toHaveValue('42')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(baseUnit).toHaveValue('42')
  await page.keyboard.press('Escape')

  // Deleting the bin unlocks it again.
  await app.row('Bin 1').click()
  await app.commandButton('deleteSelected').click()
  await openGridfinitySettings()
  await expect(baseUnit).toBeEnabled()

  expect(app.errors).toEqual([])
})

test('the wheel over a number in Preferences leaves it as it is', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.menu('preferences')
  await page.getByRole('tab', { name: 'Gridfinity' }).click()
  const unitHeight = page.getByRole('tabpanel').getByRole('spinbutton', { name: 'Unit height' })
  await expect(unitHeight).toHaveValue('7')

  // With the keyboard in it, which is when a browser steps a number by the wheel.
  await unitHeight.click()
  await expect(unitHeight).toBeFocused()
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, -100)
  await page.mouse.wheel(0, 100)
  // And without.
  await page.keyboard.press('Tab')
  await expect(unitHeight).not.toBeFocused()
  await unitHeight.hover()
  await page.mouse.wheel(0, -100)
  // The wheel is heard a moment after it turns.
  await page.waitForTimeout(300)
  await expect(unitHeight).toHaveValue('7')
  // The arrow keys still step it, from the value it kept.
  await unitHeight.press('ArrowUp')
  await expect(unitHeight).toHaveValue('8')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('new bins start with the project defaults, and new projects with the saved ones', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const openGridfinitySettings = async (): Promise<void> => {
    await app.menu('preferences')
    await page.getByRole('tab', { name: 'Gridfinity' }).click()
  }
  const panel = page.getByRole('tabpanel')
  const newBinHeight = panel.getByRole('spinbutton', { name: 'Height', exact: true })
  const newBinLip = panel.getByRole('switch', { name: 'Stacking lip' })
  const useForNew = panel.getByRole('button', { name: 'Use for new projects' })
  const addBin = async (): Promise<void> => {
    await app.addBin(1, 1)
  }
  /** Each bin's height and lip, and the project's defaults for new bins, as saved. */
  const saved = async (
    file: string
  ): Promise<{ bins: Array<{ heightUnits: number; hasLip: boolean }>; newBin: unknown }> => {
    const project = (await app.save(join(app.dir, file))) as unknown as {
      gridfinity: { newBin?: unknown }
      layoutSnapshot: { groups: Array<{ metadata: { heightUnits: number; hasLip: boolean } }> }
    }
    return {
      bins: project.layoutSnapshot.groups.map(({ metadata }) => ({
        heightUnits: metadata.heightUnits,
        hasLip: metadata.hasLip
      })),
      newBin: project.gridfinity.newBin
    }
  }

  await page.getByRole('button', { name: 'New project' }).click()

  // A bin starts 3 units high with a lip until the project says otherwise.
  await addBin()
  await app.expectBinCount(1)

  await openGridfinitySettings()
  await expect(newBinHeight).toHaveValue('3')
  await expect(useForNew).toBeDisabled()
  await expect(panel.getByText('New projects start with these settings.')).toBeVisible()
  await newBinHeight.fill('6')
  await newBinLip.click()
  await expect(useForNew).toBeEnabled()
  await expect(panel.getByText('New projects start with different settings.')).toBeVisible()
  await page.keyboard.press('Escape')

  // The next bin has them, the first bin keeps its own, and the project file has both.
  await addBin()
  await app.expectBinCount(2)
  expect(await saved('first.gfstudio')).toEqual({
    bins: [
      { heightUnits: 3, hasLip: true },
      { heightUnits: 6, hasLip: false }
    ],
    newBin: { heightUnits: 6, hasLip: false }
  })

  // Kept as the defaults, a new project starts with them.
  await openGridfinitySettings()
  await useForNew.click()
  await expect(useForNew).toBeDisabled()
  await expect(panel.getByText('New projects start with these settings.')).toBeVisible()
  await page.keyboard.press('Escape')

  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await app.expectBinCount(0)
  await addBin()
  await app.expectBinCount(1)
  expect(await saved('second.gfstudio')).toEqual({
    bins: [{ heightUnits: 6, hasLip: false }],
    newBin: { heightUnits: 6, hasLip: false }
  })

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the user guide and the About dialog open from the Help menu', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()

  // The guide is docs/HELP.md, with its first line as the title.
  await app.menu('userGuide')
  const guide = page.getByRole('dialog', { name: 'Using Gridfinity Studio' })
  await expect(guide.getByRole('heading', { name: 'Draw pockets' })).toBeVisible()
  await expect(
    guide.getByText('Uncheck one in the sidebar to leave it out, or click it in the 3D view.')
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()

  await app.menu('about')
  const about = page.getByRole('dialog', { name: 'Gridfinity Studio', exact: true })
  await expect(about.getByText(/^Version v\d+\.\d+\.\d+/)).toBeVisible()
  await expect(about.getByText('This build doesn’t update itself')).toBeVisible()
  await expect(about.getByText(/Electron \d+\.\d+\.\d+, Chromium /)).toBeVisible()

  // Built with: packages the source imports, one that only comes in through another, the
  // runtime, and the fonts. A row opens to the license text.
  const row = (name: string): ReturnType<typeof about.locator> =>
    about.locator('summary > span').filter({ hasText: new RegExp(`^${name}( |$)`) })
  for (const name of ['react', 'three', 'scheduler', 'electron', 'Inter']) {
    await expect(row(name).first(), name).toBeAttached()
  }
  await expect(
    about.locator('summary > span').filter({ hasText: /^@unstable-studios\// })
  ).toHaveCount(0)
  const react = about
    .locator('details')
    .filter({ has: page.locator('summary > span', { hasText: /^react( |$)/ }) })
  await expect(react.getByText('Permission is hereby granted')).toBeHidden()
  await react.locator('summary').click()
  await expect(react.getByText('Permission is hereby granted')).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the Help menu says where updates stand', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.openMenu('help')

  // The app under test was not installed, so it has no update feed to read. It says so,
  // and offers no check that could not work.
  const status = app.menuItemNamed('This build doesn’t update itself')
  await expect(status).toBeVisible()
  await expect(status).toBeDisabled()
  await expect(app.menuItemNamed(/Check/)).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin larger than the print bed is marked, and can still be made', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const tooBig = 'Larger than the print bed.'
  const choosePrinter = async (name: string): Promise<void> => {
    await app.menu('preferences')
    await page.getByRole('tab', { name: 'Printer' }).click()
    await page.getByRole('combobox', { name: 'Print bed' }).click()
    await page.getByRole('option', { name, exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Print bed' })).toHaveText(name)
    await page.keyboard.press('Escape')
    // Gone, not fading out: it would be in a picture of the canvas.
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  const row = (bin: string): ReturnType<typeof page.getByRole> => app.row(bin)

  // Five units is 209.5 mm, two is 83.5 mm. Five by two fits a 180 mm bed at no angle.
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(5, 2)
  await app.addBin(2, 2)
  await app.expectBinCount(2)

  // What is drawn on the canvas, between the sidebar and the properties and under the top
  // bar. Nothing reads the canvas, so a mark drawn on a bin is told by the picture changing.
  const canvasPicture = async (): Promise<Buffer> => {
    const sidebar = await app.leftPanel.boundingBox()
    const topBar = await app.menuBar.boundingBox()
    if (!sidebar || !topBar) throw new Error('Design is not showing')
    const properties = app.properties
    const window = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const right =
      (await properties.count()) > 0
        ? Math.floor((await properties.boundingBox())!.x) - 8
        : window.width
    const x = Math.ceil(sidebar.x + sidebar.width) + 8
    const y = Math.ceil(topBar.y + topBar.height) + 24
    return page.screenshot({ clip: { x, y, width: right - x, height: window.height - y } })
  }
  const canvasMatches = async (picture: Buffer): Promise<boolean> =>
    (await canvasPicture()).equals(picture)

  // With no bed chosen nothing is marked.
  await expect(page.getByTitle(tooBig)).toHaveCount(0)
  const unmarked = await canvasPicture()
  await expect.poll(() => canvasMatches(unmarked), 'the canvas is still').toBe(true)

  // A 180 mm bed: the large bin does not fit, the small one does.
  await choosePrinter('Bambu Lab A1 mini')
  await expect(row('Bin 1').getByTitle(tooBig)).toBeVisible()
  await expect(row('Bin 2').getByTitle(tooBig)).toHaveCount(0)
  await expect.poll(() => canvasMatches(unmarked), 'the bin is marked on the canvas').toBe(false)

  // Selected, the bin says how big the bed is.
  await row('Bin 1').click()
  await expect(page.getByText(`${tooBig} The bed is 180 × 180 mm.`)).toBeVisible()

  // Preview names the bin and still builds it.
  await app.switchTo('review')
  await expect(page.getByText('Bin 1 is larger than the print bed.')).toBeVisible()
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await app.switchTo('layout')

  // A 256 mm bed takes it. The canvas has changed since the first picture, so the mark going
  // is told from a new one.
  const marked = await canvasPicture()
  await expect.poll(() => canvasMatches(marked), 'the canvas is still').toBe(true)
  await choosePrinter('Bambu Lab A1')
  await expect(page.getByTitle(tooBig)).toHaveCount(0)
  await expect.poll(() => canvasMatches(marked), 'the mark is gone from the canvas').toBe(false)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin larger than the print bed splits into pieces that fit, in one undo step', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'split.gfstudio')
  const tooBig = 'Larger than the print bed.'

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)

  // Calibrate world→screen from a rectangle drawn on empty canvas.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const loose = saved.layoutSnapshot.shapes[0]
  const toScreen = mappingFromDrawnRect(loose, looseFrom, looseTo)
  const bin = saved.layoutSnapshot.groups[0]
  // fx from the left, fy from the top, as fractions of the bin.
  const inBin = (fx: number, fy: number): Point =>
    toScreen({ x: bin.x + bin.width * fx, y: bin.y - bin.height * (1 - fy) })

  // A pocket across the middle of the bin, where the cut will go.
  await app.selectTool('rectangle')
  await app.drag(inBin(0.4, 0.3), inBin(0.6, 0.7))
  await app.expectShapeCount(2)
  saved = await app.save(file)
  const pocket = saved.layoutSnapshot.shapes.find((s) => s.id !== loose.id)!
  expect(pocket.groupId, 'the pocket is in the bin').toBe(bin.id)

  // A 100 × 50 mm bed takes two units across and one deep, so the 2×2 bin is cut in two.
  await app.menu('preferences')
  await page.getByRole('tab', { name: 'Printer' }).click()
  await page.getByRole('combobox', { name: 'Print bed' }).click()
  await page.getByRole('option', { name: 'Custom', exact: true }).click()
  for (const [side, mm] of [
    ['Width', 100],
    ['Depth', 50]
  ] as const) {
    const field = page
      .getByRole('dialog')
      .locator(`xpath=.//span[normalize-space(.)="${side}"]/following-sibling::div[1]`)
    await field.getByRole('button').click()
    await field.locator('input').fill(String(mm))
    await field.locator('input').press('Enter')
    await expect(field.getByRole('button')).toHaveText(`${mm}mm`)
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const binRow = app.row('Bin 1')
  await expect(binRow.getByTitle(tooBig)).toBeVisible()
  await app.selectTool('select')
  await binRow.click()
  await page.getByRole('button', { name: 'Split into 2 pieces that fit' }).click()

  // Two bins where the one was, each with its part of the pocket, and none too big.
  await app.expectBinCount(2)
  await expect(page.getByTitle(tooBig)).toHaveCount(0)
  saved = await app.save(file)
  const pieces = saved.layoutSnapshot.groups
  expect(pieces.map((g) => g.id)).not.toContain(bin.id)
  const parts = saved.layoutSnapshot.shapes.filter((s) => s.id !== loose.id)
  expect(parts, 'the pocket is cut in two').toHaveLength(2)
  expect(parts.map((s) => s.groupId).sort(), 'one part in each piece').toEqual(
    pieces.map((g) => g.id).sort()
  )
  expect(
    saved.layoutSnapshot.shapes.find((s) => s.id === loose.id)?.groupId,
    'a shape outside the bin is left alone'
  ).toBeNull()

  // One undo puts the bin and its pocket back.
  await app.menu('undo')
  await app.expectBinCount(1)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups.map((g) => g.id)).toEqual([bin.id])
  const restored = saved.layoutSnapshot.shapes.find((s) => s.id === pocket.id)
  expect(restored?.groupId, 'the pocket is whole and back in the bin').toBe(bin.id)
  expect(saved.layoutSnapshot.shapes).toHaveLength(2)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin larger than the print bed can be split along cuts placed by hand', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'cuts.gfstudio')
  const cutsPanel = page.getByRole('group', { name: 'Cuts' })
  // A cut field's name is its cut and value: "Vertical cut 1, 2u".
  const cutField = (name: string): ReturnType<typeof page.getByRole> =>
    cutsPanel.getByRole('button', { name: new RegExp(`^${name}, `) })
  const removeButtons = cutsPanel.getByRole('button', { name: /^Remove / })
  const tooMany = (n: number): ReturnType<typeof page.getByText> =>
    page.getByText(
      n === 1
        ? '1 piece is larger than the print bed.'
        : `${n} pieces are larger than the print bed.`
    )

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)

  // Calibrate world→screen from a rectangle drawn on empty canvas.
  const looseFrom = { x: 820, y: 180 }
  const looseTo = { x: 880, y: 230 }
  await app.selectTool('rectangle')
  await app.drag(looseFrom, looseTo)
  await app.expectShapeCount(1)
  let saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], looseFrom, looseTo)
  await app.selectTool('select')

  // Four units by three, on a 100 × 50 mm bed.
  await app.row('Bin 1').click()
  await app.setSize(4, 3)
  saved = await app.save(file)
  const bin = saved.layoutSnapshot.groups[0]
  expect(bin.width).toBeGreaterThan(160)
  // The default grid unit, in mm.
  const unit = 42
  await app.menu('preferences')
  await page.getByRole('tab', { name: 'Printer' }).click()
  await page.getByRole('combobox', { name: 'Print bed' }).click()
  await page.getByRole('option', { name: 'Custom', exact: true }).click()
  for (const [side, mm] of [
    ['Width', 100],
    ['Depth', 50]
  ] as const) {
    const bedField = page
      .getByRole('dialog')
      .locator(`xpath=.//span[normalize-space(.)="${side}"]/following-sibling::div[1]`)
    await bedField.getByRole('button').click()
    await bedField.locator('input').fill(String(mm))
    await bedField.locator('input').press('Enter')
    await expect(bedField.getByRole('button')).toHaveText(`${mm}mm`)
  }
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Placing starts from the cuts that fit. Take them all away to start from none.
  await app.row('Bin 1').click()
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await expect(cutsPanel).toBeVisible()
  await expect(removeButtons.first()).toBeVisible()
  while ((await removeButtons.count()) > 0) await removeButtons.first().click()
  await expect(page.getByRole('button', { name: 'Add a cut to split', exact: true })).toBeDisabled()
  // Its own words say what turns it back on, so it has no line and no tooltip, and it stays
  // where the keyboard reaches it. A press of it splits nothing.
  const noCut = page.getByRole('button', { name: 'Add a cut to split', exact: true })
  await expect(noCut).toHaveAttribute('aria-disabled', 'true')
  await expect(noCut).not.toHaveAttribute('disabled')
  await noCut.focus()
  await expect(noCut).toBeFocused()
  await expect(app.tooltipLines).toHaveCount(0)
  await noCut.click({ force: true })
  await expect(cutsPanel).toBeVisible()
  await expect(noCut).toBeVisible()

  // A vertical cut, added in the middle at 2 and dragged one unit right to 3.
  await page.getByRole('button', { name: 'Add vertical cut', exact: true }).click()
  await expect(cutField('Vertical cut 1')).toHaveText('2u')
  await expect(cutField('Vertical cut 1')).toBeFocused()
  const middle = bin.y - bin.height / 2
  await app.drag(
    toScreen({ x: bin.x + 2 * unit, y: middle }),
    toScreen({ x: bin.x + 3 * unit, y: middle })
  )
  await expect(cutField('Vertical cut 1')).toHaveText('3u')

  // A horizontal cut, added at 1 and typed to 2.
  await page.getByRole('button', { name: 'Add horizontal cut', exact: true }).click()
  await expect(cutField('Horizontal cut 1')).toHaveText('1u')
  await cutField('Horizontal cut 1').click()
  const typed = cutsPanel.getByRole('textbox', { name: 'Horizontal cut 1' })
  await typed.fill('2')
  await typed.press('Enter')
  await expect(cutField('Horizontal cut 1')).toHaveText('2u')
  // The 3 × 2 and 3 × 1 pieces are too wide for the bed.
  await expect(tooMany(2)).toBeVisible()

  // Nothing has changed yet: the bin is whole.
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups.map((g) => g.id)).toEqual([bin.id])

  // Splitting is one step, named for the bin, into the pieces placed.
  await page.getByRole('button', { name: 'Split into 4 pieces', exact: true }).click()
  await app.expectBinCount(4)
  await expect(cutsPanel).toHaveCount(0)
  saved = await app.save(file)
  const pieces = saved.layoutSnapshot.groups
    .map((g) => ({
      x: Math.round((g.x - bin.x) / unit),
      y: Math.round((bin.y - g.y) / unit),
      w: g.metadata?.widthUnits,
      d: g.metadata?.depthUnits
    }))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  // In units from the bin's lower-left corner, X right and Y up.
  expect(pieces).toEqual([
    { x: 0, y: 0, w: 3, d: 2 },
    { x: 3, y: 0, w: 1, d: 2 },
    { x: 0, y: 2, w: 3, d: 1 },
    { x: 3, y: 2, w: 1, d: 1 }
  ])
  await app.historyButton.click()
  await expect(app.historySteps.first()).toHaveText('Split Bin 1')
  // The list opens over the properties: close it to get at them again.
  await page.getByRole('button', { name: 'Close history' }).click()
  await app.menu('undo')
  await app.expectBinCount(1)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups.map((g) => g.id)).toEqual([bin.id])

  // Cancel and Esc leave the bin as it is.
  await app.row('Bin 1').click()
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await expect(cutsPanel).toBeVisible()
  await cutsPanel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(cutsPanel).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Place cuts', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await expect(cutsPanel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cutsPanel).toHaveCount(0)
  await app.expectBinCount(1)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin can be split along cuts placed by hand with no print bed set', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'no-bed.gfstudio')
  const cutsPanel = page.getByRole('group', { name: 'Cuts' })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await app.row('Bin 1').click()
  await app.setSize(3, 2)
  let saved = await app.save(file)
  const bin = saved.layoutSnapshot.groups[0]
  // The default grid unit, in mm.
  const unit = 42

  // No printer is set: nothing is too big, so there is no split that fits, only cuts by hand.
  await expect(page.getByRole('button', { name: /pieces that fit$/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await expect(cutsPanel).toBeVisible()
  // It starts with one cut across the middle of the longer side, the width.
  await expect(cutsPanel.getByRole('button', { name: /^Vertical cut 1, / })).toHaveText('1u')
  await expect(cutsPanel.getByRole('button', { name: /^Horizontal cut/ })).toHaveCount(0)
  await expect(page.getByText(/larger than the print bed/)).toHaveCount(0)

  await page.getByRole('button', { name: 'Split into 2 pieces', exact: true }).click()
  await app.expectBinCount(2)
  saved = await app.save(file)
  const pieces = saved.layoutSnapshot.groups
    .map((g) => ({
      x: Math.round((g.x - bin.x) / unit),
      y: Math.round((bin.y - g.y) / unit),
      w: g.metadata?.widthUnits,
      d: g.metadata?.depthUnits
    }))
    .sort((a, b) => a.x - b.x)
  // In units from the bin's lower-left corner.
  expect(pieces).toEqual([
    { x: 0, y: 0, w: 1, d: 2 },
    { x: 1, y: 0, w: 2, d: 2 }
  ])

  // One undo puts the bin back.
  await app.menu('undo')
  await app.expectBinCount(1)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups.map((g) => g.id)).toEqual([bin.id])

  // The wheel over a cut zooms the canvas, and a pinch there is kept from zooming the window.
  await app.row('Bin 1').click()
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  const grip = page.locator('line[data-cut="x1"]')
  // The cut runs from the bin's top to its bottom, so its end moves as the canvas zooms.
  const bottomBefore = Number(await grip.getAttribute('y2'))
  const box = (await grip.boundingBox())!
  const onCut = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  // The wheel lands on the cut itself, not on the canvas beside it.
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-cut'),
      onCut
    )
  ).toBe('x1')
  await page.mouse.move(onCut.x, onCut.y)
  await page.mouse.wheel(0, -200)
  await expect.poll(async () => Number(await grip.getAttribute('y2'))).not.toBe(bottomBefore)
  const pinchKept = await grip.evaluate(
    (line) =>
      !line.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -10 })
      )
  )
  expect(pinchKept, 'a pinch over a cut is not left to zoom the window').toBe(true)
  await page.keyboard.press('Escape')
  await expect(cutsPanel).toHaveCount(0)

  // In a bin one unit wide, taking away its only cut leaves the Add that still works focused.
  await app.row('Bin 1').click()
  await app.setSize(1, 3)
  saved = await app.save(file)
  expect(saved.layoutSnapshot.groups[0].metadata).toMatchObject({ widthUnits: 1, depthUnits: 3 })
  await page.getByRole('button', { name: 'Place cuts', exact: true }).click()
  await cutsPanel.getByRole('button', { name: /^Remove / }).click()
  await expect(cutsPanel.getByRole('button', { name: /^Remove / })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add vertical cut', exact: true })).toBeDisabled()
  // On a row of its own, so what turns it back on is the line under it, and no tooltip.
  const addVertical = page.getByRole('button', { name: 'Add vertical cut', exact: true })
  await app.expectDimmed(addVertical, 'Make the bin wider to add a vertical cut.')
  await expect(cutsPanel.getByText('Make the bin wider to add a vertical cut.')).toBeVisible()
  await expect(cutsPanel.getByText(/to add a horizontal cut/)).toHaveCount(0)
  await addVertical.hover()
  await expect(addVertical).toHaveAttribute('aria-disabled', 'true')
  await expect(app.tooltipLines).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add horizontal cut', exact: true })).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})
