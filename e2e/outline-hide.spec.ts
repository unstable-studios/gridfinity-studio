import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp, mappingFromDrawnRect } from './app'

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
/** Whether the thing drawn at a place in the window is this element or in it. */
const isOnTopAt = (of: Locator, x: number, y: number): Promise<boolean> =>
  of.evaluate(
    (el, [atX, atY]) => {
      const at = document.elementFromPoint(atX, atY)
      return at !== null && el.contains(at)
    },
    [x, y]
  )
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

/** What a screen reader was last told about the outline: the panel's own status region. */
const said = (): Locator => app.leftPanel.locator(':scope > [role="status"]')

/**
 * That the window is laid out as the drawing has it with the outline hidden: the left panel is
 * the project's name and Show outline on one line, the tool rail is under it, and neither they
 * nor the hint are over one another or outside the window.
 */
async function expectHiddenLayout(name: string): Promise<void> {
  await app.expectOutlineHidden()
  const [width, height] = await pageSize()
  const bar = await boxOf(app.page.locator('header'))
  const card = await boxOf(app.leftPanel)
  const rail = await boxOf(app.toolRail)
  const hint = await boxOf(app.hintCard)
  const history = await boxOf(app.historyButton)
  // The card: 12px from the window's left and from the bar, one line tall, no wider than the
  // panel was, with the name and the button in it.
  expect([card.x, card.y - footOf(bar), card.height]).toEqual([12, 12, 42])
  expect(card.width).toBeLessThanOrEqual(256)
  await expect(app.leftPanel).toContainText(name)
  const button = await boxOf(app.outlineButton('showOutline'))
  expect([button.width, button.height]).toEqual([22, 22])
  expect(rightOf(button), 'the button is in the card').toBeLessThan(rightOf(card))
  // The rail: under the card, 12px from it and from the window's left.
  expect([rail.x, rail.y - footOf(card)]).toEqual([12, 12])
  expect(footOf(rail), 'the rail ends inside the window').toBeLessThan(height)
  for (const tool of await app.toolRail.getByRole('button').all()) {
    const box = await boxOf(tool)
    expect(footOf(box), 'every button is inside the rail').toBeLessThanOrEqual(footOf(rail))
    expect(
      await isOnTopAt(tool, box.x + box.width / 2, box.y + box.height / 2),
      `nothing is over ${await tool.textContent()}`
    ).toBe(true)
  }
  // The hint: right of the rail, left of History, inside the window.
  expect(hint.x, 'the hint is clear of the rail').toBeGreaterThanOrEqual(rightOf(rail) + 12)
  expect(rightOf(hint), 'the hint is clear of History').toBeLessThanOrEqual(history.x)
  expect(footOf(hint)).toBeLessThanOrEqual(height)
  expect(rightOf(hint)).toBeLessThanOrEqual(width)
  for (const [what, box] of [
    ['the card', card],
    ['the rail', rail],
    ['History', history]
  ] as const) {
    expect(overlap(hint, box), `the hint is not over ${what}`).toBe(false)
  }
}

/** The same with the outline showing: the panel, the rail beside it, and the hint clear of both. */
async function expectShownLayout(): Promise<void> {
  await app.expectOutlineHidden(false)
  const [, height] = await pageSize()
  const bar = await boxOf(app.page.locator('header'))
  const panel = await boxOf(app.leftPanel)
  const rail = await boxOf(app.toolRail)
  const hint = await boxOf(app.hintCard)
  const history = await boxOf(app.historyButton)
  expect([panel.x, panel.y - footOf(bar), panel.width]).toEqual([12, 12, 256])
  expect(footOf(panel)).toBe(height - 12)
  expect([rail.x, rail.y]).toEqual([280, panel.y])
  expect(hint.x, 'the hint starts right of the left panel').toBeGreaterThanOrEqual(280)
  expect(rightOf(hint), 'the hint is clear of History').toBeLessThanOrEqual(history.x)
  for (const [what, box] of [
    ['the left panel', panel],
    ['the rail', rail],
    ['History', history]
  ] as const) {
    expect(overlap(hint, box), `the hint is not over ${what}`).toBe(false)
  }
}

/**
 * With a pocket selected, so that the rail is its tallest and Properties is open: whichever tool
 * is picked, its hint is inside the window and over none of the left panel, the rail, Properties
 * and History, with History's panel open too.
 */
async function expectHintClear(outline: 'shown' | 'hidden'): Promise<void> {
  const [width, height] = await pageSize()
  await expect(app.propertiesHeading).toHaveText('Shape properties')
  // With a step to undo and one to redo, the line of keys under History is its longest.
  await expect(app.undoRedoKeys).toHaveText(/undo.*redo/)
  const check = async (what: string): Promise<void> => {
    const hint = await boxOf(app.hintCard)
    expect(hint.x, `${what}: inside the window`).toBeGreaterThanOrEqual(0)
    expect(rightOf(hint), `${what}: inside the window`).toBeLessThanOrEqual(width)
    expect(footOf(hint), `${what}: 12px from the foot of the window`).toBe(height - 12)
    for (const [name, of] of [
      ['the left panel', app.leftPanel],
      ['the rail', app.toolRail],
      ['Properties', app.properties],
      ['the History button', app.historyButton],
      ['the undo and redo keys', app.undoRedoKeys],
      ...((await app.history.count()) > 0 ? ([['History', app.history]] as const) : [])
    ] as const) {
      expect(overlap(hint, await boxOf(of)), `${what}, outline ${outline}: over ${name}`).toBe(
        false
      )
    }
  }
  for (const tool of ['rectangle', 'circle', 'polygon', 'select'] as const) {
    await app.selectTool(tool)
    await app.expectToolPressed(tool)
    await check(`the hint of ${tool}`)
  }
  await app.historyButton.click()
  await expect(app.history).toBeVisible()
  await check('the hint with History open')
  await app.historyButton.click()
  await expect(app.history).toHaveCount(0)
}

