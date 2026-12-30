import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import type { ElectronApplication, Locator, Page } from '@playwright/test'

export interface SavedShape {
  id: string
  type: string
  x: number
  y: number
  width?: number
  height?: number
  radiusX?: number
  radiusY?: number
  cornerRadius?: number
  length?: number
  thickness?: number
  groupId: string | null
  metadata?: {
    name?: string
    pocket?: {
      depth?: number | null
      clearance?: number
      edge?: { style: string; size: number }
    }
  }
}

export interface SavedGroup {
  id: string
  x: number
  y: number
  width: number
  height: number
  childIds: string[]
  metadata?: {
    name?: string
    hasLip?: boolean
    hollow?: boolean
    widthUnits?: number
    depthUnits?: number
    heightUnits?: number
  }
}

export interface SavedBaseplate {
  id: string
  name?: string
  x: number
  y: number
  widthUnits: number
  depthUnits: number
}

export interface SavedProject {
  schemaVersion?: string
  layoutSnapshot: {
    shapes: SavedShape[]
    groups: SavedGroup[]
    baseplates: SavedBaseplate[]
    drawer?: { x: number; y: number; width: number; depth: number; clearance: number }
    gridConfig: { origin: Point }
  }
  gridfinity?: { tolerance: number }
  baseplates?: { moveContents: boolean }
}

export interface Point {
  x: number
  y: number
}

/** Maps world coordinates (mm) to window coordinates (px). */
export type WorldToScreen = (world: Point) => Point

/** The names on the mode switch in the top bar. */
const MODE_NAMES = { design: 'Design', preview: 'Preview' } as const

/** What the window shows: the layout to edit, or the 3D view of what will be exported. */
export type Mode = keyof typeof MODE_NAMES

