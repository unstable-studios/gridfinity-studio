import { expect, test } from '@playwright/test'
import { StudioApp } from './app'
import { COMMANDS, MENUS } from '../src/shared/names'
import type { Command, CommandId, MenuId } from '../src/shared/names'

let app: StudioApp

test.afterEach(async () => {
  await app.close()
})

/** The commands the list of names puts in `menu`, in its order. */
const commandsOf = (menu: MenuId): CommandId[] => {
  const commands: readonly Command[] = COMMANDS
  return commands.filter(({ menus }) => menus.includes(menu)).map(({ id }) => id as CommandId)
}

/** The commands a submenu holds, by the item that opens it. */
const WITHIN: Partial<Record<CommandId, CommandId>> = {
  noRecentProjects: 'openRecent',
  exportStl: 'export',
  export3mf: 'export'
}

/**
 * The commands a menu does not show as it opens on a new project in Design. Hide history takes
 * the place of Show history while History is open, Show outline the place of Hide outline while
 * the outline is hidden, and Export opens only in Preview. Each is looked for further down, in
 * the state that shows it.
 */
const LATER: CommandId[] = ['hideHistory', 'showOutline', 'exportStl', 'export3mf']

test('each menu of the menu bar offers the commands the list of names gives it', async () => {
  app = await StudioApp.launch()
  const { page } = app
  await app.startProject()

  const found: CommandId[] = []
  const expectOffered = async (id: CommandId): Promise<void> => {
    await expect(app.menuItem(id), id).toBeVisible()
    found.push(id)
  }
  const closeMenu = async (): Promise<void> => {
    await page.keyboard.press('Escape')
    await expect(app.menus).toHaveCount(0)
  }

  for (const { id: menu } of MENUS) {
    await app.openMenu(menu)
    for (const id of commandsOf(menu)) {
      if (LATER.includes(id)) continue
      const opener = WITHIN[id]
      if (opener) await app.menuItem(opener).hover()
      await expectOffered(id)
    }
    await closeMenu()
  }

  // With History open, the item that opened it closes it.
  await app.menu('showHistory')
  await expect(app.history).toBeVisible()
  await app.openMenu('edit')
  await expectOffered('hideHistory')
  await expect(app.menuItem('showHistory')).toHaveCount(0)
  await closeMenu()

  // With the outline hidden, the item that hid it shows it.
  await app.menu('hideOutline')
  await app.expectOutlineHidden()
  await app.openMenu('edit')
  await expectOffered('showOutline')
  await expect(app.menuItem('hideOutline')).toHaveCount(0)
  await closeMenu()
  await app.menu('showOutline')
  await app.expectOutlineHidden(false)

  // Export has its two formats once Preview has a bin to export.
  await app.addBin(1, 1)
  await app.switchTo('review')
  await app.openMenu('file')
  // Export is dimmed until the bin is built, and a pointer that came to it while it was dimmed
  // opens nothing once it no longer is.
  await expect(app.menuItem('export')).toBeEnabled({ timeout: 30_000 })
  await app.menuItem('export').hover()
  await expectOffered('exportStl')
  await expectOffered('export3mf')
  await closeMenu()

  // Every command of the four menus was looked for, each one once.
  expect([...found].sort()).toEqual(MENUS.flatMap(({ id }) => commandsOf(id)).sort())
})