// The smallest window, and the size a window opens at.
for (const size of [[800, 600], null] as const) {
  const sized = size ? `${size[0]} by ${size[1]}` : 'the size it opens at'

  test(`the button on the name's line hides the outline and shows it again, in a window of ${sized}`, async () => {
    app = await StudioApp.launch()
    const { page } = app
    await app.startProject()
    await app.addBin(2, 2)
    await app.expectBinCount(1)
    if (size) await sizeWindow(...size)
    const name = await app.leftPanel.locator('p').nth(1).innerText()
    expect(name.trim()).not.toBe('')

    // ── Showing: the panel, with « on the line of the name ─────────────────────
    await expectShownLayout()
    const hide = app.outlineButton('hideOutline')
    await expect(hide).not.toHaveAttribute('title')
    const hideBox = await boxOf(hide)
    const nameBox = await boxOf(app.leftPanel.locator('p').nth(1))
    expect([hideBox.width, hideBox.height]).toEqual([22, 22])
    expect(
      Math.abs(hideBox.y + hideBox.height / 2 - (nameBox.y + nameBox.height / 2)),
      'on the line of the name'
    ).toBeLessThanOrEqual(1)
    // A place the panel covers, clear of where the rail and the hint go once it is hidden.
    const from = { x: 130, y: 200 }
    const to = { x: 230, y: 300 }
    expect(await isOnTopAt(app.leftPanel, from.x, from.y), 'the panel is over that place').toBe(
      true
    )
    const shownHint = await boxOf(app.hintCard)

    // ── « by keyboard: the outline goes, and the keyboard is on » ──────────────
    await hide.focus()
    await page.keyboard.press('Enter')
    await expectHiddenLayout(name)
    const show = app.outlineButton('showOutline')
    await expect(show).toBeFocused()
    await expect(show).not.toHaveAttribute('title')
    await expect(said(), 'a screen reader is told, besides the button’s new name').toHaveText(
      'Outline hidden'
    )
    await expect(app.row('Bin 1'), 'the rows are not drawn').toBeHidden()
    const hiddenHint = await boxOf(app.hintCard)
    const [pageWidth] = await pageSize()
    const off = (hint: Box): number => Math.abs(hint.x + hint.width / 2 - pageWidth / 2)
    if (size) {
      // Beside the panel there was not room for all of it on its lines. Now it has the room the
      // panel left: it starts where the panel was, and is wider and no taller.
      expect(hiddenHint.x, 'the hint starts where the panel was').toBeLessThan(280)
      expect(hiddenHint.width, 'the hint is wider').toBeGreaterThan(shownHint.width)
      expect(hiddenHint.height, 'and no taller').toBeLessThanOrEqual(shownHint.height)
    } else {
      // With room either way it is in the middle of the window, and stays there.
      expect(off(shownHint), 'the hint is in the middle of the window').toBeLessThanOrEqual(1)
      expect(off(hiddenHint), 'and still is').toBeLessThanOrEqual(1)
      expect(hiddenHint.width).toBe(shownHint.width)
    }

    // The canvas where the panel was takes the pointer: a pocket is drawn there.
    expect(await isOnTopAt(app.leftPanel, from.x, from.y), 'nothing of the panel is there').toBe(
      false
    )
    await app.selectTool('rectangle')
    await app.drag(from, to)
    await app.expectShapeCount(1)
    // One more, and Undo: there is now a step to undo and one to redo, for the keys under
    // History to name both.
    await app.selectTool('rectangle')
    await app.drag({ x: 400, y: 140 }, { x: 440, y: 170 })
    await app.expectShapeCount(2)
    await app.menu('undo')
    await app.expectShapeCount(1)
    await app.selectTool('select')
    // And a click on the pocket there selects it. The outline is still hidden.
    await page.mouse.click((from.x + to.x) / 2, (from.y + to.y) / 2)
    await app.expectOutlineHidden()
    await expect(app.propertiesHeading).toHaveText('Shape properties')
    const railWithPocket = await boxOf(app.toolRail)
    const properties = await boxOf(app.properties)
    expect(footOf(railWithPocket), 'the tallest rail ends inside the window').toBeLessThan(
      (await pageSize())[1]
    )
    expect(overlap(railWithPocket, properties), 'the rail is clear of Properties').toBe(false)
    await expectHintClear('hidden')

    // ── » by keyboard: the outline is back, and the keyboard is on « ───────────
    await show.focus()
    await page.keyboard.press('Enter')
    await expectShownLayout()
    await expect(hide).toBeFocused()
    await expect(said()).toHaveText('Outline shown')
    await expectHintClear('shown')
    await app.expectShapeCount(1)
    await expect(app.row('Bin 1')).toBeVisible()

    // ── And by a click ─────────────────────────────────────────────────────────
    await hide.click()
    await expectHiddenLayout(name)
    await show.click()
    await expectShownLayout()

    expect(app.errors, 'no renderer errors').toEqual([])
  })

  test(`Edit hides the outline and shows it, and its item says which, in a window of ${sized}`, async () => {
    app = await StudioApp.launch()
    const { page } = app
    await app.startProject()
    if (size) await sizeWindow(...size)
    const name = await app.leftPanel.locator('p').nth(1).innerText()

    // Beside the item for History, and with no shortcut, as that has none.
    await app.openMenu('edit')
    await expect(app.menuItem('hideOutline', { exact: true })).toBeVisible()
    await expect(app.menuItem('showOutline')).toHaveCount(0)
    const items = await app.menus.getByRole('menuitem').allInnerTexts()
    expect(items.indexOf('Hide outline')).toBe(items.indexOf('Show history') + 1)
    // The status region is on the page, and empty, before anything is said in it.
    await expect(said()).toHaveText('')
    await expect(said()).toHaveAttribute('role', 'status')
    await app.menuItem('hideOutline').click()

    await expectHiddenLayout(name)
    await expect(said()).toHaveText('Outline hidden')
    await app.openMenu('edit')
    await expect(app.menuItem('showOutline', { exact: true })).toBeVisible()
    await expect(app.menuItem('hideOutline')).toHaveCount(0)
    await app.menuItem('showOutline').click()

    await expectShownLayout()
    await expect(said()).toHaveText('Outline shown')
    await app.openMenu('edit')
    await expect(app.menuItem('hideOutline', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')

    // The button and the menu are the one setting.
    await app.outlineButton('hideOutline').click()
    await app.openMenu('edit')
    await expect(app.menuItem('showOutline', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(app.menus).toHaveCount(0)
    await app.expectOutlineHidden()

    expect(app.errors, 'no renderer errors').toEqual([])
  })
}

test('the outline stays hidden through New project and a restart, until it is shown', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await app.expectOutlineHidden(false)
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()

  // Another project.
  await app.menu('newProject')
  await app.newProjectDialog.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await app.expectOutlineHidden()
  await expect(app.toolRail).toBeVisible()

  // The app again, with what it kept.
  app = await app.restart()
  await app.startProject()
  await app.expectOutlineHidden()
  const card = await boxOf(app.leftPanel)
  const rail = await boxOf(app.toolRail)
  expect(card.height).toBe(42)
  expect([rail.x, rail.y - footOf(card)]).toEqual([12, 12])
  // Nothing is said of a state the window opened in.
  await expect(said()).toHaveText('')

  // Shown, it stays shown the same way.
  await app.outlineButton('showOutline').click()
  await app.expectOutlineHidden(false)
  app = await app.restart()
  await app.startProject()
  await app.expectOutlineHidden(false)
  await expect(app.addLink('bins')).toBeVisible()

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a bin picked on the canvas while the outline is hidden leaves it hidden, and the canvas where it was', async () => {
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
  const file = join(app.dir, 'hidden.gfstudio')
  const saved = await app.save(file)
  const toScreen = mappingFromDrawnRect(saved.layoutSnapshot.shapes[0], from, to)
  const [bin] = saved.layoutSnapshot.groups
  const middle = toScreen({ x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 })

  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()

  // Hiding moved nothing on the canvas: the bin is where it was, and a click there takes it.
  await page.mouse.click(middle.x, middle.y)
  await expect(app.propertiesHeading).toHaveText('Bin properties')
  await app.expectOutlineHidden()
  await expect(app.row('Bin 1')).toBeHidden()
  // The keyboard is not put on anything hidden.
  expect(
    await app.leftPanelBody.evaluate((body) => body.contains(document.activeElement)),
    'the keyboard is not in what is hidden'
  ).toBe(false)

  // Delete selected by keyboard closes Properties, and the keyboard goes to Show outline.
  await app.commandButton('deleteSelected').focus()
  await page.keyboard.press('Enter')
  await expect(app.properties).toHaveCount(0)
  await expect(app.outlineButton('showOutline')).toBeFocused()
  await app.expectOutlineHidden()
  await app.menu('undo')

  // The pocket, the same way.
  const pocket = toScreen(saved.layoutSnapshot.shapes[0])
  await page.mouse.click(pocket.x, pocket.y)
  await expect(app.propertiesHeading).toHaveText('Shape properties')
  await app.expectOutlineHidden()

  // Shown again, the outline has the selection it would have had: nothing was lost meanwhile.
  await app.outlineButton('showOutline').click()
  await app.expectOutlineHidden(false)
  await expect(app.selectedRows).toHaveText([/^Rectangle 1/])
  await app.expectBinCount(1)

  // Rename works in the row, so it shows the outline, and says so.
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await page.mouse.click(middle.x, middle.y)
  await expect(app.propertiesHeading).toHaveText('Bin properties')
  await page.mouse.click(middle.x, middle.y, { button: 'right' })
  await app.menuItem('rename').click()
  await app.expectOutlineHidden(false)
  await expect(said()).toHaveText('Outline shown')
  const field = app.leftPanel.locator('[data-row] input')
  await expect(field).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)

  // Hiding left the view alone, and so does showing: each is still under its place.
  await page.mouse.click(pocket.x, pocket.y)
  await expect(app.propertiesHeading).toHaveText('Shape properties')
  await page.mouse.click(middle.x, middle.y)
  await expect(app.propertiesHeading).toHaveText('Bin properties')

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the outline hides in Preview, and the 3D view is centered in the room that leaves', async () => {
  // The pointer is swept across the 3D view five times or more here, a frame or two a step,
  // and a frame is slow on a busy machine and slower on a CI runner, which draws in software.
  test.setTimeout(300_000)
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  // Three bins in a row, which the view frames with the middle one in its middle. With more
  // than one, a bin under the pointer shows a hand, which is how they are found here.
  for (let i = 0; i < 3; i++) await app.addBin(1, 1)
  await app.expectBinCount(3)
  await app.switchTo('review')
  const ready = page.getByText(/\bReady$/)
  await expect(ready).toHaveCount(3, { timeout: 30_000 })
  await expect(ready.first()).toBeVisible()
  await app.expectOutlineHidden(false)

  const view = await boxOf(page.locator('canvas[data-engine^="three"]'))
  const y = view.y + view.height / 2
  /** Whether the pointer shows a hand at `x`, which it does over a bin. Read a frame later. */
  const overBin = async (x: number): Promise<boolean> => {
    await page.mouse.move(x, y)
    const cursor = await page.evaluate(
      () =>
        new Promise<string>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(document.body.style.cursor))
          )
        )
    )
    return cursor === 'pointer'
  }
  /**
   * Where the bins are across the middle of the 3D view, to 8px: the row is found in steps of
   * 32px, and each of its ends then followed outward in steps of 8px. The bins stand side by
   * side, so the row has no gap to stop at. A sweep in 8px steps took a CI runner over 30 s.
   */
  const binAcross = async (): Promise<{ left: number; right: number }> => {
    const over: number[] = []
    for (let x = view.x + 4; x < rightOf(view) - 4; x += 32) if (await overBin(x)) over.push(x)
    let [left, right] = [Math.min(...over), Math.max(...over)]
    while (left - 8 > view.x && (await overBin(left - 8))) left -= 8
    while (right + 8 < rightOf(view) && (await overBin(right + 8))) right += 8
    await page.mouse.move(view.x + 4, view.y + 4)
    return { left, right }
  }
  const middleOf = ({ left, right }: { left: number; right: number }): number => (left + right) / 2
  // Once the view has framed the bins, the middle of the part the panel leaves is on one.
  const panel = await boxOf(app.leftPanel)
  const roomMiddle = (rightOf(panel) + rightOf(view)) / 2
  let nudge = 0
  await expect
    .poll(async () => {
      nudge = 1 - nudge
      await page.mouse.move(roomMiddle + nudge, y)
      return page.evaluate(() => document.body.style.cursor)
    })
    .toBe('pointer')

  const shown = await binAcross()
  expect(shown.right - shown.left, 'the bins are found').toBeGreaterThan(40)
  expect(shown.left, 'the bins are clear of the panel').toBeGreaterThan(rightOf(panel))
  // Seen from an angle, the row is not even about the middle bin. How far off it is, is the
  // same wherever the view is centered.
  const offCenter = middleOf(shown) - roomMiddle

  // ── Hidden: the card, no rail in Preview, and the bins in the middle of the whole view ──
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await expect(ready.first(), 'what to export is not drawn').toBeHidden()
  await expect(app.toolRail).toHaveCount(0)
  expect((await boxOf(app.leftPanel)).height).toBe(42)
  let hidden = shown
  await expect
    .poll(
      async () => {
        hidden = await binAcross()
        return Math.round(middleOf(shown) - middleOf(hidden))
      },
      { message: 'the bins moved left by half of what the panel covered', timeout: 90_000 }
    )
    .toBeGreaterThan(rightOf(panel) / 2 - 12)
  expect(middleOf(shown) - middleOf(hidden)).toBeLessThan(rightOf(panel) / 2 + 12)
  expect(
    Math.abs(middleOf(hidden) - (view.x + view.width / 2) - offCenter),
    'it sits in the whole view as it sat in the room beside the panel'
  ).toBeLessThanOrEqual(12)
  expect(
    Math.abs(hidden.right - hidden.left - (shown.right - shown.left)),
    'and as large as they were'
  ).toBeLessThanOrEqual(16)

  // It stays hidden into Design, with the rail under the card, and back.
  await app.switchTo('layout')
  await app.expectOutlineHidden()
  const [card, rail] = [await boxOf(app.leftPanel), await boxOf(app.toolRail)]
  expect([rail.x, rail.y - footOf(card)]).toEqual([12, 12])
  await app.switchTo('review')
  await app.expectOutlineHidden()

  // ── Shown again from Edit: the list is back, and the bins beside the panel ─────────────
  await app.menu('showOutline')
  await app.expectOutlineHidden(false)
  await expect(ready).toHaveCount(3)
  await expect(ready.first()).toBeVisible()
  await expect
    .poll(async () => Math.round(Math.abs(middleOf(await binAcross()) - middleOf(shown))), {
      timeout: 90_000
    })
    .toBeLessThanOrEqual(8)

  expect(app.errors, 'no renderer errors').toEqual([])
})

