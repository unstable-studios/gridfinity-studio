import { expect, test } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

// A page wider than the window can scroll, which moves the canvas out from under the pointer.
test('the app fits the default window, with every tool and an unsaved change showing', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: '1×1', exact: true }).first().click()
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()

  const size = await page.evaluate(() => {
    const { scrollWidth, scrollHeight } = document.documentElement
    return { page: [scrollWidth, scrollHeight], window: [innerWidth, innerHeight] }
  })
  expect(size.window[0], 'default window width').toBe(1280)
  expect(size.page).toEqual(size.window)
})
