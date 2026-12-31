import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

/**
 * A dimmed button says what turns it back on, on itself: when it is pointed at, when the
 * keyboard is on it and when it is pressed. Nothing collects the reasons in a line of their own.
 */

let app: StudioApp

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

test('a dimmed Arrange button gives its reason on itself, and no paragraph collects them', async () => {
  app = await StudioApp.launch()
  const { page } = app

  // The Tools bin of the Tool tray: its three pockets fit neither side by side nor one above
  // another, so both distribute buttons are dimmed.
  await page.getByRole('button', { name: /^Tool tray/ }).click()
  await app.expectBinCount(2)
  const tools = app.row('Tools')
  await tools.click()
  await app.expectRowSelected(tools)

  const horizontal = app.commandButton('distribute-horizontal', { target: 'binPockets' })
  const vertical = app.commandButton('distribute-vertical', { target: 'binPockets' })
  const sideBySide =
    'Side by side, the pockets don’t fit in the bin. Make the bin wider, or its pockets, patterns or groups smaller along X.'
  const above =
    'One above another, the pockets don’t fit in the bin. Make the bin deeper, or its pockets, patterns or groups smaller along Y.'
  await app.expectDimmed(horizontal, sideBySide)
  await app.expectDimmed(vertical, above)

  // Nothing says either before it is asked: no line under the buttons, and no tooltip.
  await expect(app.properties.locator('p', { hasText: /don’t fit/ })).toHaveCount(0)
  await expect(app.tooltipLines).toHaveCount(0)

  // Pointed at: the button's name, then its own reason. Gone when the pointer leaves.
  await horizontal.hover()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets horizontally', sideBySide])
  await vertical.hover()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets vertically', above])
  await page.mouse.move(700, 400)
  await expect(app.tooltipLines).toHaveCount(0)

  // Tab reaches it, dimmed as it is, and it says the same. Esc hides that, and nothing else:
  // the button keeps the keyboard and the bin stays selected.
  await app.properties.getByRole('group', { name: 'Align' }).getByRole('button').last().focus()
  await page.keyboard.press('Tab')
  await expect(horizontal).toBeFocused()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets horizontally', sideBySide])
  await page.keyboard.press('Escape')
  await expect(app.tooltipLines).toHaveCount(0)
  await expect(horizontal).toBeFocused()
  await app.expectRowSelected(tools)
  await page.keyboard.press('Tab')
  await expect(vertical).toBeFocused()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets vertically', above])

  // A press is answered with the reason too, and moves nothing: there is nothing to undo.
  await page.mouse.move(700, 400)
  await page.keyboard.press('Escape')
  await expect(app.tooltipLines).toHaveCount(0)
  // Past Playwright's wait for the button to be enabled.
  await horizontal.click({ force: true })
  await expect(app.tooltipLines).toHaveText(['Distribute pockets horizontally', sideBySide])

  // One at a time. The keyboard is on a dimmed button and the pointer rests on the one beside
  // it, which shows its own reason. Space shows the first one's, and the other's goes.
  await page.mouse.move(700, 400)
  await page.keyboard.press('Tab')
  await expect(vertical).toBeFocused()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets vertically', above])
  await horizontal.hover()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets horizontally', sideBySide])
  await page.keyboard.press('Space')
  await expect(app.tooltipLines).toHaveText(['Distribute pockets vertically', above])
  await expect(vertical).toBeFocused()
  await app.openMenu('edit')
  await expect(app.menuItem('undo')).toBeDisabled()
  await page.keyboard.press('Escape')

  // What it says takes no press. With the keyboard on a dimmed button, its reason covers Place
  // cuts, the button above: a press there still reaches Place cuts.
  await page.mouse.move(700, 400)
  await app.properties.getByRole('group', { name: 'Align' }).getByRole('button').last().focus()
  await page.keyboard.press('Tab')
  await expect(horizontal).toBeFocused()
  await expect(app.tooltipLines).toHaveText(['Distribute pockets horizontally', sideBySide])
  const placeCuts = app.properties.getByRole('button', { name: 'Place cuts', exact: true })
  const said = page.locator('[data-slot="tooltip-content"]')
  const covered = async (): Promise<{ x: number; y: number; width: number; height: number }> => {
    const cuts = (await placeCuts.boundingBox())!
    const over = (await said.boundingBox())!
    const left = Math.max(cuts.x, over.x)
    const top = Math.max(cuts.y, over.y)
    const width = Math.min(cuts.x + cuts.width, over.x + over.width) - left
    const height = Math.min(cuts.y + cuts.height, over.y + over.height) - top
    return { x: left + width / 2, y: top + height / 2, width, height }
  }
  // Once it has slid into place, it covers part of the button.
  await expect
    .poll(async () => Math.min((await covered()).width, (await covered()).height))
    .toBeGreaterThan(8)
  const at = await covered()
  await page.mouse.click(at.x, at.y)
  await expect(placeCuts).toHaveCount(0)
  await expect(app.tooltipLines).toHaveCount(0)

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the rail’s dimmed Divider gives its reason beside itself', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  const bin = app.row('Bin 1')
  await bin.click()
  await app.expectRowSelected(bin)

  const divider = app.tool('divider')
  const reason = 'Make this bin hollow to add dividers to it.'
  await app.expectToolDimmed('divider', reason)
  await expect(app.tooltipLines).toHaveCount(0)

  // Pointed at.
  await divider.hover()
  await expect(app.tooltipLines).toHaveText(['Divider', reason])
  await page.mouse.move(700, 400)
  await expect(app.tooltipLines).toHaveCount(0)

  // With the keyboard: the arrows go down the rail to it. A tool that can be picked has its
  // name on it and says nothing more.
  await app.tool('select').focus()
  await expect(app.tooltipLines).toHaveCount(0)
  for (let step = 0; step < 5; step++) await page.keyboard.press('ArrowDown')
  await expect(divider).toBeFocused()
  await expect(app.tooltipLines).toHaveText(['Divider', reason])
  await page.keyboard.press('Escape')
  await expect(app.tooltipLines).toHaveCount(0)
  await expect(divider).toBeFocused()
  await app.expectRowSelected(bin)
  // The arrows leave it as they came, and what it said goes with them.
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  await expect(app.tooltipLines).toHaveText(['Divider', reason])
  await page.keyboard.press('ArrowUp')
  await expect(app.railCommand('addPocketFromLibrary')).toBeFocused()
  await expect(app.tooltipLines).toHaveCount(0)

  // Pressed: the reason, and Select is still the tool.
  await app.selectTool('divider', { force: true })
  await expect(app.tooltipLines).toHaveText(['Divider', reason])
  await app.expectToolPressed('divider', false)
  await app.expectToolPressed('select')
  await page.mouse.move(700, 400)
  await expect(app.tooltipLines).toHaveCount(0)

  // Hollow, the bin takes dividers: the button can be picked, has its name on it, and says
  // nothing when it is pointed at or passed with the arrows.
  const hollow = page.getByRole('switch', { name: 'Hollow' })
  await hollow.click()
  await app.expectToolDimmed('divider', null)
  await divider.hover()
  await app.tool('select').focus()
  const onDivider = (): Promise<boolean> => divider.evaluate((el) => el === document.activeElement)
  for (let step = 0; step < 12 && !(await onDivider()); step++) {
    await page.keyboard.press('ArrowDown')
  }
  await expect(divider).toBeFocused()
  await expect(app.tooltipLines).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await page.mouse.move(700, 400)

  // Solid again, it is dimmed, and says nothing until it is asked: what it was asked while it
  // had nothing to say is not answered now.
  await hollow.click()
  await app.expectToolDimmed('divider', reason)
  await expect(app.tooltipLines).toHaveCount(0)
  await divider.hover()
  await expect(app.tooltipLines).toHaveText(['Divider', reason])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('a reference point’s name shows beside the picker, over none of its points', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(2, 2)
  await app.expectBinCount(1)
  await app.selectTool('rectangle')
  await app.drag({ x: 820, y: 180 }, { x: 880, y: 230 })
  await app.expectShapeCount(1)

  const picker = page.getByRole('radiogroup', { name: 'Reference point' })
  const points = picker.getByRole('radio')
  const names = [
    'Top left',
    'Top',
    'Top right',
    'Left',
    'Center',
    'Right',
    'Bottom left',
    'Bottom',
    'Bottom right'
  ]
  await expect(points).toHaveCount(names.length)
  const around = (await picker.boundingBox())!
  const name = page.locator('[data-slot="tooltip-content"]')
  for (const [index, text] of names.entries()) {
    await points.nth(index).hover()
    await expect(app.tooltipLines).toHaveText([text])
    // Once it has slid into place it ends left of the whole picker, level with its point.
    await expect
      .poll(async () => {
        const box = await name.boundingBox()
        return box ? box.x + box.width - around.x : Infinity
      }, text)
      .toBeLessThanOrEqual(0)
    const shown = (await name.boundingBox())!
    const point = (await points.nth(index).boundingBox())!
    expect(shown.y, text).toBeLessThan(point.y + point.height)
    expect(shown.y + shown.height, text).toBeGreaterThan(point.y)
  }

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('Export with nothing to export is not dimmed, and says what it needs', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.switchTo('review')

  // Nothing in Preview would turn it back on, so it opens and says where to go.
  await expect(app.exportButton).toBeEnabled()
  await app.exportButton.click()
  await expect(app.exportPopover).toHaveText('Nothing to export. Add a bin or baseplate in Design.')
  await expect(app.commandButton('exportAs3mf')).toHaveCount(0)
  await expect(app.commandButton('exportAsStl')).toHaveCount(0)
  await app.closeExport()

  // With bins, the two formats are there, and can run once the bins are built.
  await app.switchTo('layout')
  await app.addBin(1, 1)
  await app.addBin(1, 1)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
  await app.openExport()
  await app.expectDimmed(app.commandButton('exportAsStl'), null)
  await app.closeExport()

  // Nothing checked: both dimmed, each described by the one line under them.
  await page.getByRole('checkbox', { name: 'All bins' }).click()
  await app.openExport()
  for (const format of ['exportAs3mf', 'exportAsStl'] as const) {
    await app.expectDimmed(app.commandButton(format), 'Check a bin to export it.')
  }
  await app.closeExport()

  // The plates, and then nothing left to put on them: it says the one thing there too, and
  // counts no bins and no plates.
  await app.previewView('plates').click()
  await app.switchTo('layout')
  for (const name of ['Bin 1', 'Bin 2']) {
    await app.row(name).click()
    await app.commandButton('deleteSelected').click()
  }
  await app.expectBinCount(0)
  await app.switchTo('review')
  await app.exportButton.click()
  await expect(app.exportPopover).toHaveText('Nothing to export. Add a bin or baseplate in Design.')
  await app.closeExport()

  expect(app.errors, 'no renderer errors').toEqual([])
})
