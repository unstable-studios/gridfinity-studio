import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import {
  COMMANDS,
  COMMAND_NAMES,
  LEFT_TAB_NAMES,
  MENU_NAMES,
  MODE_NAMES,
  PANEL_NAMES,
  PRINT_VIEW_NAMES,
  RAIL_NAMES,
  SECTIONS,
  SECTION_NAMES,
  TOOL_NAMES
} from '../src/shared/names'
import type {
  BinTarget,
  Command,
  CommandId,
  LeftTabId,
  MenuId,
  ModeId,
  MoreCommandId,
  PrintViewId,
  RailCommandId,
  ToolId
} from '../src/shared/names'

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

/** `text` as a pattern that matches exactly those characters. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Which of a command's names to look for: the one it has where it works on a bin. */
export interface CommandNameOptions {
  target?: BinTarget
}

const COMMAND_BY_ID = new Map<CommandId, Command>(COMMANDS.map((command) => [command.id, command]))

/** What the window calls the command `id`, or what it calls it where it works on `target`. */
function commandName(id: CommandId, { target }: CommandNameOptions = {}): string {
  const command = COMMAND_BY_ID.get(id)!
  if (!target) return command.name
  const name = command.targetNames?.[target]
  if (!name) throw new Error(`the command ${id} has no name of its own for ${target}`)
  return name
}

/** The menu of the menu bar that offers the command `id`. */
function menuOf(id: CommandId): MenuId {
  const menu = COMMAND_BY_ID.get(id)!.menus.find((place): place is MenuId => place in MENU_NAMES)
  if (!menu) throw new Error(`the command ${id} is not in the menu bar`)
  return menu
}

/**
 * A button of the tool rail, by its id: a tool, a command that is a button there (Library is
 * `addPocketFromLibrary`), or More.
 */
export type RailButtonId = ToolId | RailCommandId | 'more'

/** What the rail calls the button `id`. */
function railName(id: RailButtonId): string {
  if (id === 'more') return COMMAND_NAMES.more
  return id in TOOL_NAMES ? TOOL_NAMES[id as ToolId] : RAIL_NAMES[id as RailCommandId]
}

type Section = (typeof SECTIONS)[number]

/** A list of the left panel. Its title is followed by its count, and never reads alone there. */
type ListId = Extract<Section, { counted: true }>['id']

/** Where in the drawer, across it or front to back. */
type DrawerPlace = 'Left' | 'Center' | 'Right' | 'Front' | 'Middle' | 'Back'

/**
 * A part of the left panel in Design that lists rows, which is a group named by its title:
 * `section`. Space, whose title has no count, and the lists.
 */
type OutlineSectionId = 'space' | Exclude<ListId, 'plates'>

/** The parts of the left panel whose title has Add at its right, which opens a row to add from. */
type AddList = Extract<OutlineSectionId, 'bins' | 'baseplates'>

/** The fields of that row, and of a bin's or a baseplate's size in Properties, by their names. */
type SizeName = 'Width' | 'Depth'

/** A part of one panel, whose title there is its name alone. */
type TitledSectionId = Exclude<
  Extract<Section, { panels: readonly [unknown] }>,
  { counted: true } | { fieldGroup: true }
>['id']

/** A name that titles a group of fields in Properties. */
type PropertyGroupId = Extract<Section, { fieldGroup: true }>['id']

/** A list's title with any count after it: "Bins (2)". */
function countedTitle(name: string): RegExp {
  return new RegExp(`^${escapeRegExp(name)} \\(\\d+\\)$`)
}

/**
 * What a menu item named `name` reads as, whole: its name, then for some a measure in brackets
 * ("Half (3.5 mm)") and, in the menu bar, a shortcut ("Ctrl+Z"). So Paste is not "Paste here",
 * and Save is not "Save as…".
 *
 * It counts on a shortcut reading as keys joined by "+". If that changes, no item with a shortcut
 * is found and every spec that uses one fails, so it cannot pass by mistake.
 */
