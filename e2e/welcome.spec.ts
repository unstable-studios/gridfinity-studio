import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { escapeRegExp, StudioApp } from './app'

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

// ── What the Welcome screen holds ────────────────────────────────────────────

/** What the app is for, under its name. It is drawn on two lines, which break after the comma. */
const TAGLINE = ['Plan a space, lay out its baseplates and bins,', 'and export them for printing.']
/** The examples, in the order they are listed. */
const EXAMPLES = ['Desk drawer', 'Battery tray', 'Socket tray', 'Divided tray', 'Tool tray']
/** How wide the column is, in px: the most a row in it can be. */
const COLUMN_WIDTH = 384

const title = (): Locator =>
  app.page.getByRole('heading', { name: 'Gridfinity Studio', exact: true })
/** The mark over the name: the drawing that comes right before it. */
const logo = (): Locator => title().locator('xpath=preceding-sibling::*[1][name()="svg"]')
const tagline = (): Locator => app.page.getByText(TAGLINE.join(' '), { exact: true })
const newProject = (): Locator => app.page.getByRole('button', { name: 'New project', exact: true })
const openProject = (): Locator =>
  app.page.getByRole('button', { name: 'Open project…', exact: true })
const listTitle = (name: 'Recent projects' | 'Examples'): Locator =>
  app.page.getByText(name, { exact: true })
/** A recent project's row, which reads as the name of its file. */
const recent = (name: string): Locator =>
  app.page.getByRole('button', { name: `${name}.gfstudio`, exact: true })
