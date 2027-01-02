/**
 * @vitest-environment jsdom
 *
 * The drawer that Auto-arrange packs into: the project's, until another size is typed.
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { setBedChoice } from '@/hooks/usePrintBed'
import { PRINTERS } from '@/lib/print-bed'
import { AutoArrangeDialog } from '../AutoArrangeDialog'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NO_BED_TEXT = 'Choose a printer in Print.'

let engine: LayoutEngine
let root: Root

beforeEach(async () => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <AutoArrangeDialog open onOpenChange={() => {}} />
      </LayoutEngineCtx.Provider>
    )
  )
  const drawer = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Space')!
  await act(async () => drawer.click())
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const field = (label: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!
const sizes = (): number[] =>
  ['Space width', 'Space depth'].map((label) => parseFloat(field(label).textContent!))
const setDrawer = (width: number, depth: number): Promise<void> =>
  act(async () => engine.setDrawer({ x: 0, y: 0, width, depth, clearance: 0.5 }))

it('starts at the project’s drawer, and at 400 × 300 without one', async () => {
  expect(sizes()).toEqual([400, 300])
  await setDrawer(300.4, 200)
  expect(sizes()).toEqual([300.4, 200])
})

it('keeps a size that was entered until the project’s drawer changes', async () => {
  await setDrawer(320, 200)
  // One step of a drag on the value.
  const width = field('Space width')
  width.setPointerCapture = () => undefined
  width.hasPointerCapture = () => false
  for (const [type, clientX] of [
    ['pointerdown', 0],
    ['pointermove', 4],
    ['pointerup', 4]
  ] as const) {
    // prettier-ignore
    await act(async () => {
      width.dispatchEvent(new MouseEvent(type, { clientX, buttons: 1, bubbles: true, cancelable: true }))
    })
  }
  expect(sizes()).toEqual([321, 200])
  expect(engine.getDrawer()).toMatchObject({ width: 320 })
  await setDrawer(500, 200)
  expect(sizes()).toEqual([500, 200])
})

describe('with a group of bins', () => {
  const addBin = (id: string, x: number): void => {
    engine.createGroup({
      id,
      x,
      y: 0,
      width: 42,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: 'transparent', stroke: '#60a5fa', strokeWidth: 1 },
      metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true, name: id }
    })
  }
  const button = (name: string): HTMLElement =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === name)!
  const text = (): string => document.querySelector('[role="dialog"]')!.textContent!
  const xOf = (id: string): number => engine.getGroup(id)!.x

  beforeEach(async () => {
    await act(async () => {
      // An empty square between the two that are grouped, and one apart from them.
      addBin('a', 0)
      addBin('b', 84)
      addBin('c', 210)
      engine.groupItems(['a', 'b'])
    })
  })

  it('says that the rest of it comes along, and keeps it as it is', async () => {
    await act(async () => engine.selectIds(['a']))
    expect(text()).toContain('The selected bin and the rest of its group go')
    await act(async () => engine.selectIds(['a', 'c']))
    expect(text()).toContain('The 2 selected bins and the rest of their groups go')
    await act(async () => button('Arrange').click())
    expect(xOf('b') - xOf('a')).toBe(84)
    expect(xOf('c')).toBeLessThan(210)
  })

  it('says where to choose a printer when Print bed is chosen with none, and then arranges nothing', async () => {
    // Not dimmed: nothing in the dialog would turn it back on.
    const bed = button('Print bed') as HTMLButtonElement
    expect(bed.disabled).toBe(false)
    expect(bed.getAttribute('aria-disabled')).toBeNull()
    expect(text()).not.toContain(NO_BED_TEXT)
    await act(async () => bed.click())
    const arrange = button('Arrange')
    const note = document.getElementById(arrange.getAttribute('aria-describedby') ?? '')
    expect(note?.textContent).toContain(NO_BED_TEXT)
    expect(note?.closest('[role="status"]')).not.toBeNull()
    await act(async () => arrange.focus())
    await act(async () => arrange.click())
    expect([xOf('a'), xOf('b'), xOf('c')]).toEqual([0, 84, 210])
    // The press is answered: the keyboard is on the warning, which shows it and reads it out.
    expect(document.activeElement).toBe(note)

    // Another area, and it packs.
    await act(async () => button('Smallest area').click())
    expect(text()).not.toContain(NO_BED_TEXT)
    expect(button('Arrange').getAttribute('aria-describedby')).toBeNull()
    await act(async () => button('Arrange').click())
    expect(xOf('c')).toBeLessThan(210)
  })

  it('names the printer and its bed, and for a size typed in the bed alone', async () => {
    const { id, name, bed } = PRINTERS[0]
    await act(async () => setBedChoice({ bed, printer: id }))
    await act(async () => button('Print bed').click())
    expect(text()).toContain(`${name}, ${bed.width} × ${bed.depth} mm, from Print.`)
    await act(async () => setBedChoice({ bed: { width: 300, depth: 310 }, printer: null }))
    expect(text()).toContain('Space300 × 310 mm, from Print.')
    await act(async () => setBedChoice(null))
  })

  it('says to ungroup one that is too large', async () => {
    const info = vi.spyOn(toast, 'info').mockReturnValue('')
    await setDrawer(100, 100)
    await act(async () => button('Arrange').click())
    expect(info).toHaveBeenCalledWith('a and b don’t fit in the space', {
      description: 'They’re left where they were. Make the space larger, or ungroup Group 1.',
      id: 'bins-left-out'
    })
    expect([xOf('a'), xOf('b')]).toEqual([0, 84])
    // One that is in no group, and has no room either, is not what to ungroup.
    await act(async () => engine.updateGroup('c', { width: 126 }))
    await act(async () => button('Arrange').click())
    expect(info).toHaveBeenLastCalledWith('a, b, and c don’t fit in the space', {
      description: 'They’re left where they were. Make the space larger, or ungroup Group 1.',
      id: 'bins-left-out'
    })
  })
})