function menuItemPattern(name: string): RegExp {
  return new RegExp(`^${escapeRegExp(name)}(?: \\(.+\\))?(?:\\s*\\S+\\+\\S+)?$`)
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
   * The New project dialog, which the Welcome screen's New project button and File > New
   * project both open. It asks for the name, the grid and the space.
   */
  get newProjectDialog(): Locator {
    return this.page.getByRole('dialog', { name: COMMAND_NAMES.newProject })
  }

  /**
   * Start an empty project from the Welcome screen, which shows while no project is open: press
   * its New project button, and Create in the dialog it opens with nothing typed, so the project
   * has no size set. It returns once the dialog has gone and nothing of it is over the window.
   * File has New project too, which opens the same dialog: `menu('newProject')`.
   */
  async startProject(): Promise<void> {
    await this.page.getByRole('button', { name: 'New project' }).click()
    await this.newProjectDialog.getByRole('button', { name: 'Create' }).click()
    await expect(this.newProjectDialog).toHaveCount(0)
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
  menuBarItem(menu: MenuId): Locator {
    return this.menuBar.getByRole('menuitem', { name: MENU_NAMES[menu], exact: true })
  }

  /** Open a menu from the menu bar and leave it open, to look at its items. Escape closes it. */
  async openMenu(menu: MenuId): Promise<void> {
    await this.menuBarItem(menu).click()
  }

  /** Every menu that is open: one from the menu bar or a right-click, and any submenu of it. */
  get menus(): Locator {
    return this.page.getByRole('menu')
  }

  /**
   * A command's item in a menu that is open, by the command's id. A menu's id finds the item that
   * opens it as a submenu of the right-click menu. The item reads as the command's name, then a
   * measure or a shortcut if it has one. With `exact`, it reads as the name and nothing more.
   */
  menuItem(
    id: CommandId | MenuId,
    { exact, ...options }: CommandNameOptions & { exact?: boolean } = {}
  ): Locator {
    const name = id in MENU_NAMES ? MENU_NAMES[id as MenuId] : commandName(id as CommandId, options)
    return this.menus.getByRole(
      'menuitem',
      exact ? { name, exact } : { name: menuItemPattern(name) }
    )
  }

  /**
   * An item in a menu that is open that is named by the project or the state of the app, not by
   * a command: a bin under Move to bin, or a line about updates. With `exact`, the name given is
   * the item's whole name.
   */
  menuItemNamed(name: string | RegExp, options: { exact?: boolean } = {}): Locator {
    return this.menus.getByRole('menuitem', { name, ...options })
  }

  /**
   * The items of the submenu that is open, under the menu it was opened from: the examples under
   * New from example, the files under Open recent. None while only the menu itself is open.
   * For one submenu at a time: a submenu that is closing is still there for a moment, so after
   * moving from one to another this can be the one that was left.
   */
  get submenuItems(): Locator {
    return this.menus.nth(1).getByRole('menuitem')
  }

  /**
   * A command that shows a check mark in a menu that is open, such as Stacking lip. Any item with
   * the command's name in its own is found, so a check that there is none misses no longer one.
   */
  menuCheckbox(id: CommandId): Locator {
    return this.menus.getByRole('menuitemcheckbox', { name: commandName(id) })
  }

  /**
   * What the window calls a command, for a spec that checks an item's name itself or looks for
   * it from code that runs in the page. To find the item, use `menuItem`.
   */
  commandName(id: CommandId, options: CommandNameOptions = {}): string {
    return commandName(id, options)
  }

  /** Choose a command from its menu in the menu bar. */
  async menu(id: CommandId, options: CommandNameOptions = {}): Promise<void> {
    await this.openMenu(menuOf(id))
    await this.menuItem(id, options).click()
  }

  /**
   * A button that runs a command, where the window has one: align, distribute, Arrange in rows,
   * Join bins and Delete selected in Properties, and the two formats Export opens.
   */
  commandButton(id: CommandId, options: CommandNameOptions = {}): Locator {
    return this.page.getByRole('button', { name: commandName(id, options), exact: true })
  }

  /** Design or Print on the switch in the top bar. */
  modeOption(mode: ModeId): Locator {
    return this.page.getByRole('radio', { name: MODE_NAMES[mode], exact: true })
  }

  /** Go to Design (`layout`) or to Print (`review`) with the switch in the top bar. */
  async switchTo(mode: ModeId): Promise<void> {
    await this.modeOption(mode).click()
  }

  /** Layout or Plates on the switch at the top of the left panel in Print. */
  printView(view: PrintViewId): Locator {
    return this.page.getByRole('radio', { name: PRINT_VIEW_NAMES[view], exact: true })
  }

  /** The Printer section, at the top of the left panel in Print. */
  get printerSection(): Locator {
    return this.leftPanel.getByRole('group', { name: SECTION_NAMES.printer, exact: true })
  }

  /** The list of printers in that section. */
  get printer(): Locator {
    return this.printerSection.getByRole('combobox', { name: SECTION_NAMES.printer })
  }

  /** Choose a printer in Print, by its name in the list. */
  async choosePrinter(name: string): Promise<void> {
    await this.printer.click()
    await this.page.getByRole('option', { name, exact: true }).click()
    await expect(this.printer).toHaveText(name)
  }

  /** Type the size of the print bed in Print, in mm, once any printer is chosen. */
  async typeBedSize(width: number, depth: number): Promise<void> {
    for (const [side, mm] of Object.entries({ width, depth })) {
      const field = this.printerSection.getByRole('button', { name: new RegExp(`^Bed ${side}`) })
      await field.click()
      const input = this.printerSection.getByRole('textbox')
      await input.fill(String(mm))
      await input.press('Enter')
      await expect(field).toHaveText(`${mm}mm`)
    }
  }

  /**
   * The panel down the left side. Under the project's name it has, in Design, two tabs: Outline,
   * with the space, the baseplates, the bins with what is in each under it and what is in no
   * bin, whatever tool is active and whether baseplates or bins are worked on; and Library, with
   * what can be added to a bin. In Print it has no tabs, and lists what to export.
   */
  get leftPanel(): Locator {
    return this.page.locator('aside')
  }

  /**
   * All of the left panel under the line with the project's name: the tabs and what is under
   * them in Design, the list in Print. It stays on the page while the outline is hidden, and
   * is not drawn then.
   */
  get leftPanelBody(): Locator {
    return this.leftPanel.locator('[data-outline-body]')
  }

  /**
   * What the left panel lists as sections, one under the other: the part of it that scrolls, under
   * the Outline tab in Design and under the project's name in Print. It stays on the page, not
   * drawn, while the outline is hidden and while the Library tab is the one chosen.
   */
  get leftPanelList(): Locator {
    return this.leftPanel.locator('[data-panel-list]')
  }

  /** A tab of the left panel in Design, Outline or Library. A click chooses it. */
  leftTab(id: LeftTabId): Locator {
    return this.leftPanel.getByRole('tab', { name: LEFT_TAB_NAMES[id], exact: true })
  }

  /**
   * That a tab of the left panel is the one chosen, and the other is not: the chosen tab says so,
   * and its part of the panel shows, named by it. A spec asks this and never reads how a tab
   * says it.
   */
  async expectLeftTab(id: LeftTabId): Promise<void> {
    const other: LeftTabId = id === 'outline' ? 'library' : 'outline'
    await expect(this.leftTab(id)).toHaveAttribute('aria-selected', 'true')
    await expect(this.leftTab(other)).toHaveAttribute('aria-selected', 'false')
    await expect(
      this.leftPanel.getByRole('tabpanel', { name: LEFT_TAB_NAMES[id], exact: true })
    ).toBeVisible()
    await expect(this.leftPanel.getByRole('tabpanel')).toHaveCount(1)
    if (id === 'outline') {
      await expect(this.leftPanelList).toBeVisible()
      await expect(this.libraryList).toHaveCount(0)
    } else {
      await expect(this.libraryList).toBeVisible()
      await expect(this.leftPanelList).toBeHidden()
    }
  }

  /** The Library tab's list: what can be added, by category, one row picked. It scrolls. */
  get libraryList(): Locator {
    return this.leftPanel.getByRole('listbox', { name: LEFT_TAB_NAMES.library, exact: true })
  }

  /** The rows of the Library tab's list, from the top. Each reads as a name and a size. */
  get libraryRows(): Locator {
    return this.libraryList.getByRole('option')
  }

  /** A row of the Library tab's list by its item's name, whole: "AA" is not "AAA". */
  libraryRow(name: string): Locator {
    return this.libraryRows.filter({
      has: this.page.locator('[data-row-name]', { hasText: new RegExp(`^${escapeRegExp(name)}$`) })
    })
  }

  /** The titles of the Library tab's list, from the top: the categories. */
  get libraryTitles(): Locator {
    return this.libraryList.locator('[data-section-title]')
  }

  /**
   * That one row of the Library tab's list is picked, the one of the item with this name, and
   * that the fields under the list are that item's: its name is over them.
   */
  async expectLibraryPicked(name: string): Promise<void> {
    await expect(this.libraryList.locator('[role="option"][aria-selected="true"]')).toHaveCount(1)
    await expect(this.libraryRow(name)).toHaveAttribute('aria-selected', 'true')
    await expect(this.libraryItemName).toHaveText(name)
  }

  /**
   * What is under the Library tab's list, past the rule: the picked item's name, what is known
   * of it, how many to add, and the Add button.
   */
  get libraryFields(): Locator {
    return this.leftPanel.locator('[data-library-fields]')
  }

  /** The picked item's name, over its fields under the Library tab's list. */
  get libraryItemName(): Locator {
    return this.libraryFields.locator('[data-library-item]')
  }

  /** The button under the Library tab's list that adds the picked item: "Add pocket", "Add 8 pockets". */
  get libraryAddButton(): Locator {
    return this.libraryFields.getByRole('button', { name: /^Add (pocket|[\d,]+ pockets)$/ })
  }

  /**
   * The button on the line with the project's name in the left panel. It is Hide outline while
   * the outline shows and Show outline while it is hidden, and this finds it only as the one
   * asked for. Edit has the same two commands: `menu('hideOutline')`.
   */
  outlineButton(does: 'hideOutline' | 'showOutline'): Locator {
    return this.leftPanel.getByRole('button', { name: commandName(does), exact: true })
  }

  /**
   * That the outline is hidden, or shows: hidden, the left panel is the project's name and Show
   * outline on one line, 42px tall, and what it lists is not drawn.
   */
  async expectOutlineHidden(hidden = true): Promise<void> {
    await expect(this.outlineButton(hidden ? 'showOutline' : 'hideOutline')).toBeVisible()
    await expect(this.outlineButton(hidden ? 'hideOutline' : 'showOutline')).toHaveCount(0)
    if (hidden) await expect(this.leftPanelBody).toBeHidden()
    else await expect(this.leftPanelBody).toBeVisible()
  }

  /** The hint at the foot of the canvas: what the active tool does, and its keys. */
  get hintCard(): Locator {
    return this.page.locator('[data-hint-card]')
  }

  /**
   * A part of the left panel in Design that lists rows, whole: its title, what its title's line
   * holds, and its rows. Space, Baseplates and Bins are always there, and Not in a bin while
   * something is in none. Space's title is its name alone; the others' carry a count.
   */
  section(id: OutlineSectionId): Locator {
    const name = SECTION_NAMES[id]
    return id === 'space'
      ? this.leftPanel.getByRole('group', { name, exact: true })
      : this.leftPanel.getByRole('group', { name: countedTitle(name) })
  }

  /**
   * The titles of the parts of the left panel in Design that list rows, from the top, as they
   * read: "Space", "Baseplates (1)", "Bins (2)". These are the Outline tab's. The Library tab's
   * list is titled by categories: `libraryTitles`.
   */
  async sectionTitles(): Promise<string[]> {
    // A part is a group named by a title inside it. A group of options is named otherwise.
    return this.leftPanelList.locator('[role="group"][aria-labelledby]').evaluateAll((all) =>
      all.flatMap((one) => {
        const title = document.getElementById(one.getAttribute('aria-labelledby')!)
        return title && one.contains(title) ? [title.textContent] : []
      })
    )
  }

  /**
   * Add, at the right of the title of Bins or of Baseplates in the left panel. It reads "Add",
   * and shows and hides the row a bin or a baseplate is added from: `aria-expanded` says which.
   * The button in that row is `commandButton('addBin')` or `commandButton('addBaseplate')`.
   */
  addLink(list: AddList): Locator {
    return this.section(list).getByRole('button', { name: COMMAND_NAMES.add, exact: true })
  }

  /**
   * The Width or the Depth field of the row Add shows under Bins or Baseplates, as it is until
   * it is typed in: it reads as "Width, 2u". A click opens it: `addSizeInput`.
   */
  addSizeField(list: AddList, name: SizeName): Locator {
    return this.section(list).getByRole('button', { name: new RegExp(`^${name}, `) })
  }

  /** That field while it is typed in. Enter in it adds, and Esc closes the row. */
  addSizeInput(list: AddList, name: SizeName): Locator {
    return this.section(list).getByRole('textbox', { name, exact: true })
  }

  /**
   * Open the Width or the Depth field of the row Add shows under Bins or Baseplates, and type
   * `text` in place of its number. The field stays open: press Enter in what this returns to
   * add, or click something else to leave the field with that number.
   */
  async typeAddSize(list: AddList, name: SizeName, text: string): Promise<Locator> {
    await this.addSizeField(list, name).click()
    const input = this.addSizeInput(list, name)
    await input.fill(text)
    return input
  }

  private async addBySize(list: AddList, width: number, depth: number): Promise<void> {
    const add = this.addLink(list)
    if ((await add.getAttribute('aria-expanded')) !== 'true') await add.click()
    await this.typeAddSize(list, 'Width', String(width))
    await this.typeAddSize(list, 'Depth', String(depth))
    await this.commandButton(list === 'bins' ? 'addBin' : 'addBaseplate').click()
  }

  /**
   * Add a bin this many grid units wide and deep, from the row that Add at Bins shows in the left
   * panel: its two fields, then its Add bin button. It opens the row first if it is closed.
   */
  async addBin(width: number, depth: number): Promise<void> {
    await this.addBySize('bins', width, depth)
  }

  /**
   * Add a baseplate this many grid units wide and deep, from the row that Add at Baseplates
   * shows in the left panel: its two fields, then its Add baseplate button. It opens the row
   * first if it is closed. The new baseplate is selected, so baseplates are what is worked on
   * afterwards, with the Select tool.
   */
  async addBaseplate(width: number, depth: number): Promise<void> {
    await this.addBySize('baseplates', width, depth)
  }

  /**
   * Whether baseplates are what is worked on in Design: a click and a drag on the canvas then
   * take them, and the bins are dimmed. The hint at the foot of the canvas says so, with "Esc
   * back to bins", and that is what is read here: the left panel lists the same whichever is
   * worked on. Picking the Baseplate tool starts it, and so does selecting a baseplate or the
   * drawer; picking Select does not end it.
   *
   * With the Baseplate tool active the hint is that tool's own, whatever is worked on, so this
   * then reads the tool and cannot fail. To read the engine, pick Select first, which leaves the
   * work as it is: `expectBaseplateToolWorksOnBaseplates` does that.
   */
  async expectWorkingOnBaseplates(working: boolean): Promise<void> {
    await expect(this.page.getByText('back to bins')).toHaveCount(working ? 1 : 0)
  }

  /**
   * With the Baseplate tool active, that baseplates are what is worked on, read from the engine:
   * Select is picked, which leaves the work as it is and whose hint follows the engine, and then
   * the Baseplate tool again, so what comes next runs with the tool it had.
   */
  async expectBaseplateToolWorksOnBaseplates(): Promise<void> {
    await this.expectToolPressed('baseplate')
    await this.selectTool('select')
    await this.expectToolPressed('select')
    await this.expectWorkingOnBaseplates(true)
    await this.selectTool('baseplate')
    await this.expectToolPressed('baseplate')
  }

  /** Go from work on baseplates back to the bins, as a person does: with Esc on the canvas. */
  async backToBins(): Promise<void> {
    await this.expectWorkingOnBaseplates(true)
    await this.page.keyboard.press('Escape')
    await this.expectWorkingOnBaseplates(false)
  }

  /** The title over a list in the left panel, with its count: "Bins (2)". */
  listTitle(list: ListId, count: number): Locator {
    return this.page.getByText(`${SECTION_NAMES[list]} (${count})`, { exact: true })
  }

  /**
   * The title of a part of the left panel or of Properties, by its id: "Bin properties" over a
   * bin's fields. It is looked for in the one panel that has it. A list's title carries a count
   * (`listTitle`), and Bins and Shapes in Properties title a group of fields (`propertyGroup`),
   * so those ids are not taken here.
   */
  sectionTitle(id: TitledSectionId): Locator {
    const { name, panels } = SECTIONS.find((section) => section.id === id)!
    const panel = panels[0] === 'left' ? this.leftPanel : this.properties
    // Not a row that reads the same, as one named for its part of the panel would.
    return panel
      .getByText(name, { exact: true })
      .and(this.page.locator(':not([role="treeitem"] *)'))
  }

  /** The print plates listed in the left panel in Print, each with what is on it. */
  get plateList(): Locator {
    return this.page.getByRole('list', { name: SECTION_NAMES.plates })
  }

  /**
   * Every row the left panel shows: bins, shapes, patterns, groups and baseplates, and the
   * drawer's. Each list is a tree and each row a row of it, so Tab stops at one row of a list and
   * the arrow keys move between its rows. The rows under a closed row are not on the page.
   */
  get rows(): Locator {
    return this.leftPanel.getByRole('treeitem')
  }

  /** The rows that are selected, shown filled in. */
  get selectedRows(): Locator {
    return this.leftPanel.locator('[role="treeitem"][aria-selected="true"]')
  }

  /** The rows of the bins. */
  get binRows(): Locator {
    return this.leftPanel.locator('[data-bin-row]')
  }

  /** A row by the name it starts with ("Bin 1"), or by a pattern for all it reads. */
  row(name: string | RegExp): Locator {
    const starts = typeof name === 'string' ? new RegExp(`^${escapeRegExp(name)}`) : name
    return this.leftPanel.getByRole('treeitem', { name: starts })
  }

  /**
   * That a row is selected, or with `false` that it is not. A spec asks this of a row and never
   * reads how the row says it.
   */
  async expectRowSelected(row: Locator, selected = true): Promise<void> {
    await expect(row).toHaveAttribute('aria-selected', String(selected))
  }

  /** Whether a row is selected now, for a spec that goes on by it. To check it, `expectRowSelected`. */
  async isRowSelected(row: Locator): Promise<boolean> {
    return (await row.getAttribute('aria-selected')) === 'true'
  }

  /**
   * The triangle at the start of a row with rows under it, by the name the row starts with. A
   * click shows or hides those rows and selects nothing.
   */
  rowToggle(name: string | RegExp): Locator {
    return this.row(name).locator('[data-row-toggle]')
  }

  /**
   * That a row's rows show, or with `false` that the row is closed. With `null`, that it has no
   * rows under it, and so says neither.
   */
  async expectRowOpen(row: Locator, open: boolean | null = true): Promise<void> {
    if (open === null) await expect(row).not.toHaveAttribute('aria-expanded', /.*/)
    else await expect(row).toHaveAttribute('aria-expanded', String(open))
  }

  /**
   * That a closed row is marked as holding the selection, or with `false` that it is not: it is
   * not selected itself, and something under it that does not show is.
   */
  async expectRowHoldsSelection(row: Locator, holds = true): Promise<void> {
    await expect(row.getByText(', selection inside')).toHaveCount(holds ? 1 : 0)
  }

  /**
   * The space's row in the left panel, the one row under Space, which is there in Design while
   * the project has a space set (`drawer` in the file). It reads as "Size 300 × 200 mm". A click
   * selects the space, which nothing on the canvas does: work on baseplates starts, and
   * Properties then shows Space properties.
   */
  get drawerRow(): Locator {
    return this.section('space').getByRole('treeitem', { name: /^Size / })
  }

  /**
   * An option of where the selected baseplates go in the drawer, under In the space in their
   * properties. A click lines them up there. Its group is named "Align across the space" or
   * "Align front to back".
   */
  drawerAlignment(option: DrawerPlace): Locator {
    return this.placeInDrawer(/^Align /, option)
  }

  /**
   * An option of where Fill space puts the baseplate, under Fill in Space properties. A
   * click only chooses it. Its group is named "Fill position across the space" or "Fill
   * position front to back". It is the same choice as `drawerAlignment`, shown in both.
   */
  fillPosition(option: DrawerPlace): Locator {
    return this.placeInDrawer(/^Fill position /, option)
  }

  private placeInDrawer(group: RegExp, option: DrawerPlace): Locator {
    return this.properties
      .getByRole('radiogroup', { name: group })
      .getByRole('radio', { name: option, exact: true })
  }

  /** The Properties panel at the right, which shows while something is selected. */
  get properties(): Locator {
    return this.page.getByRole('region', { name: PANEL_NAMES.properties })
  }

  /** The heading of Properties, which stays at its top: "Bin properties", "2 bins selected". */
  get propertiesHeading(): Locator {
    return this.properties.locator('[data-properties-heading] p')
  }

  /**
   * The fields of Properties, between its heading and Delete selected: the one part of it that
   * scrolls, when they are taller than the room.
   */
  get propertiesFields(): Locator {
    return this.properties.locator('[data-properties-fields]')
  }

  /**
   * Give the selected bin or baseplate this size, in grid units, with W and then D in
   * Properties, each entered with Enter. A side that has that size already is no step.
   */
  async setSize(width: number, depth: number): Promise<void> {
    for (const [name, units] of [
      ['Width', width],
      ['Depth', depth]
    ] as const) {
      await this.properties.getByRole('button', { name: new RegExp(`^${name}, `) }).click()
      const field = this.properties.getByRole('textbox', { name, exact: true })
      await field.fill(String(units))
      await field.press('Enter')
    }
  }

  /**
   * In Properties with bins and shapes selected together: the fields that only the bins have, or
   * only the shapes.
   */
  propertyGroup(kind: PropertyGroupId): Locator {
    return this.properties.getByRole('group', { name: SECTION_NAMES[kind] })
  }

  /** A field in Properties by the short label beside it, such as X or H. */
  propertyField(label: string): Locator {
    return this.properties.locator(
      `xpath=.//span[normalize-space(.)="${label}"]/following-sibling::div[1]`
    )
  }

  /**
   * Press the mouse on the middle of a number field's value, or of its label, and keep it down.
   * Returns where it is. A move of 4 pixels to the right or the left from there is one step of the
   * field, and the drag ends when the mouse comes up.
   */
  async pressField(area: Locator): Promise<Point> {
    const box = (await area.boundingBox())!
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await this.page.mouse.move(at.x, at.y)
    await this.page.mouse.down()
    return at
  }

  /**
   * Drag a number field's value, or its label, `by` pixels to the right (to the left when
   * negative), a step of the field at a time, and let go.
   */
  async dragField(area: Locator, by: number): Promise<void> {
    const at = await this.pressField(area)
    await this.page.mouse.move(at.x + by, at.y, { steps: Math.max(1, Math.abs(by) / 4) })
    await this.page.mouse.up()
  }

  /** The History button at the canvas's lower right. A click shows or hides the History panel. */
  get historyButton(): Locator {
    return this.page.getByRole('button', { name: PANEL_NAMES.history, exact: true })
  }

  /**
   * The line under the History button that says the keys for Undo and Redo, each while there is
   * a step for it. With both it is at its longest.
   */
  get undoRedoKeys(): Locator {
    return this.page.getByText(/Z undo|Z redo/)
  }

  /** The History panel: a list of the steps taken, and a button to close it. */
  get history(): Locator {
    return this.page.getByRole('region', { name: PANEL_NAMES.history })
  }

  /** The list in the History panel, which scrolls when the steps don't all fit. */
  get historyList(): Locator {
    return this.history.locator('ol')
  }

  /** The steps listed in the History panel, newest first. */
  get historySteps(): Locator {
    return this.historyList.locator('button')
  }

  /**
   * Check the newest steps in History, newest first, by opening the panel and closing it again.
   * Opening it takes the keyboard, so press the keys a test is about before this.
   */
  async expectLatestSteps(...names: string[]): Promise<void> {
    await this.historyButton.click()
    for (const [at, name] of names.entries()) {
      await expect(this.historySteps.nth(at), `step ${at + 1} back`).toHaveText(name)
    }
    await this.historyButton.click()
    await expect(this.history).toHaveCount(0)
  }

  /** Export in the top bar, in Print. A click opens what it holds: `exportPopover`. */
  get exportButton(): Locator {
    return this.page.getByRole('button', { name: COMMAND_NAMES.export, exact: true })
  }

  /** What Export in the top bar opens: what to export, and the two formats. */
  get exportPopover(): Locator {
    return this.page.getByRole('dialog', { name: COMMAND_NAMES.export })
  }

  /** Open Export in the top bar, unless it is open already. Its options and formats are inside. */
  async openExport(): Promise<void> {
    // Ask the button, not the popover: a popover that is closing is still on the page.
    const button = this.exportButton
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(this.commandButton('exportAsStl')).toBeVisible()
  }

  /** Close Export with Escape. It fades out, and then the focus goes back to its button. */
  async closeExport(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await expect(
      this.page.getByRole('dialog', { name: COMMAND_NAMES.export, exact: true })
    ).toHaveCount(0)
    await expect(this.exportButton).toBeFocused()
  }

  /** Export from the top bar. */
  async exportAs(format: '3MF' | 'STL'): Promise<void> {
    await this.openExport()
    await this.commandButton(format === '3MF' ? 'exportAs3mf' : 'exportAsStl').click()
  }

  /**
   * The tool rail: the toolbar that floats over the canvas beside the left panel, in Design. What
   * it holds follows the selection, with More for the tools it doesn't hold: `expectRail`.
   */
  get toolRail(): Locator {
    return this.page.getByRole('toolbar', { name: PANEL_NAMES.tools })
  }

  /**
   * A tool on the rail, by its id: `circle` is Ellipse. A tool the rail doesn't hold for the
   * selection is under More, and this finds nothing: `selectTool`, `expectToolPressed` and
   * `expectToolDimmed` look in both places.
   */
  tool(id: ToolId): Locator {
    return this.toolRail.getByRole('button', { name: TOOL_NAMES[id], exact: true })
  }

  /** A command that is a button on the rail for the selections it fits: Library, Pattern, Group. */
  railCommand(id: RailCommandId): Locator {
    return this.toolRail.getByRole('button', { name: RAIL_NAMES[id], exact: true })
  }

  /** More, the rail's last button, there whenever the rail holds less than every tool. */
  get moreButton(): Locator {
    return this.toolRail.getByRole('button', { name: COMMAND_NAMES.more, exact: true })
  }

  /** A tool in the menu More opens, while it is open. The picked one is checked. */
  moreTool(id: ToolId): Locator {
    return this.menus.getByRole('menuitemradio', { name: TOOL_NAMES[id], exact: true })
  }

  /** Open More's menu and leave it open, to look at its items. `closeMore` closes it. */
  async openMore(): Promise<void> {
    await this.moreButton.click()
    await expect(this.menus).toHaveCount(1)
  }

  /** Close More's menu with Escape, which puts the keyboard back on More. */
  async closeMore(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await expect(this.menus).toHaveCount(0)
  }

  /**
   * Where a tool is now, opening More when the rail doesn't hold it. `inMore` says the menu was
   * opened, and is open still.
   */
  private async findTool(id: ToolId): Promise<{ tool: Locator; inMore: boolean }> {
    await expect(this.toolRail).toBeVisible()
    if ((await this.tool(id).count()) > 0) return { tool: this.tool(id), inMore: false }
    await this.openMore()
    return { tool: this.moreTool(id), inMore: true }
  }

  /**
   * Pick a tool: on the rail, or from More when the rail doesn't hold it for the selection. With
   * `force` a dimmed tool is clicked anyway, past Playwright's wait for it to be enabled; that
   * picks nothing.
   */
  async selectTool(id: ToolId, { force = false }: { force?: boolean } = {}): Promise<void> {
    const { tool, inMore } = await this.findTool(id)
    await tool.click({ force })
    if (!inMore) return
    // A dimmed tool leaves the menu open. Any other choice closes it.
    if (force) await this.closeMore()
    else await expect(this.menus).toHaveCount(0)
  }

  /**
   * That a tool is the one picked, or with `false` that it is not. A spec asks this and never
   * reads how the rail or More's menu says it. It does not say where the tool is: a spec that
   * means the rail or More says so with `expectRail` or `expectMore`.
   *
   * A picked tool under More is checked in the menu, and More says which tool it stands for.
   */
  async expectToolPressed(id: ToolId, pressed = true): Promise<void> {
    const { tool, inMore } = await this.findTool(id)
    await expect(tool).toHaveAttribute(inMore ? 'aria-checked' : 'aria-pressed', String(pressed))
    if (!inMore) return
    await this.closeMore()
    const says = `The ${TOOL_NAMES[id]} tool is chosen.`
    if (pressed) await expect(this.moreButton).toHaveAccessibleDescription(says)
    else await expect(this.moreButton).not.toHaveAccessibleDescription(says)
  }

  /**
   * The color a button of the rail is filled with. The picked tool's is the one color that
   * differs, and More takes it while the picked tool is under More.
   */
  railFill(button: Locator): Promise<string> {
    return button.evaluate((el) => getComputedStyle(el).backgroundColor)
  }

  /**
   * That a tool is dimmed and gives `reason` for it, on the rail or under More, wherever it is.
   * With `null`, that it is not dimmed.
   */
  async expectToolDimmed(id: ToolId, reason: string | null): Promise<void> {
    const { tool, inMore } = await this.findTool(id)
    await this.expectDimmed(tool, reason)
    if (inMore) await this.closeMore()
  }

  /**
   * That a control is dimmed and says what turns it back on, or with `null` that it is not
   * dimmed: a button of the rail, an item of More, an Arrange button, any button that can be
   * dimmed. The reason is the control's description, which is there whether or not anything
   * shows it. A dimmed button says nothing in a `title`, which never shows for the keyboard.
   */
  async expectDimmed(control: Locator, reason: string | null): Promise<void> {
    if (reason === null) {
      await expect(control).not.toHaveAttribute('aria-disabled')
      return
    }
    await expect(control).toHaveAttribute('aria-disabled', 'true')
    await expect(control).toHaveAccessibleDescription(reason)
    await expect(control).not.toHaveAttribute('title')
  }

  /**
   * The lines of the tooltip that shows: a button's name, and under it what turns the button
   * back on while it is dimmed. None while no tooltip shows.
   */
  get tooltipLines(): Locator {
    return this.page.locator('[data-slot="tooltip-content"] > p')
  }

  /** That the rail holds exactly these buttons, from the top. */
  async expectRail(ids: RailButtonId[]): Promise<void> {
    await expect(this.toolRail.getByRole('button')).toHaveText(ids.map(railName))
  }

  /**
   * That More lists exactly these tools and then these commands, in this order. It opens More's
   * menu and closes it again.
   */
  async expectMore(tools: ToolId[], commands: MoreCommandId[]): Promise<void> {
    await this.openMore()
    // A dimmed tool's item goes on with its reason, so each is read from its start.
    await expect(this.menus.getByRole('menuitemradio')).toHaveText(
      tools.map((id) => new RegExp(`^${escapeRegExp(TOOL_NAMES[id])}`))
    )
    await expect(this.menus.getByRole('menuitem')).toHaveText(
      commands.map((id) => COMMAND_NAMES[id])
    )
    await this.closeMore()
  }

  /** Run a command from More on the rail. */
  async more(id: MoreCommandId): Promise<void> {
    await this.openMore()
    await this.menuItem(id, { exact: true }).click()
    await expect(this.menus).toHaveCount(0)
  }

  /** A tool's name under its icon on the rail. */
  toolName(id: ToolId): Locator {
    return this.tool(id).getByText(TOOL_NAMES[id], { exact: true })
  }

  /** Design's or Print's name beside its icon on the switch in the top bar. */
  modeName(mode: ModeId): Locator {
    return this.modeOption(mode).getByText(MODE_NAMES[mode], { exact: true })
  }

  /** The app's name beside its mark in the top bar. With no room for it, it is 1px wide. */
  get appName(): Locator {
    return this.page.locator('header').getByText('Gridfinity Studio', { exact: true })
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

  /** How many bins the title over them says there are. Design says it with none too: "Bins (0)". */
  async expectBinCount(count: number): Promise<void> {
    await expect(this.listTitle('bins', count)).toBeVisible()
  }

  /**
   * That the window has no list of bins at all, as in Print or with no project open: its title
   * is not there with any count.
   */
  async expectNoBinList(): Promise<void> {
    await expect(this.page.getByText(countedTitle(SECTION_NAMES.bins))).toHaveCount(0)
  }

  /**
   * How many pockets and dividers the left panel lists, in a bin or in none: one row each, a
   * pattern's source once. The rows under a closed row are not on the page, so a spec that closes
   * a row counts before it does, or opens it again first.
   */
  async expectShapeCount(count: number): Promise<void> {
    await expect(this.leftPanel.locator('[data-shape-row]')).toHaveCount(count)
  }

  /** Save the project to `filePath` and return what was written. */
  async save(filePath: string): Promise<SavedProject> {
    await this.stubSaveDialog(filePath)
    await this.menu('save')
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
