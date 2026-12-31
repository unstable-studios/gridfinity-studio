import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

// A page wider than the window can scroll, which moves the canvas out from under the pointer.
// 1280px is the default width and 800px the narrowest the app allows.
for (const width of [1280, 1256, 1220, 1100, 1000, 800]) {
  test(`the top bar fits a window ${width}px wide`, async () => {
    app = await StudioApp.launch()
    const { page } = app
    await app.electronApp.evaluate(({ BrowserWindow }, w) => {
      BrowserWindow.getAllWindows()[0].setContentSize(w, 800)
    }, width)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)

    // As wide as the bar gets: the app has a change to save.
    await page.getByRole('button', { name: 'New project' }).click()
    await app.addBin(1, 1)
    await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()

    const fits = async (last: Locator): Promise<void> => {
      const { scrollWidth, scrollHeight } = await page.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement
        return { scrollWidth, scrollHeight }
      })
      expect([scrollWidth, scrollHeight], 'the page is the size of the window').toEqual([
        width,
        800
      ])
      for (const control of [last, page.getByRole('button', { name: / theme$/ })]) {
        const box = (await control.boundingBox())!
        expect(box.x + box.width, 'inside the window').toBeLessThanOrEqual(width)
      }
    }
    // In Design the mode switch is the last thing in the bar before the theme button.
    await fits(app.modeOption('review'))
    // The tools are in the rail, where there is always room for their names, and Design and
    // Preview keep theirs down to the narrowest window.
    const name = (await app.toolName('rectangle').boundingBox())!
    expect(name.width, 'the name shows').toBeGreaterThan(20)
    for (const mode of ['layout', 'review'] as const) {
      const modeName = (await app.modeName(mode).boundingBox())!
      expect(modeName.width, `the name of ${mode} shows`).toBeGreaterThan(20)
    }
    // The rail is inside the window on every side and clear of the panels beside it, with
    // nothing over any of its buttons. A bin is selected, so Properties is open across from it.
    await app.row('Bin 1').click()
    await expect(app.properties).toBeVisible()
    const rail = (await app.toolRail.boundingBox())!
    const panel = (await app.leftPanel.boundingBox())!
    const properties = (await app.properties.boundingBox())!
    expect(rail.x, 'the rail is right of the left panel').toBeGreaterThanOrEqual(
      panel.x + panel.width
    )
    expect(rail.y, 'the rail is under the top edge of the window').toBeGreaterThanOrEqual(0)
    expect(rail.x + rail.width, 'the rail is left of Properties').toBeLessThan(properties.x)
    expect(rail.x + rail.width, 'the rail is inside the width of the window').toBeLessThanOrEqual(
      width
    )
    expect(rail.y + rail.height, 'the rail is inside the height of the window').toBeLessThanOrEqual(
      800
    )
    const buttons = await app.toolRail.getByRole('button').all()
    expect(buttons.length, 'the rail has its buttons').toBeGreaterThan(1)
    for (const button of buttons) {
      const onTop = await button.evaluate((el) => {
        const { x, y, width: w, height: h } = el.getBoundingClientRect()
        const at = document.elementFromPoint(x + w / 2, y + h / 2)
        return at !== null && el.contains(at)
      })
      expect(onTop, `nothing is over ${await button.textContent()}`).toBe(true)
    }

    // Each tool can still be chosen by its name.
    await app.selectTool('rectangle')
    await app.expectToolPressed('rectangle')

    await app.switchTo('review')
    await fits(app.exportButton)
    await app.switchTo('layout')
    await app.expectToolPressed('select')
  })
}

test('the top bar fits with a wider font, and shows names again once there is room', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()

  const resize = async (width: number): Promise<void> => {
    await app.electronApp.evaluate(({ BrowserWindow }, w) => {
      BrowserWindow.getAllWindows()[0].setContentSize(w, 800)
    }, width)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  }
  // The app's name is the first the bar gives up. The tools' names are in the rail, not the bar.
  const nameWidth = async (): Promise<number> => (await app.appName.boundingBox())!.width

  // Every text in the bar at least 10% wider, as in another system font.
  await resize(1600)
  const before = await nameWidth()
  await page.addStyleTag({ content: 'header * { letter-spacing: 0.07em !important }' })
  expect((await nameWidth()) / before, 'wider by').toBeGreaterThan(1.1)

  // The default, the minimum, and widths between where the bar hides its names one kind at a time.
  for (const width of [1280, 1256, 1100, 1024, 860, 800]) {
    await resize(width)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth), `at ${width}px`)
      .toBe(width)
    const theme = (await page.getByRole('button', { name: / theme$/ }).boundingBox())!
    expect(theme.x + theme.width, `inside a window ${width}px wide`).toBeLessThanOrEqual(width)
  }
  expect(await nameWidth(), 'only the mark shows').toBeLessThanOrEqual(1)
  await resize(1600)
  await expect.poll(nameWidth, 'the name shows again').toBeGreaterThan(before)
  expect(app.errors, 'no renderer errors').toEqual([])
})
