import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { StudioApp } from './app'

let app: StudioApp

// Playwright requires the fixtures argument to be an object pattern.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('window', { body: await app.page.screenshot(), contentType: 'image/png' })
  }
  await app.close()
})

interface GlCounts {
  /** Draw calls made so far. */
  draws: number
  /** How many of those drew lines, as only the wireframe does. */
  lines: number
  /** Buffers made and not deleted: each geometry on the GPU holds a few. */
  buffers: number
}

/** Count the page's WebGL draw calls and buffers from now on. The 2D canvas uses no WebGL. */
async function countGl(page: Page): Promise<void> {
  await page.evaluate(() => {
    const counts: GlCounts = { draws: 0, lines: 0, buffers: 0 }
    ;(window as unknown as { glCounts: GlCounts }).glCounts = counts
    const gl = WebGL2RenderingContext.prototype
    const { drawElements, drawArrays, createBuffer, deleteBuffer } = gl
    gl.drawElements = function (...args) {
      counts.draws++
      if (args[0] === gl.LINES) counts.lines++
      drawElements.apply(this, args)
    }
    gl.drawArrays = function (...args) {
      counts.draws++
      drawArrays.apply(this, args)
    }
    gl.createBuffer = function () {
      counts.buffers++
      return createBuffer.call(this)
    }
    gl.deleteBuffer = function (buffer) {
      counts.buffers--
      deleteBuffer.call(this, buffer)
    }
  })
}

const glCounts = (page: Page): Promise<GlCounts> =>
  page.evaluate(() => ({ ...(window as unknown as { glCounts: GlCounts }).glCounts }))

/** Draw calls made while the window shows the next `frames` frames. */
async function drawsOver(page: Page, frames: number): Promise<number> {
  const before = (await glCounts(page)).draws
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise((next) => requestAnimationFrame(next))
  }, frames)
  return (await glCounts(page)).draws - before
}

test('the 3D view draws only while Preview shows, and frees the meshes it replaces', async () => {
  app = await StudioApp.launch()
  const { page } = app
  const lip = page.getByRole('switch', { name: 'Stacking lip' })

  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await countGl(page)

  const held: number[] = []
  for (let visit = 0; visit < 3; visit++) {
    await app.switchTo('review')
    await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
    expect(await drawsOver(page, 5), 'draws in Preview').toBeGreaterThan(0)
    held.push((await glCounts(page)).buffers)

    await app.switchTo('layout')
    // The frame already asked for when the mode changed may still come.
    await drawsOver(page, 2)
    expect(await drawsOver(page, 30), 'draws in Design').toBe(0)

    // Each change makes a new mesh for the next visit.
    await app.row('Bin 1').click()
    await lip.click()
    expect(await drawsOver(page, 30), 'draws in Design after a change').toBe(0)
  }
  // One bin on every visit, so as many buffers on each.
  expect(held[0], 'buffers held in Preview').toBeGreaterThan(0)
  expect(held, 'buffers held on each visit').toEqual([held[0], held[0], held[0]])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the 3D view frees the meshes of a wireframe and of a bin left out of the export', async () => {
  app = await StudioApp.launch()
  const { page } = app
  // The wireframe has no control in the app: it is read from here at the start.
  await page.evaluate(() => sessionStorage.setItem('gfstudio:wireframe', 'true'))
  await page.reload()

  await page.getByRole('button', { name: 'New project' }).click()
  for (const bins of [1, 2]) {
    await app.addBin(1, 1)
    await app.expectBinCount(bins)
  }
  await countGl(page)

  const held: number[] = []
  for (let visit = 0; visit < 3; visit++) {
    await app.switchTo('review')
    await expect(page.getByText(/\bReady$/)).toHaveCount(2, { timeout: 30_000 })
    // Leaving Preview checks every bin again.
    const second = page.getByRole('checkbox', { name: 'Export Bin 2' })
    await second.click()
    await expect(second).not.toBeChecked()
    await drawsOver(page, 5)
    held.push((await glCounts(page)).buffers)

    // Each change makes new meshes of both bins for the next visit.
    await app.switchTo('layout')
    await app.menu('selectAll')
    await page.getByRole('switch', { name: 'Stacking lip' }).click()
  }
  expect((await glCounts(page)).lines, 'the wireframe is drawn').toBeGreaterThan(0)
  expect(held[0], 'buffers held in Preview').toBeGreaterThan(0)
  expect(held, 'buffers held on each visit').toEqual([held[0], held[0], held[0]])

  expect(app.errors, 'no renderer errors').toEqual([])
})

