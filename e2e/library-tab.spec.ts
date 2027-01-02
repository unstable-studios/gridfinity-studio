import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { Point, SavedProject } from './app'
import { LEFT_TABS } from '../src/shared/names'

type LibraryProject = SavedProject & {
  layoutSnapshot: SavedProject['layoutSnapshot'] & {
    patterns: Array<{ sourceId: string; axes: Array<{ count: number }> }>
  }
}

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

interface Box {
  x: number
  y: number
  width: number
  height: number
}
const boxOf = async (of: Locator): Promise<Box> => (await of.boundingBox())!
const footOf = (box: Box): number => box.y + box.height

/** Make the window's page this size. */
async function sizeWindow(width: number, height: number): Promise<void> {
  await app.electronApp.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height]
  )
  await expect
    .poll(() => app.page.evaluate(() => [innerWidth, innerHeight]))
    .toEqual([width, height])
}

/** One, Grid or Fill bin, under the Library tab's list. */
const kind = (name: 'One' | 'Grid' | 'Fill bin'): Locator =>
  app.libraryFields.getByRole('radio', { name, exact: true })
const KINDS = ['One', 'Grid', 'Fill bin'] as const

/** The note over the Add button: why it is dimmed, or what it will do that was not asked for. */
const note = (): Locator => app.libraryFields.getByRole('status')

/**
 * How the Library tab is laid out now: whether its list has more than it shows, how tall the list
 * is, how many of its rows show whole, and whether the tab as a whole has more than it shows,
 * which it has only in a panel shorter than any window makes it.
 */
async function libraryLayout(): Promise<{
  listScrolls: boolean
  listHeight: number
  rowsShown: number
  tabScrolls: boolean
}> {
  return app.leftPanel.locator('[data-library-tab]').evaluate((tab) => {
    const list = tab.querySelector('[role="listbox"]')!
    const room = list.getBoundingClientRect()
    const shown = [...list.querySelectorAll('[role="option"]')].filter((row) => {
      const box = row.getBoundingClientRect()
      return box.top >= room.top - 0.5 && box.bottom <= room.bottom + 0.5
    })
    return {
      listScrolls: list.scrollHeight > list.clientHeight,
      listHeight: list.clientHeight,
      rowsShown: shown.length,
      tabScrolls: tab.scrollHeight > tab.clientHeight
    }
  })
}

/** That the tabs are over the list, the fields under it, and the Add button inside the panel. */
async function expectFieldsInPanel(): Promise<void> {
  const [panel, tab, list, fields, add] = await Promise.all(
    [
      app.leftPanel,
      app.leftTab('library'),
      app.libraryList,
      app.libraryFields,
      app.libraryAddButton
    ].map(boxOf)
  )
  expect(footOf(tab), 'the tabs are over the list').toBeLessThanOrEqual(list.y)
  expect(footOf(list), 'the fields are under the list').toBeLessThanOrEqual(fields.y + 0.5)
  expect(footOf(add), 'Add is inside the panel').toBeLessThanOrEqual(footOf(panel) - 1)
  expect(add.x).toBeGreaterThanOrEqual(panel.x)
  expect(add.x + add.width).toBeLessThanOrEqual(panel.x + panel.width)
}

