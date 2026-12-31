/**
 * @vitest-environment jsdom
 *
 * Where the focus goes once a popover, a list or a right-click menu has closed. Radix gives it
 * back in a timer, so each test holds the timers, to do something before it.
 */
import 'vitest-canvas-mock'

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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import ExportMenu from '../ExportMenu'
import ColorPicker from '../ui/color-picker'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '../ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { Menubar, MenubarContent, MenubarItem, MenubarMenu, MenubarTrigger } from '../ui/menubar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

// React's act() needs to be told it runs in a test, and jsdom doesn't scroll.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
Element.prototype.scrollIntoView = (): void => {}

const nothing = (): void => undefined
const review = { mode: 'review', setMode: nothing, activeTool: null, setActiveTool: nothing } as const // prettier-ignore
// Export lists its formats only with something to export.
const engine = createLayoutEngine()
engine.mount(document.createElement('div'))
engine.createGroup({
  id: 'bin',
  x: 0,
  y: 0,
  width: 42,
  height: 42,
  rotation: 0,
  childIds: [],
  style: { fill: '', stroke: '', strokeWidth: 1 },
  metadata: { type: 'bin', widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
})

const press = (name: string): void => {
  const init = { key: name, bubbles: true, cancelable: true }
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
}
const pointerDown = (at: Element): void => {
  at.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }))
}

describe('the focus, once something has closed', () => {
  let root: Root

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    root = createRoot(document.body.appendChild(document.createElement('div')))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  const kinds = [
    {
      name: 'Export',
      from: (
        <AppModeCtx.Provider value={review}>
          <LayoutEngineCtx.Provider value={{ engine } as never}>
            <ExportMenu className="from" />
          </LayoutEngineCtx.Provider>
        </AppModeCtx.Provider>
      ),
      open: (from: HTMLElement) => from.click()
    },
    {
      name: 'a color picker',
      from: <ColorPicker value="#ff0000" onChange={nothing} label="bins" />,
      open: (from: HTMLElement) => from.click()
    },
    {
      name: 'a list',
      from: (
        <Select value="a">
          <SelectTrigger className="from">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
          </SelectContent>
        </Select>
      ),
      open: () => press('Enter')
    },
    {
      name: 'a right-click menu',
      from: (
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button className="from">Bin 1</button>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>Copy</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ),
      open: (from: HTMLElement) =>
        from.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    }
  ]

  /** Open it from its button, and close it with Escape. The timers have yet to run. */
  const openAndClose = async ({ open }: (typeof kinds)[number]): Promise<HTMLElement> => {
    const from = document.querySelector<HTMLElement>('.from, [aria-label="Pick color for bins"]')!
    const shown = '[role="dialog"]:not(.outer), [role="listbox"], [role="menu"]'
    await act(async () => from.focus())
    await act(async () => void open(from))
    await act(async () => vi.runAllTimers())
    expect(document.querySelector(shown)!.contains(document.activeElement)).toBe(true)
    await act(async () => press('Escape'))
    expect(document.querySelector(shown)).toBeNull()
    expect(document.activeElement, 'given back in a timer').not.toBe(from)
    return from
  }

  it.each(kinds)('stays in a menu opened just after $name closed', async (kind) => {
    await act(async () =>
      root.render(
        <>
          <Menubar>
            <MenubarMenu>
              <MenubarTrigger className="file">File</MenubarTrigger>
              <MenubarContent>
                <MenubarItem>Save</MenubarItem>
              </MenubarContent>
            </MenubarMenu>
          </Menubar>
          {kind.from}
        </>
      )
    )
    await openAndClose(kind)
    await act(async () => pointerDown(document.querySelector('.file')!))
    const menu = document.querySelector('[role="menu"]')!
    expect(menu.contains(document.activeElement)).toBe(true)
    await act(async () => vi.runAllTimers())
    expect(menu.isConnected, 'still open').toBe(true)
    expect(menu.contains(document.activeElement)).toBe(true)
  })

  it.each(kinds)('goes back where $name was opened from', async (kind) => {
    await act(async () => root.render(kind.from))
    const from = await openAndClose(kind)
    await act(async () => vi.runAllTimers())
    expect(document.activeElement).toBe(from)
  })

  it.each(kinds)('goes back where $name was opened from in a dialog', async (kind) => {
    await act(async () =>
      root.render(
        <Dialog open>
          <DialogContent className="outer">
            <DialogTitle>Preferences</DialogTitle>
            <DialogDescription>Colors</DialogDescription>
            {kind.from}
          </DialogContent>
        </Dialog>
      )
    )
    const from = await openAndClose(kind)
    await act(async () => vi.runAllTimers())
    expect(document.activeElement).toBe(from)
  })

  // The dialog does so when something in it is gone, as the field of a number is once it is left.
  it.each(kinds)('goes back from a dialog that took it when $name closed', async (kind) => {
    await act(async () =>
      root.render(
        <Dialog open>
          <DialogContent className="outer">
            <DialogTitle>Preferences</DialogTitle>
            <DialogDescription>Colors</DialogDescription>
            {kind.from}
          </DialogContent>
        </Dialog>
      )
    )
    const from = await openAndClose(kind)
    const dialog = document.querySelector<HTMLElement>('.outer')!
    await act(async () => dialog.focus())
    expect(document.activeElement).toBe(dialog)
    await act(async () => vi.runAllTimers())
    expect(document.activeElement).toBe(from)
  })
})
