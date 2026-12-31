import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point, RailButtonId, WorldToScreen } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

const POCKET_TOOLS = ['rectangle', 'circle', 'polygon'] as const

/** Draw a pocket 30 px square around a place on the canvas. */
async function drawPocket(at: Point): Promise<void> {
  await app.selectTool('rectangle')
  await app.drag({ x: at.x - 15, y: at.y - 15 }, { x: at.x + 15, y: at.y + 15 })
}

/**
 * A new project with a bin of 2 by 2 and a rectangle in no bin, which is how places on screen
 * are found from the saved file. Rectangle 1 is the loose one.
 */
async function startWithABin(): Promise<WorldToScreen> {
  app = await StudioApp.launch()
  await app.page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  const [from, to] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const saved = await app.save(join(app.dir, 'rail.gfstudio'))
  expect(saved.layoutSnapshot.shapes[0].groupId, 'the rectangle is in no bin').toBeNull()
  return mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
}

test('the tool rail holds the tools that fit what is selected, and More the rest', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'rail.gfstudio')
  await page.getByRole('button', { name: 'New project' }).click()

  // ── Nothing selected: every tool, and no More ──────────────────────────────
  await expect(app.toolRail).toHaveAttribute('aria-orientation', 'vertical')
  await app.expectRail(['select', 'baseplate', 'bin', ...POCKET_TOOLS, 'divider'])
  await expect(app.moreButton).toHaveCount(0)
  await app.expectToolPressed('select')
  // One button takes Tab: the picked tool, until the keyboard has been on another.
  await expect(app.toolRail.locator('button[tabindex="0"]')).toHaveText(['Select'])
  for (const id of ['baseplate', 'bin', ...POCKET_TOOLS] as const) {
    await app.expectToolPressed(id, false)
    await app.expectToolDimmed(id, null)
  }
  // No bin is hollow yet, so Divider is dimmed and says what to do.
  await app.expectToolDimmed('divider', 'Make a bin hollow to add dividers to it.')

  // It floats over the canvas beside the left panel, as far from it as the panel is from the
  // window, and as far under the top bar.
  const panel = (await app.leftPanel.boundingBox())!
  const bar = (await page.locator('header').boundingBox())!
  const rail = (await app.toolRail.boundingBox())!
  expect(panel.x).toBe(12)
  expect(rail.x).toBe(panel.x + panel.width + 12)
  expect(rail.x).toBe(280)
  expect(rail.y).toBe(bar.y + bar.height + 12)
  expect(rail.y).toBe(panel.y)
  // Each tool is a button with its name under its icon.
  const tool = (await app.tool('rectangle').boundingBox())!
  const name = (await app.toolName('rectangle').boundingBox())!
  const icon = (await app.tool('rectangle').locator('svg').boundingBox())!
  expect(tool.height).toBe(44)
  expect(icon.y + icon.height, 'the icon is over the name').toBeLessThanOrEqual(name.y)

  // ── A bin ──────────────────────────────────────────────────────────────────
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await app.row('Bin 1').click()
  await app.expectRail(['select', ...POCKET_TOOLS, 'addPocketFromLibrary', 'divider', 'more'])
  await app.expectDimmed(app.railCommand('addPocketFromLibrary'), null)
  // Divider follows the selected bin, which is not hollow.
  await app.expectToolDimmed('divider', 'Make this bin hollow to add dividers to it.')
  // The bin has no pockets to arrange yet. Auto-arrange is for all the bins.
  await app.expectMore(['baseplate', 'bin'], ['autoArrange'])

  // Picking a tool changes what is pressed and nothing the rail holds.
  await app.selectTool('rectangle')
  await app.expectToolPressed('rectangle')
  await app.expectToolPressed('select', false)
  await app.expectRail(['select', ...POCKET_TOOLS, 'addPocketFromLibrary', 'divider', 'more'])
  await app.selectTool('select')
  await app.expectToolPressed('select')

  // Library opens Pocket library, with the keyboard on its first field.
  await expect(app.pocketLibraryTitle).toHaveAttribute('aria-expanded', 'false')
  await app.railCommand('addPocketFromLibrary').click()
  await expect(app.pocketLibraryTitle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('combobox', { name: 'Item' })).toBeFocused()
  await app.pocketLibraryTitle.click()
  await expect(app.pocketLibraryTitle).toHaveAttribute('aria-expanded', 'false')

  // ── A pocket in no bin, and pockets in the bin ─────────────────────────────
  const [from, to] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  const saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
  const [bin] = saved.layoutSnapshot.groups
  const inBin = (dx: number, dy: number): Point =>
    toScreen({ x: bin.x + bin.width * dx, y: bin.y - bin.height * dy })
  await drawPocket(inBin(0.3, 0.3))
  await drawPocket(inBin(0.7, 0.7))
  await app.expectShapeCount(3)

  const pocketRail: RailButtonId[] = [
    'select',
    ...POCKET_TOOLS,
    'addPocketFromLibrary',
    'pattern',
    'group',
    'more'
  ]
  await app.row('Rectangle 1').click()
  await expect(app.selectedRows).toHaveText([/^Rectangle 1/])
  await app.expectRail(pocketRail)
  // The library has no bin to add to, and says what to do. Pressed anyway, it opens nothing.
  await app.expectDimmed(app.railCommand('addPocketFromLibrary'), 'Select a bin.')
  await app.railCommand('addPocketFromLibrary').click({ force: true })
  await expect(app.pocketLibraryTitle).toHaveAttribute('aria-expanded', 'false')

  await app.row('Rectangle 2').click()
  await expect(app.selectedRows).toHaveText([/^Rectangle 2/])
  await app.expectRail(pocketRail)
  await app.expectDimmed(app.railCommand('addPocketFromLibrary'), null)
  await app.expectDimmed(app.railCommand('pattern'), null)
  // One pocket can't be grouped: Group is dimmed until there are two.
  await app.expectDimmed(
    app.railCommand('group'),
    'Select two or more pockets, or two or more bins.'
  )
  await app.railCommand('group').click({ force: true })
  await expect(app.sectionTitle('groupProperties')).toHaveCount(0)
  // No bin is hollow, so Divider is dimmed under More as well. Pattern and Group are on the
  // rail, so More does not list them.
  await app.expectMore(['baseplate', 'bin', 'divider'], ['autoArrange'])
  await app.expectToolDimmed('divider', 'Make a bin hollow to add dividers to it.')

  // ── Group from the rail, and Ungroup from More ─────────────────────────────
  await app.row('Rectangle 3').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  await app.expectRail(pocketRail)
  await app.expectDimmed(app.railCommand('group'), null)
  await app.railCommand('group').click()
  await expect(app.sectionTitle('groupProperties')).toBeVisible()
  await app.expectDimmed(app.railCommand('group'), 'These are grouped already.')
  await app.expectMore(['baseplate', 'bin', 'divider'], ['ungroup', 'autoArrange'])
  await app.more('ungroup')
  await expect(app.sectionTitle('groupProperties')).toHaveCount(0)
  // Ungroup opens nothing, so the keyboard is back on More.
  await expect(app.moreButton).toBeFocused()
  await app.expectDimmed(app.railCommand('group'), null)
  await app.expectMore(['baseplate', 'bin', 'divider'], ['autoArrange'])
  // Pattern on the rail opens the dialog the Edit menu's Pattern… opens.
  await app.row('Rectangle 2').click()
  await app.railCommand('pattern').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The bin has pockets now, so More offers to arrange them, as the drawing shows it.
  await app.row('Bin 1').click()
  await app.expectMore(['baseplate', 'bin'], ['arrangePocketRows', 'autoArrange'])

  // ── A bin and a pocket: only Select, and More ──────────────────────────────
  await app.row('Rectangle 1').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  await app.expectRail(['select', 'more'])

  // ── A hollow bin ───────────────────────────────────────────────────────────
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.row('Bin 2').click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await expect(app.row('Bin 2')).toHaveText(/hollow/)
  await app.expectRail(['select', 'divider', 'more'])
  await app.expectToolDimmed('divider', null)
  await app.expectMore(['baseplate', 'bin', ...POCKET_TOOLS], ['autoArrange'])
  // The other bin is still not hollow, and Divider says so while that one is selected.
  await app.row('Bin 1').click()
  await app.expectToolDimmed('divider', 'Make this bin hollow to add dividers to it.')
  // With nothing selected it follows the layout, which has a hollow bin now.
  // A click on the empty canvas, clear of the bins and of the loose rectangle.
  await page.mouse.click(to.x + 30, to.y + 30)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRail(['select', 'baseplate', 'bin', ...POCKET_TOOLS, 'divider'])
  await app.expectToolDimmed('divider', null)

  // ── While baseplates are worked on, with and without a selection ───────────
  await app.selectTool('baseplate')
  await app.expectRail(['select', 'baseplate', 'more'])
  await app.expectBaseplateToolWorksOnBaseplates()
  await app.expectMore(['bin', ...POCKET_TOOLS, 'divider'], [])
  await app.addBaseplate(2, 1)
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await app.expectWorkingOnBaseplates(true)
  await app.expectRail(['select', 'baseplate', 'more'])
  await app.expectToolPressed('select')
  // Bin is under More there, and picking it ends the work on baseplates, as the tool always did.
  await expect(app.tool('bin')).toHaveCount(0)
  await app.selectTool('bin')
  await app.expectWorkingOnBaseplates(false)
  await app.expectToolPressed('bin')
  await app.selectTool('select')

  // ── Preview has no tools ───────────────────────────────────────────────────
  await app.switchTo('review')
  await expect(app.toolRail).toHaveCount(0)
  await app.switchTo('layout')
  await expect(app.toolRail).toBeVisible()
  await app.expectToolPressed('select')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the tool rail is one stop for Tab, and the arrow keys move within it', async () => {
  await startWithABin()
  const { page } = app
  const focused = (): Promise<string | null> =>
    page.evaluate(() => {
      const on = document.activeElement
      return on?.closest('[role="toolbar"]') ? (on.textContent ?? '') : null
    })

  await app.row('Bin 1').click()
  await app.expectRail(['select', ...POCKET_TOOLS, 'addPocketFromLibrary', 'divider', 'more'])
  // One button takes Tab, whatever the rail holds.
  await expect(app.toolRail.locator('button[tabindex="0"]')).toHaveCount(1)
  await expect(app.toolRail.locator('button[tabindex="-1"]')).toHaveCount(6)

  await app.tool('select').focus()
  await page.keyboard.press('ArrowDown')
  expect(await focused()).toBe('Rectangle')
  await page.keyboard.press('ArrowDown')
  expect(await focused()).toBe('Ellipse')
  await page.keyboard.press('ArrowUp')
  expect(await focused()).toBe('Rectangle')
  await page.keyboard.press('Home')
  expect(await focused()).toBe('Select')
  // Up from the first goes nowhere.
  await page.keyboard.press('ArrowUp')
  expect(await focused()).toBe('Select')
  await page.keyboard.press('End')
  expect(await focused()).toBe('More')
  // The arrows moved the keyboard and picked nothing.
  await app.expectToolPressed('select')
  await app.expectBinCount(1)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])

  // A dimmed tool is still reached, so its reason can be read, and Enter on it picks nothing.
  await page.keyboard.press('ArrowUp')
  expect(await focused()).toBe('Divider')
  await page.keyboard.press('Enter')
  await app.expectToolPressed('divider', false)
  // Tab leaves the rail from wherever the keyboard is in it, and comes back to the same button.
  await page.keyboard.press('Tab')
  expect(await focused()).toBeNull()
  await page.keyboard.press('Shift+Tab')
  expect(await focused()).toBe('Divider')
  await expect(app.toolRail.locator('button[tabindex="0"]')).toHaveText(['Divider'])

  // Enter picks the tool the keyboard is on.
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await app.expectToolPressed('rectangle')

  // More opens with the keyboard, which then moves in its menu. Esc closes it and gives the
  // keyboard back to More.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(app.menus).toHaveCount(1)
  await expect(app.moreTool('baseplate')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(app.moreTool('bin')).toBeFocused()
  // The rectangle tool is picked, and neither of these: the menu says which is.
  await expect(app.moreTool('bin')).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)
  await expect(app.moreButton).toBeFocused()
  await app.expectToolPressed('rectangle')
  // A tool picked from the menu with the keyboard is picked.
  await page.keyboard.press('Enter')
  await expect(app.moreTool('baseplate')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  // The menu moves the keyboard a moment after the key, so wait for it before Enter.
  await expect(app.moreTool('bin')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(app.menus).toHaveCount(0)
  // The keyboard is back on More, which stands for the tool and takes Tab.
  await expect(app.moreButton).toBeFocused()
  await app.expectToolPressed('bin')
  await expect(app.toolRail.locator('button[tabindex="0"]')).toHaveText(['More'])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the tool rail keeps clear of Properties and inside a window of 800 by 600', async () => {
  const toScreen = await startWithABin()
  const { page } = app
  await app.electronApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(800, 600)
  })
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([800, 600])

  // The tallest rail is a pocket's, with Properties open beside it.
  await app.row('Rectangle 1').click()
  await app.expectRail([
    'select',
    ...POCKET_TOOLS,
    'addPocketFromLibrary',
    'pattern',
    'group',
    'more'
  ])
  const panel = (await app.leftPanel.boundingBox())!
  const rail = (await app.toolRail.boundingBox())!
  const properties = (await app.properties.boundingBox())!
  expect(rail.x).toBe(280)
  expect(rail.x, 'clear of the left panel').toBeGreaterThanOrEqual(panel.x + panel.width)
  expect(rail.x + rail.width, 'clear of Properties').toBeLessThan(properties.x)
  expect(rail.y + rail.height, 'inside the window').toBeLessThan(600)
  for (const button of await app.toolRail.getByRole('button').all()) {
    const box = (await button.boundingBox())!
    expect(box.y + box.height, 'every button is inside the rail').toBeLessThanOrEqual(
      rail.y + rail.height
    )
  }
  // More's menu opens beside the rail with its foot level with the rail's, inside the window.
  await app.openMore()
  // Read once the menu has stopped moving: it slides in as it opens.
  const menuBox = async (): Promise<{ x: number; y: number; width: number; height: number }> =>
    (await app.menus.boundingBox())!
  await expect
    .poll(
      async () => Math.abs((await menuBox()).x - (rail.x + rail.width + 6)),
      '6px beside the rail'
    )
    .toBeLessThanOrEqual(1)
  const menu = await menuBox()
  expect(Math.abs(menu.y + menu.height - (rail.y + rail.height)), 'feet level').toBeLessThanOrEqual(
    1
  )
  expect(menu.x + menu.width, 'inside the window').toBeLessThanOrEqual(800)
  await app.closeMore()

  // The bin is not under the rail: a click in its middle takes it.
  const saved = await app.save(join(app.dir, 'rail.gfstudio'))
  const [bin] = saved.layoutSnapshot.groups
  const middle = toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })
  expect(middle.x, 'the bin is to the right of the rail').toBeGreaterThan(rail.x + rail.width)

  // Design and Preview keep their names at this width.
  for (const mode of ['layout', 'review'] as const) {
    const name = (await app.modeName(mode).boundingBox())!
    expect(name.width, `the name of ${mode} shows`).toBeGreaterThan(20)
  }
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a tool the rail no longer offers goes back to Select, and More stands for one it lists', async () => {
  await startWithABin()
  const { page } = app
  const file = join(app.dir, 'rail.gfstudio')
  // The empty canvas, clear of the bins and of the loose rectangle.
  const empty = { x: 930, y: 200 }
  const everyTool: RailButtonId[] = ['select', 'baseplate', 'bin', ...POCKET_TOOLS, 'divider']
  const binRail: RailButtonId[] = [
    'select',
    ...POCKET_TOOLS,
    'addPocketFromLibrary',
    'divider',
    'more'
  ]
  const pressedButtons = app.toolRail.locator('button[aria-pressed="true"]')
  const dividers = async (): Promise<number> =>
    (await app.save(file)).layoutSnapshot.shapes.filter(({ type }) => type === 'divider').length

  // ── Bin, then a bin is selected: the rail no longer holds Bin ──────────────
  await page.mouse.click(empty.x, empty.y)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRail(everyTool)
  await app.selectTool('bin')
  await app.expectToolPressed('bin')
  await app.row('Bin 1').click()
  await app.expectRail(binRail)
  await app.expectMore(['baseplate', 'bin'], ['autoArrange'])
  await app.expectToolPressed('select')
  await app.expectToolPressed('bin', false)
  await expect(pressedButtons).toHaveText(['Select'])
  // A press on the empty canvas adds no bin now, as it would with the Bin tool.
  await page.mouse.click(empty.x, empty.y)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectBinCount(1)

  // ── Divider, then a hollow bin and then a solid one ────────────────────────
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.row('Bin 2').click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await expect(app.row('Bin 2')).toHaveText(/hollow/)
  await page.mouse.click(empty.x, empty.y)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRail(everyTool)
  await app.selectTool('divider')
  await app.expectToolPressed('divider')
  // The hollow bin's rail holds Divider, so it stays picked.
  await app.row('Bin 2').click()
  await app.expectRail(['select', 'divider', 'more'])
  await app.expectToolPressed('divider')
  // The solid bin's rail dims it, so the tool is Select: what is pressed is never dimmed.
  await app.row('Bin 1').click()
  await app.expectRail(binRail)
  await app.expectToolDimmed('divider', 'Make this bin hollow to add dividers to it.')
  await app.expectToolPressed('divider', false)
  await app.expectToolPressed('select')
  await expect(pressedButtons).toHaveText(['Select'])
  // A drag across the hollow bin draws no divider in it, as it would with the Divider tool.
  const saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(
    saved.layoutSnapshot.shapes[0],
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  )
  const hollow = saved.layoutSnapshot.groups.reduce((a, b) => (a.width < b.width ? a : b))
  const across = (dx: number): Point =>
    toScreen({ x: hollow.x + hollow.width * dx, y: hollow.y - hollow.height / 2 })
  expect(await dividers()).toBe(0)
  await app.drag(across(0.1), across(0.9))
  expect(await dividers()).toBe(0)

  // ── Bin from More with a bin selected: More stands for it ──────────────────
  await app.row('Bin 1').click()
  await app.expectRail(binRail)
  await app.expectToolPressed('select')
  const pressedFill = await app.railFill(app.tool('select'))
  const plainFill = await app.railFill(app.moreButton)
  expect(plainFill, 'the picked tool is filled as no other button is').not.toBe(pressedFill)
  await expect(app.tool('bin')).toHaveCount(0)
  await app.selectTool('bin')
  // Picking a tool changes nothing the rail holds, and the tool stays picked.
  await app.expectRail(binRail)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  // No button of the rail is the tool's, so More is drawn as the pressed one and says which
  // tool it stands for. Its name stays More.
  await expect(pressedButtons).toHaveCount(0)
  expect(await app.railFill(app.moreButton), 'More looks pressed').toBe(pressedFill)
  expect(await app.railFill(app.tool('select')), 'Select does not').toBe(plainFill)
  await expect(app.moreButton).toHaveAccessibleName('More')
  await expect(app.moreButton).toHaveAccessibleDescription('The Bin tool is chosen.')
  await app.expectToolPressed('bin')
  // A drag draws a bin, and the tool is Select again.
  await app.drag({ x: 830, y: 250 }, { x: 990, y: 410 })
  await app.expectBinCount(3)
  await app.expectToolPressed('select')
  await expect(pressedButtons).toHaveText(['Select'])
  expect(await app.railFill(app.moreButton), 'More looks as it did').toBe(plainFill)
  await expect(app.moreButton).not.toHaveAccessibleDescription(/chosen/)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a dialog opened from More leaves the page working once it has closed', async () => {
  await startWithABin()
  const { page } = app
  const dialog = page.getByRole('dialog')

  await app.row('Bin 1').click()
  await app.expectMore(['baseplate', 'bin'], ['autoArrange'])
  await app.openMore()
  // What is on the page from here until the dialog is: [More's menu, a dialog], at each change.
  const watching = page.evaluate(
    () =>
      new Promise<boolean[][]>((resolve) => {
        const seen: boolean[][] = []
        const look = (): void => {
          const dialogOpen = document.querySelector('[role="dialog"]') !== null
          seen.push([document.querySelector('[role="menu"]') !== null, dialogOpen])
          if (!dialogOpen) return
          observer.disconnect()
          resolve(seen)
        }
        const observer = new MutationObserver(look)
        observer.observe(document.body, { childList: true, subtree: true })
        look()
      })
  )
  await app.menuItem('autoArrange', { exact: true }).click()
  await expect(dialog).toBeVisible()
  // The dialog opens once the menu has closed, never from inside it: the page was seen with
  // neither before it was seen with the dialog.
  const seen = await watching
  expect(seen[0], 'the menu was open at the start').toEqual([true, false])
  expect(seen.at(-1), 'the dialog is open with no menu').toEqual([false, true])
  expect(seen.slice(0, -1), 'the menu had closed before the dialog opened').toContainEqual([
    false,
    false
  ])
  await expect(app.menus).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // The page takes the pointer again: a click on the loose rectangle selects it.
  await page.mouse.click(880, 155)
  await expect(app.selectedRows).toHaveText([/^Rectangle 1/])
  expect(
    await page.evaluate(() => getComputedStyle(document.body).pointerEvents),
    'the page is not left dead to the pointer'
  ).not.toBe('none')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the keyboard stays in the rail after a choice from More and when its button leaves', async () => {
  const toScreen = await startWithABin()
  const { page } = app
  const saved = await app.save(join(app.dir, 'rail.gfstudio'))
  const [bin] = saved.layoutSnapshot.groups
  await drawPocket(toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }))
  await app.expectShapeCount(2)

  // ── After a choice from More that opens nothing, the keyboard is back on More ──
  await app.row('Bin 1').click()
  await app.expectMore(['baseplate', 'bin'], ['arrangePocketRows', 'autoArrange'])
  await app.selectTool('bin')
  await expect(app.moreButton).toBeFocused()
  await app.selectTool('select')
  await app.more('arrangePocketRows')
  await expect(app.moreButton).toBeFocused()
  await expect(app.selectedRows).toHaveText([/^Bin 1/])

  // ── The button with the keyboard leaves the rail: Select takes it ──────────
  await app.tool('select').focus()
  for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown')
  await expect(app.railCommand('addPocketFromLibrary')).toBeFocused()
  await page.keyboard.press('Delete')
  await app.expectBinCount(0)
  // With nothing selected the rail has no Library.
  await app.expectRail(['select', 'baseplate', 'bin', ...POCKET_TOOLS, 'divider'])
  await expect(app.tool('select')).toBeFocused()
  await expect(app.toolRail.locator('button[tabindex="0"]')).toHaveText(['Select'])
  // The arrows go on from there.
  await page.keyboard.press('ArrowDown')
  await expect(app.tool('baseplate')).toBeFocused()

  // A button that stays keeps the keyboard when the rail changes around it.
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await app.binRows.first().click()
  await expect(app.selectedRows).toHaveCount(1)
  await app.tool('select').focus()
  await page.keyboard.press('ArrowDown')
  await expect(app.tool('rectangle')).toBeFocused()
  await page.keyboard.press('Delete')
  await app.expectBinCount(0)
  await expect(app.tool('rectangle')).toBeFocused()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a tool goes back to Select when the rail changes under it, with the selection as it was', async () => {
  await startWithABin()
  const { page } = app
  const hollow = page.getByRole('switch', { name: 'Hollow' })
  const hollowReason = 'Make this bin hollow to add dividers to it.'

  // ── Rectangle, then the selected bin is made hollow: under More there ──────
  await app.row('Bin 1').click()
  await app.expectRail(['select', ...POCKET_TOOLS, 'addPocketFromLibrary', 'divider', 'more'])
  await app.selectTool('rectangle')
  await app.expectToolPressed('rectangle')
  await hollow.click()
  await expect(app.row('Bin 1')).toHaveText(/hollow/)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  await app.expectRail(['select', 'divider', 'more'])
  await app.expectMore(['baseplate', 'bin', ...POCKET_TOOLS], ['autoArrange'])
  await app.expectToolPressed('select')
  await app.expectToolPressed('rectangle', false)
  await expect(app.moreButton).not.toHaveAccessibleDescription(/chosen/)

  // ── Divider, then the selected bin is made solid: dimmed there ─────────────
  await app.selectTool('divider')
  await app.expectToolPressed('divider')
  await hollow.click()
  await expect(app.row('Bin 1')).not.toHaveText(/hollow/)
  await expect(app.selectedRows).toHaveText([/^Bin 1/])
  await app.expectRail(['select', ...POCKET_TOOLS, 'addPocketFromLibrary', 'divider', 'more'])
  await app.expectToolDimmed('divider', hollowReason)
  await app.expectToolPressed('divider', false)
  await app.expectToolPressed('select')

  // ── Divider with nothing selected, then Undo leaves no hollow bin ──────────
  // The rail keeps its buttons here, and only Divider turns dimmed.
  await hollow.click()
  await expect(app.row('Bin 1')).toHaveText(/hollow/)
  await page.mouse.click(930, 200)
  await expect(app.selectedRows).toHaveCount(0)
  const everyTool: RailButtonId[] = ['select', 'baseplate', 'bin', ...POCKET_TOOLS, 'divider']
  await app.expectRail(everyTool)
  await app.selectTool('divider')
  await app.expectToolPressed('divider')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(app.row('Bin 1')).not.toHaveText(/hollow/)
  await expect(app.selectedRows).toHaveCount(0)
  await app.expectRail(everyTool)
  await app.expectToolDimmed('divider', 'Make a bin hollow to add dividers to it.')
  await app.expectToolPressed('divider', false)
  await app.expectToolPressed('select')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the keyboard is back on More after a command of More that waits for the menu to close', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const dialog = page.getByRole('dialog')
  // Three bins of 1 by 1 in a row, a square apart.
  await page.getByRole('button', { name: 'New project' }).click()
  for (let i = 0; i < 3; i++) await app.addBin(1, 1)
  await app.expectBinCount(3)

  // ── Join bins, refused: the outer two have Bin 2 between them ──────────────
  await app.row('Bin 1').click()
  await app.row('Bin 3').click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  await app.more('joinBins')
  await expect(page.getByText('Bin 2 is in the way', { exact: false })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await app.expectBinCount(3)
  // Only a notice shows, so the keyboard is on More.
  await expect(app.moreButton).toBeFocused()

  // ── A dialog closed with Esc ───────────────────────────────────────────────
  await app.more('autoArrange')
  await expect(dialog).toBeVisible()
  // The dialog has the keyboard while it is open.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null))
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(app.moreButton).toBeFocused()
  // And the keyboard works from there: More opens again with Enter.
  await page.keyboard.press('Enter')
  await expect(app.menus).toHaveCount(1)
  await app.closeMore()

  expect(app.errors, 'no renderer errors').toEqual([])
})