/** An example's row, which reads as its name and then what is in it. */
const example = (name: string): Locator =>
  app.page.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)} `) })
const examples = (): Locator[] => EXAMPLES.map(example)
/** Every button of the screen, in the order of the page. */
const buttons = (): Locator => app.page.getByRole('button')
/** What those buttons read as, for the recent projects saved under `names`, newest first. */
const buttonTexts = (names: string[] = []): (string | RegExp)[] => [
  'New project',
  'Open project…',
  ...names.map((name) => `${name}.gfstudio`),
  ...EXAMPLES.map((name) => new RegExp(`^${escapeRegExp(name)} `))
]

/** That each of these starts under the one before it, so they read down the page in this order. */
async function expectDownThePage(parts: Locator[]): Promise<void> {
  let foot = -Infinity
  for (const [index, part] of parts.entries()) {
    const box = await boxOf(part)
    expect(
      box.y,
      `part ${index + 1} from the top starts under part ${index}`
    ).toBeGreaterThanOrEqual(foot)
    foot = footOf(box)
  }
}

/** That Tab goes from the first of these to each of the others in turn. */
async function expectTabOrder(stops: Locator[]): Promise<void> {
  await stops[0].focus()
  await expect(stops[0]).toBeFocused()
  for (const stop of stops.slice(1)) {
    await app.page.keyboard.press('Tab')
    await expect(stop).toBeFocused()
  }
}

/**
 * Save the open project under each of these names in turn, which makes each a recent project,
 * the last one saved first in the list.
 */
async function saveAs(names: string[]): Promise<void> {
  for (const name of names) {
    await app.stubSaveDialog(join(app.dir, `${name}.gfstudio`))
    await app.menu('saveAs')
    // The window takes the file's name once the save has ended, and the main process has
    // written its list of recent projects by then.
    await expect(app.page).toHaveTitle(new RegExp(`^${escapeRegExp(name)} - `))
  }
}

/** Whether all of it is inside the window's page, as the page is scrolled now. */
async function whollyInWindow(part: Locator): Promise<boolean> {
  const box = await boxOf(part)
  const [width, height] = await pageSize()
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && footOf(box) <= height
}

/**
 * How much room a row has left after its text, in px. A row is one line, which is cut and ends
 * in "…" when the column is too narrow for it: then this is under 0, by what does not fit.
 */
const roomAfterText = (row: Locator): Promise<number> =>
  row.evaluate((element) => {
    const { right } = element.getBoundingClientRect()
    const inside = right - parseFloat(getComputedStyle(element).paddingRight)
    return inside - element.lastElementChild!.getBoundingClientRect().right
  })

/** Whether none of it is: it is above or below what shows. */
async function outOfWindow(part: Locator): Promise<boolean> {
  const box = await boxOf(part)
  const [, height] = await pageSize()
  return footOf(box) <= 0 || box.y >= height
}

// ─────────────────────────────────────────────────────────────────────────────

test('the Welcome screen says what the app is for, and with no recent projects the examples follow its two buttons', async () => {
  app = await StudioApp.launch()
  const { page } = app

  await expect(tagline()).toBeVisible()
  // On two lines, as it is drawn.
  await expectDownThePage(TAGLINE.map((line) => page.getByText(line, { exact: true })))

  // Nothing is listed but the examples: every button there is, from the top.
  await expect(listTitle('Examples')).toBeVisible()
  await expect(listTitle('Recent projects')).toHaveCount(0)
  await expect(buttons()).toHaveText(buttonTexts())
  await expectDownThePage([
    logo(),
    title(),
    tagline(),
    newProject(),
    openProject(),
    listTitle('Examples'),
    ...examples()
  ])
  // The keyboard starts on New project: nothing on the screen comes before it.
  await page.keyboard.press('Tab')
  await expect(newProject()).toBeFocused()
  await expectTabOrder([newProject(), openProject(), ...examples()])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('recent projects come before the examples, on the screen and for the keyboard', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  await saveAs(['first', 'second'])
  expect(app.errors, 'no renderer errors while saving').toEqual([])

  // The app again: no project is open, so it is the Welcome screen, with what was saved.
  app = await app.restart()
  const { page } = app
  await expect(buttons()).toHaveText(buttonTexts(['second', 'first']))
  await expect(tagline()).toBeVisible()
  await expectDownThePage([
    logo(),
    title(),
    tagline(),
    newProject(),
    openProject(),
    listTitle('Recent projects'),
    recent('second'),
    recent('first'),
    listTitle('Examples'),
    ...examples()
  ])
  await expectTabOrder([
    newProject(),
    openProject(),
    recent('second'),
    recent('first'),
    ...examples()
  ])

  // A recent project still opens from its row.
  await recent('first').click()
  await expect(page).toHaveTitle(/^first - /)
  await app.expectBinCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('in the smallest window the column starts at its top and scrolls down to the last example, with a full list of recent projects', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  // One more than the list keeps, so it is full: the ten saved last, and the first has gone.
  const names = Array.from({ length: 11 }, (_, index) => `project-${index + 1}`)
  await saveAs(names)
  expect(app.errors, 'no renderer errors while saving').toEqual([])

  app = await app.restart()
  const { page } = app
  await sizeWindow(800, 600)
  await expect(buttons()).toHaveText(buttonTexts(names.slice(1).reverse()))
  const lastExample = examples()[EXAMPLES.length - 1]

  // Each example is on one line of the column, with its name and all of what it says is in it.
  const rowHeight = (await boxOf(recent(names[names.length - 1]))).height
  for (const [index, row] of examples().entries()) {
    const box = await boxOf(row)
    expect(box.width, `${EXAMPLES[index]} is as wide as the column`).toBe(COLUMN_WIDTH)
    expect(box.height, `${EXAMPLES[index]} is one line`).toBe(rowHeight)
    expect(await roomAfterText(row), `${EXAMPLES[index]} is not cut`).toBeGreaterThanOrEqual(0)
  }

  // It starts at the top, with the end of the column below the window. The page is the size of
  // the window: it is the column that scrolls.
  const top = { logo: logo(), name: title(), tagline: tagline() }
  for (const [what, part] of Object.entries({ ...top, buttons: openProject() })) {
    expect(await whollyInWindow(part), `the ${what} shows`).toBe(true)
  }
  expect(await outOfWindow(lastExample), 'the last example is below the window').toBe(true)
  expect(
    await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement
      return [scrollWidth, scrollHeight]
    })
  ).toEqual([800, 600])

  // Scrolled down as far as it goes: the last example, whole, and the top has gone.
  await page.mouse.move(400, 300)
  await page.mouse.wheel(0, 5000)
  await expect.poll(() => whollyInWindow(lastExample), 'the last example shows').toBe(true)
  await expect.poll(() => outOfWindow(title()), 'the name is above the window').toBe(true)

  // And back up as far as it goes: the logo and the name, whole, so the top is never cut off.
  await page.mouse.wheel(0, -5000)
  for (const [what, part] of Object.entries(top)) {
    await expect.poll(() => whollyInWindow(part), `the ${what} shows again`).toBe(true)
  }

  expect(app.errors, 'no renderer errors').toEqual([])
})
