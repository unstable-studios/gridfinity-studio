/**
 * @vitest-environment jsdom
 *
 * The sidebar's Pocket library on a real engine, with the undo history recording.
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openPocketLibrary, usePocketLibrary } from '@/hooks/usePocketLibrary'
import { useEditCommands, useEditShortcuts, type EditCommands } from '@/hooks/useEditCommands'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { repairLayout } from '../../../../shared/validation/project-validator'
import PocketLibraryFields from '../left-panel/PocketLibraryFields'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const start = usePocketLibrary.getState()

describe('PocketLibraryFields', () => {
  let engine: LayoutEngine
  let root: Root
  let fields: HTMLElement
  let commands: EditCommands

  function Panel(): React.JSX.Element {
    useEditShortcuts()
    commands = useEditCommands()
    useEngineUndoRedo(engine)
    return <PocketLibraryFields />
  }

  beforeEach(async () => {
    usePocketLibrary.setState(start, true)
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    engine.setGridConfig({ size: 42 })
    engine.createGroup({
      id: 'bin',
      x: 0,
      y: 84,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
    })
    fields = document.body.appendChild(document.createElement('div'))
    root = createRoot(fields)
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Panel />
        </LayoutEngineCtx.Provider>
      )
    )
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
  })

  const select = (...ids: string[]): Promise<void> => act(async () => engine.select(ids))
  const button = (name: RegExp): HTMLButtonElement =>
    [...fields.querySelectorAll('button')].find((el) => name.test(el.textContent ?? ''))!
  const click = (name: RegExp): Promise<void> => act(async () => button(name).click())
  const status = (): string => fields.querySelector('[role="status"]')!.textContent ?? ''

  it('adds nothing until a bin is selected, and says so', async () => {
    const add = button(/^Add/)
    expect(status()).toBe('Select a bin.')
    expect(add.getAttribute('aria-disabled')).toBe('true')
    const note = document.getElementById(add.getAttribute('aria-describedby')!)
    expect(note?.textContent).toBe('Select a bin.')
    await click(/^Add/)
    expect(engine.getAllShapes()).toEqual([])

    await select('bin')
    expect(status()).toBe('')
    expect(add.getAttribute('aria-disabled')).toBeNull()
  })

  it('shows the size, the clearance and where the size is from', () => {
    expect(fields.querySelector('dl')!.textContent).toContain('Ø 10.5 mm')
    expect(fields.querySelector('dl')!.textContent).toContain('0.25 mm per side')
    expect(fields.querySelector('a')!.href).toMatch(/^https:/)
  })

  it('fills the bin as one step to undo, and copies like any pocket', async () => {
    const before = JSON.stringify(engine.toSnapshot())
    await act(async () => usePocketLibrary.setState({ itemId: 'aa' }))
    await select('bin')
    await click(/^Fill bin$/)
    const count = Number(/^Add (\d+) pockets$/.exec(button(/^Add/).textContent!)![1])
    expect(count).toBeGreaterThan(1)
    await click(/^Add/)

    const [pattern] = engine.getPatterns()
    expect(pattern.axes.reduce((copies, axis) => copies * axis.count, 1)).toBe(count)
    expect(engine.getAllShapes()).toHaveLength(1)
    const saved = engine.toSnapshot()
    expect(repairLayout(saved), 'nothing to put right on open').toBe(saved)
    const { labels } = useUndoRedo.getState().history
    expect(labels.slice(1)).toEqual([`Add ${count} × AA`])
    expect(status()).toBe('This bin has pockets. Use One or Grid.')

    await act(async () => commands.duplicate())
    expect(engine.getPatterns()).toHaveLength(2)
    expect(engine.getAllShapes().map((shape) => shape.metadata?.name)).toEqual([
      'AA 1',
      'AA 1 copy'
    ])

    await act(async () => useUndoRedo.getState().undo())
    await act(async () => useUndoRedo.getState().undo())
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('adds one after another, each a step of its own', async () => {
    await select('bin')
    await click(/^Add pocket$/)
    await click(/^Add pocket$/)
    expect(engine.getAllShapes().map((shape) => shape.metadata?.name)).toEqual(['AAA 1', 'AAA 2'])
    expect(useUndoRedo.getState().history.labels.slice(1)).toEqual(['Add AAA 1', 'Add AAA 2'])
  })

  it('names its number fields', async () => {
    const names = (): Array<string | null> =>
      [...fields.querySelectorAll('button[aria-label]')].map((el) => el.getAttribute('aria-label'))
    await click(/^Grid$/)
    expect(names()).toEqual(['Columns, 2', 'Rows, 2', 'Spacing, 0.95mm'])
    await click(/^Fill bin$/)
    expect(names()).toEqual(['Minimum spacing, 0.95mm'])
  })

  it('takes the keyboard when it is opened from a menu', async () => {
    await act(async () => openPocketLibrary())
    expect(document.activeElement?.getAttribute('role')).toBe('combobox')
    expect(usePocketLibrary.getState()).toMatchObject({ open: true, focus: false })
  })
})