/** `text` as a pattern that matches exactly those characters. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export class StudioApp {
  readonly errors: string[] = []

  private constructor(
    readonly electronApp: ElectronApplication,
    readonly page: Page,
    /** Scratch directory for this run: user data, saved projects, exports. */
    readonly dir: string
  ) {}

  /**
   * Launch the built app with an isolated user-data directory, or with the one of an app that
   * has quit (`restart`).
   */
  static async launch(earlier?: string): Promise<StudioApp> {
    // Beside the test's trace and screenshots, so a failed test keeps them all together until
    // the next run clears them.
    const { outputDir } = test.info()
    await mkdir(outputDir, { recursive: true })
    const dir = earlier ?? (await mkdtemp(join(outputDir, 'app-')))
    const electronApp = await electron.launch({
      args: ['.', `--user-data-dir=${join(dir, 'user-data')}`]
    })
    const page = await electronApp.firstWindow()
    // The tests' own mouse still gets through. The real one, moved over the window meanwhile,
    // would take the pointer from a drag, and the app then drops it.
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.setIgnoreMouseEvents(true)
    })
    const app = new StudioApp(electronApp, page, dir)
    page.on('pageerror', (err) => app.errors.push(`pageerror: ${err.message}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') app.errors.push(`console: ${msg.text()}`)
    })
    await page.waitForLoadState('domcontentloaded')
    return app
  }

  /** Quit, dropping any unsaved work, and start again with the same user data, as an update does. */
  async restart(): Promise<StudioApp> {
    await this.answerUnsavedPrompt('discard')
    await this.electronApp.close()
    return StudioApp.launch(this.dir)
  }

  /**
   * Close the app, dropping any unsaved work, and remove its scratch directory unless the test
   * failed. Safe to call when the app has already quit. A file to open again afterwards goes in
   * the test's output folder instead (`test.info().outputPath`).
   */
  async close(): Promise<void> {
    const running = await this.answerUnsavedPrompt('discard').then(
      () => true,
      () => false
    )
    if (running) await this.electronApp.close()
    const { status, expectedStatus } = test.info()
    if (status !== expectedStatus) return
    // The app's helper processes can still be writing as they quit, so try more than once.
    await rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }

  /**
   * Make the "Save your changes?" question answer itself, and count how often it is asked.
   * Without this a test that closes a window with unsaved work would wait on a native dialog.
   */
  async answerUnsavedPrompt(answer: 'save' | 'discard' | 'cancel'): Promise<void> {
    await this.answerMessageBox({ save: 0, discard: 1, cancel: 2 }[answer])
  }

  /** Make the "Replace files?" question of a folder export answer itself, and count it. */
  async answerReplacePrompt(answer: 'replace' | 'cancel'): Promise<void> {
    await this.answerMessageBox({ replace: 0, cancel: 1 }[answer])
  }

  /** Answer every native question with the button at `response`, counting each one. */
  private async answerMessageBox(response: number): Promise<void> {
    await this.electronApp.evaluate(({ dialog }, choice) => {
      const counter = globalThis as { unsavedPrompts?: number }
      dialog.showMessageBox = () => {
        counter.unsavedPrompts = (counter.unsavedPrompts ?? 0) + 1
        return Promise.resolve({ response: choice, checkboxChecked: false })
      }
    }, response)
  }

  /** How many times a question has been asked: "Save your changes?" or "Replace files?". */
  async promptCount(): Promise<number> {
    return this.electronApp.evaluate(
      () => (globalThis as { unsavedPrompts?: number }).unsavedPrompts ?? 0
    )
  }

  /** How many save dialogs the cancelled stub has dismissed. */
  async cancelledSaveDialogCount(): Promise<number> {
    return this.electronApp.evaluate(
      () => (globalThis as { cancelledSaveDialogs?: number }).cancelledSaveDialogs ?? 0
    )
  }

  /** Ask the window to close, as the close button does. */
  async requestWindowClose(): Promise<void> {
    // The close can end the app. It is put off a moment so this call gets its reply first.
    await this.electronApp.evaluate(({ BrowserWindow }) => {
      setImmediate(() => BrowserWindow.getAllWindows()[0]?.close())
    })
  }

  /** Ask the app to quit, as Cmd+Q or the app menu does. */
  async requestQuit(): Promise<void> {
    await this.electronApp.evaluate(({ app }) => {
      setImmediate(() => app.quit())
    })
  }

  /** Whether the app is still running, with or without a window. */
  async isRunning(): Promise<boolean> {
    try {
      await this.electronApp.evaluate(() => true)
      return true
    } catch {
      return false
    }
  }

  /** Whether the app still has a window. */
  async hasWindow(): Promise<boolean> {
    try {
      return await this.electronApp.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length > 0
      )
    } catch {
      return false
    }
  }

  /** Make the next native save dialog return `filePath`. */
  async stubSaveDialog(filePath: string): Promise<void> {
    await this.electronApp.evaluate(({ dialog }, target) => {
      // Forget the last dialog, so a test can't read the name offered by an earlier one.
      ;(globalThis as { lastSaveDefaultPath?: string }).lastSaveDefaultPath = undefined
      dialog.showSaveDialog = (...args: unknown[]) => {
        const options = args[args.length - 1] as { defaultPath?: string } | undefined
        ;(globalThis as { lastSaveDefaultPath?: string }).lastSaveDefaultPath = options?.defaultPath
        return Promise.resolve({ canceled: false, filePath: target })
      }
    }, filePath)
  }

  /** The file name the app offered in the last stubbed save dialog. */
  async lastSaveDialogDefault(): Promise<string | undefined> {
    return this.electronApp.evaluate(
      () => (globalThis as { lastSaveDefaultPath?: string }).lastSaveDefaultPath
    )
  }

  /** Make the next native open dialog return `filePath`. */
  async stubOpenDialog(filePath: string): Promise<void> {
    await this.electronApp.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [target] })
    }, filePath)
  }

  /** Make the next native save and open dialogs behave as if dismissed. */
  async stubDialogsCancelled(): Promise<void> {
    await this.electronApp.evaluate(({ dialog }) => {
      dialog.showSaveDialog = () => {
        const counter = globalThis as { cancelledSaveDialogs?: number }
        counter.cancelledSaveDialogs = (counter.cancelledSaveDialogs ?? 0) + 1
        return Promise.resolve({ canceled: true, filePath: '' })
      }
      dialog.showOpenDialog = () => Promise.resolve({ canceled: true, filePaths: [] })
    })
  }

  /** The menu bar at the left of the top bar: File, Edit, Arrange and Help. */
  get menuBar(): Locator {
    return this.page.getByRole('menubar')
  }

  /** A menu's name in the menu bar, such as File or Edit. */
  menuBarItem(name: string): Locator {
    return this.menuBar.getByRole('menuitem', { name, exact: true })
  }

  /** Open a menu from the menu bar and leave it open, to look at its items. Escape closes it. */
  async openMenu(name: string): Promise<void> {
    await this.menuBarItem(name).click()
  }

  /** Every menu that is open: one from the menu bar or a right-click, and any submenu of it. */
  get menus(): Locator {
    return this.page.getByRole('menu')
  }

  /** An item in a menu that is open. With `exact`, the name given is the item's whole name. */
  menuItem(name: string | RegExp, options: { exact?: boolean } = {}): Locator {
    return this.menus.getByRole('menuitem', { name, ...options })
  }

  /** An item that shows a check mark in a menu that is open, such as Stacking lip. */
  menuCheckbox(name: string | RegExp, options: { exact?: boolean } = {}): Locator {
    return this.menus.getByRole('menuitemcheckbox', { name, ...options })
  }

  /** Choose an item from a menu in the menu bar. */
  async menu(menuName: string, item: string | RegExp): Promise<void> {
    await this.openMenu(menuName)
    await this.menuItem(item).click()
  }

  /** Design or Preview on the switch in the top bar. */
  modeOption(mode: Mode): Locator {
    return this.page.getByRole('radio', { name: MODE_NAMES[mode], exact: true })
  }

  /** Go to Design or to Preview with the switch in the top bar. */
  async switchTo(mode: Mode): Promise<void> {
    await this.modeOption(mode).click()
  }

  /**
   * The panel down the left side. Under the project's name it has the lists of bins and shapes
   * in Design, the sizes and list of baseplates with the Baseplate tool, and what to export in
   * Preview.
   */
  get leftPanel(): Locator {
    return this.page.locator('aside')
  }

  /** A size in the grid of sizes the left panel shows: "2×1" is two units wide and one deep. */
  private sizeButton(width: number, depth: number): Locator {
    return this.leftPanel.getByRole('button', { name: `${width}×${depth}`, exact: true })
  }

  /** Add a bin this many grid units wide and deep, from the left panel's Add bin section. */
  async addBin(width: number, depth: number): Promise<void> {
    await this.sizeButton(width, depth).click()
  }

  /**
   * Add a baseplate this many grid units wide and deep, from the sizes the left panel shows with
   * the Baseplate tool. Select that tool first.
   */
  async addBaseplate(width: number, depth: number): Promise<void> {
    await this.sizeButton(width, depth).click()
  }

  /** The title over a list in the left panel, with its count: "Bins (2)". */
  listTitle(list: 'Bins' | 'Shapes' | 'Baseplates', count: number): Locator {
    return this.page.getByText(`${list} (${count})`, { exact: true })
  }

  /** Every row of the left panel's lists: bins, shapes, patterns, groups and baseplates. */
  get rows(): Locator {
    return this.leftPanel.locator('button[aria-pressed]')
  }

  /** The rows that are selected, shown filled in. */
  get selectedRows(): Locator {
    return this.leftPanel.locator('button[aria-pressed="true"]')
  }

  /** The rows of the bins. */
  get binRows(): Locator {
    return this.leftPanel.locator('[data-bin-row]')
  }

  /** A row by the name it starts with ("Bin 1"), or by a pattern for all it reads. */
  row(name: string | RegExp): Locator {
    const starts = typeof name === 'string' ? new RegExp(`^${escapeRegExp(name)}`) : name
    return this.leftPanel.getByRole('button', { name: starts })
  }

  /** The Properties panel at the right, which shows while something is selected. */
  get properties(): Locator {
    return this.page.getByRole('region', { name: 'Properties' })
  }

  /** Give what is selected this size, in grid units, from the grid of sizes in Properties. */
  async pickSize(width: number, depth: number): Promise<void> {
    await this.properties.getByRole('button', { name: `${width}×${depth}`, exact: true }).click()
  }

  /** A field in Properties by the short label beside it, such as X or H. */
  propertyField(label: string): Locator {
    return this.properties.locator(
      `xpath=.//span[normalize-space(.)="${label}"]/following-sibling::div[1]`
    )
  }

  /** The History button at the canvas's lower right. A click shows or hides the History panel. */
  get historyButton(): Locator {
    return this.page.getByRole('button', { name: 'History', exact: true })
  }

  /** The History panel: a list of the steps taken, and a button to close it. */
  get history(): Locator {
    return this.page.getByRole('region', { name: 'History' })
  }

  /** The list in the History panel, which scrolls when the steps don't all fit. */
  get historyList(): Locator {
    return this.history.locator('ol')
  }

  /** The steps listed in the History panel, newest first. */
  get historySteps(): Locator {
    return this.historyList.locator('button')
  }

  /** Open Export in the top bar, unless it is open already. Its options and formats are inside. */
  async openExport(): Promise<void> {
    // Ask the button, not the popover: a popover that is closing is still on the page.
    const button = this.page.getByRole('button', { name: 'Export', exact: true })
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(this.page.getByRole('button', { name: 'Export STL…' })).toBeVisible()
  }

  /** Close Export with Escape. It fades out, and then the focus goes back to its button. */
  async closeExport(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await expect(this.page.getByRole('dialog', { name: 'Export', exact: true })).toHaveCount(0)
    await expect(this.page.getByRole('button', { name: 'Export', exact: true })).toBeFocused()
  }

  /** Export from the top bar. */
  async exportAs(format: '3MF' | 'STL'): Promise<void> {
    await this.openExport()
    await this.page.getByRole('button', { name: `Export ${format}…` }).click()
  }

  /** A tool in the toolbar. "Bin" is also an option elsewhere, so the toolbar is named. */
  tool(
    name: 'Select' | 'Bin' | 'Rectangle' | 'Ellipse' | 'Polygon' | 'Divider' | 'Baseplate'
  ): Locator {
    return this.page
      .getByRole('radiogroup', { name: 'Tools' })
      .getByRole('radio', { name, exact: true })
  }

  async selectTool(
    name: 'Select' | 'Bin' | 'Rectangle' | 'Ellipse' | 'Polygon' | 'Divider' | 'Baseplate'
  ): Promise<void> {
    await this.tool(name).click()
  }

  /** Press-drag-release with intermediate moves, as a person would. */
  async drag(from: Point, to: Point): Promise<void> {
    const { mouse } = this.page
    await mouse.move(from.x, from.y)
    await mouse.down()
    await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
    await mouse.move(to.x, to.y, { steps: 4 })
    await mouse.up()
  }

  /**
   * Drag with modifier keys held. The keys go down after the drag has started and come up
   * after it ends, as when a person decides halfway through.
   */
  async dragHolding(keys: Array<'Shift' | 'Alt'>, from: Point, to: Point): Promise<void> {
    const { mouse, keyboard } = this.page
    await mouse.move(from.x, from.y)
    await mouse.down()
    await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 })
    for (const key of keys) await keyboard.down(key)
    await mouse.move(to.x, to.y, { steps: 4 })
    await mouse.up()
    for (const key of keys) await keyboard.up(key)
  }

  async expectBinCount(count: number): Promise<void> {
    // Design shows no bin list at all while there are no bins.
    if (count === 0) {
      await expect(this.page.getByText(/^Bins \(\d+\)$/)).toHaveCount(0)
    } else {
      await expect(this.listTitle('Bins', count)).toBeVisible()
    }
  }

  async expectShapeCount(count: number): Promise<void> {
    if (count === 0) {
      await expect(this.page.getByText(/^Shapes \(\d+\)$/)).toHaveCount(0)
    } else {
      await expect(this.listTitle('Shapes', count)).toBeVisible()
    }
  }

  /** Save the project to `filePath` and return what was written. */
  async save(filePath: string): Promise<SavedProject> {
    await this.stubSaveDialog(filePath)
    await this.menu('File', /^Save(?! as)/)
    await expect(this.page.getByText('Unsaved', { exact: true })).toHaveCount(0)
    // When nothing had changed, "Unsaved" was never showing, so this can get here while the
    // file is still being written. Read until it is whole.
    return readWhenComplete(
      filePath,
      async (bytes) => JSON.parse(bytes.toString('utf8')) as SavedProject
    )
  }
}

