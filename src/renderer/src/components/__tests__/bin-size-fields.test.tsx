/**
 * @vitest-environment jsdom
 *
 * A bin's width, depth and height in the real properties panel, on a real engine with the undo
 * history recording. The engine has no resize of a bin that is only shown, so every step of a
 * drag is a real change: these are about the history, which takes the whole drag as one step,
 * and about the layout, which every step works out from the one the drag began with.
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
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditShortcuts } from '@/hooks/useEditCommands'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import type { LayoutEngine, LayoutShape, LayoutSnapshot } from '@/layout-engine'
import { callOffDragOnCommand } from '@/layout-engine/call-off-drag'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { binSizeAdjuster } from '@/lib/bin-size-adjuster'
import { isHistoryHeld } from '@/lib/history-hold'
import { hasPendingCommits } from '@/lib/pending-commits'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const U = 42

let engine: LayoutEngine
let root: Root
let host: HTMLElement
let stopCallingOff: () => void

/** The panel as the app mounts it, with the history recording and the edit shortcuts. */
function Panel(): React.JSX.Element {
  useEngineUndoRedo(engine)
  useEditShortcuts()
  return <PropertiesSidebar />
}

/** A square bin of `units`, with its lower-left corner at (x, units × U): it covers y from 0. */
function addBin(id: string, x: number, units: number, heightUnits: number, hollow = false): void {
  const style = { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const metadata = { type: 'bin', name: id, widthUnits: units, depthUnits: units, heightUnits, hasLip: true, hollow } // prettier-ignore
  engine.createGroup({ id, x, y: units * U, width: units * U, height: units * U, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
}

/** A bin `wide` by `deep` units whose lower-left grid square is at `column`, `row` (Y down). */
function addBox(id: string, column: number, row: number, wide: number, deep: number): void {
  const style = { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }
  const metadata = { type: 'bin', name: id, widthUnits: wide, depthUnits: deep, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id, x: column * U, y: (row + 1) * U, width: wide * U, height: deep * U, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
}

/**
 * A bin `mid`, 2 by 2, walled in on every side but for 2 units to its right: it has room to be
 * 4 wide and no wider, where it stands or anywhere near.
 */
function addWalledBin(): void {
  addBox('mid', 70, 0, 2, 2)
  addBox('west', 60, 10, 10, 20)
  addBox('east', 74, 10, 10, 20)
  addBox('north', 70, -2, 4, 9)
  addBox('south', 70, 10, 4, 9)
}

/** Something in a bin, placed by where it is on the canvas. */
function addTo(bin: string, shape: Record<string, unknown>): void {
  const drawn = { rotation: 0, fill: '#bbbbbb', stroke: '#000000', strokeWidth: 1, groupId: null }
  engine.addShape({ ...drawn, ...shape } as unknown as LayoutShape)
  engine.addToGroup(shape.id as string, bin)
}

beforeEach(async () => {
  // A burst of arrow keys is over once the keys have been quiet for a while.
  vi.useFakeTimers()
  useProject.setState({ project: createEmptyProject('Bins') })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  stopCallingOff = callOffDragOnCommand(engine)
  // Far apart: each has room to grow.
  addBin('low', 0, 2, 3)
  addBin('high', 40 * U, 2, 6)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const refs = {
    containerRef: { current: null },
    sidebarRef: { current: null },
    gestureRef: { current: null }
  }
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine, ...refs }}>
        <Panel />
      </LayoutEngineCtx.Provider>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  stopCallingOff()
  engine.dispose()
  useProject.setState({ project: null })
  document.body.replaceChildren()
  vi.useRealTimers()
  expect(isHistoryHeld(), 'nothing is left holding the history').toBe(false)
})

const select = (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
const undo = (): Promise<void> => act(async () => useUndoRedo.getState().undo())
const steps = (): string[] => useUndoRedo.getState().history.labels
const units = (id: string, key: 'widthUnits' | 'depthUnits' | 'heightUnits'): number =>
  (engine.getGroup(id)!.metadata as Record<string, number>)[key]
/** The closed field with this name, which is the value to drag. */
const value = (name: string): HTMLElement =>
  host.querySelector<HTMLElement>(`button[aria-label^="${name}, "]`)!
/** A pointer event on a field's value, as a mouse with its main button makes it. */
const point = (name: string, type: string, clientX: number): Promise<void> =>
  act(async () => {
    const target = value(name)
    // jsdom has no pointer capture.
    target.setPointerCapture = () => undefined
    target.hasPointerCapture = () => false
    target.dispatchEvent(
      new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true })
    )
  })
/** A key pressed with nothing being typed in. */
const press = (key: string, init: KeyboardEventInit = {}): Promise<void> =>
  act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    )
  })
