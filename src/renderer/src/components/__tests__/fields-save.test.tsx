/**
 * @vitest-environment jsdom
 *
 * Whatever a number field takes, the project can be saved with and opened again: a limit is met
 * in the field, never on Save. The fields are found on the page, so a new one is tried too.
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
import type { LayoutEngine } from '@/layout-engine'
import { useProject } from '@/hooks/useProject'
import { usePositionFrame } from '@/hooks/usePositionFrame'
import { BASEPLATE_FEATURES } from '../../../../shared/baseplate-features'
import { DEFAULT_GRIDFINITY_CONFIG, createEmptyProject } from '../../../../shared/types/project'
import type {
  GridfinityConfig,
  LayoutSnapshotData,
  PatternSpacing
} from '../../../../shared/types/project'
import { bringUpToDate } from '../../../../shared/validation/migrations'
import { repairProject, validateProject } from '../../../../shared/validation/project-validator'
import { FILE_LIMITS } from '../../../../shared/file-limits'
import { PatternSettingsFields } from '../PatternFields'
import PropertiesSidebar from '../PropertiesSidebar'
import GridfinitySettings from '../settings/GridfinitySettings'
import { axesFromSettings, defaultPatternSettings, toList } from '@/lib/pattern-settings'
import type { PatternSettings } from '@/lib/pattern-settings'
import { createPattern } from '@/lib/pattern-edits'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** What a slip of the hand, or a try at breaking it, types. */
const EXTREMES = ['1e300', '-1e300', '1e13', '-1e13', '0', '-1', '1e-9', '0.5', '101', '123456789']

let engine: LayoutEngine
let panel: HTMLElement
let root: Root

beforeEach(() => {
  engine = createLayoutEngine()
  engine.mount(document.body.appendChild(document.createElement('div')))
  panel = document.body.appendChild(document.createElement('div'))
  root = createRoot(panel)
  useProject.setState({ project: createEmptyProject('Fields') })
})

afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
  usePositionFrame.setState(usePositionFrame.getInitialState(), true)
})

const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

function addBin(id: string, x: number, hollow: boolean): void {
  engine.createGroup({
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style,
    metadata: { type: 'bin', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true, hollow }
  })
}

/** One of everything that can be selected. */
function fill(): void {
  addBin('bin', 0, false)
  addBin('tray', 126, true)
  const pocket = { clearance: 0.25, depth: 6, edge: { style: 'chamfer', size: 1 } }
  const at = { ...style, x: 0, y: 0, groupId: 'bin', metadata: { name: 'Slot', pocket } }
  const points = [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 0, y: 5 }] // prettier-ignore
  engine.addShape({ ...at, id: 'rect', type: 'rect', width: 10, height: 8, cornerRadius: 1 })
  engine.addShape({ ...at, id: 'circle', type: 'circle', radiusX: 4, radiusY: 4 })
  engine.addShape({ ...at, id: 'ellipse', type: 'circle', radiusX: 4, radiusY: 3 })
  engine.addShape({ ...at, id: 'polygon', type: 'polygon', points })
  engine.addShape({ ...at, id: 'path', type: 'svgPath', pathData: 'M-5 -5H5V5H-5Z' })
  engine.addShape({ ...at, id: 'loose', type: 'rect', width: 9, height: 9, groupId: null, x: 400 })
  engine.addShape({ ...style, id: 'wall', type: 'divider', x: 0, y: 0, length: 30, thickness: 1.2, groupId: 'tray' }) // prettier-ignore
  engine.addShape({ ...at, id: 'pitched', type: 'rect', width: 5, height: 5 })
  engine.addShape({ ...at, id: 'listed', type: 'rect', width: 5, height: 5 })
  const direction = { x: 1, y: 0 }
  const pitch = { mode: 'pitch', value: 10, measure: 'center' } as const
  const list: PatternSpacing = { mode: 'array', values: [0, 9, 20], measure: 'offset' }
  engine.addPattern({ id: 'pitch', sourceId: 'pitched', groupId: 'bin', axes: [{ direction, count: 2, spacing: pitch }] }) // prettier-ignore
  engine.addPattern({ id: 'list', sourceId: 'listed', groupId: 'bin', axes: [{ direction, count: 3, spacing: list }] }) // prettier-ignore
  engine.addBaseplate({ id: 'plate', x: 0, y: 420, widthUnits: 4, depthUnits: 2, padding: { left: 0, right: 0, front: 0, back: 0 }, features: BASEPLATE_FEATURES.map((module) => module.defaults(DEFAULT_GRIDFINITY_CONFIG)) }) // prettier-ignore
}