/** The kinds of selection Properties is checked with, and how each is selected in the panel. */
const KINDS = [
  { kind: 'a bin', heading: 'Bin properties', rows: ['Bin 1'] },
  { kind: 'a hollow bin', heading: 'Bin properties', rows: ['Bin 2'] },
  { kind: 'a pocket', heading: 'Shape properties', rows: ['Rectangle 1'] },
  { kind: 'several pockets', heading: '2 shapes selected', rows: ['Rectangle 1', 'Rectangle 2'] },
  { kind: 'a baseplate with magnet holes', heading: 'Baseplate properties', rows: ['Baseplate 1'] },
  { kind: 'the space', heading: 'Space properties', rows: null },
  { kind: 'two bins', heading: '2 bins selected', rows: ['Bin 1', 'Bin 2'] }
] as const

test('Properties keeps its heading and Delete selected in a window of 800 by 600, whatever is selected', async () => {
  test.setTimeout(240_000)
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  // Two pockets, a bin, a hollow bin, a baseplate with magnet holes, and the space.
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await app.selectTool('rectangle')
  await app.drag({ x: 860, y: 140 }, { x: 900, y: 170 })
  await app.expectShapeCount(1)
  await app.selectTool('rectangle')
  await app.drag({ x: 940, y: 140 }, { x: 980, y: 170 })
  await app.expectShapeCount(2)
  await app.selectTool('select')
  await app.addBin(1, 1)
  await app.expectBinCount(2)
  await app.row('Bin 2').click()
  await page.getByRole('switch', { name: 'Hollow' }).click()
  await expect(page.getByRole('switch', { name: 'Hollow' })).toBeChecked()
  await app.addBaseplate(2, 1)
  await app.properties.getByRole('checkbox', { name: 'Magnet holes' }).click()
  await expect(app.properties.getByRole('checkbox', { name: 'Magnet holes' })).toBeChecked()
  await app.commandButton('addDrawer').click()
  await expect(app.drawerRow).toBeVisible()
  await app.backToBins()

  await sizeWindow(800, 600)
  const remove = app.commandButton('deleteSelected')
  const fields = app.propertiesFields
  /** How far the fields are scrolled, and how far they can be. */
  const scroll = (): Promise<{ at: number; most: number }> =>
    fields.evaluate((el) => ({ at: el.scrollTop, most: el.scrollHeight - el.clientHeight }))

  /**
   * That Properties is all inside the window and over the History button, with its heading at
   * its top and Delete selected at its foot, both there to see and to press.
   */
  const expectInPlace = async (heading: string, over: Locator, message: string): Promise<void> => {
    const panel = await boxOf(app.properties)
    const title = await boxOf(app.propertiesHeading)
    const button = await boxOf(remove)
    const list = await boxOf(fields)
    const under = await boxOf(over)
    await expect(app.propertiesHeading, message).toHaveText(heading)
    expect(panel.y, `${message}: starts under the bar`).toBeGreaterThanOrEqual(53 + 12)
    expect(footOf(panel), `${message}: ends inside the window`).toBeLessThanOrEqual(600)
    expect(footOf(panel), `${message}: ends above ${await over.getAttribute('aria-label')}`).toBeLessThanOrEqual(under.y) // prettier-ignore
    // The heading is the first thing in the panel, and Delete selected the last.
    expect(title.y - panel.y, `${message}: the heading is at the top`).toBeLessThanOrEqual(20)
    expect(title.y, message).toBeGreaterThan(panel.y)
    expect(footOf(panel) - footOf(button), `${message}: Delete selected is at the foot`).toBeLessThanOrEqual(20) // prettier-ignore
    expect(footOf(button), message).toBeLessThan(footOf(panel))
    // The fields are between the two, and never under either.
    expect(list.y, `${message}: the fields start under the heading`).toBeGreaterThanOrEqual(
      footOf(title)
    )
    expect(footOf(list), `${message}: and end over Delete selected`).toBeLessThanOrEqual(button.y)
    for (const [what, of, box] of [
      ['the heading', app.propertiesHeading, title],
      ['Delete selected', remove, button]
    ] as const) {
      expect(
        await isOnTopAt(of, box.x + box.width / 2, box.y + box.height / 2),
        `${message}: nothing is over ${what}`
      ).toBe(true)
    }
    // The hint under the canvas is clear of it, and of what is under it at the right.
    const hint = await boxOf(app.hintCard)
    expect(overlap(hint, panel), `${message}: the hint is clear of Properties`).toBe(false)
    expect(overlap(hint, under), `${message}: and of History`).toBe(false)
    expect(overlap(hint, await boxOf(app.toolRail)), `${message}: and of the rail`).toBe(false)
    expect(overlap(hint, await boxOf(app.leftPanel)), `${message}: and of the left panel`).toBe(
      false
    )
    // The panel itself does not scroll: only the fields in it do.
    expect(
      await app.properties.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight]),
      `${message}: the panel is not what scrolls`
    ).toEqual([0, 0])
  }

  const scrolled: string[] = []
  for (const { kind, heading, rows } of KINDS) {
    // Selected in the left panel, which is how each kind can be.
    if (rows === null) await app.drawerRow.click()
    else {
      await app.row(rows[0]).click()
      for (const more of rows.slice(1)) await app.row(more).click({ modifiers: ['Shift'] })
    }
    await expect(app.properties, kind).toBeVisible()

    // ── As it opens, with nothing scrolled ───────────────────────────────────
    expect((await scroll()).at, `${kind}: opens at its top`).toBe(0)
    await expectInPlace(heading, app.historyButton, kind)
    const [title, button] = [await boxOf(app.propertiesHeading), await boxOf(remove)]

    // ── With the fields scrolled to their end ────────────────────────────────
    const { most } = await scroll()
    if (most > 0) scrolled.push(kind)
    await fields.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    expect((await scroll()).at, `${kind}: scrolled to the end`).toBe(most)
    await expectInPlace(heading, app.historyButton, `${kind}, scrolled`)
    expect(await boxOf(app.propertiesHeading), `${kind}: the heading has not moved`).toEqual(title)
    expect(await boxOf(remove), `${kind}: Delete selected has not moved`).toEqual(button)

    // ── Tab through it from the top: each field it reaches is in view ────────
    await fields.evaluate((el) => {
      el.scrollTop = 0
    })
    const first = fields.locator('button, input, [tabindex="0"]').first()
    await first.focus()
    let reached = 0
    for (let tabs = 0; tabs < 120; tabs++) {
      const at = await page.evaluate(() => {
        const el = document.activeElement
        const list = document.querySelector('[data-properties-fields]')
        if (!el || !list?.contains(el)) return null
        const [box, room] = [el.getBoundingClientRect(), list.getBoundingClientRect()]
        return {
          name: el.getAttribute('aria-label') ?? el.textContent,
          top: box.top - room.top,
          foot: room.bottom - box.bottom
        }
      })
      if (at === null) break
      reached++
      expect(at.top, `${kind}: ${at.name} is not under the heading`).toBeGreaterThanOrEqual(-1)
      expect(at.foot, `${kind}: ${at.name} is not under Delete selected`).toBeGreaterThanOrEqual(-1)
      await page.keyboard.press('Tab')
    }
    expect(reached, `${kind}: Tab went through its fields`).toBeGreaterThan(1)
    // After the last field, Tab is on Delete selected, and the fields are at their end.
    await expect(remove, `${kind}: Delete selected follows the fields`).toBeFocused()
    if (most > 0) expect((await scroll()).at, `${kind}: Tab scrolled the fields`).toBeGreaterThan(0)

    // ── Over the hint, however tall that is drawn ────────────────────────────
    // How many lines the hint takes goes by the font and by the room it has, and Properties
    // ends above the hint as it is drawn.
    const overHint = async (): Promise<number> =>
      (await boxOf(app.hintCard)).y - footOf(await boxOf(app.properties))
    if (kind === 'a hollow bin') {
      // The Divider tool's hint is the longest.
      await app.selectTool('divider')
      await app.expectToolPressed('divider')
      expect(await overHint(), 'the Divider tool’s hint').toBeGreaterThanOrEqual(8)
      await expectInPlace(heading, app.historyButton, `${kind}, with the Divider tool`)
      await app.selectTool('select')
      await app.expectToolPressed('select')
    }
    if (most > 0) {
      // These fields are taller than their room, so Properties is as tall as it may be. A hint
      // drawn taller than the three lines Properties keeps room for, as another font can make
      // it, moves the foot of Properties up over it, with the heading where it was.
      const asItWas = footOf(await boxOf(app.properties))
      const taller = await page.addStyleTag({
        content: '[data-hint-card] { min-height: 120px !important; }'
      })
      await expect.poll(async () => (await boxOf(app.hintCard)).height).toBe(120)
      await expect.poll(overHint, `${kind}: over a hint 120px tall`).toBeGreaterThanOrEqual(8)
      const panel = await boxOf(app.properties)
      expect(footOf(panel), `${kind}: it ends higher than it did`).toBeLessThan(asItWas)
      expect(await boxOf(app.propertiesHeading), `${kind}: the heading has not moved`).toEqual(
        title
      )
      const removeNow = await boxOf(remove)
      expect(footOf(removeNow), `${kind}: Delete selected is still in it`).toBeLessThan(
        footOf(panel)
      )
      expect(removeNow.y, `${kind}: under the fields`).toBeGreaterThanOrEqual(
        footOf(await boxOf(fields))
      )
      await taller.evaluate((style) => (style as Element).remove())
      await expect.poll(async () => footOf(await boxOf(app.properties))).toBe(asItWas)
    }

    // ── With History open: Properties ends above it, and both are in the window ──
    await app.historyButton.click()
    await expect(app.history).toBeVisible()
    await expect
      .poll(async () => footOf(await boxOf(app.properties)) <= (await boxOf(app.history)).y)
      .toBe(true)
    await expectInPlace(heading, app.history, `${kind}, with History open`)
    const history = await boxOf(app.history)
    expect(history.y, `${kind}: History is inside the window`).toBeGreaterThan(53)
    expect(
      (await boxOf(fields)).height,
      `${kind}: some of the fields still show`
    ).toBeGreaterThanOrEqual(60)
    await fields.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expectInPlace(heading, app.history, `${kind}, with History open, scrolled`)
    if (kind === 'a hollow bin') {
      // The Divider tool's hint is the longest, and the room beside the open History panel the
      // narrowest it gets: it is taller there than it ever is with History closed, and still
      // clear of Properties, which ends above History.
      await app.selectTool('divider')
      await app.expectToolPressed('divider')
      expect((await boxOf(app.hintCard)).height, 'more than three lines').toBeGreaterThan(72)
      await expectInPlace(heading, app.history, `${kind}, with History open and the Divider tool`)
      await app.selectTool('select')
      await app.expectToolPressed('select')
    }
    await app.historyButton.click()
    await expect(app.history).toHaveCount(0)
    await expectInPlace(heading, app.historyButton, `${kind}, with History closed again`)

    // The same with the outline hidden, where the rail stands under the card across from it.
    if (kind === 'a pocket') {
      await app.outlineButton('hideOutline').click()
      await app.expectOutlineHidden()
      await expectInPlace(heading, app.historyButton, `${kind}, with the outline hidden`)
      const [rail, panel] = [await boxOf(app.toolRail), await boxOf(app.properties)]
      expect(footOf(rail), 'the tallest rail ends inside the window').toBeLessThan(600)
      expect(overlap(rail, panel), 'the rail is clear of Properties').toBe(false)
      expect(overlap(await boxOf(app.hintCard), panel), 'the hint is clear of Properties').toBe(
        false
      )
      expect(overlap(await boxOf(app.hintCard), rail), 'the hint is clear of the rail').toBe(false)
      await app.outlineButton('showOutline').click()
      await app.expectOutlineHidden(false)
    }
  }
  // The window is short enough that this was a test of scrolling at all.
  expect(scrolled.length, `fields taller than their room: ${scrolled.join(', ')}`).toBeGreaterThan(
    0
  )

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the window’s page can’t be made smaller than 800 by 600, and a window saved smaller opens at that', async () => {
  app = await StudioApp.launch()
  /** The window with its frame, its page, and the smallest the window may be. */
  const sizes = (): Promise<{ window: number[]; page: number[]; least: number[] }> =>
    app.electronApp.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows()
      return {
        window: window.getSize(),
        page: window.getContentSize(),
        least: window.getMinimumSize()
      }
    })
  const page = async (): Promise<number[]> => (await sizes()).page
  const resize = (width: number, height: number): Promise<void> =>
    app.electronApp.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h),
      [width, height]
    )
  // What the platform draws around the page: nothing here, a title bar and borders elsewhere.
  const opened = await sizes()
  const frame = [opened.window[0] - opened.page[0], opened.window[1] - opened.page[1]]
  expect(opened.least, 'the smallest window is the smallest page and the frame').toEqual([
    800 + frame[0],
    600 + frame[1]
  ])

  // Shorter, narrower, and both: the page stops at the smallest each way.
  await resize(1000, 300)
  await expect.poll(page).toEqual([1000 - frame[0], 600])
  await resize(400, 700)
  await expect.poll(page).toEqual([800, 700 - frame[1]])
  await resize(200, 100)
  await expect.poll(page).toEqual([800, 600])
  // The page is what the app draws in, with nothing to scroll.
  await app.startProject()
  expect(await pageSize()).toEqual([800, 600])
  expect(
    await app.page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight
    ])
  ).toEqual([800, 600])

  // A size saved by a version with no smallest height, or written by hand.
  await app.answerUnsavedPrompt('discard')
  await app.electronApp.close()
  const { dir } = app
  await mkdir(join(dir, 'user-data'), { recursive: true })
  await writeFile(
    join(dir, 'user-data', 'window-bounds.json'),
    JSON.stringify({ x: 0, y: 0, width: 1100, height: 320, isMaximized: false })
  )
  app = await StudioApp.launch(dir)
  await expect.poll(page).toEqual([1100 - frame[0], 600])
  expect((await sizes()).least).toEqual([800 + frame[0], 600 + frame[1]])

  await app.electronApp.close()
  await writeFile(
    join(dir, 'user-data', 'window-bounds.json'),
    JSON.stringify({ x: 0, y: 0, width: 320, height: 240, isMaximized: false })
  )
  app = await StudioApp.launch(dir)
  await expect.poll(page).toEqual([800, 600])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a hint that fits between the panels keeps its lines in a window of 800 by 600', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  // A baseplate selected, with Select: three short parts, which fit on two lines.
  await app.addBaseplate(2, 1)
  await app.selectTool('select')
  await app.expectWorkingOnBaseplates(true)
  const sizeOf = async (): Promise<number[]> => {
    const box = await boxOf(app.hintCard)
    return [Math.round(box.width), Math.round(box.height)]
  }
  // With room at both sides it is as wide as its lines ask for.
  await sizeWindow(1280, 800)
  const roomy = await sizeOf()
  // At 800 there is 330px between the left panel and History's keys, and this hint is narrower,
  // so it is as wide there and has as many lines: it is squeezed only when it does not fit.
  expect(roomy[0], 'this hint fits beside the panels at 800').toBeLessThanOrEqual(800 - 280 - 190)
  await sizeWindow(800, 600)
  expect(await sizeOf(), 'as wide, with as many lines').toEqual(roomy)
  expect((await boxOf(app.hintCard)).x, 'right of the left panel').toBeGreaterThanOrEqual(280)
})

