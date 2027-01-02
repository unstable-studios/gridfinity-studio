import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { escapeRegExp, StudioApp } from './app'
import type { SavedProject } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** The examples, in the order the welcome screen lists them. */
const EXAMPLES = ['Desk drawer', 'Battery tray', 'Socket tray', 'Divided tray', 'Tool tray']

/**
 * Open an example from its row on the welcome screen, which reads as its name and then what is
 * in it.
 */
async function openExample(name: string, description: string): Promise<void> {
  const row = app.page.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)} `) })
  await expect(row).toHaveText(`${name} ${description}`)
  await row.click()
  // A new project under the example's name, with nothing of the person's in it yet.
  await expect(app.leftPanel).toContainText(name)
  await expect(app.page.getByText('Unsaved', { exact: true })).toHaveCount(0)
}

/** The mark in the top bar of a project with changes that are not saved. */
const unsavedMark = (): Locator => app.page.getByText('Unsaved', { exact: true })

/**
 * A place on the canvas inside the first bin of a project on the home view: the bin at the
 * canvas origin, which is two cells or more each way in what these tests open.
 */
const IN_FIRST_BIN = { x: 400, y: 680 }
/** A place on the canvas with nothing on it, in those projects and after the view is moved. */
const EMPTY_CANVAS = { x: 620, y: 300 }

/**
 * Wait until the canvas has drawn what was last changed. A press is matched to an item by what
 * is drawn, so one that comes sooner can find what was there before.
 */
const canvasDrawn = (): Promise<void> =>
  app.page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  )

/**
 * Pick an example from File > New from example, with a project open. The submenu lists the
 * examples by name alone.
 */
async function pickFromMenu(name: string): Promise<void> {
  await app.openMenu('file')
  await app.menuItem('newFromExample').hover()
  await app.menuItemNamed(name, { exact: true }).click()
  await expect(app.menus).toHaveCount(0)
}

/** That the app has said nothing about the project: an example opens with no notice. */
async function expectNoNotice(): Promise<void> {
  await expect(app.page.locator('[data-sonner-toast]')).toHaveCount(0)
}

/**
 * In Preview: that each of this many bins and baseplates is built, and that nothing is said
 * under them. A problem, a pocket in no bin and a build's warnings are all listed after the
 * items, so with none of them the list ends with the last item's "Ready".
 */
async function expectBuiltWithNoWarning(items: number): Promise<void> {
  const { page } = app
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(items, { timeout: 30_000 })
  await expect(page.getByText(/could not be cut|Couldn’t build/)).toHaveCount(0)
  await expect(app.leftPanelList).toHaveText(/Ready$/)
  // Warnings are the only list there while Preview shows the layout.
  await expect(app.leftPanelList.getByRole('listitem')).toHaveCount(0)
  await expectNoNotice()
  await app.switchTo('layout')
}

/** What a saved project holds besides what every spec reads. */
type SavedPatterns = SavedProject & {
  layoutSnapshot: { patterns: { sourceId: string; groupId: string; axes: { count: number }[] }[] }
}

test('an example opens from the welcome screen as a new project, and builds', async () => {
  app = await StudioApp.launch()
  const { page } = app

  // The welcome screen lists the examples.
  for (const name of EXAMPLES) {
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible()
  }

  await page.getByRole('button', { name: /^Tool tray/ }).click()
  await app.expectBinCount(2)
  await app.expectShapeCount(5)

  // Both bins build, with nothing to warn about.
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await expect(page.getByText(/could not be cut|Couldn’t build/)).toHaveCount(0)

  // It has no file yet: saving asks where, and writes the example's bins and shapes.
  await app.switchTo('layout')
  const saved = await app.save(join(app.dir, 'tool-tray.gfstudio'))
  expect(saved.layoutSnapshot.groups).toHaveLength(2)
  expect(saved.layoutSnapshot.shapes).toHaveLength(5)
  expect(saved.layoutSnapshot.shapes.every((shape) => shape.groupId !== null)).toBe(true)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Desk drawer opens with its space, the baseplate that fills it and five bins, and all of it builds', async () => {
  app = await StudioApp.launch()

  await openExample('Desk drawer', 'A space, its baseplate and five bins')

  // The outline: the space with its size, one baseplate, and the bins by what goes in them.
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 220 × 180 mm/)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 5×4')
  await app.expectBinCount(5)
  await expect(app.binRows).toHaveText([
    /Pens.*4×1 \(3u\)/,
    /Glue stick.*1×1 \(3u\)/,
    /Tape.*2×2 \(3u\)/,
    /Clips and pins.*1×2 \(3u\)/,
    /Sticky notes.*2×2 \(3u, hollow\)/
  ])
  // Two slots, a round pocket, another, and two compartments. The hollow bin has none.
  await app.expectShapeCount(6)
  await expectNoNotice()

  // The five bins and the baseplate build, with nothing to warn about.
  await expectBuiltWithNoWarning(6)

  // Saved, it is the space, the baseplate in it and the bins on the baseplate's cells.
  const saved = await app.save(join(app.dir, 'desk-drawer.gfstudio'))
  const { drawer, baseplates, groups, gridConfig } = saved.layoutSnapshot
  expect(drawer).toMatchObject({ width: 220, depth: 180 })
  expect(baseplates).toHaveLength(1)
  const [plate] = baseplates
  expect([plate.widthUnits, plate.depthUnits]).toEqual([5, 4])
  // Inside the space, and the grid is in line with it.
  const cell = groups[0].width / groups[0].metadata!.widthUnits!
  expect(plate.x).toBeGreaterThanOrEqual(drawer!.x)
  expect(plate.x + plate.widthUnits * cell).toBeLessThanOrEqual(drawer!.x + drawer!.width)
  expect(plate.y).toBeLessThanOrEqual(drawer!.y)
  expect(plate.y - plate.depthUnits * cell).toBeGreaterThanOrEqual(drawer!.y - drawer!.depth)
  for (const axis of ['x', 'y'] as const) {
    const cells = (gridConfig.origin[axis] - plate[axis]) / cell
    expect(cells, `the grid is in line with the baseplate along ${axis}`).toBeCloseTo(
      Math.round(cells)
    )
  }
  expect(groups).toHaveLength(5)
  for (const bin of groups) {
    const name = bin.metadata?.name
    expect(bin.x, `${name} starts on the baseplate`).toBeGreaterThanOrEqual(plate.x)
    expect(bin.x + bin.width, `${name} ends on it`).toBeLessThanOrEqual(
      plate.x + plate.widthUnits * cell
    )
    expect(bin.y, `${name} starts on the baseplate`).toBeLessThanOrEqual(plate.y)
    expect(bin.y - bin.height, `${name} ends on it`).toBeGreaterThanOrEqual(
      plate.y - plate.depthUnits * cell
    )
  }

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Battery tray opens with a pattern of library pockets in each of its two bins, and both build', async () => {
  app = await StudioApp.launch()

  await openExample('Battery tray', 'AA and AAA pockets from the library, as patterns')

  // The outline: a bin for each size, and in each a pattern of one pocket from the library.
  await app.expectBinCount(2)
  await expect(app.binRows).toHaveText([/AA.*2×2 \(3u\)/, /AAA.*1×2 \(3u\)/])
  await expect(app.row('Pattern')).toHaveCount(2)
  // A pattern's pocket is listed once, under it, by the name the library gives it.
  await app.expectShapeCount(2)
  // The space after the name keeps the AAA bin's row out, which reads "AAA 1×2 (3u)".
  await expect(app.row(/^AA 1 /)).toHaveCount(1)
  await expect(app.row(/^AAA 1 /)).toHaveCount(1)
  // No space and no baseplate: this one is about the pockets.
  await expect(app.drawerRow).toHaveCount(0)
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await expectNoNotice()

  // Both bins build with every copy cut, and nothing to warn about.
  await expectBuiltWithNoWarning(2)

  // Saved, each pattern repeats the one pocket of its bin, along both axes.
  const saved = (await app.save(join(app.dir, 'battery-tray.gfstudio'))) as SavedPatterns
  const { groups, shapes, patterns } = saved.layoutSnapshot
  expect(groups).toHaveLength(2)
  expect(shapes).toHaveLength(2)
  expect(patterns).toHaveLength(2)
  for (const [index, pattern] of patterns.entries()) {
    expect(pattern.groupId).toBe(groups[index].id)
    expect(groups[index].childIds).toEqual([pattern.sourceId])
    expect(pattern.axes).toHaveLength(2)
    for (const axis of pattern.axes) expect(axis.count).toBeGreaterThan(1)
  }

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('File > New from example lists the examples, asks before it replaces unsaved work, and opens one with a project open', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  // A project of the person's own, with something in it to lose.
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await expect(unsavedMark()).toBeVisible()

  // Under New project, the examples the Welcome screen lists, in its order, by name alone.
  await app.openMenu('file')
  await expect(app.menus).toHaveCount(1)
  await expect(app.submenuItems).toHaveCount(0)
  const inFile = await app.menus.first().getByRole('menuitem').allTextContents()
  const newProject = inFile.findIndex((item) => item.startsWith(app.commandName('newProject')))
  expect(newProject).toBeGreaterThanOrEqual(0)
  expect(inFile[newProject + 1]).toBe(app.commandName('newFromExample'))
  await app.menuItem('newFromExample').hover()
  await expect(app.submenuItems).toHaveText(EXAMPLES)
  await app.page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)

  // Picking one asks about the unsaved work first. Cancel leaves the project as it was.
  expect(await app.promptCount()).toBe(0)
  await app.answerUnsavedPrompt('cancel')
  await pickFromMenu('Tool tray')
  await expect.poll(() => app.promptCount(), 'the question was asked').toBe(1)
  await expect(app.leftPanel).toContainText('Untitled project')
  await expect(app.leftPanel).not.toContainText('Tool tray')
  await app.expectBinCount(1)
  await expect(app.binRows).toHaveText([/Bin 1.*2×2 \(3u\)/])
  await app.expectShapeCount(0)
  await expect(unsavedMark()).toBeVisible()

  // The project is left far from where an example is built, and with another tool: a press
  // where the bin was finds nothing now.
  const { page } = app
  await page.mouse.click(EMPTY_CANVAS.x, EMPTY_CANVAS.y)
  await expect(app.properties).toHaveCount(0)
  await page.mouse.click(IN_FIRST_BIN.x, IN_FIRST_BIN.y)
  await expect(app.propertiesHeading).toBeVisible()
  await page.mouse.click(EMPTY_CANVAS.x, EMPTY_CANVAS.y)
  await expect(app.properties).toHaveCount(0)
  await page.mouse.move(700, 450)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(1100, 150, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  await canvasDrawn()
  await page.mouse.click(IN_FIRST_BIN.x, IN_FIRST_BIN.y)
  await expect(app.properties).toHaveCount(0)
  await app.selectTool('bin')
  await app.expectToolPressed('bin')

  // Choosing to drop the work opens the example under its name, with nothing to save.
  await app.answerUnsavedPrompt('discard')
  await pickFromMenu('Tool tray')
  await expect.poll(() => app.promptCount(), 'the question was asked again').toBe(2)
  await expect(app.leftPanel).toContainText('Tool tray')
  // On the home view and with Select, as from the Welcome screen: its first bin is where the
  // project's was before the view was moved.
  await app.expectToolPressed('select')
  await canvasDrawn()
  await page.mouse.click(IN_FIRST_BIN.x, IN_FIRST_BIN.y)
  await expect(app.propertiesHeading).toBeVisible()
  await expect(app.leftPanel).not.toContainText('Untitled project')
  await app.expectBinCount(2)
  await app.expectShapeCount(5)
  await expect(unsavedMark()).toHaveCount(0)
  await expectNoNotice()

  // An example just opened has nothing of the person's in it: another opens without asking.
  await pickFromMenu('Desk drawer')
  await expect(app.leftPanel).toContainText('Desk drawer')
  await expect(app.leftPanel).not.toContainText('Tool tray')
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 220 × 180 mm/)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await app.expectBinCount(5)
  await expect(unsavedMark()).toHaveCount(0)
  await expectNoNotice()
  expect(await app.promptCount(), 'nothing was asked').toBe(2)

  // Opened this way it is the project the Welcome screen opens: all of it builds.
  await expectBuiltWithNoWarning(6)

  expect(app.errors, 'no renderer errors').toEqual([])
})