const esc = (): Promise<void> => press('Escape')
/** An arrow key in the field, which opens for it. */
const arrow = async (name: string, key: 'ArrowUp' | 'ArrowDown'): Promise<void> => {
  const closed = host.querySelector<HTMLElement>(`button[aria-label^="${name}, "]`)
  if (closed) await act(async () => closed.click())
  await act(async () => {
    host
      .querySelector(`input[aria-label="${name}"]`)!
      .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

describe('a drag on a bin’s width', () => {
  beforeEach(() => select('low'))

  it('is one undo step however many units it goes, recorded when it is let go', async () => {
    const before = steps()
    await point('Width', 'pointerdown', 0)
    for (const x of [4, 8, 20]) await point('Width', 'pointermove', x)
    expect(units('low', 'widthUnits')).toBe(7)
    expect(engine.getGroup('low')!.width, 'the bin is resized as it goes').toBe(7 * U)
    expect(steps(), 'nothing is recorded while it is held').toEqual(before)
    expect(hasPendingCommits(), 'and a save or a close settles it first').toBe(true)
    await point('Width', 'pointerup', 20)
    expect(steps()).toHaveLength(before.length + 1)
    expect(steps().slice(0, -1)).toEqual(before)
    await undo()
    expect(units('low', 'widthUnits')).toBe(2)
    expect(engine.getGroup('low')!.width).toBe(2 * U)
  })

  it('is no step when it ends where it began', async () => {
    const before = engine.toSnapshot()
    const recorded = steps()
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 20)
    expect(units('low', 'widthUnits')).toBe(7)
    await point('Width', 'pointermove', 0)
    await point('Width', 'pointerup', 0)
    expect(engine.toSnapshot()).toEqual(before)
    expect(steps()).toEqual(recorded)
  })

  it('is no step when Esc gives it up, and the bin is as it was', async () => {
    const before = engine.toSnapshot()
    const recorded = steps()
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 20)
    expect(units('low', 'widthUnits')).toBe(7)
    await esc()
    expect(engine.toSnapshot()).toEqual(before)
    expect(steps()).toEqual(recorded)
    expect(hasPendingCommits()).toBe(false)
    // The pointer is still down, and changes nothing more.
    await point('Width', 'pointermove', 40)
    await point('Width', 'pointerup', 40)
    expect(engine.toSnapshot()).toEqual(before)
    expect(steps()).toEqual(recorded)
  })

  it('is recorded as far as it has gone by an undo in the middle of it', async () => {
    const before = steps().length
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    expect(units('low', 'widthUnits')).toBe(4)
    await undo()
    expect(units('low', 'widthUnits')).toBe(2)
    expect(steps()).toHaveLength(before + 1)
    expect(useUndoRedo.getState().history.current).toBe(before - 1)
  })

  it('is recorded when the properties go away under it', async () => {
    const before = steps().length
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    await select()
    expect(steps()).toHaveLength(before + 1)
    await undo()
    expect(units('low', 'widthUnits')).toBe(2)
  })
})

it('moves each of several bins by the same amount in one step, and puts each back', async () => {
  await select('low', 'high')
  expect(value('Height').textContent).toBe('Mixed')
  const before = steps().length
  await point('Height', 'pointerdown', 0)
  await point('Height', 'pointermove', 12)
  await point('Height', 'pointerup', 12)
  expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([6, 9])
  expect(steps()).toHaveLength(before + 1)
  await undo()
  expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([3, 6])

  await select('low', 'high')
  await point('Height', 'pointerdown', 0)
  await point('Height', 'pointermove', -12)
  // The low one stops at 1, and the other goes on.
  expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([1, 3])
  await esc()
  await point('Height', 'pointerup', -12)
  expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([3, 6])
  expect(useUndoRedo.getState().history.current, 'nothing was recorded').toBe(before - 1)
})

it('takes a burst of arrow keys as one step, once the keys are quiet', async () => {
  await select('low')
  const before = steps().length
  for (let i = 0; i < 3; i++) await arrow('Depth', 'ArrowUp')
  expect(units('low', 'depthUnits')).toBe(5)
  expect(steps()).toHaveLength(before)
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(steps()).toHaveLength(before + 1)
  await undo()
  expect(units('low', 'depthUnits')).toBe(2)
})

it('takes a typed size as one step', async () => {
  await select('low')
  const before = steps().length
  await act(async () => value('Width').click())
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Width"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '5')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(units('low', 'widthUnits')).toBe(5)
  expect(steps()).toHaveLength(before + 1)
  await undo()
  expect(units('low', 'widthUnits')).toBe(2)
})

describe('a bin’s size that is put back', () => {
  let before: LayoutSnapshot
  let recorded: string[]
  let at: number

  /** Read the layout and the history, which the test ends with as they are now. */
  const begin = (): void => {
    before = engine.toSnapshot()
    recorded = steps()
    at = useUndoRedo.getState().history.current
  }
  /**
   * Drag Width by `px`, check the layout `there`, then drag back to where the drag began or give
   * it up with Esc, and let go.
   */
  const outAndBack = async (px: number, how: 'back' | 'Esc', there: () => void): Promise<void> => {
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', px)
    there()
    if (how === 'back') await point('Width', 'pointermove', 0)
    else await esc()
    await point('Width', 'pointerup', 0)
  }
  const isAsItBegan = (): void => {
    expect(engine.toSnapshot(), 'the layout is the one it began with').toEqual(before)
    expect(steps(), 'and nothing is recorded').toEqual(recorded)
    expect(useUndoRedo.getState().history.current).toBe(at)
  }

  for (const how of ['back', 'Esc'] as const) {
    describe(how === 'back' ? 'by dragging back' : 'by Esc', () => {
      it('leaves a bin that had to move to grow where it was', async () => {
        // Side by side: the left one has no room to grow to the right.
        addBin('left', 10 * U, 2, 3)
        addBin('right', 12 * U, 2, 3)
        await select('left')
        begin()
        await outAndBack(4, how, () => {
          expect(units('left', 'widthUnits')).toBe(3)
          expect(engine.getGroup('left')!.x, 'it moved to find room').not.toBe(10 * U)
        })
        isAsItBegan()
      })

      it('leaves a divider the smaller bin cut as it was', async () => {
        // A hollow bin from x 840 to 966, with a divider that ends 5 short of its right side.
        addBin('tray', 20 * U, 3, 3, true)
        addTo('tray', { id: 'wall', type: 'divider', x: 941, y: 63, length: 40, thickness: 1 })
        await select('tray')
        const wall = engine.getShape('wall')
        begin()
        await outAndBack(-4, how, () => {
          expect(units('tray', 'widthUnits')).toBe(2)
          expect(engine.getShape('wall'), 'the divider is cut, or gone').not.toEqual(wall)
        })
        isAsItBegan()
      })

      it('leaves a pocket the smaller bin let go of in it, in the order it was in', async () => {
        // A bin from x 1260 to 1386. The pocket by its right side was put in first.
        addBin('box', 30 * U, 3, 3)
        addTo('box', { id: 'far', type: 'rect', x: 1361, y: 58, width: 10, height: 10 })
        addTo('box', { id: 'near', type: 'rect', x: 1275, y: 58, width: 10, height: 10 })
        await select('box')
        expect(engine.getGroup('box')!.childIds).toEqual(['far', 'near'])
        begin()
        await outAndBack(-4, how, () => {
          expect(units('box', 'widthUnits')).toBe(2)
          expect(engine.getShape('far')!.groupId, 'the pocket is out of the bin').not.toBe('box')
        })
        isAsItBegan()
        expect(engine.getGroup('box')!.childIds).toEqual(['far', 'near'])
      })
    })
  }
})

it('gives the same layout for a size however the drag got to it', async () => {
  addBin('left', 10 * U, 2, 3)
  addBin('right', 12 * U, 2, 3)
  await select('left')
  const before = engine.toSnapshot()
  // Two units wider, then back by one.
  await point('Width', 'pointerdown', 0)
  await point('Width', 'pointermove', 8)
  expect(units('left', 'widthUnits')).toBe(4)
  await point('Width', 'pointermove', 4)
  await point('Width', 'pointerup', 4)
  const roundabout = engine.toSnapshot()
  expect(units('left', 'widthUnits')).toBe(3)
  await undo()
  expect(engine.toSnapshot()).toEqual(before)
  // One unit wider at once.
  await select('left')
  await point('Width', 'pointerdown', 0)
  await point('Width', 'pointermove', 4)
  await point('Width', 'pointerup', 4)
  expect(engine.toSnapshot()).toEqual(roundabout)
})

it('keeps the bin selected, and its field under the pointer, while the layout is put back', async () => {
  await select('low')
  const field = value('Width')
  await point('Width', 'pointerdown', 0)
  for (const x of [4, 8, 4, 12]) {
    await point('Width', 'pointermove', x)
    expect(engine.getSelectedIds()).toEqual(['low'])
    expect(value('Width'), 'the field is the one that was pressed').toBe(field)
  }
  expect(units('low', 'widthUnits')).toBe(5)
  await point('Width', 'pointerup', 12)
})

describe('the adjustment of a bin’s size', () => {
  it('ends, and another begins where things are, when the bins it is for change', async () => {
    const before = steps().length
    const sizes = binSizeAdjuster(engine)
    await act(async () => {
      sizes.adjust(['low'], 'heightUnits', 4, 'stepped', U)
      // The second bin joins: a step moves each by as much as the first, counted from here.
      sizes.adjust(['low', 'high'], 'heightUnits', 5, 'stepped', U)
      sizes.adjust(['low', 'high'], 'heightUnits', 6, 'stepped', U)
    })
    expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([6, 8])
    expect(steps(), 'the first adjustment is a step already').toHaveLength(before + 1)
    await act(async () => sizes.end())
    expect(steps()).toHaveLength(before + 2)
  })

  it('keeps what something else changed between two of its steps', async () => {
    const sizes = binSizeAdjuster(engine)
    await act(async () => {
      sizes.adjust(['low'], 'widthUnits', 3, 'stepped', U)
      engine.updateGroup('high', { x: 50 * U })
      sizes.adjust(['low'], 'widthUnits', 4, 'stepped', U)
      sizes.end()
    })
    expect(engine.getGroup('high')!.x, 'the other bin stays where it was put').toBe(50 * U)
    expect(units('low', 'widthUnits')).toBe(4)
  })
})

describe('a command given by a key', () => {
  const copy = (): Promise<void> => press('c', { ctrlKey: true })
  const paste = (): Promise<void> => press('v', { ctrlKey: true })
  const bins = (): number => engine.getAllGroups().length

  it('ends a drag on a size that is held, and is a step of its own', async () => {
    await select('low')
    await copy()
    // What each is named on its own.
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    await point('Width', 'pointerup', 8)
    const [resized] = steps().slice(-1)
    await undo()
    await paste()
    const [pasted] = steps().slice(-1)
    expect(pasted).not.toBe(resized)
    await undo()
    await select('low')
    // Where the next step goes: the two undone ones are still listed after it.
    const before = useUndoRedo.getState().history.current + 1
    expect(bins()).toBe(2)

    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    await paste()
    expect(bins()).toBe(3)
    expect(steps().slice(before), 'two steps, each named for what it did').toEqual([
      resized,
      pasted
    ])
    expect(hasPendingCommits()).toBe(false)
    // The rest of the press changes nothing, and opens nothing.
    await point('Width', 'pointermove', 40)
    await point('Width', 'pointerup', 40)
    await act(async () => value('Width')?.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))) // prettier-ignore
    expect(units('low', 'widthUnits')).toBe(4)
    expect(steps()).toHaveLength(before + 2)
    await undo()
    expect([bins(), units('low', 'widthUnits')], 'one undo takes back the paste').toEqual([2, 4])
    await undo()
    expect([bins(), units('low', 'widthUnits')], 'and the next the size').toEqual([2, 2])
  })

  it('leaves a drag going when it is only Shift, Ctrl or the command key', async () => {
    await select('low')
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 4)
    for (const key of ['Shift', 'Control', 'Meta', 'Alt']) await press(key)
    expect(hasPendingCommits(), 'the drag is still open').toBe(true)
    await point('Width', 'pointermove', 8)
    expect(units('low', 'widthUnits')).toBe(4)
    await point('Width', 'pointerup', 8)
  })
})

