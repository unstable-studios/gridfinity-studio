import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'
import type { SavedBaseplate, SavedProject } from './app'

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
const rightOf = (box: Box): number => box.x + box.width
const footOf = (box: Box): number => box.y + box.height
/** Whether two boxes share any of the window. */
const overlap = (a: Box, b: Box): boolean =>
  a.x < rightOf(b) && b.x < rightOf(a) && a.y < footOf(b) && b.y < footOf(a)
/** The size of the window's page. */
const pageSize = (): Promise<number[]> => app.page.evaluate(() => [innerWidth, innerHeight])

/** Make the window's page this size. */
async function sizeWindow(width: number, height: number): Promise<void> {
  await app.electronApp.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [width, height]
  )
  await expect.poll(pageSize).toEqual([width, height])
}

// ── The dialog ───────────────────────────────────────────────────────────────

const welcomeButton = (): Locator => app.page.getByRole('button', { name: 'New project' })
const nameField = (): Locator =>
  app.newProjectDialog.getByRole('textbox', { name: 'Name', exact: true })
const create = (): Locator => app.newProjectDialog.getByRole('button', { name: 'Create' })
const fill = (): Locator =>
  app.newProjectDialog.getByRole('checkbox', { name: 'Fill with a baseplate' })
/** A side of the space while its field is closed: it reads as its name and what it holds. */
const side = (name: 'width' | 'depth'): Locator =>
  app.newProjectDialog.getByRole('button', { name: new RegExp(`^Space ${name}, `) })

/** Type into a side of the space and enter it. No text leaves the side empty. */
async function typeSide(name: 'width' | 'depth', mm: string): Promise<void> {
  await side(name).click()
  const field = app.newProjectDialog.getByRole('textbox', { name: `Space ${name}`, exact: true })
  await field.fill(mm)
  await field.press('Enter')
  await expect(field).toHaveCount(0)
}

const NO_SIZE_LINE = 'Enter a width and a depth to fill it.'
const FILLS_LINE = 'A 9×7 baseplate fits, centered in the space.'

/** That the dialog is as it opens: nothing typed for the space, and the keyboard in the name. */
async function expectDialogAsOpened(): Promise<void> {
  const dialog = app.newProjectDialog
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Set the grid and the space for this project.')
  await expect(nameField()).toBeFocused()
  await expect(nameField()).toHaveValue('Untitled project')
  const space = dialog.getByRole('group', { name: 'Space', exact: true })
  await expect(space).toContainText('What the bins have to fit in: a drawer, a shelf or a box.')
  await expect(space).toContainText('Leave it empty to set it later.')
  await expect(side('width')).toHaveAccessibleName('Space width, empty')
  await expect(side('depth')).toHaveAccessibleName('Space depth, empty')
  // Dimmed, with the one thing that turns it back on beside it and read with it.
  await expect(fill()).toBeDisabled()
  await expect(fill()).not.toBeChecked()
  await expect(fill()).toHaveAccessibleDescription(NO_SIZE_LINE)
  await expect(space.getByText(NO_SIZE_LINE)).toBeVisible()
}

