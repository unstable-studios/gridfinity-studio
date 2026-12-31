/**
 * @vitest-environment jsdom
 *
 * The edit commands in baseplate mode (spec 014), on a real engine with the undo history
 * recording: they act on baseplates, and the bins on them when the project says so, and each is
 * one step.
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type {
  LayoutBaseplate,
  LayoutGroup,
  LayoutPattern,
  LayoutShape,
  LayoutSnapshot
} from '@/layout-engine/types'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import * as notices from '@/lib/project-notices'
import { DRAWER_ID } from '../../../../shared/baseplates'
import { createEmptyProject } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { AppModeCtx, type ActiveTool } from '../useAppMode'
import { useBaseplateWorkRules } from '../useBaseplateWork'
import {
  useEditCommands,
  useEditShortcuts,
  useRenaming,
  type EditCommands
} from '../useEditCommands'
import { useProject } from '../useProject'
import { useUndoRedo } from '../useUndoRedo'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function plate(id: string, x: number): LayoutBaseplate {
  return {
    id,
    name: `Baseplate ${id}`,
    x,
    y: 84,
    widthUnits: 3,
    depthUnits: 2,
    padding: { left: 0, right: 0, front: 0, back: 0 },
    features: []
  }
}

/** A bin standing on the baseplate at x 0. */
const bin: LayoutGroup = {
  id: 'bin',
  x: 0,
  y: 84,
  width: 84,
  height: 84,
  rotation: 0,
  childIds: [],
  style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
  metadata: { widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, name: 'Bin 1' }
}

/** A rectangle at a place on the canvas, 10 by 10. */
function pocket(id: string, x: number, y: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null,
    metadata: { name: `${id} pocket`, pocket: { depth: 5, clearance: 0.25 } }
  }
}

/** `count` copies along X and Y each of `sourceId`, 1 mm apart. */
function grid(id: string, sourceId: string, count: number): LayoutPattern {
  const spacing = { mode: 'pitch', value: 1, measure: 'center' } as const
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      { direction: { x: 1, y: 0 }, count, spacing },
      { direction: { x: 0, y: 1 }, count, spacing }
    ]
  }
}

