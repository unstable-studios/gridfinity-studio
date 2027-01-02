/**
 * @vitest-environment jsdom
 *
 * File > New from example: the submenu lists the examples the Welcome screen lists, in its
 * order, and picking one asks about unsaved work before it takes the open project's place.
 */
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { AppMode } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'
import { STARTING_ALIGN } from '@/lib/drawer'
import { EXAMPLE_PROJECTS } from '@/lib/example-projects'
import NewFromExampleMenu from '../NewFromExampleMenu'
import { Menubar, MenubarContent, MenubarMenu, MenubarTrigger } from '../ui/menubar'
import { COMMAND_NAMES } from '../../../../shared/names'

// React's act() needs to be told it runs in a test, and jsdom doesn't scroll.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
Element.prototype.scrollIntoView = (): void => {}

/** What the renderer last told the main process about unsaved work. */
const setUnsaved = vi.fn()
/** The main process's answer to "may another project take this one's place?". */
const mayReplaceProject = vi.fn<() => Promise<boolean>>()

/** The tool the window is told to go to. */
const setActiveTool = vi.fn()

let root: Root

/** File with the submenu in it, in Design with the Bin tool active, or in Preview. */
const mount = (mode: AppMode = 'layout'): Promise<void> =>
  act(async () =>
    root.render(
      <AppModeCtx.Provider
        value={{
          mode,
          setMode: () => {},
          activeTool: mode === 'layout' ? 'bin' : null,
          setActiveTool
        }}
      >
        <Menubar>
          <MenubarMenu>
            <MenubarTrigger className="file">File</MenubarTrigger>
            <MenubarContent>
              <NewFromExampleMenu />
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
      </AppModeCtx.Provider>
    )
  )

const store = (): ReturnType<typeof useProject.getState> => useProject.getState()

/** The menus that are open: File, then the submenu once it is open. */
const openMenus = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[role="menu"]')]

const itemsOf = (menu: HTMLElement): HTMLElement[] => [
  ...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')
]

/** Open File, then New from example with the key that opens a submenu. Returns its items. */
async function openSubmenu(): Promise<HTMLElement[]> {
  await act(async () => {
    document
      .querySelector('.file')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }))
  })
  const [file] = openMenus()
  const opener = itemsOf(file).find((item) => item.textContent === COMMAND_NAMES.newFromExample)
  expect(opener, 'File has New from example').toBeDefined()
  await act(async () => {
    opener!.focus()
    opener!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    )
  })
  expect(openMenus()).toHaveLength(2)
  return itemsOf(openMenus()[1])
}

/** Pick the example at `place` from the submenu, and wait for what that starts. */
async function pick(place: number): Promise<void> {
  const items = await openSubmenu()
  await act(async () => {
    items[place].click()
    // The answer about unsaved work comes back from the main process, so a moment later.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

beforeEach(async () => {
  setUnsaved.mockReset()
  mayReplaceProject.mockReset()
  vi.stubGlobal('api', { closeGuard: { setUnsaved, mayReplaceProject } })
  setActiveTool.mockReset()
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await mount()
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('lists the examples by name, as the Welcome screen’s list has them, in its order', async () => {
  const items = await openSubmenu()
  // The names alone: what each example shows is said on the Welcome screen.
  expect(items.map((item) => item.textContent)).toEqual(EXAMPLE_PROJECTS.map(({ name }) => name))
})

it.each(EXAMPLE_PROJECTS.map((example, place) => ({ example, place })))(
  'opens $example.name in place of a project with nothing to lose, unsaved and with no file',
  async ({ example, place }) => {
    // An empty new project: nothing in it, so nothing to ask about.
    store().createNewProject()
    mayReplaceProject.mockResolvedValue(true)

    await pick(place)

    expect(setUnsaved).toHaveBeenLastCalledWith(false)
    const built = example.build()
    expect(store().project?.settings.name).toBe(example.name)
    expect(store().project?.layoutSnapshot.groups.map(({ id }) => id)).toEqual(
      built.layoutSnapshot.groups.map(({ id }) => id)
    )
    // Nothing of the person's is in it yet.
    expect(store()).toMatchObject({ filePath: null, isModified: false })
    expect(openMenus(), 'the menus have closed').toHaveLength(0)
  }
)

it('asks first with unsaved work, and leaves the project as it was when the answer is no', async () => {
  // A project that is only its space is unsaved work.
  store().createNewProject({
    name: 'Mine',
    space: { width: 200, depth: 150, fill: false, align: STARTING_ALIGN }
  })
  const mine = store().project
  const { loadId } = store()
  mayReplaceProject.mockResolvedValue(false)

  await pick(0)

  // The main process knew of the unsaved work before it was asked.
  expect(setUnsaved).toHaveBeenLastCalledWith(true)
  expect(setUnsaved.mock.invocationCallOrder.at(-1)).toBeLessThan(
    mayReplaceProject.mock.invocationCallOrder[0]
  )
  expect(mayReplaceProject).toHaveBeenCalledTimes(1)
  expect(store().project, 'the same project').toBe(mine)
  expect(store()).toMatchObject({ loadId, isModified: true })
  // The tool and the view are the project's still.
  expect(setActiveTool).not.toHaveBeenCalled()
  expect(store().openingView?.view).toBe('space')
})

it('opens the example once the answer is yes, on the home view with the Select tool', async () => {
  store().createNewProject({
    name: 'Mine',
    space: { width: 200, depth: 150, fill: false, align: STARTING_ALIGN }
  })
  mayReplaceProject.mockResolvedValue(true)

  await pick(0)

  expect(setUnsaved).toHaveBeenLastCalledWith(true)
  expect(mayReplaceProject).toHaveBeenCalledTimes(1)
  expect(store().project?.settings.name).toBe(EXAMPLE_PROJECTS[0].name)
  expect(store()).toMatchObject({ filePath: null, isModified: false })
  // Not where the project before it left the view, and not with its tool.
  expect(store().openingView).toEqual({ load: store().loadId, view: 'home' })
  expect(setActiveTool.mock.calls).toEqual([['select']])
})

it('leaves the tool alone in Preview, which has none', async () => {
  await mount('review')
  mayReplaceProject.mockResolvedValue(true)

  await pick(1)

  expect(store().project?.settings.name).toBe(EXAMPLE_PROJECTS[1].name)
  expect(setActiveTool).not.toHaveBeenCalled()
})