/** That all of the dialog is in the window, with nothing of it to scroll to. */
async function expectDialogFits(): Promise<void> {
  const [width, height] = await pageSize()
  const box = await boxOf(app.newProjectDialog)
  expect(box.x, 'left').toBeGreaterThanOrEqual(0)
  expect(box.y, 'top').toBeGreaterThanOrEqual(0)
  expect(rightOf(box), 'right').toBeLessThanOrEqual(width)
  expect(footOf(box), 'foot').toBeLessThanOrEqual(height)
  const scrolls = await app.newProjectDialog.evaluate(
    (el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth
  )
  expect(scrolls, 'nothing in it is cut off').toBe(false)
  // What is in it is inside it: the box around the space is wider than the fields, by design.
  for (const part of [
    nameField(),
    side('width'),
    side('depth'),
    fill(),
    create(),
    app.newProjectDialog.getByRole('button', { name: 'Cancel' }),
    app.newProjectDialog.getByRole('group', { name: 'Space', exact: true })
  ]) {
    const inside = await boxOf(part)
    expect(inside.x).toBeGreaterThanOrEqual(box.x)
    expect(rightOf(inside)).toBeLessThanOrEqual(rightOf(box))
    expect(inside.y).toBeGreaterThanOrEqual(box.y)
    expect(footOf(inside)).toBeLessThanOrEqual(footOf(box))
  }
}

// ── The project it makes ─────────────────────────────────────────────────────

/** That nothing is selected, there is nothing to undo, and the tool is Select. */
async function expectFreshProject(): Promise<void> {
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(app.selectedRows).toHaveCount(0)
  await expect(app.properties).toHaveCount(0)
  await app.expectToolPressed('select')
  await app.expectWorkingOnBaseplates(false)
  await expect(app.undoRedoKeys).toHaveCount(0)
  await app.openMenu('edit')
  await expect(app.menuItem('undo')).toBeDisabled()
  await expect(app.menuItem('redo')).toBeDisabled()
  await app.page.keyboard.press('Escape')
  await expect(app.menus).toHaveCount(0)
}

/**
 * Where the space is drawn in the window. A rectangle is drawn in no bin and the project saved,
 * which is how places on the canvas are found; so this is called after everything that is about
 * the project as it was made.
 */
async function spaceOnScreen(file: string): Promise<{ box: Box; saved: SavedProject }> {
  const [from, to] = [
    { x: 500, y: 250 },
    { x: 540, y: 280 }
  ]
  await app.selectTool('rectangle')
  await app.drag(from, to)
  await app.expectShapeCount(1)
  await app.selectTool('select')
  await app.page.keyboard.press('Escape')
  const saved = await app.save(join(app.dir, file))
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
  const drawer = saved.layoutSnapshot.drawer!
  // The space's place is its lower left corner, and Y is stored increasing down.
  const lowerLeft = toScreen({ x: drawer.x, y: drawer.y })
  const upperRight = toScreen({ x: drawer.x + drawer.width, y: drawer.y - drawer.depth })
  const box = {
    x: lowerLeft.x,
    y: upperRight.y,
    width: upperRight.x - lowerLeft.x,
    height: lowerLeft.y - upperRight.y
  }
  return { box, saved }
}

/** That the whole space is in the window, under the top bar and clear of what floats over it. */
async function expectSpaceShowsWhole(space: Box): Promise<void> {
  const [width, height] = await pageSize()
  const bar = await boxOf(app.page.locator('header'))
  expect(space.width, 'it is drawn with a size').toBeGreaterThan(100)
  expect(space.height).toBeGreaterThan(75)
  expect(space.x, 'inside the window at the left').toBeGreaterThan(0)
  expect(rightOf(space), 'and at the right').toBeLessThan(width)
  expect(space.y, 'under the top bar').toBeGreaterThan(footOf(bar))
  expect(footOf(space), 'and over the window’s foot').toBeLessThan(height)
  for (const [name, part] of [
    ['the left panel', app.leftPanel],
    ['the tool rail', app.toolRail],
    ['the hint', app.hintCard],
    ['the History button', app.historyButton]
  ] as const) {
    expect(overlap(space, await boxOf(part)), `clear of ${name}`).toBe(false)
  }
}

test('New project on the Welcome screen asks for the space, and makes it with its baseplate', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await sizeWindow(1280, 800)

  await welcomeButton().click()
  await expectDialogAsOpened()

  // ── A width alone turns nothing on ─────────────────────────────────────────
  await typeSide('width', '400')
  await expect(side('width')).toHaveAccessibleName('Space width, 400.0mm')
  await expect(fill()).toBeDisabled()
  // The one thing left to do, now that there is a width.
  await expect(fill()).toHaveAccessibleDescription('Enter a depth to fill it.')

  // ── With the depth, the checkbox is ticked and says what it adds ───────────
  await typeSide('depth', '300')
  await expect(fill()).toBeEnabled()
  await expect(fill()).toBeChecked()
  await expect(fill()).toHaveAccessibleDescription(FILLS_LINE)
  await expect(app.newProjectDialog.getByText(FILLS_LINE)).toBeVisible()
  await create().click()

  // ── The project: its space and one baseplate, as what it begins with ───────
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 400 × 300 mm/)
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 9×7')
  await expect(app.listTitle('bins', 0)).toBeVisible()
  await expect(app.leftPanel).toContainText('Untitled project')
  await expectFreshProject()

  // ── The view: the whole space, clear of the panels and of where Properties opens ──
  const { box, saved } = await spaceOnScreen('filled.gfstudio')
  await expectSpaceShowsWhole(box)
  await app.drawerRow.click()
  await expect(app.properties).toBeVisible()
  expect(overlap(box, await boxOf(app.properties)), 'clear of Properties').toBe(false)
  await page.keyboard.press('Escape')

  // ── The file: the space as Set size makes it, and the baseplate Fill space adds ──
  const made = saved.layoutSnapshot
  expect(made.drawer).toMatchObject({ x: 0, y: 0, width: 400, depth: 300 })
  expect(made.baseplates).toHaveLength(1)
  expect(made.groups).toEqual([])

  // The same in a project with no size: Set size, at 400 × 300 to start with, then Fill space.
  await app.answerUnsavedPrompt('discard')
  await app.menu('newProject')
  await expectDialogAsOpened()
  await create().click()
  await expect(app.newProjectDialog).toHaveCount(0)
  await app.section('space').getByRole('button', { name: 'Set size', exact: true }).click()
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 400 × 300 mm/)
  await app.properties.getByRole('button', { name: 'Fill space', exact: true }).click()
  await expect(app.listTitle('baseplates', 1)).toBeVisible()
  const byHand = (await app.save(join(app.dir, 'by-hand.gfstudio'))).layoutSnapshot
  expect(made.drawer).toEqual(byHand.drawer)
  expect(made.gridConfig.origin).toEqual(byHand.gridConfig.origin)
  // Each has an id of its own.
  const place = (plate: SavedBaseplate): SavedBaseplate => ({ ...plate, id: '' })
  expect(made.baseplates.map(place)).toEqual(byHand.baseplates.map(place))

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('File > New project asks the same, and a size alone makes the space with no baseplate', async () => {
  app = await StudioApp.launch()
  await sizeWindow(1280, 800)
  await app.startProject()
  // A tool other than Select, which the project before this one was left with.
  await app.selectTool('bin')
  await app.expectToolPressed('bin')

  await app.menu('newProject')
  await expectDialogAsOpened()
  await typeSide('width', '400')
  await typeSide('depth', '300')
  await expect(fill()).toBeChecked()
  await fill().click()
  await expect(fill()).not.toBeChecked()
  // The line still says what ticking it would add.
  await expect(fill()).toHaveAccessibleDescription(FILLS_LINE)
  await create().click()

  await expect(app.drawerRow).toHaveAccessibleName(/^Size 400 × 300 mm/)
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await expect(app.listTitle('bins', 0)).toBeVisible()
  await expectFreshProject()

  // A project that is only its space is unsaved work: New project asks before replacing it,
  // which it did not for the empty project this one replaced.
  expect(await app.promptCount()).toBe(0)
  await app.answerUnsavedPrompt('cancel')
  await app.menu('newProject')
  await expect.poll(() => app.promptCount(), 'the question was asked').toBe(1)
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 400 × 300 mm/)

  const { box, saved } = await spaceOnScreen('space-alone.gfstudio')
  await expectSpaceShowsWhole(box)
  expect(saved.layoutSnapshot.drawer).toMatchObject({ width: 400, depth: 300 })
  expect(saved.layoutSnapshot.baseplates).toEqual([])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a space no cell fits in and one with a side missing say what to do, and a cleared size makes a project with none', async () => {
  app = await StudioApp.launch()
  await welcomeButton().click()
  await expectDialogAsOpened()

  // ── Too small for one cell: dimmed, with what to change ────────────────────
  await typeSide('width', '400')
  await typeSide('depth', '30')
  const tooSmall = /^No \S+ mm cell fits in the space\. Make the space larger to fill it\.$/
  await expect(fill()).toBeDisabled()
  await expect(fill()).not.toBeChecked()
  await expect(fill()).toHaveAccessibleDescription(tooSmall)
  await expect(app.newProjectDialog.getByText(tooSmall)).toBeVisible()

  // ── One side cleared: Create makes nothing, and says what to do ────────────
  await typeSide('depth', '')
  await expect(side('depth')).toHaveAccessibleName('Space depth, empty')
  await expect(fill()).toHaveAccessibleDescription('Enter a depth to fill it.')
  await create().click()
  const note = app.newProjectDialog.getByText(
    'Enter a depth too, or clear the width to set the space later.'
  )
  await expect(note).toBeVisible()
  await expect(app.newProjectDialog).toBeVisible()
  await expect(create()).toHaveAccessibleDescription(
    /Enter a depth too, or clear the width to set the space later\./
  )
  // The keyboard is on the note, which a screen reader then reads.
  await expect(app.newProjectDialog.locator(':focus')).toContainText('Enter a depth too')

  // ── Both sides cleared: the project with no size ───────────────────────────
  await typeSide('width', '')
  await expect(note).toHaveCount(0)
  await create().click()
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(app.section('space')).toContainText('No size set')
  await expect(app.drawerRow).toHaveCount(0)
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await expectFreshProject()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Enter with nothing typed creates the project, and Cancel and Esc go back to the Welcome screen', async () => {
  app = await StudioApp.launch()
  const { page } = app

  // ── Esc, then Cancel: the Welcome screen again, with the keyboard on its button ──
  await welcomeButton().click()
  await expectDialogAsOpened()
  await page.keyboard.press('Escape')
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(welcomeButton()).toBeVisible()
  await expect(welcomeButton()).toBeFocused()

  await welcomeButton().click()
  await expectDialogAsOpened()

  // ── Esc in a number gives up the number, and the dialog stays ──────────────
  await side('width').click()
  const typing = app.newProjectDialog.getByRole('textbox', { name: 'Space width', exact: true })
  await typing.fill('40')
  await typing.press('Escape')
  await expect(typing).toHaveCount(0)
  await expect(app.newProjectDialog).toBeVisible()
  await expect(side('width')).toHaveAccessibleName('Space width, empty')

  // ── A drag that is given up leaves the side empty, not at where the drag started from ──
  const grip = await boxOf(side('depth'))
  const [gripX, gripY] = [grip.x + grip.width / 2, grip.y + grip.height / 2]
  await page.mouse.move(gripX, gripY)
  await page.mouse.down()
  await page.mouse.move(gripX + 40, gripY, { steps: 4 })
  await expect(side('depth')).toHaveAccessibleName('Space depth, 10.0mm')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(app.newProjectDialog).toBeVisible()
  await expect(side('depth')).toHaveAccessibleName('Space depth, empty')
  await expect(fill()).toHaveAccessibleDescription(NO_SIZE_LINE)

  await typeSide('width', '400')
  await app.newProjectDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(welcomeButton()).toBeFocused()
  await expect(page.locator('aside')).toHaveCount(0)

  // ── Opened by the keyboard, it starts over, and a held Enter creates nothing ──
  await page.keyboard.down('Enter')
  await expectDialogAsOpened()
  // The key repeats while it is held, now with the keyboard in the name.
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(app.newProjectDialog).toBeVisible()
  await expect(nameField()).toBeFocused()

  // ── Enter with nothing typed: the project with no size ─────────────────────
  await page.keyboard.press('Enter')
  await expect(app.newProjectDialog).toHaveCount(0)
  await expect(app.leftPanel).toContainText('Untitled project')
  await expect(app.section('space')).toContainText('No size set')
  await expect(
    app.section('space').getByRole('button', { name: 'Set size', exact: true })
  ).toBeVisible()
  await expect(app.listTitle('baseplates', 0)).toBeVisible()
  await expect(app.listTitle('bins', 0)).toBeVisible()
  await expectFreshProject()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the dialog fits the smallest window, and so does the space it makes', async () => {
  app = await StudioApp.launch()
  await sizeWindow(800, 600)

  await welcomeButton().click()
  await expectDialogAsOpened()
  await expectDialogFits()

  // At its tallest: the longest line under the checkbox, and the note that answers Create.
  await typeSide('width', '30')
  await create().click()
  await expect(
    app.newProjectDialog.getByText('Enter a depth too, or clear the width to set the space later.')
  ).toBeVisible()
  await expectDialogFits()
  await typeSide('depth', '300')
  await expect(fill()).toHaveAccessibleDescription(/^No \S+ mm cell fits in the space\./)
  await expectDialogFits()

  // ── The space and its baseplate, in a window with no room to spare ─────────
  await typeSide('width', '400')
  await expect(fill()).toBeChecked()
  await expectDialogFits()
  await create().click()
  await expect(app.drawerRow).toHaveAccessibleName(/^Size 400 × 300 mm/)
  await expect(app.row('Baseplate 1')).toHaveAccessibleName('Baseplate 1 9×7')
  await expectFreshProject()
  const { box } = await spaceOnScreen('small-window.gfstudio')
  await expectSpaceShowsWhole(box)

  expect(app.errors, 'no renderer errors').toEqual([])
})