describe('a size there is no room for', () => {
  beforeEach(() => {
    addWalledBin()
    expect(engine.getAllGroups(), 'the walls are there').toHaveLength(7)
  })

  it('stops a drag at the widest the bin has room for, and holds there', async () => {
    await select('mid')
    const before = steps().length
    const widths: number[] = []
    await point('Width', 'pointerdown', 0)
    for (const x of [4, 8, 12, 16, 40]) {
      await point('Width', 'pointermove', x)
      widths.push(units('mid', 'widthUnits'))
    }
    expect(widths).toEqual([3, 4, 4, 4, 4])
    expect(engine.getGroup('mid')!.width).toBe(4 * U)
    // Back within its room, it follows again.
    await point('Width', 'pointermove', 4)
    expect(units('mid', 'widthUnits')).toBe(3)
    await point('Width', 'pointermove', 20)
    await point('Width', 'pointerup', 20)
    expect(units('mid', 'widthUnits')).toBe(4)
    expect(steps(), 'the whole drag is one step').toHaveLength(before + 1)
    await undo()
    expect(units('mid', 'widthUnits')).toBe(2)
  })

  it('stops the arrow keys there too', async () => {
    await select('mid')
    const widths: number[] = []
    for (let i = 0; i < 4; i++) {
      await arrow('Width', 'ArrowUp')
      widths.push(units('mid', 'widthUnits'))
    }
    expect(widths).toEqual([3, 4, 4, 4])
    await act(async () => vi.advanceTimersByTimeAsync(1000))
  })

  it('gives a typed size the nearest there is room for', async () => {
    const sizes = binSizeAdjuster(engine)
    await act(async () => {
      sizes.adjust(['mid'], 'widthUnits', 9, 'typed', U)
      sizes.end()
    })
    expect(units('mid', 'widthUnits')).toBe(4)
  })

  it('holds one bin of several there while the others go on', async () => {
    await select('mid', 'low')
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 12)
    expect([units('mid', 'widthUnits'), units('low', 'widthUnits')]).toEqual([4, 5])
    await point('Width', 'pointermove', 20)
    expect([units('mid', 'widthUnits'), units('low', 'widthUnits')]).toEqual([4, 7])
    await point('Width', 'pointerup', 20)
  })

  it('says so once for the size asked for, and not for each size it tried', async () => {
    const said = vi.spyOn(toast, 'error')
    const sizes = binSizeAdjuster(engine)
    await act(async () => sizes.adjust(['mid'], 'widthUnits', 9, 'typed', U))
    expect(said).toHaveBeenCalledTimes(1)
    expect(said).toHaveBeenCalledWith(
      'Not enough room to resize',
      expect.objectContaining({
        id: 'resize-blocked',
        description: expect.stringMatching(/^east /)
      })
    )
    await act(async () => sizes.end())
    said.mockRestore()
  })
})