/**
 * Derive the world→screen mapping from a rectangle that was drawn by dragging
 * between two known screen points and then saved. Rect shapes store their
 * center, so the drag's top-left corner maps to (x − width/2, y − height/2).
 */
export function mappingFromDrawnRect(
  shape: SavedShape,
  dragFrom: Point,
  dragTo: Point
): WorldToScreen {
  if (shape.type !== 'rect' || !shape.width || !shape.height) {
    throw new Error(`expected a saved rect with a size, got ${JSON.stringify(shape)}`)
  }
  const scaleX = (dragTo.x - dragFrom.x) / shape.width
  const scaleY = (dragTo.y - dragFrom.y) / shape.height
  const left = shape.x - shape.width / 2
  const top = shape.y - shape.height / 2
  return (world) => ({
    x: dragFrom.x + (world.x - left) * scaleX,
    y: dragFrom.y + (world.y - top) * scaleY
  })
}

/**
 * Wait for an exported file to be completely written, then return what
 * `parse` makes of it. The app writes after an IPC round trip and the write
 * is not atomic, so retry until the content parses.
 */
export async function readWhenComplete<T>(
  path: string,
  parse: (bytes: Buffer) => Promise<T>
): Promise<T> {
  let parsed: T | undefined
  await expect(async () => {
    parsed = await parse(await readFile(path))
  }, `export written to ${path}`).toPass({ timeout: 30_000 })
  return parsed as T
}