test('the 3D view holds still during an export, so the files do not wait for its frames', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await page.evaluate(() =>
    localStorage.setItem('gfstudio:printBed', JSON.stringify({ width: 180, depth: 180 }))
  )
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).click()
  await app.addBin(1, 1)
  await app.expectBinCount(1)
  await app.switchTo('review')
  await expect(page.getByText(/\bReady$/)).toHaveCount(1, { timeout: 30_000 })
  await countGl(page)
  expect(await drawsOver(page, 5), 'draws before the export').toBeGreaterThan(0)

  // A save dialog that stays open until it is told to close.
  await app.electronApp.evaluate(({ dialog }) => {
    const shared = globalThis as { closeDialog?: () => void; dialogs?: number }
    dialog.showSaveDialog = () =>
      new Promise<Electron.SaveDialogReturnValue>((resolve) => {
        shared.dialogs = (shared.dialogs ?? 0) + 1
        shared.closeDialog = () => resolve({ canceled: true, filePath: '' })
      })
  })
  // Two clicks before the button can be disabled are one export.
  await app.openExport()
  await app.commandButton('exportAs3mf').evaluate((button: HTMLElement) => {
    button.click()
    button.click()
  })
  await expect
    .poll(() => app.electronApp.evaluate(() => 'closeDialog' in globalThis), { timeout: 30_000 })
    .toBe(true)
  expect(await drawsOver(page, 30), 'draws during the export').toBe(0)
  // The export closed the popover as it started, so its start was said in the status region
  // that is always on the page.
  await expect(app.exportPopover).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Exporting…' })).toHaveCount(1)
  // One export at a time.
  await app.openExport()
  await expect(app.commandButton('exportAs3mf')).toBeDisabled()
  await expect(page.getByText('Exporting…', { exact: true })).toBeVisible()
  // Busy, not dimmed: the line is the export's progress, and gives no reason for the buttons.
  for (const format of ['exportAs3mf', 'exportAsStl'] as const) {
    await expect(app.commandButton(format)).not.toHaveAttribute('aria-disabled')
    await expect(app.commandButton(format)).toHaveAccessibleDescription('')
  }
  await expect(app.exportPopover.getByRole('status')).toHaveText('Exporting…')
  await app.closeExport()

  // The view still follows the sidebar.
  const middle = async (): Promise<Buffer> => {
    const { width, height } = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight
    }))
    return page.screenshot({
      clip: { x: width * 0.4, y: height * 0.25, width: width * 0.5, height: height * 0.5 }
    })
  }
  await expect(app.exportPopover).toHaveCount(0)
  const layout = await middle()
  await app.previewView('plates').click()
  await expect(app.listTitle('plates', 1)).toBeVisible()
  await expect.poll(async () => (await middle()).equals(layout), 'the layout shows').toBe(false)
  expect(await drawsOver(page, 30), 'draws after the switch').toBe(0)

  // A new size empties the view, so it is drawn again.
  const { draws } = await glCounts(page)
  await app.electronApp.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows()
    const [width, height] = window.getSize()
    window.setSize(width - 60, height - 60)
  })
  await expect.poll(async () => (await glCounts(page)).draws).toBeGreaterThan(draws)

  await app.electronApp.evaluate(() => (globalThis as { closeDialog?: () => void }).closeDialog?.())
  await expect.poll(() => drawsOver(page, 5), { message: 'draws after it' }).toBeGreaterThan(0)
  expect(await app.electronApp.evaluate(() => (globalThis as { dialogs?: number }).dialogs)).toBe(1)
  expect(app.errors, 'no renderer errors').toEqual([])
})