describe('the notices of a bin’s size being adjusted', () => {
  let info: ReturnType<typeof vi.spyOn>
  let error: ReturnType<typeof vi.spyOn>
  let dismiss: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    info = vi.spyOn(toast, 'info')
    error = vi.spyOn(toast, 'error')
    dismiss = vi.spyOn(toast, 'dismiss')
  })
  afterEach(() => vi.restoreAllMocks())

  for (const how of ['back', 'Esc'] as const) {
    it(`take "moved to make room" down when the bin is put back, by ${how}`, async () => {
      addBin('left', 10 * U, 2, 3)
      addBin('right', 12 * U, 2, 3)
      await select('left')
      await point('Width', 'pointerdown', 0)
      await point('Width', 'pointermove', 4)
      expect(info).toHaveBeenLastCalledWith('left moved to make room', { id: 'bin-moved' })
      expect(dismiss, 'while the bin is where it moved to, the notice stays').not.toHaveBeenCalled()
      if (how === 'back') await point('Width', 'pointermove', 0)
      else await esc()
      expect(dismiss).toHaveBeenCalledExactlyOnceWith('bin-moved')
      await point('Width', 'pointerup', 0)
      expect(dismiss).toHaveBeenCalledTimes(1)
    })
  }

  it('take "Not enough room" down once the size asked for fits, and not before', async () => {
    addWalledBin()
    await select('mid')
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    expect(error, 'four wide fits').not.toHaveBeenCalled()
    await point('Width', 'pointermove', 12)
    expect(error).toHaveBeenCalledTimes(1)
    await point('Width', 'pointermove', 16)
    expect(error, 'said again for the next size with no room').toHaveBeenCalledTimes(2)
    expect(dismiss, 'and never taken down in between').not.toHaveBeenCalled()
    await point('Width', 'pointermove', 8)
    expect(dismiss).toHaveBeenCalledExactlyOnceWith('resize-blocked')
    await point('Width', 'pointerup', 8)
  })

  for (const how of ['back', 'Esc'] as const) {
    it(`take "Not enough room" down for a bin that could not grow at all, by ${how}`, async () => {
      addWalledBin()
      addBox('plug', 72, 0, 2, 2)
      await select('mid')
      const recorded = steps()
      await point('Width', 'pointerdown', 0)
      await point('Width', 'pointermove', 8)
      expect(units('mid', 'widthUnits'), 'no size but its own fits').toBe(2)
      expect(error).toHaveBeenCalledTimes(1)
      // More of the same step says nothing more.
      await point('Width', 'pointermove', 9)
      expect(error).toHaveBeenCalledTimes(1)
      expect(dismiss).not.toHaveBeenCalled()
      if (how === 'back') await point('Width', 'pointermove', 0)
      else await esc()
      expect(dismiss).toHaveBeenCalledExactlyOnceWith('resize-blocked')
      await point('Width', 'pointerup', 0)
      expect(steps(), 'and nothing is recorded').toEqual(recorded)
    })
  }

  it('leave alone a notice the adjustment did not put up', async () => {
    await select('low')
    await point('Width', 'pointerdown', 0)
    await point('Width', 'pointermove', 8)
    await point('Width', 'pointermove', 0)
    await esc()
    await point('Width', 'pointerup', 0)
    expect(info).not.toHaveBeenCalled()
    expect(dismiss).not.toHaveBeenCalled()
  })
})

