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
    await page.getByRole('button', { name: '1×1', exact: true }).first().click()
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
    await fits(app.tool('Baseplate'))
    // The tools' names show wherever there is room for them.
    const name = (await app.tool('Rectangle').getByText('Rectangle').boundingBox())!
    if (width >= 1256) expect(name.width, 'the name shows').toBeGreaterThan(20)
    else expect(name.width, 'only the icon shows').toBeLessThanOrEqual(1)

    // Each tool can still be chosen by its name.
    await app.selectTool('Rectangle')
    await expect(app.tool('Rectangle')).toBeChecked()

    await page.getByRole('radio', { name: 'Preview', exact: true }).click()
    await fits(page.getByRole('button', { name: 'Export', exact: true }))
    await page.getByRole('radio', { name: 'Design', exact: true }).click()
    await expect(app.tool('Select')).toBeChecked()
  })
}

test('the top bar fits with a wider font, and shows names again once there is room', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()

  const resize = async (width: number): Promise<void> => {
    await app.electronApp.evaluate(({ BrowserWindow }, w) => {
      BrowserWindow.getAllWindows()[0].setContentSize(w, 800)
    }, width)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  }
  const nameWidth = async (): Promise<number> =>
    (await app.tool('Rectangle').getByText('Rectangle').boundingBox())!.width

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
  expect(await nameWidth(), 'only the icon shows').toBeLessThanOrEqual(1)
  await resize(1600)
  await expect.poll(nameWidth, 'the name shows again').toBeGreaterThan(before)
  expect(app.errors, 'no renderer errors').toEqual([])
})
