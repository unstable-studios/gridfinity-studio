/**
 * @vitest-environment jsdom
 *
 * A pocket, a pattern or a level of one selected together with its bin, and with another: a drag
 * by any copy of it moves them all, on a real engine with Konva's own drag.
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

import Konva from 'konva'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppModeCtx } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import type { LayoutEngine } from '@/layout-engine'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import { useBinArtwork } from '@/layout-engine/useBinArtwork'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { useEngineState } from '@/layout-engine/useLayoutEngine'
import { updateBin } from '@/lib/bin-update'
import { createEmptyProject } from '../../../../shared/types/project'
import Sidebar from '../Sidebar'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const U = 42
const style = { rotation: 0, fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 }

let engine: LayoutEngine
let root: Root
let list: HTMLElement

/** What the canvas does after a change: record it, and draw the bins' artwork again. */
function Canvas(): null {
  useEngineUndoRedo(engine)
  const { tick } = useEngineState()
  const gridfinity = useProject((s) => s.project?.gridfinity)
  useBinArtwork(engine, gridfinity, tick)
  return null
}

function addBin(id: string, x: number): void {
  const metadata = { type: 'bin', name: id, widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true } // prettier-ignore
  engine.createGroup({ id, x, y: 84, width: 84, height: 84, rotation: 0, childIds: [], style, metadata }) // prettier-ignore
}

beforeEach(async () => {
  const container = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  engine = createLayoutEngine()
  engine.mount(container)
  useProject.setState({ project: createEmptyProject('Bins') })
  addBin('one', 0)
  addBin('two', 3 * U)
  engine.addShape({ ...style, id: 'pocket', type: 'rect', x: 20, y: 20, width: 6, height: 6, groupId: null }) // prettier-ignore
  engine.addToGroup('pocket', 'one')
  list = document.body.appendChild(document.createElement('div'))
  root = createRoot(list)
  const ref = { current: null }
  const mode = { mode: 'layout', setMode: () => undefined, activeTool: 'select', setActiveTool: () => undefined } as const // prettier-ignore
  await act(async () =>
    root.render(
      <AppModeCtx.Provider value={mode}>
        <LayoutEngineCtx.Provider
          value={{ engine, containerRef: ref, sidebarRef: ref, gestureRef: ref }}
        >
          <Canvas />
          <Sidebar />
        </LayoutEngineCtx.Provider>
      </AppModeCtx.Provider>
    )
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  engine.dispose()
  document.body.replaceChildren()
})

const ctrlClick = (id: string): Promise<void> =>
  act(async () => {
    list
      .querySelector(`[data-row="${id}"]`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
  })

/** What is drawn of the pocket: itself or the copy in its place, and the copy furthest from it. */
const drawn = {
  'its own place': (): Konva.Node => {
    const stage = Konva.stages.at(-1)!
    const pocket = stage.findOne('#pocket')!
    if (pocket.isVisible()) return pocket
    const { x, y } = pocket.getAbsolutePosition()
    return stage.find('.patternCopy').find((copy) => {
      const at = copy.getAbsolutePosition()
      return Math.hypot(at.x - x, at.y - y) < 1e-6
    })!
  },
  'a copy': (): Konva.Node => Konva.stages.at(-1)!.find('.patternCopy').at(-1)!
}
type Place = keyof typeof drawn

/** Press on what is drawn there, move and let go. Konva picks what that drags. */
const drag = (place: Place, dx: number): Promise<void> => dragNode(drawn[place], dx)
const dragNode = (find: () => Konva.Node, dx: number): Promise<void> =>
  act(async () => {
    const stage = Konva.stages.at(-1)!
    const node = find()
    const { x, y } = node.getAbsolutePosition()
    const to = x + dx * stage.scaleX()
    const press = new MouseEvent('mousedown', { clientX: x, clientY: y, button: 0 })
    stage.setPointersPositions(press)
    node.fire('mousedown', { evt: press }, true)
    for (const clientX of [(x + to) / 2, to]) {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY: y }))
    }
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: to, clientY: y }))
  })
const steps = (): number => useUndoRedo.getState().history.labels.length

/** Copies along one side, `pitch` mm apart, of a pocket or of another pattern. */
const addPattern = (id: string, sourceId: string, direction: { x: number; y: number }): boolean =>
  engine.addPattern({
    id,
    sourceId,
    groupId: 'one',
    axes: [{ direction, count: 2, spacing: { mode: 'pitch', value: 15, measure: 'center' } }]
  })

