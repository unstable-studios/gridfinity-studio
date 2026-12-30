/**
 * @vitest-environment jsdom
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
import { useProject } from '@/hooks/useProject'
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { createEmptyProject } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
import PreferencesModal from '../settings/PreferencesModal'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@unstable-studios/ui', async (original) => ({
  ...(await original<typeof import('@unstable-studios/ui')>()),
  useTheme: () => ({ theme: 'light', setTheme: () => undefined })
}))

let engine: LayoutEngine
let root: Root

const style = { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

/** A bin 1 unit high, `at` bins along, with a pocket for each depth; null is on Auto. */
function addBin(name: string, at: number, depths: (number | null)[], hasLip = true): void {
  const x = at * 84
  const metadata = { type: 'bin', name, widthUnits: 2, depthUnits: 2, heightUnits: 1, hasLip }
  engine.createGroup({ id: name, x, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
  depths.forEach((depth, i) => {
    const id = `${name} ${i + 1}`
    const pocket = { clearance: 0.25, ...(depth !== null && { depth }) }
    engine.addShape({ id, type: 'rect', x: x + 20 + i * 20, y: 42, width: 10, height: 10, rotation: 0, ...style, groupId: null, metadata: { name: id, pocket } }) // prettier-ignore
    engine.addToGroup(id, name)
  })
}

const setUnitHeight = (unitHeight: number): void => {
  const { project, updateGridfinity } = useProject.getState()
  updateGridfinity({ ...project!.gridfinity, unitHeight })
}

const render = (element: React.JSX.Element): Promise<void> =>
  act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>{element}</LayoutEngineCtx.Provider>
    )
  )

beforeEach(() => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  useProject.setState({ project: createEmptyProject() })
  root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  useProject.setState({ project: null })
  document.body.replaceChildren()
})

describe('the warning under a pocket’s depth', () => {
  /** What the properties of the selected items warn about, without the sign before it. */
  const warnings = async (ids: string[]): Promise<string[]> => {
    await act(async () => engine.select(ids))
    return [...document.querySelectorAll('span[aria-hidden="true"]')]
      .filter((sign) => sign.textContent === '⚠')
      .map((sign) => sign.nextElementSibling!.textContent)
  }

  // Hardly taller than the 4.95 mm base, or lower than it: the least depth is too much.
  it.each([
    [4, null],
    [4, 0.1],
    [5, null],
    [5, 0.1],
    [5, 3],
    [5.5, null],
    [5.9, 0.1],
    [5.9, 9]
  ])('gives the advice its bin gives, %s mm high with depth %s', async (height, depth) => {
    addBin('Low', 0, [depth])
    setUnitHeight(height)
    await render(<PropertiesSidebar />)
    const [ofBin, ...others] = await warnings(['Low'])
    expect(others).toEqual([])
    expect(ofBin).toMatch(/^Low 1 .+\. Make the bin taller\.$/)
    const [ofPocket] = await warnings(['Low 1'])
    expect(`Low 1 ${ofPocket.charAt(0).toLowerCase()}${ofPocket.slice(1)}`).toBe(ofBin)
  })

  // An edge is cut 1 mm past the height set, which is enough to open this one at the top.
  it.each([
    [undefined, 'doesn’t open at the top', 'Make the bin taller.'],
    [{ style: 'chamfer', size: 1 }, 'cuts through the bottom', 'Max depth 0.5 mm.']
  ])(
    'says the same as its bin in a low bin without a lip, with edge %j',
    async (edge, issue, fix) => {
      addBin('Flat', 0, [9], false)
      engine.updateShape('Flat 1', { metadata: { name: 'Flat 1', pocket: { depth: 9, edge } } })
      setUnitHeight(6.5)
      await render(<PropertiesSidebar />)
      expect(await warnings(['Flat'])).toEqual([`Flat 1 ${issue}. ${fix}`])
      const [ofPocket] = await warnings(['Flat 1'])
      expect(ofPocket.toLowerCase()).toBe(`${issue}. ${fix}`.toLowerCase())
    }
  )

  it('is said about the depth, and about Auto', async () => {
    addBin('Tray', 0, [6.5, null])
    await render(<PropertiesSidebar />)
    const about = (selector: string): string[] =>
      (document.querySelector(selector)!.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)!.textContent)
    const depth = '[aria-label^="Depth"]'
    const auto = 'label [role="switch"]'
    await warnings(['Tray 1'])
    const said = ['⚠Cuts into the base. Max depth 1.0 mm.']
    expect(about(depth)).toEqual(said)
    expect(about(auto)).toEqual(said)
    await act(async () => setUnitHeight(20))
    expect(about(depth)).toEqual([])
    // On Auto there is no depth field, and nothing to warn about until no depth helps.
    await warnings(['Tray 2'])
    expect(about(auto)).toEqual([])
    await act(async () => setUnitHeight(5))
    expect(about(auto)).toEqual(['⚠Cuts into the base. Make the bin taller.'])
  })

  it('asks to make several pockets shallower only when that helps', async () => {
    addBin('Low', 0, [9, 9.5])
    addBin('Flat', 1, [9, 9.5], false)
    setUnitHeight(5)
    await render(<PropertiesSidebar />)
    expect(await warnings(['Low 1', 'Low 2'])).toEqual([
      'Some pockets cut through the bottom. Make their bin taller.'
    ])
    expect(await warnings(['Flat 1', 'Flat 2'])).toEqual([
      'Some pockets don’t open at the top. Make their bin taller.'
    ])
    await act(async () => setUnitHeight(7))
    expect(await warnings(['Low 1', 'Low 2'])).toEqual([
      'Some pockets cut through the bottom. Make them shallower or their bin taller.'
    ])
  })
})