describe('a step of a bin’s size', () => {
  it('does nothing when it asks for the sizes the last one did', async () => {
    await select('low', 'high')
    const restored = vi.spyOn(engine, 'loadSnapshot')
    const resized = vi.spyOn(engine, 'updateGroup')
    await point('Height', 'pointerdown', 0)
    // Three steps down: the low one is held at 1, so the field asks again on every move.
    await point('Height', 'pointermove', -12)
    expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([1, 3])
    const calls = [restored.mock.calls.length, resized.mock.calls.length]
    expect(calls).toEqual([0, 2])
    const revision = engine.getRevision()
    await point('Height', 'pointermove', -13)
    await point('Height', 'pointermove', -11)
    expect([restored.mock.calls.length, resized.mock.calls.length]).toEqual(calls)
    expect(engine.getRevision(), 'the engine is not touched').toBe(revision)
    // The next size is a step again, from the layout it began with.
    await point('Height', 'pointermove', -16)
    expect([units('low', 'heightUnits'), units('high', 'heightUnits')]).toEqual([1, 2])
    expect(restored).toHaveBeenCalledTimes(1)
    await point('Height', 'pointerup', -16)
    vi.restoreAllMocks()
  })

  it('does nothing when it is asked for the same size again, as an arrow key does at a size with no room', async () => {
    const sizes = binSizeAdjuster(engine)
    await act(async () => sizes.adjust(['low'], 'widthUnits', 4, 'typed', U))
    expect(units('low', 'widthUnits')).toBe(4)
    const restored = vi.spyOn(engine, 'loadSnapshot')
    const resized = vi.spyOn(engine, 'updateGroup')
    const revision = engine.getRevision()
    await act(async () => sizes.adjust(['low'], 'widthUnits', 4, 'typed', U))
    expect(restored).not.toHaveBeenCalled()
    expect(resized).not.toHaveBeenCalled()
    expect(engine.getRevision(), 'the engine is not touched').toBe(revision)
    restored.mockRestore()
    resized.mockRestore()
    await act(async () => sizes.end())
    expect(units('low', 'widthUnits')).toBe(4)
  })

  it('goes on in one adjustment when only the selection or the view changed, and reads the layout once', async () => {
    const before = steps().length
    const sizes = binSizeAdjuster(engine)
    const read = vi.spyOn(engine, 'toSnapshot')
    await act(async () => sizes.adjust(['low'], 'widthUnits', 3, 'stepped', U))
    expect(read, 'the layout it begins with').toHaveBeenCalledTimes(1)
    await act(async () => {
      engine.select(['high'])
      engine.zoomTo(2)
      sizes.adjust(['low'], 'widthUnits', 4, 'stepped', U)
      sizes.adjust(['low'], 'widthUnits', 5, 'stepped', U)
    })
    expect(read, 'no step reads it again').toHaveBeenCalledTimes(1)
    read.mockRestore()
    expect(steps(), 'still held').toHaveLength(before)
    await act(async () => sizes.end())
    expect(steps()).toHaveLength(before + 1)
    expect(units('low', 'widthUnits')).toBe(5)
  })
})