test('Outline and Library are tabs under the project’s name in Design, and Preview has none', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await sizeWindow(1280, 800)

  // ── Two tabs, Outline first and chosen, over the outline's parts ───────────
  const tabs = app.leftPanel.getByRole('tablist').getByRole('tab')
  await expect(tabs).toHaveText(LEFT_TABS.map(({ name }) => name))
  await expect(tabs).toHaveText(['Outline', 'Library'])
  await app.expectLeftTab('outline')
  expect(await app.sectionTitles()).toEqual(['Space', 'Baseplates (0)', 'Bins (0)'])
  await expect(app.leftPanel.getByText('Pocket library')).toHaveCount(0)
  // The button that hides the outline is on the line with the project's name.
  const [name, outline, library, space] = await Promise.all(
    [
      app.outlineButton('hideOutline'),
      app.leftTab('outline'),
      app.leftTab('library'),
      app.sectionTitle('space')
    ].map(boxOf)
  )
  expect(outline.y, 'the tabs are under the name').toBeGreaterThanOrEqual(footOf(name))
  expect(library.y, 'on one line').toBe(outline.y)
  expect(library.x, 'Library after Outline').toBeGreaterThan(outline.x + outline.width)
  expect(space.y, 'the outline is under the tabs').toBeGreaterThanOrEqual(footOf(outline))
  // The chosen tab has a line under it, on the rule that runs under both, and a heavier name.
  const drawn = (of: Locator): Promise<{ line: string; weight: string }> =>
    of.evaluate((el) => {
      const style = getComputedStyle(el)
      return { line: style.borderBottomColor, weight: style.fontWeight }
    })
  const CLEAR = 'rgba(0, 0, 0, 0)'
  /** Whether a tab has its line under it. The line fades in and out, so this waits for it. */
  const expectLine = async (of: Locator, shows: boolean): Promise<void> => {
    const line = expect.poll(async () => (await drawn(of)).line)
    await (shows ? line.not.toBe(CLEAR) : line.toBe(CLEAR))
  }
  await expectLine(app.leftTab('outline'), true)
  await expectLine(app.leftTab('library'), false)
  expect(Number((await drawn(app.leftTab('outline'))).weight)).toBeGreaterThan(
    Number((await drawn(app.leftTab('library'))).weight)
  )
  const rule = await boxOf(app.leftPanel.getByRole('tablist'))
  expect(
    Math.abs(footOf(rule) - footOf(outline)),
    'the chosen tab’s line lies on the rule'
  ).toBeLessThanOrEqual(0.5)
  await test.info().attach('screen-3-the-tabs-on-a-new-project', {
    body: await page.screenshot(),
    contentType: 'image/png'
  })

  // ── A click chooses a tab and leaves the keyboard on it ────────────────────
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
  await expect(app.leftTab('library')).toBeFocused()
  await expectLine(app.leftTab('library'), true)
  await expectLine(app.leftTab('outline'), false)
  // Tab goes from the tabs into the list, to its picked row, and Shift+Tab comes back.
  await page.keyboard.press('Tab')
  await expect(app.libraryRows.first()).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(app.leftTab('library')).toBeFocused()

  // ── The arrow keys move between the tabs, choosing as they go ──────────────
  await page.keyboard.press('ArrowLeft')
  await expect(app.leftTab('outline')).toBeFocused()
  await app.expectLeftTab('outline')
  await page.keyboard.press('ArrowRight')
  await expect(app.leftTab('library')).toBeFocused()
  await app.expectLeftTab('library')
  await page.keyboard.press('Home')
  await app.expectLeftTab('outline')
  await page.keyboard.press('End')
  await app.expectLeftTab('library')
  // The tabs are one stop for Tab: the tab that is not chosen is passed by.
  await expect(app.leftTab('outline')).toHaveAttribute('tabindex', '-1')
  await expect(app.leftTab('library')).toHaveAttribute('tabindex', '0')

  // ── Preview has no tabs, and Design comes back on the tab it was left on ───
  await app.switchTo('review')
  await expect(app.leftPanel.getByRole('tab')).toHaveCount(0)
  await expect(app.leftPanel.getByRole('tablist')).toHaveCount(0)
  await expect(app.leftPanelList).toBeVisible()
  await app.switchTo('layout')
  await app.expectLeftTab('library')

  // ── A project put in place starts on Outline ───────────────────────────────
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(app.newProjectDialog).toHaveCount(0)
  await app.expectLeftTab('outline')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the tab, the rail’s Library tool and the right-click command each end on the Library tab, with the outline shown or hidden first', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  // A rectangle in no bin, which is how places on the canvas are found from the saved file.
  const [from, to] = [
    { x: 860, y: 140 },
    { x: 900, y: 170 }
  ]
  await app.selectTool('rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  await app.selectTool('select')
  const saved = await app.save(join(app.dir, 'ways-in.gfstudio'))
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
  const [bin] = saved.layoutSnapshot.groups
  const middle: Point = toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })

  // An item other than the first is picked, so that the picked row is told from the first.
  await app.leftTab('library').click()
  await app.libraryRow('AA').click()
  await app.expectLibraryPicked('AA')
  const picked = app.libraryRow('AA')

  /** Back to the Outline tab with the bin selected, and the outline hidden if asked. */
  const startFrom = async (hidden: boolean): Promise<void> => {
    await app.expectOutlineHidden(false)
    await app.leftTab('outline').click()
    await app.expectLeftTab('outline')
    await page.mouse.click(middle.x, middle.y)
    await app.expectRowSelected(app.binRows)
    if (!hidden) return
    await app.outlineButton('hideOutline').click()
    await app.expectOutlineHidden()
  }
  /** The Library tab shows, in a panel that shows, with the pick as it was left. */
  const expectLibraryShown = async (): Promise<void> => {
    await app.expectOutlineHidden(false)
    await app.expectLeftTab('library')
    await app.expectLibraryPicked('AA')
  }

  for (const hidden of [false, true]) {
    const where = hidden ? 'the outline hidden' : 'the outline shown'

    // ── The rail's Library tool ──────────────────────────────────────────────
    await startFrom(hidden)
    await app.expectDimmed(app.railCommand('addPocketFromLibrary'), null)
    await app.railCommand('addPocketFromLibrary').click()
    await expectLibraryShown()
    await expect(picked, `the rail’s tool, ${where}`).toBeFocused()
    // Back up from the list is the chosen tab, which stays chosen, though the Outline tab was
    // the one pressed last.
    await page.keyboard.press('Shift+Tab')
    await expect(app.leftTab('library')).toBeFocused()
    await app.expectLeftTab('library')
    await page.keyboard.press('Tab')
    await expect(picked).toBeFocused()

    // ── Add pocket from library… in the bin's right-click menu ───────────────
    await startFrom(hidden)
    await page.mouse.click(middle.x, middle.y, { button: 'right' })
    await app.menuItem('addPocketFromLibrary').click()
    await expectLibraryShown()
    await expect(picked, `the right-click command, ${where}`).toBeFocused()

    // ── The tab itself, which is there to press once the outline shows ───────
    await startFrom(hidden)
    if (hidden) {
      await expect(app.leftTab('library')).toBeHidden()
      await app.outlineButton('showOutline').click()
      await app.expectOutlineHidden(false)
      await app.expectLeftTab('outline')
    }
    await app.leftTab('library').click()
    await expectLibraryShown()
    // The keyboard stays on the tab, as on any tab, and Tab takes it to the picked row.
    await expect(app.leftTab('library')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(picked, `the tab, ${where}`).toBeFocused()
  }

  // ── Hidden with the Library tab chosen, the tool shows that tab again ──────
  await app.expectLeftTab('library')
  await expect(picked).toBeFocused()
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await expect(app.libraryList).toBeHidden()
  await app.railCommand('addPocketFromLibrary').click()
  await expectLibraryShown()
  await expect(picked).toBeFocused()

  // The rail's tool keeps its reason with no bin to add to, and pressed then it shows nothing.
  await app.leftTab('outline').click()
  await app.row('Rectangle 1').click()
  await app.expectDimmed(app.railCommand('addPocketFromLibrary'), 'Select a bin.')
  await app.railCommand('addPocketFromLibrary').click({ force: true })
  await app.expectLeftTab('outline')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the Library list is moved through with the keyboard, and Add adds the picked item as One and as a Grid', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const file = join(app.dir, 'library-tab.gfstudio')
  /** Select the bin by its row under Outline, and come back to the Library tab. */
  const selectBin = async (): Promise<void> => {
    await app.leftTab('outline').click()
    await app.binRows.click()
    await app.expectRowSelected(app.binRows)
    await app.leftTab('library').click()
    await app.expectLeftTab('library')
  }
  await app.startProject()
  await sizeWindow(1280, 800)

  // ── With no bin selected, Add is dimmed and the reason is beside it ────────
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
  await expect(app.libraryTitles).toHaveText(['Batteries', 'Bits', 'Memory cards', 'Plugs'])
  await expect(app.libraryRows.first()).toHaveText('AAA Ø 10.5 mm')
  await app.expectLibraryPicked('AAA')
  await expect(note()).toHaveText('Select a bin.')
  await expect(note()).toBeVisible()
  await expect(app.libraryAddButton).toHaveText('Add pocket')
  await app.expectDimmed(app.libraryAddButton, 'Select a bin.')
  const [reason, add] = [await boxOf(note()), await boxOf(app.libraryAddButton)]
  expect(footOf(reason), 'the reason is over the button').toBeLessThanOrEqual(add.y)
  expect(add.y - footOf(reason), 'and next to it').toBeLessThanOrEqual(8)
  await app.libraryAddButton.click({ force: true })
  await app.expectShapeCount(0)

  // ── The keyboard in the list: one stop for Tab, and the pick goes with it ──
  await app.leftTab('library').focus()
  await page.keyboard.press('Tab')
  await expect(app.libraryRow('AAA')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(app.libraryRow('AA')).toBeFocused()
  await app.expectLibraryPicked('AA')
  await expect(app.libraryFields.locator('dt')).toHaveText([
    'Largest size',
    'Clearance',
    'Depth',
    'Source'
  ])
  await expect(app.libraryFields.locator('dd')).toHaveText([
    'Ø 14.5 mm',
    '0.25 mm per side',
    '12 mm',
    /\S/
  ])
  await expect(app.libraryFields.getByRole('link')).toHaveAttribute('href', /^https:\/\//)
  await page.keyboard.press('End')
  await expect(app.libraryRows.last()).toBeFocused()
  await expect(app.libraryRows.last()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(app.libraryRows.nth(-2)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(app.libraryRow('AAA')).toBeFocused()
  await app.expectLibraryPicked('AAA')
  // Tab leaves the list for the fields under it: the rows that are not picked are passed by.
  await page.keyboard.press('Tab')
  await expect(app.libraryFields.getByRole('link')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(app.libraryRow('AAA')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await app.expectLibraryPicked('AA')

  // ── A bin selected under Outline: the tab is as it was left, and Add adds ──
  await app.leftTab('outline').click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await selectBin()
  await app.expectLibraryPicked('AA')
  await expect(note()).toHaveText('')
  await app.expectDimmed(app.libraryAddButton, null)

  // One: an ordinary pocket, named for the item, with its clearance and depth.
  await expect(kind('One')).toBeChecked()
  await expect(app.libraryAddButton).toHaveText('Add pocket')
  await app.libraryAddButton.click()
  await app.expectShapeCount(1)
  let saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.shapes[0]).toMatchObject({
    metadata: { name: 'AA 1', pocket: { clearance: 0.25, depth: 12 } }
  })
  expect(saved.layoutSnapshot.patterns).toEqual([])
  await app.menu('undo')
  await app.expectShapeCount(0)

  // Grid: the columns and rows asked for, as one pocket and one pattern, and one step to undo.
  await selectBin()
  await kind('Grid').click()
  await expect(app.libraryFields.getByRole('button', { name: 'Columns, 2' })).toBeVisible()
  await expect(app.libraryFields.getByRole('button', { name: 'Rows, 2' })).toBeVisible()
  await app.libraryFields.getByRole('button', { name: 'Columns, 2' }).click()
  const columns = app.libraryFields.getByRole('textbox', { name: 'Columns', exact: true })
  await columns.fill('3')
  await columns.press('Enter')
  await expect(app.libraryAddButton).toHaveText('Add 6 pockets')
  await test.info().attach('screen-5-the-library-tab', {
    body: await page.screenshot(),
    contentType: 'image/png'
  })
  await app.libraryAddButton.click()
  await app.expectShapeCount(1)
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.shapes[0]).toMatchObject({
    metadata: { name: 'AA 1', pocket: { clearance: 0.25, depth: 12 } }
  })
  expect(saved.layoutSnapshot.patterns).toHaveLength(1)
  expect(saved.layoutSnapshot.patterns[0].sourceId).toBe(saved.layoutSnapshot.shapes[0].id)
  expect(saved.layoutSnapshot.patterns[0].axes.map((axis) => axis.count).sort()).toEqual([2, 3])
  await app.menu('undo')
  await app.expectShapeCount(0)
  saved = (await app.save(file)) as LibraryProject
  expect(saved.layoutSnapshot.patterns).toEqual([])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the whole Library list shows at 1280 × 800, and at 800 × 600 it scrolls between the tabs and the fields', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await sizeWindow(1280, 800)
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
  const rowCount = await app.libraryRows.count()
  expect(rowCount).toBeGreaterThan(3)

  // Every row is on one line with its name whole: a row too long for the line gives up its size.
  const cutNames = await app.libraryRows.evaluateAll((rows) =>
    rows
      .filter((row) => {
        const name = row.querySelector('[data-row-name]')
        return !name || name.scrollWidth > name.clientWidth || row.clientHeight > 30
      })
      .map((row) => row.textContent)
  )
  expect(cutNames).toEqual([])

  /** In One, Grid and Fill bin: the whole list shows, nothing scrolls, and Add is in the panel. */
  const expectWholeList = async (state: string, says: string): Promise<void> => {
    for (const name of KINDS) {
      await kind(name).click()
      await expect(kind(name)).toBeChecked()
      await expect(note()).toHaveText(says)
      expect(await libraryLayout(), `${name}, ${state}`).toMatchObject({
        listScrolls: false,
        rowsShown: rowCount,
        tabScrolls: false
      })
      await expectFieldsInPanel()
    }
  }

  // ── 1280 × 800: no bin, a bin, and a bin whose note takes the most room ────
  await expectWholeList('no bin selected', 'Select a bin.')
  await app.leftTab('outline').click()
  await app.addBin(2, 2)
  await app.binRows.click()
  await app.expectRowSelected(app.binRows)
  await app.leftTab('library').click()
  await expectWholeList('a bin selected', '')
  await app.leftTab('outline').click()
  await app.binRows.click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await app.leftTab('library').click()
  const HOLLOW = 'This bin is hollow. Turn off Hollow to add pockets.'
  await expectWholeList('a hollow bin selected', HOLLOW)
  await app.leftTab('outline').click()
  await app.binRows.click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await app.leftTab('library').click()
  await expect(note()).toHaveText('')

  // ── 800 × 600: the list scrolls, and the tabs and the fields stay put ──────
  await sizeWindow(800, 600)
  await kind('Fill bin').click()
  await expect(app.libraryAddButton).toHaveText(/^Add \d+ pockets$/)
  const short = await libraryLayout()
  expect(short.listScrolls, 'the list has more than it shows').toBe(true)
  expect(short.tabScrolls, 'only the list scrolls').toBe(false)
  expect(short.rowsShown).toBeGreaterThanOrEqual(3)
  expect(short.rowsShown).toBeLessThan(rowCount)
  await expectFieldsInPanel()
  await expect(app.leftTab('library')).toBeVisible()
  await expect(app.libraryAddButton).toBeVisible()
  await test.info().attach('screen-8-the-library-tab-in-a-short-window', {
    body: await page.screenshot(),
    contentType: 'image/png'
  })

  // The keyboard brings the picked row into view, and the fields do not move.
  const fieldsAt = (await boxOf(app.libraryFields)).y
  const inList = async (of: Locator): Promise<boolean> => {
    const [box, room] = [await boxOf(of), await boxOf(app.libraryList)]
    return box.y >= room.y - 0.5 && footOf(box) <= footOf(room) + 0.5
  }
  await app.libraryRows.first().click()
  await page.keyboard.press('End')
  await expect(app.libraryRows.last()).toBeFocused()
  await expect.poll(() => inList(app.libraryRows.last()), 'the last row is in view').toBe(true)
  expect(await inList(app.libraryRows.first()), 'the first row is out of view').toBe(false)
  expect((await boxOf(app.libraryFields)).y).toBe(fieldsAt)
  await page.keyboard.press('Home')
  await expect.poll(() => inList(app.libraryRows.first()), 'the first row is in view').toBe(true)
  await expect.poll(() => inList(app.libraryTitles.first()), 'with its title').toBe(true)
  expect(await inList(app.libraryRows.last())).toBe(false)

  // The state that takes the most room: Grid, with a note of more than one line.
  await app.leftTab('outline').click()
  await app.binRows.click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await app.leftTab('library').click()
  await kind('Grid').click()
  await expect(note()).toHaveText(HOLLOW)
  const tallest = await libraryLayout()
  expect(tallest.listScrolls).toBe(true)
  expect(tallest.tabScrolls, 'only the list scrolls').toBe(false)
  expect(tallest.rowsShown, 'three rows at the least').toBeGreaterThanOrEqual(3)
  await expectFieldsInPanel()

  // ── A panel shorter than any window makes it: the list keeps a title and three rows, and the
  // tab scrolls as a whole so that Add can still be reached ──────────────────
  await app.leftPanel.evaluate((panel) => {
    panel.style.bottom = '160px'
  })
  await expect.poll(async () => (await libraryLayout()).tabScrolls).toBe(true)
  const least = await libraryLayout()
  expect(least.listHeight, 'a title’s line and three rows').toBe(108)
  await app.libraryAddButton.scrollIntoViewIfNeeded()
  const [panel, add] = [await boxOf(app.leftPanel), await boxOf(app.libraryAddButton)]
  expect(footOf(add)).toBeLessThanOrEqual(footOf(panel))
  await app.leftPanel.evaluate((panel) => {
    panel.style.bottom = '12px'
  })
  await expect.poll(async () => (await libraryLayout()).tabScrolls).toBe(false)

  expect(app.errors, 'no renderer errors').toEqual([])
})