/** The patterns, each of the one before it, the first of the pocket. */
const LEVELS = [
  ['inner', { x: 1, y: 0 }],
  ['middle', { x: 0, y: 1 }],
  ['outer', { x: 1, y: 1 }]
] as const
const addPatterns = (count: number): Promise<void> =>
  act(async () => {
    LEVELS.slice(0, count).forEach(([id, direction], i) =>
      expect(addPattern(id, i === 0 ? 'pocket' : LEVELS[i - 1][0], direction)).toBe(true)
    )
  })

/** Select an item with bin `one`, and then with `two` when there are to be two bins. */
const routes = {
  'in the sidebar': async (id: string, bins: string[]): Promise<void> => {
    for (const each of [id, ...bins]) await ctrlClick(each)
  },
  // What the canvas does for a click, a double-click for each level in, and Shift+clicks.
  'on the canvas': (id: string, bins: string[]): Promise<void> =>
    act(async () => {
      const outermost = engine.getPatterns().at(-1)?.id ?? 'pocket'
      engine.selectIds(engine.selectionFor(outermost))
      while (!engine.getSelectedIds().includes(id)) expect(engine.stepIn(outermost)).toBe(true)
      for (const bin of bins) engine.addToSelection(engine.selectionFor(bin))
    })
}

describe.each(Object.entries(routes))('selected %s', (_, selectWith) => {
  const places: Place[] = ['its own place', 'a copy']
  const cases = [
    ['a pocket', 0, 'pocket'],
    ['a pattern', 1, 'inner'],
    ['the pocket of a pattern', 1, 'pocket'],
    ['a pattern of a pattern', 2, 'middle'],
    ['the pattern in a pattern', 2, 'inner'],
    ['the pocket of a pattern in a pattern', 2, 'pocket'],
    ['the middle of three patterns', 3, 'middle'],
    ['the innermost of three patterns', 3, 'inner'],
    ['the pocket of three patterns', 3, 'pocket']
  ] as const
  it.each(
    cases.flatMap(([name, patterns, id]) =>
      places
        .filter((place) => patterns > 0 || place === 'its own place')
        .flatMap((place) => [1, 2].map((bins) => ({ name, patterns, id, place, bins })))
    )
  )('$name goes with $bins of the bins, dragged by $place', async (each) => {
    await addPatterns(each.patterns)
    const before = engine.toSnapshot()
    const stepsBefore = steps()

    await selectWith(each.id, ['one', 'two'].slice(0, each.bins))
    expect(engine.getSelectedIds().sort()).toEqual(['one', 'two'].slice(0, each.bins))
    await drag(each.place, U)

    expect(engine.getAllGroups().map(({ x }) => x)).toEqual([U, each.bins === 2 ? 4 * U : 3 * U])
    expect(engine.toSnapshot().shapes, 'in its place in its bin').toEqual(before.shapes)
    expect(engine.toSnapshot().patterns).toEqual(before.patterns)
    expect(steps(), 'one undo step').toBe(stepsBefore + 1)
    await act(async () => useUndoRedo.getState().undo())
    expect(engine.toSnapshot()).toEqual(before)
  })
})

it.each([
  ['its own place', 'pocket'],
  ['a copy', 'pocket'],
  ['a copy', 'inner']
] as const)('moves a loose pocket too, dragged by %s with %s selected', async (place, id) => {
  await addPatterns(1)
  const x = 8 * U
  await act(async () => {
    engine.addShape({ ...style, id: 'loose', type: 'rect', x, y: 20, width: 6, height: 6, groupId: null }) // prettier-ignore
    engine.select([id, 'loose'])
  })
  const before = engine.getShape('pocket')!
  const stepsBefore = steps()
  await drag(place, 5)
  expect(engine.getShape('loose')!.x).toBeCloseTo(x + 5)
  expect(engine.getShape('pocket')!.x).toBeCloseTo(before.x + 5)
  expect(engine.getAllGroups().map((bin) => bin.x)).toEqual([0, 3 * U])
  expect(steps()).toBe(stepsBefore + 1)
  // The copies are drawn around the pocket where it is now.
  await act(async () => engine.clearSelection())
  expect(drawn['its own place']()).toBeDefined()
})