/** What is wrong with the project once it is written to a file and read again. */
function problems(gridfinity?: GridfinityConfig): string[] {
  const project = {
    ...useProject.getState().project!,
    layoutSnapshot: engine.toSnapshot() as unknown as LayoutSnapshotData,
    ...(gridfinity && { gridfinity })
  }
  const saved = validateProject(project).errors
  const opened = bringUpToDate(JSON.parse(JSON.stringify(project)))
  if (!opened.ok) return [opened.reason]
  const again = validateProject(repairProject(opened.project as never)).errors
  return [...saved, ...again].map(({ field, message }) => `${field}: ${message}`)
}

const setText = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

async function type(input: HTMLInputElement, text: string): Promise<void> {
  await act(async () => {
    setText.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const fields = (): HTMLButtonElement[] => [
  ...panel.querySelectorAll<HTMLButtonElement>('[data-numeric-field]:not(:disabled)')
]
const nameOf = (field: Element): string => field.getAttribute('aria-label') ?? '?'

/**
 * Type each extreme into every number field on the panel, which `start` puts there anew for
 * each: a pocket moved out of its bin has no depth. Returns the names of the fields.
 */
async function tryFields(
  start: () => Promise<void>,
  check: (field: string, typed: string) => void
): Promise<string[]> {
  const names: string[] = []
  await start()
  for (let i = 0; i < fields().length; i++) {
    if (i > 0) await start()
    names.push(nameOf(fields()[i]).replace(/,.*$/, ''))
    for (const text of EXTREMES) {
      const field = fields()[i]
      // An extreme before it can take the field away, as a list has fewer rows.
      if (!field) break
      const name = nameOf(field)
      await act(async () => field.click())
      const input = panel.querySelector<HTMLInputElement>('[data-numeric-edit]')!
      await type(input, text)
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      check(name, text)
    }
  }
  return names
}

describe.each(['canvas', 'bin'] as const)(
  'a number field, with positions from the %s,',
  (frame) => {
    it.each<[string, string[], string[]]>([
      ['a bin', ['bin'], ['Width', 'Depth', 'Height']],
      ['two bins', ['bin', 'tray'], ['Width', 'Depth', 'Height']],
      [
        'a rectangle',
        ['rect'],
        ['X', 'Y', 'Width', 'Height', 'Corner radius', 'Depth', 'Edge size']
      ],
      ['a circle', ['circle'], ['X', 'Y', 'Diameter', 'Depth', 'Edge size']],
      ['an ellipse', ['ellipse'], ['X', 'Y', 'Width', 'Height', 'Depth', 'Edge size']],
      ['a polygon', ['polygon'], ['X', 'Y', 'Width', 'Height', 'Depth', 'Edge size']],
      ['a path', ['path'], ['X', 'Y', 'Width', 'Height', 'Depth', 'Edge size']],
      ['a loose shape', ['loose'], ['X', 'Y', 'Width', 'Height', 'Corner radius']],
      ['several pockets', ['rect', 'ellipse', 'path'], ['X', 'Y', 'Width', 'Height', 'Depth']],
      ['a divider', ['wall'], ['X', 'Y', 'Length', 'Angle', 'Thickness']],
      ['a pattern', ['pitch'], ['Count X', 'Spacing X', 'Count Y', 'Spacing Y']],
      ['a pattern with a list', ['list'], ['Offset X 2', 'Offset X 3']],
      ['a baseplate', ['plate'], ['Width', 'Depth', 'Magnet holes: diameter', 'Magnet holes: depth', 'Mounting screw holes: diameter', 'Mounting screw holes: head diameter', 'Bin screw holes: diameter']] // prettier-ignore
    ])('of %s takes nothing that can’t be saved and opened', async (_, ids, names) => {
      usePositionFrame.getState().setFrame(frame)
      const empty = engine.toSnapshot()
      empty.shapes = []
      empty.groups = []
      empty.patterns = []
      empty.baseplates = []
      // Its hundreds of lines would be made and drawn again for every field.
      empty.gridConfig = { ...empty.gridConfig, visible: false }
      let shown = 0
      const start = async (): Promise<void> => {
        engine.setBaseplateMode(false)
        engine.loadSnapshot(empty)
        fill()
        if (ids[0] === 'plate') engine.setBaseplateMode(true)
        engine.select(ids)
        shown++
        await act(async () =>
          root.render(
            <LayoutEngineCtx.Provider value={{ engine } as never}>
              <PropertiesSidebar key={shown} />
            </LayoutEngineCtx.Provider>
          )
        )
      }
      await start()
      expect(problems()).toEqual([])
      const tried = await tryFields(start, (field, typed) =>
        expect(problems(), `${typed} in ${field}`).toEqual([])
      )
      expect(tried).toEqual(expect.arrayContaining(names))
    })
  }
)

describe('the Pattern dialog’s fields', () => {
  it.each([false, true])('take nothing that can’t be saved, as a list: %s', async (asList) => {
    fill()
    const extent = { width: 10, height: 8 }
    let settings: PatternSettings
    const show = (): void =>
      root.render(
        <PatternSettingsFields
          settings={settings}
          extent={extent}
          onChange={(next) => {
            settings = next
            show()
          }}
        />
      )
    const start = async (): Promise<void> => {
      settings = defaultPatternSettings(extent)
      settings.y.count = 2
      if (asList) settings = { x: toList(settings.x), y: toList(settings.y) }
      await act(async () => show())
    }
    const tried = await tryFields(start, (field, typed) => {
      // As Create does it. One with too many copies is not made: the dialog says so.
      createPattern(engine, { id: 'new', sourceId: 'rect', groupId: 'bin', axes: axesFromSettings(settings) }) // prettier-ignore
      expect(problems(), `${typed} in ${field}`).toEqual([])
      if (engine.getPattern('new')) engine.removePattern('new')
    })
    expect(tried).toEqual(expect.arrayContaining(asList ? ['Offset X 2'] : ['Spacing X']))
  })
})

describe('a number field in Preferences', () => {
  let config: GridfinityConfig
  const show = (): void =>
    root.render(
      <GridfinitySettings
        config={config}
        onChange={(next) => {
          config = next
          show()
        }}
      />
    )
  const inputs = (): HTMLInputElement[] => [...panel.querySelectorAll('input')]
  const field = (name: string): HTMLInputElement =>
    inputs().find((input) => nameOf(input) === name)!
  const leave = async (input: HTMLInputElement): Promise<void> =>
    act(async () => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
  const note = (input: HTMLInputElement): string | null =>
    document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent ?? null

  beforeEach(async () => {
    config = createEmptyProject().gridfinity
    await act(async () => show())
  })

  it('takes nothing that can’t be saved and opened, while it is typed or after', async () => {
    expect(inputs().map(nameOf)).toEqual(['Base unit', 'Unit height', 'Tolerance', 'Height'])
    for (const name of inputs().map(nameOf)) {
      for (const text of EXTREMES) {
        await type(field(name), text)
        expect(problems(config), `${text} in ${name}`).toEqual([])
        await leave(field(name))
        expect(problems(config), `${text} in ${name}, left`).toEqual([])
      }
    }
  })

  it.each([
    ['Base unit', 'baseUnit', '0.5', 'Base unit can be from 1 to 100,000 mm.'],
    ['Unit height', 'unitHeight', '0', 'Unit height can be from 0.01 to 100,000 mm.'],
    ['Tolerance', 'tolerance', '-500', 'Tolerance can be from -100 to 100 mm.']
  ] as const)('%s says its limit and goes no further', async (name, key, text, limit) => {
    const before = config[key]
    expect(note(field(name))).toBeNull()
    await type(field(name), text)
    expect(field(name).value, 'what is typed stays while it is typed').toBe(text)
    expect(note(field(name))).toBe(limit)
    expect(config[key]).toBe(before)
    await leave(field(name))
    expect(config[key]).toBe(FILE_LIMITS[key].least)
    expect(field(name).value).toBe(String(FILE_LIMITS[key].least))
    expect(note(field(name))).toBe(limit)
  })

  it('takes a value typed through a smaller one, and none when it is cleared', async () => {
    for (const text of ['0', '0.', '0.5']) await type(field('Unit height'), text)
    expect(config.unitHeight).toBe(0.5)
    await type(field('Unit height'), '')
    await leave(field('Unit height'))
    expect(config.unitHeight).toBe(0.5)
    expect(field('Unit height').value).toBe('0.5')
    await type(field('Base unit'), '50')
    expect(config).toMatchObject({ baseUnit: 50, gridSpacing: 50 })
  })
})

vi.mock('@unstable-studios/ui', async (original) => ({
  ...(await original<typeof import('@unstable-studios/ui')>()),
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }
}))