describe('edit commands in baseplate mode', () => {
  let engine: LayoutEngine
  let root: Root
  let commands: EditCommands
  /** The tools the commands picked. */
  const picked = vi.fn<(tool: ActiveTool) => void>()

  function Editor(): null {
    // As the Viewport does: the Baseplate tool starts work on baseplates.
    useBaseplateWorkRules()
    useEditShortcuts()
    commands = useEditCommands()
    useEngineUndoRedo(engine)
    return null
  }

  const use = async (activeTool: ActiveTool): Promise<void> => {
    await act(async () =>
      root.render(
        <AppModeCtx.Provider
          value={{ mode: 'layout', activeTool, setMode: () => {}, setActiveTool: picked }}
        >
          <LayoutEngineCtx.Provider value={{ engine } as never}>
            <Editor />
          </LayoutEngineCtx.Provider>
        </AppModeCtx.Provider>
      )
    )
  }
  const run = async (name: 'copy' | 'cut' | 'paste' | 'duplicate' | 'remove' | 'selectAll') =>
    act(async () => commands[name]())
  const select = async (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
  const undo = async (): Promise<void> => act(async () => useUndoRedo.getState().undo())
  const redo = async (): Promise<void> => act(async () => useUndoRedo.getState().redo())
  const press = async (key: string): Promise<void> =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
    })
  const steps = (): string[] => useUndoRedo.getState().history.labels.slice(1)
  const layout = (): string => JSON.stringify(engine.toSnapshot())
  /** Check or clear "Move contents with baseplate". */
  const moveContents = async (on: boolean): Promise<void> =>
    act(async () => useProject.getState().updateBaseplates({ moveContents: on }))
  const names = (): Array<string | undefined> => engine.getAllBaseplates().map((p) => p.name)

  beforeEach(async () => {
    useProject.setState({ project: createEmptyProject() })
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    engine.addBaseplate(plate('1', 0))
    engine.addBaseplate(plate('2', 126))
    engine.createGroup(bin)
    root = createRoot(document.createElement('div'))
    picked.mockClear()
    await use('baseplate')
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
    useProject.setState({ project: null })
    vi.restoreAllMocks()
  })

  it('deletes a baseplate and leaves the bin on it, as one step that undoes exactly', async () => {
    const before = layout()
    await select('1')
    await run('remove')
    expect(names()).toEqual(['Baseplate 2'])
    expect(engine.getAllGroups()).toEqual([bin])
    expect(steps()).toEqual(['Delete Baseplate 1'])
    const after = layout()
    await undo()
    expect(layout()).toBe(before)
    await redo()
    expect(layout()).toBe(after)
  })

  it('copies and pastes baseplates without the bins on them when contents stay', async () => {
    await moveContents(false)
    await select('1')
    await run('copy')
    await run('paste')
    expect(names()).toEqual(['Baseplate 1', 'Baseplate 2', 'Baseplate 1 copy'])
    expect(engine.getAllGroups()).toHaveLength(1)
    const pasted = engine.getAllBaseplates()[2]
    expect(engine.getSelectedIds()).toEqual([pasted.id])
    expect(steps()).toEqual(['Add Baseplate 1 copy'])
  })

  it('forgets a cut baseplate when the base unit changes, which would put it off the grid', async () => {
    const project = createEmptyProject('Drawer')
    const setUnit = async (baseUnit: number): Promise<void> =>
      act(async () =>
        useProject.setState({
          project: { ...project, gridfinity: { ...project.gridfinity, baseUnit } }
        })
      )
    await setUnit(42)
    await select('1')
    await run('cut')
    expect(commands.canPaste).toBe(true)
    await setUnit(50)
    expect(commands.canPaste).toBe(false)
  })

  it('puts a cut baseplate back where it was, under its own name, then pastes copies', async () => {
    await select('1')
    await run('cut')
    await run('paste')
    await run('paste')
    expect(engine.getAllBaseplates().map(({ name, x }) => [name, x])).toEqual([
      ['Baseplate 2', 126],
      ['Baseplate 1', 0],
      ['Baseplate 1 copy', 294]
    ])
  })

  it('duplicates and moves several as one step each', async () => {
    await run('selectAll')
    expect(engine.getSelectedIds()).toEqual(['1', '2'])
    await run('duplicate')
    expect(names()).toHaveLength(4)
    expect(steps()).toEqual(['Add 2 baseplates and Bin 1 copy'])
  })

  it('ends every way of adding baseplates with the Select tool, as drawing one does', async () => {
    await select('1')
    await run('copy')
    expect(picked, 'a copy adds nothing').not.toHaveBeenCalled()

    await run('paste')
    expect(names()).toHaveLength(3)
    expect(picked.mock.calls).toEqual([['select']])
    const [pasted] = engine.getSelectedIds()
    expect(engine.getBaseplate(pasted)?.name, 'the new one is selected').toBe('Baseplate 1 copy')

    await run('duplicate')
    expect(names()).toHaveLength(4)
    expect(picked).toHaveBeenCalledTimes(2)

    const free = { x: 63, y: 462 }
    expect(commands.canPasteAt(free)).toBe(true)
    await act(async () => commands.pasteAt(free))
    expect(names()).toHaveLength(5)
    expect(picked).toHaveBeenCalledTimes(3)
    expect(picked).toHaveBeenLastCalledWith('select')
    expect(engine.getBaseplateMode(), 'and baseplates are still worked on').toBe(true)
  })

  it('picks no tool when nothing is added', async () => {
    await run('paste')
    await run('duplicate')
    await select('1')
    await run('cut')
    await run('remove')
    await run('selectAll')
    // Where another baseplate is, Paste here is refused.
    const taken = { x: 126 + 21, y: 42 }
    expect(commands.canPasteAt(taken)).toBe(false)
    await act(async () => commands.pasteAt(taken))
    expect(names()).toEqual(['Baseplate 2'])
    expect(picked).not.toHaveBeenCalled()
  })

  it('offers what a baseplate can do, and nothing for bins', async () => {
    await select('1')
    expect(commands).toMatchObject({
      canCopy: true,
      canRename: true,
      canSelectAll: true,
      canPattern: false,
      offersUnlock: false
    })
    expect(commands.unlockReason).not.toBeNull()
  })

  describe('with the drawer selected', () => {
    const drawer = { x: 0, y: 84, width: 300, depth: 200, clearance: 0.5 }

    beforeEach(async () => {
      await act(async () => engine.setDrawer(drawer))
      await act(async () => useUndoRedo.getState().reset())
      await select(DRAWER_ID)
      expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
    })

    it('offers only to delete it: it is not copied, cut, duplicated or renamed', async () => {
      expect(commands).toMatchObject({ canRemove: true, canCopy: false, canRename: false })
      const before = layout()
      await run('copy')
      expect(commands.canPaste, 'nothing was copied').toBe(false)
      await run('cut')
      await run('duplicate')
      await act(async () => commands.rename())
      expect(useRenaming.getState().id).toBeNull()
      expect(layout()).toBe(before)
      expect(steps()).toEqual([])
      expect(engine.getSelectedIds()).toEqual([DRAWER_ID])
    })

    it('deletes it and nothing else, as one step that one undo takes back', async () => {
      const before = layout()
      await run('remove')
      expect(engine.getDrawer()).toBeNull()
      expect(names()).toEqual(['Baseplate 1', 'Baseplate 2'])
      expect(engine.getAllGroups()).toEqual([bin])
      expect(steps()).toEqual(['Delete drawer'])
      expect(engine.getSelectedIds()).toEqual([])
      expect(commands.canRemove).toBe(false)
      const after = layout()
      await undo()
      expect(layout()).toBe(before)
      expect(engine.getDrawer()).toEqual(drawer)
      expect(engine.getSelectedIds(), 'undo selects nothing').toEqual([])
      expect(engine.getBaseplateMode(), 'and baseplates are still worked on').toBe(true)
      await redo()
      expect(layout()).toBe(after)
    })

    it('says a baseplate can be copied and renamed again once one is selected', async () => {
      await select('1')
      expect(commands).toMatchObject({ canRemove: true, canCopy: true, canRename: true })
      await select('1', '2')
      expect(commands).toMatchObject({ canRemove: true, canCopy: true, canRename: false })
      await select()
      expect(commands).toMatchObject({ canRemove: false, canCopy: false, canRename: false })
    })
  })

  it('works from the keyboard', async () => {
    await press('a')
    expect(engine.getSelectedIds()).toEqual(['1', '2'])
    await press('c')
    await press('v')
    expect(names()).toHaveLength(4)
  })

  it('keeps what was copied apart from bins', async () => {
    await select('2')
    await run('copy')
    // Picking Select no longer goes back to the bins. Esc does, by this call.
    await act(async () => engine.setBaseplateMode(false))
    await use('select')
    expect(commands.canPaste, 'a baseplate is not pasted outside the mode').toBe(false)
    await press('v')
    expect(names()).toHaveLength(2)

    await select('bin')
    await run('copy')
    await use('baseplate')
    await run('paste')
    expect(engine.getAllGroups(), 'a bin is not pasted in it').toHaveLength(1)
    expect(names()).toHaveLength(3)
  })

  describe('with the bins on the baseplates', () => {
    /** A hollow bin with a divider, beside the other on the same baseplate. */
    const hollow: LayoutGroup = {
      ...bin,
      id: 'bin-2',
      x: 84,
      width: 42,
      metadata: { ...bin.metadata, widthUnits: 1, hollow: true, name: 'Bin 2' }
    }
    /** On no baseplate, far enough to the right that a copy has to go past it. */
    const away: LayoutGroup = {
      ...bin,
      id: 'away',
      x: 420,
      metadata: { ...bin.metadata, name: 'Bin 3' }
    }
    const divider = {
      ...pocket('Divider', 105, 42),
      type: 'divider',
      rotation: 90,
      length: 40,
      thickness: 1.2,
      metadata: { name: 'Divider 1' }
    } as unknown as LayoutShape

    /** Everything in a layout but the ids, so a copy can be compared with what it is of. */
    const withoutIds = (snapshot: LayoutSnapshot): string => {
      let text = JSON.stringify(snapshot)
      const all = [snapshot.baseplates, snapshot.groups, snapshot.shapes, snapshot.patterns].flat()
      all.forEach(({ id }, i) => (text = text.replaceAll(`"${id}"`, `"#${i}"`)))
      return text
    }
    const near = (value: number): number => Math.round(value * 1e6) / 1e6 || 0
    /** What a bin holds, told by names and places in the bin. */
    const contentsOf = (name: string): unknown => {
      const { groups, shapes, patterns } = engine.toSnapshot()
      const group = groups.find(({ metadata }) => metadata?.name === name)!
      const held = shapes.filter(({ groupId }) => groupId === group.id)
      expect([...group.childIds].sort()).toEqual(held.map(({ id }) => id).sort())
      return held.map((shape) => ({
        // A place read back from the canvas can differ in its last digit.
        shape: { ...shape, id: null, groupId: null, x: near(shape.x), y: near(shape.y) },
        axes: patterns
          .filter((p) => p.sourceId === shape.id && p.groupId === group.id)
          .map((p) => p.axes)
      }))
    }
    const placeOf = (name: string): number[] => {
      const { x, y } = engine.getAllGroups().find(({ metadata }) => metadata?.name === name)!
      return [x, y]
    }
    const errors = (): unknown[] =>
      validateProject({ ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() }).errors

    beforeEach(async () => {
      await act(async () => {
        engine.createGroup(hollow)
        engine.createGroup(away)
        for (const shape of [pocket('Slot', 20, 30), pocket('Tray', 60, 60)]) {
          engine.addShape(shape)
          engine.addToGroup(shape.id, 'bin')
        }
        engine.addPattern(grid('holes', 'Slot', 3))
        engine.addShape(divider)
        engine.addToGroup('Divider', 'bin-2')
        useUndoRedo.getState().reset()
      })
    })

    it('copies them with all that is in them, past every bin, as one step', async () => {
      const before = layout()
      await select('1')
      await run('copy')
      await run('paste')
      const [, , pasted] = engine.getAllBaseplates()
      // The bin on no baseplate ends at 504: one cell clear of it.
      expect([pasted.name, pasted.x]).toEqual(['Baseplate 1 copy', 546])
      expect([placeOf('Bin 1 copy'), placeOf('Bin 2 copy')]).toEqual([
        [546, 84],
        [630, 84]
      ])
      expect(engine.getAllGroups()).toHaveLength(5)
      for (const name of ['Bin 1', 'Bin 2']) {
        expect(contentsOf(`${name} copy`)).toEqual(contentsOf(name))
      }
      expect(engine.getSelectedIds()).toEqual([pasted.id])
      expect(errors()).toEqual([])
      expect(steps()).toEqual(['Add Baseplate 1 copy and 2 bins'])
      const after = layout()
      await undo()
      expect(layout()).toBe(before)
      await redo()
      expect(layout()).toBe(after)
    })

    it('duplicates them without changing what was copied', async () => {
      await select('2')
      await run('copy')
      await select('1')
      await run('duplicate')
      expect(engine.getAllGroups()).toHaveLength(5)
      await run('paste')
      expect(engine.getAllGroups()).toHaveLength(5)
      expect(names().at(-1)).toBe('Baseplate 2 copy')
    })

    it('cuts them too, and pastes back what was cut, once: nothing is lost or there twice', async () => {
      const before = engine.toSnapshot()
      await select('1')
      await run('cut')
      const { groups, shapes, patterns } = engine.toSnapshot()
      expect(groups.map(({ id }) => id)).toEqual(['away'])
      expect([shapes, patterns]).toEqual([[], []])
      expect(steps()).toEqual(['Delete Baseplate 1 and 2 bins'])
      await run('paste')
      expect(errors()).toEqual([])
      const sorted = (snapshot: LayoutSnapshot): LayoutSnapshot => ({
        ...snapshot,
        baseplates: [...snapshot.baseplates].sort((a, b) => a.x - b.x),
        groups: [...snapshot.groups].sort((a, b) => a.x - b.x)
      })
      expect(withoutIds(sorted(engine.toSnapshot()))).toBe(withoutIds(sorted(before)))
      await run('paste')
      expect(names()).toEqual(['Baseplate 2', 'Baseplate 1', 'Baseplate 1 copy'])
      expect(engine.getAllGroups()).toHaveLength(5)
      expect(placeOf('Bin 1 copy')[0]).toBe(546)
    })

    it('pastes them where the menu was opened, but not onto another bin', async () => {
      await select('1')
      await run('cut')
      // The middle of the baseplate over the bin that is there, and well below it.
      const onBin = { x: 462, y: 42 }
      const free = { x: 63, y: 462 }
      expect(commands.canPasteAt(onBin)).toBe(false)
      await act(async () => commands.pasteAt(onBin))
      expect(engine.getAllGroups()).toHaveLength(1)
      expect(commands.canPasteAt(free)).toBe(true)
      await act(async () => commands.pasteAt(free))
      expect(engine.getAllBaseplates()[1]).toMatchObject({ name: 'Baseplate 1', x: 0, y: 504 })
      expect([placeOf('Bin 1'), placeOf('Bin 2')]).toEqual([
        [0, 504],
        [84, 504]
      ])
      await act(async () => commands.pasteAt({ x: 63, y: 882 }))
      expect(placeOf('Bin 1 copy')).toEqual([0, 924])
    })

    it('leaves them out of a cut when contents stay, and a paste does not bring copies', async () => {
      await moveContents(false)
      const { groups, shapes } = engine.toSnapshot()
      await select('1')
      await run('cut')
      expect(engine.toSnapshot()).toMatchObject({ groups, shapes })
      // Checked again meanwhile: the bins never left.
      await moveContents(true)
      await run('paste')
      expect(engine.toSnapshot()).toMatchObject({ groups, shapes })
      expect(names()).toEqual(['Baseplate 2', 'Baseplate 1'])
    })

    it('pastes the bins that were cut whatever the setting is by then', async () => {
      await select('1')
      await run('cut')
      await moveContents(false)
      await run('paste')
      expect(engine.getAllGroups()).toHaveLength(3)
    })

    it('takes what is on it when it is copied, not when it is pasted', async () => {
      await select('2')
      await run('copy')
      await act(async () => {
        engine.updateGroup('away', { x: 168 })
      })
      await run('paste')
      expect(engine.getAllGroups()).toHaveLength(3)
    })

    it('leaves every bin when a baseplate is deleted', async () => {
      const { groups, shapes, patterns } = engine.toSnapshot()
      await select('1')
      await run('remove')
      expect(engine.toSnapshot()).toMatchObject({ groups, shapes, patterns })
      expect(steps()).toEqual(['Delete Baseplate 1'])
    })

    it('copies the groups on it as new groups', async () => {
      await act(async () => {
        engine.createGroup({ ...bin, id: 'narrow', x: 84, width: 42, metadata: { ...bin.metadata, widthUnits: 1 } }) // prettier-ignore
        for (const id of ['g', 'h']) {
          engine.addShape(pocket(id, id === 'g' ? 20 : 60, 40))
          engine.addToGroup(id, 'bin')
        }
        engine.groupItems(['g', 'h'])
        engine.groupItems(['bin', 'narrow'])
      })
      const ids = engine.getItemGroups().map(({ id }) => id)
      expect(ids).toHaveLength(2)
      await select('1')
      await run('duplicate')
      const added = engine.getItemGroups().filter(({ id }) => !ids.includes(id))
      expect(added.map(({ kind }) => kind).sort()).toEqual(['bins', 'pockets'])
      for (const { id } of added) expect(engine.getItemGroupMembers(id)).toHaveLength(2)
      await run('cut')
      await run('paste')
      expect(engine.getItemGroups()).toHaveLength(4)
    })

    it('adds nothing when the copies are more pockets than a layout can hold', async () => {
      const refused = vi.spyOn(notices, 'notifyPocketLimit').mockReturnValue()
      await act(async () => {
        for (const id of ['a', 'b', 'c']) {
          engine.addShape(pocket(id, 40, 40))
          engine.addToGroup(id, 'bin')
          expect(engine.addPattern(grid(`grid ${id}`, id, 95))).toBe(true)
        }
      })
      const before = layout()
      await select('1')
      await run('duplicate')
      expect(layout()).toBe(before)
      expect(refused).toHaveBeenCalledWith(50_000, 'added')
    })

    it('puts back a bin over the size limit, but makes no second one', async () => {
      const refused = vi.spyOn(notices, 'notifyCopyTooLarge').mockReturnValue()
      await act(async () => {
        engine.updateGroup('bin', { metadata: { ...bin.metadata!, heightUnits: 1001 } })
      })
      await select('1')
      await run('duplicate')
      expect(refused).toHaveBeenCalledTimes(1)
      expect(names()).toHaveLength(2)
      await run('cut')
      await run('paste')
      expect(engine.getAllGroups()).toHaveLength(3)
      await run('paste')
      expect(refused).toHaveBeenCalledTimes(2)
      expect(names()).toHaveLength(2)
      expect(engine.getAllGroups()).toHaveLength(3)
    })

    it('says so when there is no room for the bins, and keeps what was cut', async () => {
      const refused = vi.spyOn(notices, 'notifyNoRoomForBaseplates').mockReturnValue()
      // As far right as a baseplate goes, with a bin on it.
      await act(async () => {
        engine.addBaseplate(plate('far', 99_960))
        engine.updateGroup('away', { x: 99_960 })
      })
      await select('far')
      await run('cut')
      await act(async () => engine.createGroup({ ...away, id: 'new', x: 99_960 }))
      const before = layout()
      await run('paste')
      expect(layout()).toBe(before)
      expect(refused.mock.calls).toEqual([['paste']])
      await act(async () => commands.pasteAt({ x: 63, y: 462 }))
      expect(names()).toContain('Baseplate far')
      expect(engine.getAllGroups()).toHaveLength(4)
      expect(engine.getAllGroups().at(-1)).toMatchObject({ x: 0, y: 504, metadata: away.metadata })
    })

    it('says a duplicate has no room as a duplicate, which puts nothing on the clipboard', async () => {
      const refused = vi.spyOn(notices, 'notifyNoRoomForBaseplates').mockReturnValue()
      await act(async () => {
        engine.addBaseplate(plate('far', 99_960))
        engine.updateGroup('away', { x: 99_960 })
      })
      await select('far')
      const before = layout()
      await run('duplicate')
      expect(layout()).toBe(before)
      expect(refused.mock.calls).toEqual([['duplicate']])
      expect(commands.canPaste).toBe(false)
    })
  })
})