describe('the warnings in Preferences', () => {
  const field = (): HTMLInputElement =>
    document.querySelector<HTMLInputElement>('[aria-label="Unit height"]')!
  const holes = (name: string): HTMLElement =>
    document.getElementById(
      [...document.querySelectorAll('label')].find((label) => label.textContent === name)!.htmlFor
    )!
  /** The pocket warnings a control is described by, as a screen reader finds them. */
  const said = (control: HTMLElement = field()): string[] =>
    (control.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter(Boolean)
      .map((id) => document.getElementById(id)!)
      .filter((element) => element.role === 'status')
      .flatMap((status) => [...status.querySelectorAll('span:last-child, p')])
      .map((element) => element.textContent)
  const type = (text: string): Promise<void> =>
    act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(field(), text)
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
  const open = async (): Promise<void> => {
    await render(<PreferencesModal open onOpenChange={() => undefined} />)
    const tab = [...document.querySelectorAll('[role="tab"]')].find(
      ({ textContent }) => textContent === 'Gridfinity'
    )!
    await act(async () =>
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    )
  }

  it('names the pockets of every bin it leaves too little room for, as it is typed', async () => {
    addBin('Tray', 0, [6])
    addBin('Box', 1, [7, null])
    await act(async () => setUnitHeight(20))
    await open()
    expect(said()).toEqual([])
    await type('10')
    expect(said()).toEqual([
      'Tray: Tray 1 cuts into the base. Max depth 4.1 mm.',
      'Box: Box 1 cuts into the base. Max depth 4.1 mm.'
    ])
    await type('20')
    expect(said()).toEqual([])
  })

  it('says what the holes do, about the holes and the unit height alike', async () => {
    const middle = { x: 42, y: 42 }
    addBin('Tray', 0, [6])
    await act(async () => setUnitHeight(21))
    // Over a hole: they are 13 mm from the middle of each of the bin's 42 mm squares.
    engine.updateShape('Tray 1', { x: middle.x - 21 + 13, y: middle.y - 21 + 13, metadata: { name: 'Tray 1', pocket: { depth: 15.1 } } }) // prettier-ignore
    const { project, updateGridfinity } = useProject.getState()
    const { screwHoles } = project!.gridfinity
    updateGridfinity({ ...project!.gridfinity, screwHoles: { ...screwHoles, depth: 6 } })
    await open()
    expect([field(), holes('Magnet holes'), holes('Screw holes')].map((c) => said(c))).toEqual([[], [], []]) // prettier-ignore
    await act(async () => holes('Screw holes').click())
    const warning = 'Tray: Tray 1 opens into a hole under it. Max depth 14.0 mm.'
    for (const control of [field(), holes('Magnet holes'), holes('Screw holes')]) {
      expect(said(control)).toEqual([warning])
    }
    await act(async () => holes('Screw holes').click())
    expect(said()).toEqual([])
  })

  it('announces them in an element that is there before any', async () => {
    addBin('Tray', 0, [6])
    await act(async () => setUnitHeight(20))
    await open()
    const status = document.querySelector('[role="status"]')!
    expect(status.textContent).toBe('')
    await type('10')
    expect(status.textContent).toContain('Tray 1 cuts into the base.')
    expect(document.querySelector('[role="status"]')).toBe(status)
    await type('20')
    expect(document.querySelector('[role="status"]')).toBe(status)
    expect(status.textContent).toBe('')
  })

  it('names three, and says how many more Preview has', async () => {
    for (let i = 0; i < 5; i++) addBin(`Bin ${i + 1}`, i, [9])
    await act(async () => setUnitHeight(10))
    await open()
    expect(said()).toHaveLength(4)
    expect(said()[3]).toBe('2 more in Preview.')
  })
})
