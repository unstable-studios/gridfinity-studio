import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { StudioApp, readWhenComplete } from './app'
import { MENUS } from '../src/shared/names'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/**
 * The attributes whose value a person reads as a tooltip or in an empty field, or a screen
 * reader speaks.
 */
const SPOKEN = [
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'aria-placeholder',
  'title',
  'placeholder',
  'alt'
]

/**
 * Every text the window holds now for a person to read or a screen reader to speak: what is
 * written in the page, shown or only spoken, with the window's title and what is open over the
 * page (a menu, a dialog, a notice); what the fields hold; and the attributes above. Nothing on
 * the canvas is text.
 */
async function texts(): Promise<string[]> {
  return app.page.evaluate((spoken) => {
    const found: string[] = []
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim()
      if (text && !node.parentElement?.closest('script, style')) found.push(text)
    }
    for (const element of document.querySelectorAll('*')) {
      for (const name of spoken) {
        const value = element.getAttribute(name)
        if (value) found.push(`${name}: ${value}`)
      }
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        if (element.value) found.push(`value: ${element.value}`)
      }
    }
    return found
  }, SPOKEN)
}

/** Each key of a saved file with the keys it is under, an item of a list as `[]`, once each. */
function fieldsOf(value: unknown, under = ''): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap((item) => fieldsOf(item, `${under}[]`)))].sort()
  }
  if (typeof value !== 'object' || value === null) return []
  const fields = Object.entries(value).flatMap(([key, held]) => {
    const field = under ? `${under}.${key}` : key
    return [field, ...fieldsOf(held, field)]
  })
  return [...new Set(fields)].sort()
}

type Saved = Record<string, unknown> & {
  settings: Record<string, unknown>
  layoutSnapshot: Record<string, unknown>
}

/** A saved file without the time it was saved at, which every save sets. */
const withoutSaveTime = (saved: Saved): Saved => ({
  ...saved,
  settings: { ...saved.settings, modifiedAt: '' }
})

/**
 * The one sentence that says the word: New project says what a space is by its examples, in the
 * words of the plan (`docs/design/app-structure.md`, Words). It names a drawer as one thing a
 * space can be, and is not a name for the space.
 */
const SPACE_EXAMPLES = 'What the bins have to fit in: a drawer, a shelf or a box.'

/**
 * The one name that has the word: the example the Welcome screen and File > New from example
 * list as Desk drawer. It names the thing the example is laid out for, whose inside is the
 * example's space, and is not a name for the space.
 */
const DESK_DRAWER_EXAMPLE = 'Desk drawer'

/**
 * `read` reads the window as it is now, where nothing in it may call Print "Preview", the name it
 * had before (decision 13 of the plan), and nothing may say "drawer" but a text it is
 * told to allow, whole: the sentence above in the New project dialog, the example's name on the
 * Welcome screen and under File > New from example, and nowhere else. `seen` is all that was read
 * so far: a test ends by checking that the words it went to read are in it.
 */
function reader(): {
  read: (where: string, allowed?: string[]) => Promise<void>
  seen: string[]
} {
  const seen: string[] = []
  const read = async (where: string, allowed: string[] = []): Promise<void> => {
    const all = await texts()
    expect(
      all.filter((text) => /drawer/i.test(text) && !allowed.includes(text)),
      where
    ).toEqual([])
    // Nor the name Print had before, in any of its forms.
    expect(
      all.filter((text) => /preview/i.test(text)),
      where
    ).toEqual([])
    seen.push(...all)
  }
  return { read, seen }
}

/** That each of these texts was read, as all or a part of one that was. */
function expectSeen(seen: string[], expected: string[]): void {
  for (const text of expected) {
    expect(
      seen.some((one) => one.includes(text)),
      text
    ).toBe(true)
  }
}

