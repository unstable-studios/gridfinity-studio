/**
 * @vitest-environment jsdom
 *
 * Item groups in the panels and on the keyboard (spec 016), on a real engine.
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
// jsdom has no layout, and so no scrolling: a selected row is scrolled into view.
Element.prototype.scrollIntoView = (): void => {}

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine'
import { AppModeCtx } from '@/hooks/useAppMode'
import type { AppModeContext } from '@/hooks/useAppMode'
import { useBaseplateWorkRules } from '@/hooks/useBaseplateWork'
import { useEditCommands, useRenaming } from '@/hooks/useEditCommands'
import type { EditCommands } from '@/hooks/useEditCommands'
import { useGroupCommands, useGroupShortcuts } from '@/hooks/useGroupCommands'
import type { GroupCommands } from '@/hooks/useGroupCommands'
import { usePositionFrame } from '@/hooks/usePositionFrame'
import { useProject } from '@/hooks/useProject'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

describe('item groups in the panels', () => {
  let engine: LayoutEngine
  let list: HTMLElement
  let properties: HTMLElement
  let root: Root
  let grouping: GroupCommands
  let edit: EditCommands

  function Commands(): null {
    // As the Viewport does: the Baseplate tool starts work on baseplates.
    useBaseplateWorkRules()
    useGroupShortcuts()
    grouping = useGroupCommands()
    edit = useEditCommands()
    return null
  }

  function addBin(id: string, x: number, hollow = false): void {
    engine.createGroup({
      id,
      x,
      y: 84,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style,
      metadata: {
        type: 'bin',
        name: `Bin ${id}`,
        widthUnits: 2,
        depthUnits: 2,
        heightUnits: 3,
        hasLip: true,
        hollow
      }
    })
  }
  /** A square pocket named by its id, in `binId` when that is given. */
  function addPocket(id: string, x: number, binId?: string): void {
    engine.addShape({ ...style, id, type: 'rect', x, y: 42, width: 10, height: 10, groupId: null, metadata: { name: id } }) // prettier-ignore
    if (binId) engine.addToGroup(id, binId)
  }

  const show = async (now: Partial<AppModeContext> = {}): Promise<void> => {
    const appMode: AppModeContext = {
      mode: 'layout',
      setMode: () => undefined,
      activeTool: 'select',
      setActiveTool: () => undefined,
      ...now
    }
    const refs = {
      containerRef: { current: null },
      sidebarRef: { current: null },
      gestureRef: { current: null }
    }
    await act(async () =>
      root.render(
        <AppModeCtx.Provider value={appMode}>
          <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
            <Commands />
            <div data-list>
              <Sidebar />
            </div>
            <div data-properties>
              <PropertiesSidebar />
            </div>
          </LayoutEngineCtx.Provider>
        </AppModeCtx.Provider>
      )
    )
  }

  beforeEach(async () => {
    engine = createLayoutEngine()
    engine.mount(document.body.appendChild(document.createElement('div')))
    list = document.body.appendChild(document.createElement('div'))
    useProject.setState({ project: createEmptyProject('Groups') })
    addBin('one', 0)
    addBin('two', 126)
    addPocket('a', 15, 'one')
    addPocket('b', 35, 'one')
    addPocket('c', 55, 'one')
    addPocket('d', 150, 'two')
    root = createRoot(list)
    await show()
    properties = list.querySelector<HTMLElement>('[data-properties]')!
    list = list.querySelector<HTMLElement>('[data-list]')!
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
    useRenaming.setState({ id: null })
    useOutlineOpen.getState().reset()
    vi.restoreAllMocks()
  })

  const select = async (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
  const selected = (): string[] => engine.getSelectedIds().sort()
  const press = async (init: KeyboardEventInit): Promise<void> =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, bubbles: true, ...init }))
    })
  const makeGroup = async (...ids: string[]): Promise<string> => {
    let id: string | null = null
    await act(async () => void (id = engine.groupItems(ids)))
    return id!
  }
  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[data-row]')]
  /** A row's name. */
  const nameOf = (row: Element): string => row.querySelector('[data-row-name]')!.textContent
  /** The rows of the lists, those under another marked once for each row they are under. */
  const shown = (): string[] =>
    rows().map((row) => `${'> '.repeat(Number(row.getAttribute('aria-level')) - 1)}${nameOf(row)}`)
  const rowOf = (name: string): HTMLElement => rows().find((row) => nameOf(row) === name)!
  const click = async (name: string, init: MouseEventInit = {}): Promise<void> =>
    act(async () => {
      rowOf(name).dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }))
    })

  describe('Group and Ungroup', () => {
    it('are a key each, and leave all of it selected', async () => {
      await select('a', 'b')
      await press({ key: 'g' })
      expect(engine.getItemGroups()).toHaveLength(1)
      expect(selected()).toEqual(['a', 'b'])
      await select('b')
      await press({ key: 'G', shiftKey: true })
      expect(engine.getItemGroups()).toEqual([])
      expect(selected()).toEqual(['a', 'b'])
    })

    it.each([
      ['pockets and a bin', ['two', 'a'], 'Group pockets or bins, not both.'],
      ['pockets of two bins', ['a', 'd'], 'Group pockets of one bin at a time.'],
      ['one pocket', ['a'], 'Select two or more pockets, or two or more bins.'],
      [
        'pockets and a divider',
        ['a', 'b', 'wall'],
        'Dividers can’t be grouped. Select only pockets.'
      ]
    ])('say what to do instead for %s, also on the key', async (_, ids, hint) => {
      addBin('tray', 252, true)
      engine.addShape({ ...style, id: 'wall', type: 'divider', x: 0, y: 0, length: 30, thickness: 1.2, groupId: 'tray' }) // prettier-ignore
      const info = vi.spyOn(toast, 'info').mockReturnValue('')
      await select(...ids)
      expect(grouping).toMatchObject({ canGroup: false, groupReason: hint })
      await press({ key: 'g' })
      expect(engine.getItemGroups()).toEqual([])
      expect(info).toHaveBeenCalledWith(
        'Not grouped',
        expect.objectContaining({ description: hint })
      )
    })

    it('say nothing while the key is held down after it grouped them', async () => {
      const info = vi.spyOn(toast, 'info').mockReturnValue('')
      await select('a', 'b')
      await press({ key: 'g' })
      await press({ key: 'g', repeat: true })
      expect(engine.getItemGroups()).toHaveLength(1)
      expect(info).not.toHaveBeenCalled()
    })

    it('are in the right-click menu', async () => {
      const item = (name: string): HTMLElement | undefined =>
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
          each.textContent!.startsWith(name)
        )
      const choose = async (row: string, name: string): Promise<void> => {
        await act(async () => {
          rowOf(row).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
        })
        await act(async () => item(name)!.click())
      }
      await select('a', 'b')
      await choose('b', 'Group')
      expect(engine.getItemGroupMembers(engine.getItemGroups()[0].id).sort()).toEqual(['a', 'b'])
      await choose('Group 1', 'Ungroup')
      expect(engine.getItemGroups()).toEqual([])
      expect(selected()).toEqual(['a', 'b'])
    })

    it('do nothing with nothing selected, or in a field', async () => {
      const info = vi.spyOn(toast, 'info').mockReturnValue('')
      await press({ key: 'g' })
      await select('a', 'b')
      const field = document.body.appendChild(document.createElement('input'))
      field.focus()
      await act(async () => {
        field.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true })
        )
      })
      expect(engine.getItemGroups()).toEqual([])
      expect(info).not.toHaveBeenCalled()
    })

    it.each([{ mode: 'review' }, { activeTool: 'baseplate' }] as const)(
      'can’t be used with %o',
      async (now) => {
        const info = vi.spyOn(toast, 'info').mockReturnValue('')
        /** Whether the key was taken, so that nothing else gets it. */
        const taken = async (init: KeyboardEventInit): Promise<boolean> => {
          const event = new KeyboardEvent('keydown', {
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
            ...init
          })
          await act(async () => void window.dispatchEvent(event))
          return event.defaultPrevented
        }
        const padding = { left: 0, right: 0, front: 0, back: 0 }
        const plate = { y: 84, widthUnits: 3, depthUnits: 2, padding, features: [] }
        await act(async () => {
          engine.addBaseplate({ ...plate, id: 'p1', name: 'Baseplate 1', x: 0 })
          engine.addBaseplate({ ...plate, id: 'p2', name: 'Baseplate 2', x: 420 })
        })
        await makeGroup('a', 'b')
        await select('b', 'c')
        expect(grouping).toMatchObject({ canGroup: true, canUngroup: true, offersGroup: true })
        expect(await taken({ key: 'G', shiftKey: true }), 'the key works in Design').toBe(true)
        expect(engine.getItemGroups()).toEqual([])
        await makeGroup('a', 'b')
        await select('b', 'c')

        await show(now)
        if (now.activeTool === 'baseplate') {
          // Starting work on baseplates cleared the selection, and with nothing selected the
          // commands are off anyway. Two baseplates leave that work as the only reason.
          expect(selected()).toEqual([])
          await select('p1', 'p2')
          expect(selected()).toEqual(['p1', 'p2'])
        }
        expect(grouping).toMatchObject({ canGroup: false, canUngroup: false, offersGroup: false })
        expect(await taken({ key: 'G', shiftKey: true })).toBe(false)
        expect(await taken({ key: 'g' })).toBe(false)
        expect(info).not.toHaveBeenCalled()
        expect(engine.getItemGroups()).toHaveLength(1)
      }
    )
  })

  describe('in the list', () => {
    it('are above their members, where the first of them was', async () => {
      expect(shown()).toEqual(['Bin one', '> a', '> b', '> c', 'Bin two', '> d'])
      const id = await makeGroup('b', 'c')
      expect(shown()).toEqual(['Bin one', '> a', '> Group 1', '> > b', '> > c', 'Bin two', '> d'])
      // A row under another is drawn further in, by its depth.
      expect(rows().map((row) => row.style.paddingLeft)).toEqual(['0.5rem', '1.375rem', '1.375rem', '2.25rem', '2.25rem', '0.5rem', '1.375rem']) // prettier-ignore
      expect(rowOf('Group 1').textContent).toContain('2 pockets')
      await act(async () => engine.renameItemGroup(id, 'Sockets'))
      await makeGroup('one', 'two')
      expect(shown().slice(0, 5)).toEqual(['Group 1', '> Bin one', '> > a', '> > Sockets', '> > > b']) // prettier-ignore
      expect(shown().slice(5)).toEqual(['> > > c', '> Bin two', '> > d'])
    })

    it('leave the rows there and the keyboard on one of them', async () => {
      const nextFrame = async (): Promise<void> =>
        act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve())))
      const focused = (): string | null | undefined =>
        document.activeElement?.querySelector('[data-row-name]')?.textContent
      const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(rowOf)
      await select('a', 'b')
      a.focus()
      await press({ key: 'g' })
      await nextFrame()
      expect(['a', 'b', 'c', 'd'].map(rowOf)).toEqual([a, b, c, d])
      expect(focused()).toMatch(/^(a|Group 1)$/)
      rowOf('Group 1').focus()
      await press({ key: 'G', shiftKey: true })
      await nextFrame()
      expect(['a', 'b', 'c', 'd'].map(rowOf)).toEqual([a, b, c, d])
      expect(focused()).toBe('a')

      // Without a row that had it, the keyboard is left alone.
      a.blur()
      await press({ key: 'g' })
      await nextFrame()
      expect(document.activeElement).toBe(document.body)
    })

    it('keep the keyboard on a row when the one before it is deleted, without groups', async () => {
      const [b, c] = ['b', 'c'].map(rowOf)
      c.focus()
      await act(async () => engine.removeShape('a'))
      expect(rowOf('b')).toBe(b)
      expect(document.activeElement).toBe(c)
    })

    it('are selected whole by their row, and a member alone by its own', async () => {
      await makeGroup('b', 'c')
      await click('Group 1')
      expect(selected()).toEqual(['b', 'c'])
      expect(rowOf('Group 1').getAttribute('aria-selected')).toBe('true')
      await click('b')
      expect(selected()).toEqual(['b'])
      expect(rowOf('Group 1').getAttribute('aria-selected')).toBe('false')
      await click('a', { ctrlKey: true })
      await click('Group 1', { ctrlKey: true })
      expect(selected()).toEqual(['a', 'b', 'c'])
      await click('Group 1', { ctrlKey: true })
      expect(selected()).toEqual(['a'])
      await click('Group 1', { shiftKey: true })
      expect(selected()).toEqual(['a', 'b', 'c'])
    })

    it('move whole after one member was selected in the list', async () => {
      await makeGroup('b', 'c')
      await click('b')
      expect(engine.selectionFor('b').sort()).toEqual(['b', 'c'])
    })

    it('are selected by a right-click, unless they are', async () => {
      await makeGroup('b', 'c')
      const rightClick = async (name: string): Promise<void> =>
        act(async () => {
          rowOf(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
        })
      await rightClick('Group 1')
      expect(selected()).toEqual(['b', 'c'])
      await select('a', 'b', 'c')
      await rightClick('Group 1')
      expect(selected()).toEqual(['a', 'b', 'c'])
    })

    it('take a new name in place, from Rename too', async () => {
      const id = await makeGroup('b', 'c')
      await act(async () => engine.selectItemGroup(id))
      expect(edit.canRename).toBe(true)
      await act(async () => edit.rename())
      const field = list.querySelector<HTMLInputElement>('input[aria-label="Group name"]')!
      expect(field.value).toBe('Group 1')
      const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setText.call(field, 'Sockets')
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      expect(engine.getItemGroups()[0].name).toBe('Sockets')
      await select('b')
      await act(async () => edit.rename())
      expect(useRenaming.getState().id).toBe('b')
    })

    it('say why a member outside the bin isn’t cut', async () => {
      addPocket('out', 60)
      addPocket('loose', 100)
      await makeGroup('b', 'out')
      expect(rowOf('out').textContent).toContain('Not in its group’s bin, so it isn’t cut.')
      expect(rowOf('loose').textContent).toContain('In no bin, so it isn’t cut.')
      await select('out')
      expect(properties.textContent).toContain('Not in its group’s bin, so it isn’t cut.')
    })
  })

  describe('in the properties', () => {
    it('have their name while all of them is selected', async () => {
      await makeGroup('b', 'c')
      await select('b', 'c')
      const name = (): HTMLInputElement | null =>
        properties.querySelector('input[aria-label="Group name"]')
      expect(name()!.value).toBe('Group 1')
      expect(properties.textContent).not.toContain('can’t be turned')
      await select('b')
      expect(name()).toBeNull()
      for (const more of [
        ['a', 'b', 'c'],
        ['b', 'c', 'a']
      ]) {
        await select(...more)
        expect(name()).toBeNull()
      }
    })

    it('have one X and Y, of the box around all of it', async () => {
      await act(async () => usePositionFrame.setState({ frame: 'canvas', point: 'center' }))
      const xs = (): number[] =>
        [...properties.querySelectorAll('button[aria-label^="X, "]')].map((field) =>
          Number.parseFloat(field.getAttribute('aria-label')!.slice(3))
        )
      await select('b')
      const [ofOne] = xs()
      await makeGroup('b', 'c')
      await select('b', 'c')
      // c is 20 mm to the right of b.
      expect(xs()).toEqual([ofOne + 10])
    })

    it.each([
      ['X', { x: 400 }],
      ['Y', { y: 400 }]
    ])('can be put back in %s with its middle outside its bin', async (label, away) => {
      const field = (): HTMLElement => properties.querySelector(`button[aria-label^="${label}, "]`)!
      const shown = (): number => Number.parseFloat(field().getAttribute('aria-label')!.slice(3))
      const type = async (value: number): Promise<void> => {
        await act(async () => field().click())
        const input = properties.querySelector<HTMLInputElement>('[data-numeric-edit]')!
        const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        await act(async () => {
          setText.call(input, String(value))
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        })
      }
      /** A pointer event on the field's label, or on its value. */
      const point = async (type: string, clientX: number, onValue = false): Promise<void> =>
        act(async () => {
          const label = field().parentElement!.parentElement!.querySelector('span')!
          const area = onValue ? field() : label
          area.setPointerCapture = () => undefined
          area.hasPointerCapture = () => false
          area.dispatchEvent(
            new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true })
          )
        })
      await act(async () => usePositionFrame.setState({ frame: 'bin', point: 'center' }))
      await act(async () => {
        addPocket('far', 15)
        engine.updateShape('far', away)
      })
      await makeGroup('a', 'far')
      await select('a', 'far')
      const start = shown()
      expect(Math.abs(start - 42), 'outside the bin').toBeGreaterThan(42)
      const closer = start > 84 ? -6 : 6
      await type(start + closer)
      expect(shown()).toBe(start + closer)
      await type(start)
      expect(shown()).toBe(start)
      // A drag on the value, a step at a time: closer, back, past where it was, and back.
      await point('pointerdown', 0, true)
      for (const by of [Math.sign(closer), 0, -Math.sign(closer), 0]) {
        await point('pointermove', 4 * by, true)
        expect(shown()).toBe(start + by)
      }
      await point('pointerup', 0, true)
      // One scrub that goes closer to the bin, back past where it was, and there.
      await point('pointerdown', 0)
      await point('pointermove', 40 * Math.sign(closer))
      expect(shown()).not.toBe(start)
      await point('pointermove', -40 * Math.sign(closer))
      expect((shown() - start) * closer).toBeLessThan(0)
      await point('pointermove', 0)
      await point('pointerup', 0)
      expect(shown()).toBe(start)
      expect([engine.getShape('a')!.groupId, engine.getShape('far')!.groupId]).toEqual([
        'one',
        null
      ])
    })

    it('say why one with a pattern can’t be turned, also with only patterns in it', async () => {
      const axis = {
        direction: { x: 0, y: 1 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      } as const
      await makeGroup('b', 'c')
      for (const id of ['b', 'c']) {
        await act(async () =>
          engine.addPattern({ id: `${id}s`, sourceId: id, groupId: 'one', axes: [axis] })
        )
      }
      await select('bs', 'cs')
      expect(properties.textContent).toContain(
        'A pattern in it can’t be turned, so the group can’t be turned.'
      )
      expect(properties.textContent).toContain('2 pockets')
    })
  })

  describe('with a pattern in them', () => {
    const pattern = async (id: string, sourceId: string): Promise<void> => {
      const axis = {
        direction: { x: 0, y: 1 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      } as const
      await act(async () => engine.addPattern({ id, sourceId, groupId: null, axes: [axis] }))
    }

    it('count it, and say what an edit leaves out', async () => {
      await makeGroup('b', 'c')
      await pattern('bs', 'b')
      await select('bs', 'c')
      const note = 'Patterned pockets keep their size, depth and edge.'
      const loose = 'Patterned pockets keep their position, size, depth and edge.'
      expect(properties.textContent).toContain('2 shapes selected')
      expect(properties.textContent).toContain(note)
      expect(properties.textContent).not.toContain(SECTION_NAMES.shapeProperties)
      await select('bs', 'c', 'a')
      expect(properties.textContent).toContain(note)
      // X and Y don't move one that is selected without its group.
      await select('bs', 'a')
      expect(properties.textContent).toContain(loose)
      await select('c')
      expect(properties.textContent).toContain(SECTION_NAMES.shapeProperties)
      expect(properties.textContent).not.toContain(note)
    })

    it('say what a pattern and a bin selected together leave out', async () => {
      await pattern('bs', 'b')
      const note = 'Only bins have these. Select only bins to change them.'
      const width = (): boolean =>
        properties.querySelector<HTMLButtonElement>('[aria-label^="Width, "]')!.disabled
      await select('two')
      expect(properties.textContent).not.toContain(note)
      expect(width()).toBe(false)
      await select('two', 'bs')
      expect(properties.textContent).toContain('2 items selected')
      expect(properties.textContent).toContain(note)
      expect(width()).toBe(true)
    })

    it('say on the pattern that it isn’t in the group’s bin', async () => {
      addPocket('out', 300)
      await pattern('outs', 'out')
      const loose = 'In no bin, so it isn’t cut.'
      const outside = 'Not in its group’s bin, so it isn’t cut.'
      expect(rowOf('Pattern').textContent).toContain(loose)
      await makeGroup('b', 'outs')
      expect(rowOf('Pattern').textContent).toContain(outside)
      expect(rowOf('Pattern').textContent).not.toContain(loose)
      await select('outs')
      expect(properties.textContent).toContain(outside)
    })
  })

  it('go to another bin and out of their own from the right-click menu, whole', async () => {
    const items = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]')
    ]
    const names = (): string[] => items().map((item) => item.textContent!)
    const choose = async (name: string): Promise<void> => {
      await act(async () =>
        items()
          .find((item) => item.textContent === name)!
          .click()
      )
    }
    const open = async (row: string): Promise<void> => {
      await act(async () => {
        rowOf(row).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
      })
    }
    const binOf = (...ids: string[]): Array<string | null> =>
      ids.map((id) => engine.getShape(id)!.groupId)
    await makeGroup('b', 'c')
    await click('b')
    await open('b')
    await choose('Move to bin')
    // Not the one all of it is in.
    expect(names()).toContain('Bin two')
    expect(names()).not.toContain('Bin one')
    await choose('Bin two')
    expect(binOf('b', 'c')).toEqual(['two', 'two'])

    await click('c')
    await open('c')
    await choose('Take out of bin')
    expect(binOf('b', 'c')).toEqual([null, null])
    expect(engine.getItemGroupOf('b')).not.toBeNull()
  })

  describe('grayed out in the right-click menu', () => {
    /** Press a key where the keyboard is. The menu moves the focus a moment later. */
    const key = async (name: string): Promise<void> =>
      act(async () => {
        const init = { key: name, bubbles: true, cancelable: true }
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
        await new Promise((resolve) => setTimeout(resolve))
      })
    /** What the item with the keyboard is read out as: its name, state and description. */
    const read = (): { name: string; unavailable: boolean; reason?: string | null } => {
      const item = document.activeElement!
      const name = item.cloneNode(true) as Element
      for (const hidden of name.querySelectorAll('[aria-hidden="true"]')) hidden.remove()
      return {
        name: name.textContent!,
        unavailable: item.getAttribute('aria-disabled') === 'true',
        reason: document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent
      }
    }
    /** Go down the open menu to an item. */
    const arrowTo = async (name: string): Promise<void> => {
      const passed: string[] = []
      while (read().name !== name) {
        await key('ArrowDown')
        expect(passed, `${name} can be reached`).not.toContain(read().name)
        passed.push(read().name)
      }
    }
    const isOpen = (): boolean => document.querySelector('[role="menu"]') !== null
    const twoRows = async (): Promise<void> => {
      const axis = {
        direction: { x: 0, y: 1 },
        count: 2,
        spacing: { mode: 'pitch', value: 15, measure: 'center' }
      } as const
      await act(async () => {
        engine.addPattern({ id: 'row', sourceId: 'b', groupId: null, axes: [axis] })
        engine.addPattern({ id: 'rows', sourceId: 'row', groupId: null, axes: [axis] })
      })
    }

    it.each([
      {
        name: 'Pattern…',
        reason: 'Double-click a pocket in the group to pattern it.',
        prepare: () => makeGroup('b', 'c'),
        ids: ['b', 'c']
      },
      {
        name: 'Unlock pattern',
        reason: 'Unlock the outer pattern first.',
        prepare: twoRows,
        ids: ['row']
      },
      {
        name: 'Group',
        reason: 'Group pockets of one bin at a time.',
        prepare: async () => undefined,
        ids: ['a', 'd']
      },
      {
        name: 'Add bin beside',
        reason: 'This bin is over the size limit',
        prepare: async () =>
          act(async () => {
            const { metadata } = engine.getGroup('two')!
            engine.updateGroup('two', { metadata: { ...metadata, widthUnits: 101 } })
          }),
        ids: ['two']
      },
      {
        name: 'Bin two',
        reason: 'The group’s pockets would all land outside it.',
        prepare: async () => {
          addPocket('far', 400)
          await makeGroup('b', 'far')
        },
        ids: ['b', 'far'],
        under: 'Move to bin'
      }
    ])('$name takes the keyboard, says why, and does nothing', async (each) => {
      const { name, reason, prepare, ids, under } = each
      await prepare()
      await select(...ids)
      await act(async () => {
        const row = rows().find((one) => one.getAttribute('aria-selected') === 'true')!
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      })
      if (under) {
        await arrowTo(under)
        await key('ArrowRight')
      }
      await arrowTo(name)
      expect(read()).toEqual({ name, unavailable: true, reason })

      const before = JSON.stringify(engine.toSnapshot())
      await key('Enter')
      await key(' ')
      const item = document.activeElement as HTMLElement
      await act(async () => item.click())
      expect(read()).toEqual({ name, unavailable: true, reason })
      expect(isOpen()).toBe(true)
      expect(JSON.stringify(engine.toSnapshot())).toBe(before)
      await key('Escape')
      expect(isOpen()).toBe(false)
    })

    it('has no reason on an item that can be used, which the keyboard runs', async () => {
      await select('a', 'b')
      await act(async () => {
        const init = { bubbles: true, cancelable: true }
        rowOf('a').dispatchEvent(new MouseEvent('contextmenu', init))
      })
      await arrowTo('Group')
      expect(read()).toEqual({ name: 'Group', unavailable: false, reason: undefined })
      await key('Enter')
      expect(isOpen()).toBe(false)
      expect(engine.getItemGroups()).toHaveLength(1)
    })
  })

  it('arrange as one again after Esc leaves the group with all of it selected', async () => {
    await makeGroup('b', 'c')
    await act(async () => {
      engine.stepIn('b')
      engine.selectIds(['b', 'c'])
    })
    const align = (): Element | null =>
      properties.querySelector(`[aria-label="${COMMAND_NAMES['align-left']}"]`)
    expect(align()).not.toBeNull()
    await act(async () => void engine.stepOut())
    expect(selected()).toEqual(['b', 'c'])
    expect(align()).toBeNull()
  })

  it('count as one of the three it takes to distribute', async () => {
    await makeGroup('b', 'c')
    await select('a', 'b', 'c')
    expect(properties.textContent).toContain('A group counts as one. Select 3 or more')
    await act(async () => void engine.ungroupItems(['b']))
    expect(properties.textContent).not.toContain('Select 3 or more')
    await select('a', 'b')
    expect(properties.textContent).toContain('Select 3 or more')
    expect(properties.textContent).not.toContain('A group counts as one.')
  })

  it('offer to pattern a member, not the group', async () => {
    await makeGroup('b', 'c')
    await select('b', 'c')
    expect(edit).toMatchObject({
      canPattern: false,
      offersPattern: true,
      patternReason: 'Double-click a pocket in the group to pattern it.'
    })
    await select('a', 'b')
    expect(edit.offersPattern).toBe(false)
    await select('b')
    expect(edit).toMatchObject({ canPattern: true, offersPattern: true })
  })
})