describe.each([0, 1])('with a loose pocket the bin takes in since (patterns: %i)', (levels) => {
  it.each([
    { by: 'one', grabbed: 'one', isRow: false },
    { by: 'the pocket', grabbed: 'loose', isRow: false },
    { by: 'one', grabbed: 'one', isRow: true },
    { by: 'the pocket', grabbed: 'loose', isRow: true }
  ])('moves the rest of its group too, dragged by $by (with a row: $isRow)', async (each) => {
    const { grabbed, isRow } = each
    // The pattern of a pocket already in the bin. A resize doesn't draw it again.
    await addPatterns(levels)
    await act(async () => {
      // `far` and `other` are below the bin, and the middle of each group is in it.
      const places = [['loose', 105, 20], ['far', 105, 130], ['alone', 95, 20], ['other', 95, 130]] as const // prettier-ignore
      for (const [id, x, y] of places) {
        engine.addShape({ ...style, id, type: 'rect', x, y, width: 6, height: 6, groupId: null })
      }
      engine.groupItems(['loose', 'far'])
      // `alone` in a row of copies that the bin takes in too. Those are drawn again with the bin.
      if (isRow) {
        const spacing = { mode: 'pitch', value: 15, measure: 'center' } as const
        const axes = [{ direction: { x: 0, y: 1 }, count: 2, spacing }]
        expect(engine.addPattern({ id: 'row', sourceId: 'alone', groupId: null, axes })).toBe(true)
      }
      engine.groupItems([isRow ? 'row' : 'alone', 'other'])
    })
    await ctrlClick('loose')
    await ctrlClick('one')
    await act(async () => updateBin(engine, 'one', { widthUnits: 3 }, U))
    const inBin = (id: string): string | null => engine.getShape(id)!.groupId
    expect(['loose', 'far', 'alone', 'other'].map(inBin)).toEqual(['one', null, 'one', null])
    if (isRow) expect(engine.getPattern('row')!.groupId).toBe('one')

    const at = (id: string): number => engine.getShapeBounds(id)!.minX
    const ids = ['pocket', 'loose', 'alone', 'far', 'other']
    const before = ids.map(at)
    const stepsBefore = steps()
    await dragNode(() => Konva.stages.at(-1)!.findOne(`#${grabbed}`)!, 6 * U)
    // The group of the pocket or pattern that wasn't selected is left alone.
    expect(ids.map((id, i) => Math.round(at(id) - before[i]))).toEqual([6 * U, 6 * U, 6 * U, 6 * U, 0]) // prettier-ignore
    expect(steps(), 'one undo step').toBe(stepsBefore + 1)
  })

  it.each([
    ['one', 'one'],
    ['the pocket', 'loose']
  ])('does so after a drag into it and new hole settings, dragged by %s', async (_, grabbed) => {
    await addPatterns(levels)
    await act(async () => {
      // `loose` is just right of the bin, and `far` below it.
      const places = [['loose', 88, 20], ['far', 88, 130]] as const // prettier-ignore
      for (const [id, x, y] of places) {
        engine.addShape({ ...style, id, type: 'rect', x, y, width: 6, height: 6, groupId: null })
      }
      engine.groupItems(['loose', 'far'])
    })
    await ctrlClick('loose')
    await ctrlClick('one')
    // Too little for the bin, which stays on its grid square.
    await dragNode(() => Konva.stages.at(-1)!.findOne('#one')!, -12)
    const inBin = (id: string): string | null => engine.getShape(id)!.groupId
    expect([engine.getGroup('one')!.x, inBin('loose'), inBin('far')]).toEqual([0, 'one', null])
    // The holes drawn in the bins change.
    await act(async () => {
      const { project, updateGridfinity } = useProject.getState()
      const { gridfinity } = project!
      const magnetHoles = { ...gridfinity.magnetHoles, enabled: true, diameter: 7 }
      updateGridfinity({ ...gridfinity, magnetHoles })
    })

    const at = (id: string): number => engine.getShapeBounds(id)!.minX
    const ids = ['pocket', 'loose', 'far']
    const before = ids.map(at)
    const stepsBefore = steps()
    await dragNode(() => Konva.stages.at(-1)!.findOne(`#${grabbed}`)!, 6 * U)
    expect(ids.map((id, i) => Math.round(at(id) - before[i]))).toEqual([6 * U, 6 * U, 6 * U])
    expect(steps(), 'one undo step').toBe(stepsBefore + 1)
  })
})