test('the Design window says “space” for what the project fits in, with a size set and with none, and never “drawer”', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const { read, seen } = reader()
  const closeMenu = async (): Promise<void> => {
    await page.keyboard.press('Escape')
    await expect(app.menus).toHaveCount(0)
  }
  const action = (name: string): ReturnType<typeof page.getByRole> =>
    page.getByRole('button', { name, exact: true })
  const setSide = async (name: RegExp, mm: string): Promise<void> => {
    await page.getByRole('button', { name }).click()
    await page.keyboard.type(mm)
    await page.keyboard.press('Enter')
  }

  // The button is only looked for here, as part of the Welcome screen that is read.
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible()
  await read('the Welcome screen', [DESK_DRAWER_EXAMPLE])

  // ── No size set ────────────────────────────────────────────────────────────
  await app.startProject()
  await expect(app.section('space')).toHaveText('SpaceNo size setSet size')
  await read('a new project')

  // The Library tab of the left panel, whose list and fields are drawn only while it is chosen.
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
  await expect(app.libraryAddButton).toBeVisible()
  await read('the Library tab')
  await app.leftTab('outline').click()
  await app.expectLeftTab('outline')

  for (const { id } of MENUS) {
    await app.openMenu(id)
    await expect(app.menus).toHaveCount(1)
    await read(`the ${id} menu`)
    if (id === 'file') {
      await app.menuItem('openRecent').hover()
      await expect(app.menuItem('noRecentProjects')).toBeVisible()
      await read('Open recent')
      // The examples by name: the one named for what it is laid out for is there whole.
      await app.menuItem('newFromExample').hover()
      await expect(app.menuItemNamed(DESK_DRAWER_EXAMPLE, { exact: true })).toBeVisible()
      await read('New from example', [DESK_DRAWER_EXAMPLE])
    }
    await closeMenu()
  }

  // The canvas's own menu, where nothing is.
  await page.mouse.click(760, 420, { button: 'right' })
  await expect(app.menuItem('resetView')).toBeVisible()
  await read('the right-click menu of the canvas')
  await closeMenu()

  // A baseplate's properties, with every feature's fields showing.
  await app.addBaseplate(2, 2)
  await expect(app.sectionTitle('inTheDrawer')).toBeVisible()
  for (const feature of ['Magnet holes', 'Mounting screw holes', 'Bin screw holes']) {
    await app.properties.getByRole('checkbox', { name: feature }).click()
  }
  await expect(
    app.properties.getByRole('button', { name: /^Mounting screw holes: head diameter/ })
  ).toBeVisible()
  await expect(action('Pad to space')).toHaveAccessibleDescription(
    'Set a size under Space to align and pad to it.'
  )
  await read('a baseplate’s properties with no size set')
  await app.row('Baseplate 1').click({ button: 'right' })
  await expect(app.menuItem('delete')).toBeVisible()
  await read('the right-click menu of a baseplate’s row')
  await closeMenu()

  // ── A size set ─────────────────────────────────────────────────────────────
  await app.commandButton('addDrawer').click()
  await expect(app.drawerRow).toHaveAccessibleName('Size 400 × 300 mm')
  await app.expectRowSelected(app.drawerRow)
  await expect(app.sectionTitle('drawerProperties')).toBeVisible()
  await expect(action('Fill space')).toBeVisible()
  await read('the space selected')
  await app.drawerRow.click({ button: 'right' })
  await expect(app.menuItem('delete')).toBeVisible()
  await read('the right-click menu of the space’s row')
  await closeMenu()

  // What Fill space and Pad to space say when they can't be used.
  await app.drawerRow.click()
  await setSide(/^Space width/, '10')
  await expect(app.drawerRow).toHaveAccessibleName('Size 10 × 300 mm')
  await expect(action('Fill space')).toHaveAccessibleDescription(
    'No 42 mm cell fits in the space. Make the space larger or its clearance smaller.'
  )
  await read('a space no cell fits in')
  await app.row('Baseplate 1').click()
  await expect(action('Pad to space')).toHaveAccessibleDescription(
    'The baseplate doesn’t fit in the space. Remove cells or make the space larger.'
  )
  await read('a baseplate that doesn’t fit in the space')

  // History's names for what was done to the space, and Edit's with steps to undo.
  await app.drawerRow.click()
  await app.commandButton('deleteSelected').click()
  await expect(app.drawerRow).toHaveCount(0)
  await app.historyButton.click()
  await expect(app.historySteps.first()).toHaveText('Delete space')
  await read('History')
  await app.historyButton.click()
  await expect(app.history).toHaveCount(0)
  await app.openMenu('edit')
  await expect(app.menuItem('undo')).toBeVisible()
  await read('the Edit menu with steps to undo')
  await closeMenu()
  await app.menu('undo')
  await expect(app.drawerRow).toHaveAccessibleName('Size 10 × 300 mm')

  // Auto-arrange into a space, and the notice for a bin with no room in it.
  await app.addBin(1, 1)
  await app.addBin(3, 1)
  for (const name of ['Bin 1', 'Bin 2']) {
    if (await app.isRowSelected(app.row(name))) {
      await app.row(name).click({ modifiers: ['ControlOrMeta'] })
    }
    await app.expectRowSelected(app.row(name), false)
  }
  await app.menu('autoArrange')
  const dialog = page.getByRole('dialog', { name: 'Auto-arrange bins' })
  await expect(dialog.getByText(/^All 2 bins go side by side/)).toBeVisible()
  await dialog.getByText('Space', { exact: true }).click()
  for (const side of ['Space width', 'Space depth']) {
    await dialog.getByRole('button', { name: new RegExp(`^${side}`) }).click()
    const input = dialog.getByRole('textbox', { name: side })
    await input.fill('84')
    await input.press('Enter')
    await expect(dialog.getByRole('button', { name: `${side}, 84.0mm` })).toBeVisible()
  }
  await read('Auto-arrange into a space')
  await dialog.getByRole('button', { name: 'Arrange', exact: true }).click()
  await expect(page.getByText('Bin 2 doesn’t fit in the space')).toBeVisible()
  await read('the notice for a bin with no room')

  // What was read is the window with its new words in it, not an empty one.
  expectSeen(seen, [
    DESK_DRAWER_EXAMPLE,
    'No size set',
    'Set size',
    '400 × 300 mm',
    'Space properties',
    'aria-label: Space width, 400.0mm',
    'aria-label: Space clearance on each side, 0.50mm',
    'aria-label: Fill position across the space',
    'Fill space',
    'In the space',
    'aria-label: Align across the space',
    'Pad to space',
    'aria-label: Mounting screw holes: head diameter',
    'Set space size',
    'Change space',
    'Delete space',
    'Bin 2 doesn’t fit in the space',
    'Make the space larger, or allow rotation.',
    // From the Library tab.
    'Largest size'
  ])
  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin’s and a pocket’s properties, New project, Print and Preferences never say “drawer”', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const { read, seen } = reader()
  const at = { x: 700, y: 300 }

  // ── New project, as File > New project asks for it ─────────────────────────
  await app.startProject()
  await app.menu('newProject')
  const create = page.getByRole('button', { name: 'Create' })
  await expect(create).toBeVisible()
  await read('the New project dialog', [SPACE_EXAMPLES])
  await create.click()
  await expect(create).toHaveCount(0)

  // ── A bin's properties, and those of a pocket in it ────────────────────────
  await app.selectTool('bin')
  await page.mouse.click(at.x, at.y)
  await app.expectBinCount(1)
  await app.selectTool('select')
  await app.row('Bin 1').click()
  await app.expectRowSelected(app.row('Bin 1'))
  await expect(app.sectionTitle('binProperties')).toBeVisible()
  await read('a bin’s properties')
  await app.selectTool('rectangle')
  await app.drag({ x: at.x - 4, y: at.y - 4 }, { x: at.x + 4, y: at.y + 4 })
  await app.expectShapeCount(1)
  await app.selectTool('select')
  await app.row('Rectangle 1').click()
  await app.expectRowSelected(app.row('Rectangle 1'))
  await expect(app.sectionTitle('shapeProperties')).toBeVisible()
  await read('a pocket’s properties')

  // ── Print, with a baseplate whose mounting screw holes are left out ──────
  await app.addBaseplate(2, 2)
  await app.properties.getByRole('checkbox', { name: 'Mounting screw holes' }).click()
  await app.properties.getByRole('button', { name: /^Mounting screw holes: head diameter/ }).click()
  await page.keyboard.type('45')
  await page.keyboard.press('Enter')
  await expect(app.properties.getByText('Left out: too large for a cell.')).toBeVisible()
  await read('a baseplate whose mounting screw holes are left out')
  await app.switchTo('review')
  await expect(
    page.getByText(
      'Baseplate 1: Mounting screw holes. Left out: too large for a cell. Make them smaller.'
    )
  ).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await read('Print, with what to export and its warnings')
  await app.openExport()
  await read('Export in Print')
  await app.closeExport()
  await app.printView('plates').click()
  await expect(page.getByText(/^Choose a printer in Edit > Preferences…/)).toBeVisible()
  await read('Plates in Print with no printer chosen')

  // ── Preferences, each tab ──────────────────────────────────────────────────
  await app.menu('preferences')
  const preferences = page.getByRole('dialog', { name: 'Preferences' })
  const tabs = ['General', 'Colors', 'Printer', 'Units', 'Gridfinity']
  await expect(preferences.getByRole('tab')).toHaveText(tabs)
  for (const name of tabs) {
    const tab = preferences.getByRole('tab', { name, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(preferences.getByRole('tabpanel')).toBeVisible()
    await read(`Preferences, ${name}`)
  }

  // ── The print plates, once a printer is chosen ─────────────────────────────
  await preferences.getByRole('tab', { name: 'Printer', exact: true }).click()
  const printer = preferences.getByRole('combobox', { name: 'Print bed' })
  await printer.click()
  const bed = page.getByRole('option', { name: 'Bambu Lab A1 mini', exact: true })
  await expect(bed).toBeVisible()
  await read('the printers to choose from')
  await bed.click()
  await expect(printer).toHaveText('Bambu Lab A1 mini')
  await page.keyboard.press('Escape')
  await expect(preferences).toHaveCount(0)
  await expect(app.plateList.getByText(/^Baseplate 1/)).toBeVisible()
  await read('the print plates in Print')

  // What was read is those places, not an empty window.
  expectSeen(seen, [
    'Create',
    SPACE_EXAMPLES,
    'Fill with a baseplate',
    'Bin properties',
    'Shape properties',
    'Left out: too large for a cell.',
    'Baseplate 1: Mounting screw holes. Left out: too large for a cell. Make them smaller.',
    'aria-label: Export Baseplate 1',
    'Ready',
    'Choose a printer in Edit > Preferences…',
    'Print background',
    'Empty Print view',
    'This project',
    'Bambu Lab A1 mini'
  ])
  expect(app.errors, 'no renderer errors').toEqual([])
})

/** A baseplate as the app wrote it when its window said "Drawer screw holes". */
const PLATE = {
  id: 'plate',
  name: 'Baseplate 1',
  x: 0,
  y: 0,
  widthUnits: 4,
  depthUnits: 2,
  padding: { left: 0, right: 0, front: 0, back: 0 },
  features: [{ type: 'drawerScrewHoles', diameter: 3.4, headDiameter: 8, cells: 'all' }]
}

/** The space as the app wrote it when its window said "Drawer". */
const DRAWER = { x: 0, y: -84, width: 300, depth: 200, clearance: 0.5 }

test('a project saved when the window said “drawer” opens as it was, and one saved now has the same fields', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const path = (name: string): string => join(app.dir, `${name}.gfstudio`)
  const read = (file: string): Promise<Saved> =>
    readWhenComplete(file, async (bytes) => JSON.parse(bytes.toString('utf8')) as Saved)

  await app.startProject()
  const empty = (await app.save(path('empty'))) as unknown as Saved

  // ── A file from before opens with nothing to save, and is saved as it was ──
  const before: Saved = {
    ...empty,
    layoutSnapshot: { ...empty.layoutSnapshot, baseplates: [PLATE], drawer: DRAWER }
  }
  await writeFile(path('before'), JSON.stringify(before))
  await app.stubOpenDialog(path('before'))
  await app.menu('openProject')
  await expect(app.drawerRow).toHaveAccessibleName('Size 300 × 200 mm')
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 4×2')
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
  await app.stubSaveDialog(path('again'))
  await app.menu('saveAs')
  expect(withoutSaveTime(await read(path('again')))).toEqual(withoutSaveTime(before))
  // Its screw holes are the ones the window now calls Mounting screw holes.
  await app.row('Baseplate 1').click()
  await expect(app.properties.getByRole('checkbox', { name: 'Mounting screw holes' })).toBeChecked()

  // ── The same made in the window as it is now has the same fields ───────────
  await app.menu('newProject')
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await app.addBaseplate(4, 2)
  await app.properties.getByRole('checkbox', { name: 'Mounting screw holes' }).click()
  await app.commandButton('addDrawer').click()
  await expect(app.drawerRow).toHaveAccessibleName('Size 400 × 300 mm')
  const now = (await app.save(path('now'))) as unknown as Saved
  expect(fieldsOf(now)).toEqual(fieldsOf(before))
  expect(fieldsOf(now.layoutSnapshot.drawer, 'drawer')).toEqual(
    ['clearance', 'depth', 'width', 'x', 'y'].map((field) => `drawer.${field}`)
  )
  expect(now.layoutSnapshot.baseplates).toMatchObject([
    { features: [{ type: 'drawerScrewHoles', diameter: 3.4, headDiameter: 8, cells: 'all' }] }
  ])
  expect(app.errors, 'no renderer errors').toEqual([])
})