test('a bin added by size is drawn right of the left panel, though the canvas opened with the outline hidden', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()

  /**
   * Show the outline, add the project's first bin by its size, and find where it is drawn: its
   * box in the window, from a rectangle drawn at a known place and the saved file.
   */
  const firstBinShown = async (file: string): Promise<Box> => {
    const { page } = app
    await app.outlineButton('showOutline').click()
    await app.expectOutlineHidden(false)
    await app.addBin(2, 2)
    await app.expectBinCount(1)
    const [from, to] = [
      { x: 860, y: 140 },
      { x: 900, y: 170 }
    ]
    await app.selectTool('rectangle')
    await app.drag(from, to)
    await app.expectShapeCount(1)
    await app.selectTool('select')
    const saved = await app.save(join(app.dir, file))
    const rectangle = saved.layoutSnapshot.shapes[0]
    expect(rectangle.groupId, 'the rectangle is in no bin').toBeNull()
    const toScreen = mappingFromDrawnRect(rectangle, from, to)
    const [bin] = saved.layoutSnapshot.groups
    // A bin's place is its lower left corner.
    const [lowerLeft, upperRight] = [
      toScreen({ x: bin.x, y: bin.y }),
      toScreen({ x: bin.x + bin.width, y: bin.y - bin.height })
    ]
    const box = {
      x: lowerLeft.x,
      y: upperRight.y,
      width: upperRight.x - lowerLeft.x,
      height: lowerLeft.y - upperRight.y
    }
    const panel = await boxOf(app.leftPanel)
    const [width, height] = await pageSize()
    expect(box.width, 'the bin is found').toBeGreaterThan(40)
    expect(box.x, `${file}: the whole bin is right of the left panel`).toBeGreaterThanOrEqual(
      rightOf(panel)
    )
    expect(rightOf(box), `${file}: and inside the window`).toBeLessThanOrEqual(width)
    expect(box.y, file).toBeGreaterThan(footOf(await boxOf(page.locator('header'))))
    expect(footOf(box), file).toBeLessThanOrEqual(height)
    // And there to take: a click in its middle selects it.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(app.propertiesHeading).toHaveText('Bin properties')
    return box
  }

  // ── The app started with the outline hidden ────────────────────────────────
  app = await app.restart()
  await app.startProject()
  await app.expectOutlineHidden()
  const afterRestart = await firstBinShown('after-restart.gfstudio')

  // ── Hidden, then another project, then shown ───────────────────────────────
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await app.menu('newProject')
  await app.newProjectDialog.getByRole('button', { name: 'Create' }).click()
  await expect(app.page.getByRole('dialog')).toHaveCount(0)
  await app.expectOutlineHidden()
  const afterNewProject = await firstBinShown('after-new-project.gfstudio')

  // ── And where it is with the outline showing from the start: the same place ─
  app = await app.restart()
  await app.startProject()
  await app.expectOutlineHidden(false)
  await app.outlineButton('hideOutline').click()
  const shownFromTheStart = await firstBinShown('shown.gfstudio')
  const rounded = (box: Box): number[] => [box.x, box.y, box.width, box.height].map(Math.round)
  expect(rounded(afterRestart), 'the canvas opens the same either way').toEqual(
    rounded(shownFromTheStart)
  )
  expect(rounded(afterNewProject)).toEqual(rounded(shownFromTheStart))

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Properties opens at its top for each new selection, in a window of 800 by 600', async () => {
  app = await StudioApp.launch()
  await app.startProject()
  // Two baseplates with magnet holes: the fields of each are taller than the window has room for.
  const magnets = app.properties.getByRole('checkbox', { name: 'Magnet holes' })
  for (const [width, depth] of [
    [2, 1],
    [1, 1]
  ] as const) {
    await app.addBaseplate(width, depth)
    await magnets.click()
    await expect(magnets).toBeChecked()
  }
  await sizeWindow(800, 600)
  const fields = app.propertiesFields
  const scroll = (): Promise<{ at: number; most: number }> =>
    fields.evaluate((el) => ({ at: el.scrollTop, most: el.scrollHeight - el.clientHeight }))
  /** Scroll the fields to their end, which they have more of than their room. */
  const scrollToEnd = async (what: string): Promise<void> => {
    const { most } = await scroll()
    expect(most, `${what}: its fields are taller than their room`).toBeGreaterThan(40)
    await fields.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    expect((await scroll()).at, `${what}: scrolled to the end`).toBe(most)
  }
  const [first, second] = [app.row('Baseplate 1'), app.row('Baseplate 2')]

  await first.click()
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  await scrollToEnd('Baseplate 1')

  // Another baseplate in its place: the panel stays open, and its fields start at their top.
  await second.click()
  await expect(app.selectedRows).toHaveText([/^Baseplate 2/])
  await expect(app.propertiesHeading).toHaveText('Baseplate properties')
  expect((await scroll()).at, 'Baseplate 2 opens at its top').toBe(0)
  await scrollToEnd('Baseplate 2')

  // One more added to the selection, with no plain click between.
  await first.click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveCount(2)
  expect((await scroll()).at, 'the two open at their top').toBe(0)
  await fields.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })

  // And one taken out of it again.
  await second.click({ modifiers: ['ControlOrMeta'] })
  await expect(app.selectedRows).toHaveText([/^Baseplate 1/])
  expect((await scroll()).at, 'Baseplate 1 opens at its top').toBe(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a selection made while the outline is hidden is in view when it is shown again', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()
  await sizeWindow(800, 600)
  // Baseplates enough for the panel to scroll. The last one added is selected.
  for (let i = 0; i < 18; i++) await app.addBaseplate(1, 1)
  await expect(app.listTitle('baseplates', 18)).toBeVisible()
  const list = app.leftPanelList
  const scrolledTo = (): Promise<number> => list.evaluate((el) => el.scrollTop)
  const inSight = async (of: Locator): Promise<boolean> => {
    const [box, room] = [await of.boundingBox(), await boxOf(list)]
    return box !== null && box.y >= room.y - 1 && footOf(box) <= footOf(room) + 1
  }
  const [firstPlate, lastPlate] = [app.row('Baseplate 1 '), app.row('Baseplate 18')]
  await lastPlate.click()
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const atEnd = await scrolledTo()
  expect(atEnd, 'the panel is longer than its room').toBeGreaterThan(100)
  expect(await inSight(firstPlate), 'Baseplate 1 is out of sight').toBe(false)

  // ── Hidden and shown with nothing selected meanwhile: as it was left ───────
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await app.outlineButton('showOutline').click()
  await app.expectOutlineHidden(false)
  expect(await scrolledTo(), 'the panel is where it was left').toBe(atEnd)
  await expect(app.selectedRows).toHaveText([/^Baseplate 18/])

  // ── Select all while it is hidden: the first selected row is in view once it shows ──
  await app.outlineButton('hideOutline').click()
  await app.expectOutlineHidden()
  await page.keyboard.press('ControlOrMeta+a')
  await app.expectOutlineHidden()
  await app.outlineButton('showOutline').click()
  await app.expectOutlineHidden(false)
  await expect(app.selectedRows).toHaveCount(18)
  await expect.poll(() => inSight(firstPlate), 'Baseplate 1 is in sight').toBe(true)
  await expect(app.outlineButton('hideOutline'), 'the keyboard stays on the button').toBeFocused()

  // ── The Library tab and back with nothing selected meanwhile: as it was left ──
  await lastPlate.click()
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const atEndAgain = await scrolledTo()
  expect(atEndAgain).toBeGreaterThan(100)
  await app.leftTab('library').click()
  await app.expectLeftTab('library')
  await expect(list).toBeHidden()
  await app.leftTab('outline').click()
  await app.expectLeftTab('outline')
  expect(await scrolledTo(), 'the outline is where it was left').toBe(atEndAgain)

  // ── Select all under the Library tab: the first selected row is in view under Outline ──
  await app.leftTab('library').click()
  await page.keyboard.press('ControlOrMeta+a')
  await app.leftTab('outline').click()
  await expect(app.selectedRows).toHaveCount(18)
  await expect.poll(() => inSight(firstPlate), 'Baseplate 1 is in sight again').toBe(true)

  expect(app.errors, 'no renderer errors').toEqual([])
})
