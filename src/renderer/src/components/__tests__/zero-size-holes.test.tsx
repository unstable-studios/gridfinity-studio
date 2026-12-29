/**
 * @vitest-environment jsdom
 *
 * What the app says about magnet and screw holes that are on in a file but have a size of 0,
 * which cuts none.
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine'
import { DEFAULT_GRIDFINITY_CONFIG, createEmptyProject } from '../../../../shared/types/project'
import type { GridfinityConfig } from '../../../../shared/types/project'
import PropertiesSidebar from '../PropertiesSidebar'
import GridfinitySettings from '../settings/GridfinitySettings'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let panel: HTMLElement
let root: Root

beforeEach(() => {
  panel = document.body.appendChild(document.createElement('div'))
  root = createRoot(panel)
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

describe.each([
  ['Magnet holes', 'magnetHoles'],
  ['Screw holes', 'screwHoles']
] as const)('the %s setting', (label, key) => {
  const onChange = vi.fn()
  beforeEach(() => onChange.mockClear())

  /** The switch with this name, by its label. */
  const named = (): HTMLButtonElement =>
    [...panel.querySelectorAll<HTMLButtonElement>('button[role="switch"]')].find((one) =>
      [...one.labels].some((of) => of.textContent === label)
    )!
  const describing = (): HTMLElement =>
    document.getElementById(named().getAttribute('aria-describedby')!)!
  /** What the switch is described by. */
  const description = async (
    enabled: boolean,
    diameter: number,
    depth: number
  ): Promise<string> => {
    const config = { ...DEFAULT_GRIDFINITY_CONFIG, [key]: { enabled, diameter, depth } }
    await act(async () => root.render(<GridfinitySettings config={config} onChange={onChange} />))
    return describing().textContent!
  }

  it('is switched by a click on its name, and not by one on its description', async () => {
    await description(true, 0, 5)
    await act(async () => describing().click())
    expect(onChange).not.toHaveBeenCalled()
    await act(async () => named().labels[0].click())
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange.mock.calls[0][0][key]).toEqual({ enabled: false, diameter: 0, depth: 5 })
  })

  it('says that no holes are cut, and which size is 0', async () => {
    expect(await description(true, 0, 5)).toBe('No holes are cut: the diameter is 0 mm.')
    expect(await description(true, 4, 0)).toBe('No holes are cut: the depth is 0 mm.')
    expect(await description(true, 0, 0)).toBe('No holes are cut: the diameter and depth are 0 mm.')
  })

  it('shows the size of holes that are cut, or that are off', async () => {
    expect(await description(true, 4, 5)).toBe('4 mm diameter, 5 mm deep')
    expect(await description(false, 0, 5)).toBe('0 mm diameter, 5 mm deep')
  })
})

describe('a bin with no room inside', () => {
  let engine: LayoutEngine

  beforeEach(() => {
    engine = createLayoutEngine()
    engine.mount(document.body.appendChild(document.createElement('div')))
  })
  afterEach(() => engine.dispose())

  /** What the properties say of this many bins 1 unit high. */
  const says = async (count: number, hollow: boolean, holes: Partial<GridfinityConfig>) => {
    const project = createEmptyProject()
    // One unit is lower than a floor, with or without holes under it.
    project.gridfinity = { ...project.gridfinity, unitHeight: 5, ...holes }
    useProject.setState({ project })
    const ids = Array.from({ length: count }, (_, i) => `bin${i}`)
    ids.forEach((id, i) =>
      engine.createGroup({
        id,
        x: i * 126,
        y: 84,
        width: 84,
        height: 84,
        rotation: 0,
        childIds: [],
        style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
        metadata: {
          type: 'bin',
          widthUnits: 2,
          depthUnits: 2,
          heightUnits: 1,
          hasLip: true,
          hollow
        }
      })
    )
    engine.select(ids)
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <PropertiesSidebar />
        </LayoutEngineCtx.Provider>
      )
    )
    return panel.textContent
  }

  const cut = { enabled: true, diameter: 4, depth: 6 }
  const noDepth = { enabled: true, diameter: 4, depth: 0 }

  describe.each([
    ['magnet holes', { magnetHoles: cut, screwHoles: noDepth }],
    ['screw holes', { magnetHoles: noDepth, screwHoles: cut }]
  ])('over its %s', (name, holes) => {
    it('names them', async () => {
      expect(await says(1, false, holes)).toContain(
        `The bin is too low for a floor over its ${name}. Make it taller to make it hollow.`
      )
    })
    it('names them for several bins', async () => {
      expect(await says(2, false, holes)).toContain(
        `Some bins are too low for a floor over their ${name}. Make them taller to make them hollow.`
      )
    })
    it('names them for a hollow bin', async () => {
      expect(await says(1, true, holes)).toContain(
        `The bin is too low for a floor over its ${name}, so it is printed solid. Make it taller to print it hollow.`
      )
    })
  })

  describe('with no holes cut', () => {
    const holes = { magnetHoles: noDepth, screwHoles: noDepth }
    it('names none', async () => {
      expect(await says(1, false, holes)).toContain(
        'The bin has no room inside. Make it taller to make it hollow.'
      )
    })
    it('names none for several bins', async () => {
      expect(await says(2, false, holes)).toContain(
        'Some bins have no room inside. Make them taller to make them hollow.'
      )
    })
    it('names none for a hollow bin', async () => {
      expect(await says(1, true, holes)).toContain(
        'The bin has no room inside, so it is printed solid. Make it taller to print it hollow.'
      )
    })
  })
})
