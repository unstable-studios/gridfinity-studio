/**
 * @vitest-environment jsdom
 *
 * A field that is still changing when the project is saved is settled first. Settled after, it
 * would mark the project unsaved again, although the file is right.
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
import PropertiesSidebar from '@/components/PropertiesSidebar'
import { replaceProject, useCloseGuard } from '@/hooks/useCloseGuard'
import { useProject } from '@/hooks/useProject'
import { createEmptyProject } from '../../../../shared/types/project'
import type { ProjectData } from '../../../../shared/types/project'
import { createLayoutEngine } from '../create-engine'
import { LayoutEngineCtx } from '../engine-context'
import type { LayoutEngine } from '../interface'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FILE = '/projects/bins.gfstudio'
/** Longer than a field waits for the arrow keys to go still. */
const STILL_MS = 1000

let engine: LayoutEngine
let panel: HTMLElement
let root: Root
/** What was written, one for each save. */
let written: ProjectData[]
/** Runs while a save is being written. */
let duringSave: () => void
/** What the renderer last told the main process. */
let told: { unsaved: boolean; typing: boolean }
let finishOnRequest: () => boolean
let saveOnRequest: () => Promise<boolean>

function Editor(): React.JSX.Element {
  useProjectEngineSync()
  useCloseGuard()
  return <PropertiesSidebar />
}

beforeEach(async () => {
  vi.useFakeTimers()
  written = []
  duringSave = () => {}
  told = { unsaved: false, typing: false }
  vi.stubGlobal('api', {
    project: {
      save: async (project: ProjectData) => {
        written.push(project)
        duringSave()
        return { success: true, data: FILE }
      }
    },
    closeGuard: {
      setUnsaved: (unsaved: boolean) => (told.unsaved = unsaved),
      setTyping: (typing: boolean) => (told.typing = typing),
      onFinishTyping: (finish: () => boolean) => ((finishOnRequest = finish), () => {}),
      onSaveRequested: (save: () => Promise<boolean>) => ((saveOnRequest = save), () => {}),
      // The person answers Save, as the main process carries it out.
      mayReplaceProject: async () => !told.unsaved || (await saveOnRequest())
    }
  })
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  panel = document.body.appendChild(document.createElement('div'))
  root = createRoot(panel)
  useProject.setState({ project: createEmptyProject('Bins'), filePath: FILE })
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Editor />
      </LayoutEngineCtx.Provider>
    )
  )
  await act(async () => {
    engine.addShape({
      id: 'pocket',
      type: 'rect',
      x: 200,
      y: 40,
      width: 10,
      height: 10,
      rotation: 0,
      fill: '#cccccc',
      stroke: '#000000',
      strokeWidth: 1,
      groupId: null
    })
    engine.select(['pocket'])
    useProject.setState({ isModified: false })
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const widthButton = (): HTMLElement =>
  panel.querySelector<HTMLElement>('[data-numeric-field][aria-label^="Width"]')!

/** The width's label, which is dragged to scrub it. */
const widthLabel = (): HTMLElement =>
  widthButton().closest('[data-numeric-drag]')!.querySelector('span')!

/** A pointer event of a drag on the width, from its label or its value. */
const point = (area: HTMLElement, type: string, clientX = 0): void => {
  area.setPointerCapture = () => {}
  area.hasPointerCapture = () => false
  area.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, buttons: 1, clientX })) // prettier-ignore
}

/** A drag on the width's value that is still held, as far as `clientX`. */
const dragValueTo = (clientX: number): void => {
  point(widthButton(), 'pointerdown')
  point(widthButton(), 'pointermove', clientX)
}

/**
 * Ways to leave the pocket's width changed and the field not settled. Each returns what lets go
 * of it, if anything is held.
 */
const CHANGES: Record<string, () => Promise<() => void>> = {
  'stepped with the arrow keys': async () => {
    await act(async () => widthButton().click())
    await act(async () => {
      panel
        .querySelector('input[aria-label="Width"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    })
    return () => {}
  },
  scrubbed: async () => {
    await act(async () => {
      point(widthLabel(), 'pointerdown')
      point(widthLabel(), 'pointermove', 40)
    })
    return () => point(widthLabel(), 'pointerup')
  },
  'dragged on its value': async () => {
    await act(async () => dragValueTo(40))
    return () => point(widthButton(), 'pointerup')
  }
}

/** Every way of saving. Each ends with what is still to happen before New or Open run. */
const SAVES: Record<string, () => Promise<unknown>> = {
  Save: () => useProject.getState().saveProject(),
  'Save as': () => useProject.getState().saveProjectAs(),
  'Save on close': async () => {
    // As the main process does: it asks only if there is something to lose.
    if (told.typing) told.unsaved = finishOnRequest()
    if (told.unsaved) expect(await saveOnRequest()).toBe(true)
  },
  'Save before New or Open': () => replaceProject(() => {})
}

const writtenWidth = (): number => (written[0].layoutSnapshot.shapes[0] as { width: number }).width

describe.each(Object.keys(CHANGES))('a field being %s', (change) => {
  it.each(Object.keys(SAVES))('is settled by %s before the file is written', async (save) => {
    const letGo = await CHANGES[change]()
    const shown = (engine.getShape('pocket') as { width: number }).width
    expect(shown).toBeGreaterThan(10)

    await act(async () => void (await SAVES[save]()))
    expect(written).toHaveLength(1)
    expect(writtenWidth()).toBe(shown)
    expect(useProject.getState().isModified).toBe(false)

    await act(async () => {
      vi.advanceTimersByTime(STILL_MS)
      letGo()
    })
    expect(useProject.getState().isModified, 'settling is over').toBe(false)
  })
})

it('leaves a field dragged while the file is written unsaved', async () => {
  duringSave = () => dragValueTo(40)
  await act(async () => void (await useProject.getState().saveProject()))
  expect(writtenWidth()).toBe(10)
  // Let go once the file is written.
  await act(async () => point(widthButton(), 'pointerup'))
  await act(async () => vi.advanceTimersByTime(STILL_MS))
  expect(useProject.getState().isModified).toBe(true)
  expect(told).toEqual({ unsaved: true, typing: false })
})

it('does not let the window close when a field was dragged while the file is written', async () => {
  // A drag that is held through the save, and goes on while the file is written.
  await CHANGES['dragged on its value']()
  duringSave = () => point(widthButton(), 'pointermove', 80)
  let mayClose: boolean | undefined
  await act(async () => {
    mayClose = await saveOnRequest()
  })
  expect(writtenWidth()).toBeLessThan((engine.getShape('pocket') as { width: number }).width)
  expect(mayClose).toBe(false)
})
