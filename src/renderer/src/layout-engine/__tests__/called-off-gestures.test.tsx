/**
 * @vitest-environment jsdom
 *
 * Any gesture on any layout, called off at any moment, leaves no trace: the layout, the drawing,
 * the selection, the undo history and the unsaved mark are as before it, and the next gesture
 * does what it does without it. The layouts, selections and gestures are made up at random, the
 * same ones every time.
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

import Konva from 'konva'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { POCKET_LIBRARY, outlineShape } from '@/lib/pocket-library'
import { createEmptyProject } from '../../../../shared/types/project'
import { callOffDragOnCommand } from '../call-off-drag'
import { LayoutEngineCtx } from '../engine-context'
import { KonvaEngine } from '../konva-engine'
import type { LayoutPattern, LayoutShape, LayoutSnapshot } from '../types'
import { useEngineUndoRedo } from '../useEngineUndoRedo'
import { useProjectEngineSync } from '../useProjectEngineSync'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const RUNS = 300
const HANDLES = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
  'rotater'
]

/** Numbers that look random and are the same for the same seed (mulberry32). */
class Dice {
  private state: number

  constructor(seed: number) {
    this.state = seed
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }

  chance(odds: number): boolean {
    return this.next() < odds
  }

  /** A whole number from `min` to `max`. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1))
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.length - 1)]
  }
}

let engine: KonvaEngine
let root: Root
let stop: () => void

function Editor(): null {
  useEngineUndoRedo(engine)
  useProjectEngineSync()
  return null
}

const stage = (): Konva.Stage => Konva.stages.at(-1)!
/** The handles of bins and shapes, and those of baseplates, which are in a layer of their own. */
const frames = (): Konva.Transformer[] => stage().find<Konva.Transformer>('Transformer')
/** The handles that can be grabbed: only those of what is worked on hear the mouse. */
const handles = (): Konva.Transformer => frames().find((frame) => frame.isListening())!

beforeEach(async () => {
  const container = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  engine = new KonvaEngine()
  engine.mount(container)
  // Nothing painted is looked at, and the canvas mock remembers every stroke of it.
  for (const layer of stage().getLayers()) layer.batchDraw = () => layer
  stop = callOffDragOnCommand(engine)
  root = createRoot(document.createElement('div'))
  useProject.setState({ project: createEmptyProject('Random') })
  await act(async () =>
    root.render(
      <LayoutEngineCtx.Provider value={{ engine } as never}>
        <Editor />
      </LayoutEngineCtx.Provider>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  stop()
  engine.dispose()
  document.body.replaceChildren()
  useProject.setState({ project: null, isModified: false })
})

const style = { fill: '#cccccc', stroke: '#000000', strokeWidth: 1, groupId: null }

function anyPocket(dice: Dice, id: string, x: number, y: number): LayoutShape {
  const base = {
    ...style,
    id,
    x,
    y,
    rotation: dice.chance(0.4) ? dice.int(-179, 180) : 0,
    metadata: { name: id }
  }
  return dice.pick<() => LayoutShape>([
    () => ({ ...base, type: 'rect', width: dice.int(4, 30), height: dice.int(4, 30) }),
    () => ({ ...base, type: 'circle', radiusX: dice.int(3, 12), radiusY: dice.int(3, 12) }),
    () => ({
      ...base,
      type: 'polygon',
      points: [
        { x: -5, y: -6 },
        { x: dice.int(4, 12), y: -5 },
        { x: -3, y: dice.int(4, 12) }
      ]
    }),
    () => ({ ...base, type: 'svgPath', pathData: 'M0 0H12V6L3 9Z', scaleX: dice.pick([1, 1.5]) }),
    () => ({ ...base, ...outlineShape(dice.pick(POCKET_LIBRARY).outline, dice.chance(0.5)) })
  ])()
}

/** Bins, some hollow with dividers and some off the grid, and pockets in them, near and patterned. */
function anyLayout(dice: Dice): LayoutSnapshot {
  engine.loadSnapshot({
    version: '1.0.0',
    shapes: [],
    groups: [],
    patterns: [],
    baseplates: [],
    // Its lines take longer to draw than everything else here.
    gridConfig: { ...engine.getGridConfig(), enabled: true, visible: false }
  })
  const bins = dice.int(1, 4)
  const offGrid = dice.chance(0.3) ? 5.5 : 0
  engine.batch(() => {
    for (let b = 0; b < bins; b++) {
      const [widthUnits, depthUnits] = [dice.int(1, 2), dice.int(1, 2)]
      const x = b * 126 + offGrid
      const hollow = dice.chance(0.25)
      engine.createGroup({
        id: `bin${b}`,
        x,
        y: 84,
        width: widthUnits * 42,
        height: depthUnits * 42,
        rotation: 0,
        childIds: [],
        style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
        metadata: { widthUnits, depthUnits, heightUnits: 3, hasLip: true, hollow, name: `Bin ${b}` }
      })
      for (let i = dice.int(0, 3); i > 0; i--) {
        const id = `${hollow ? 'divider' : 'pocket'}${b}-${i}`
        const at = {
          x: x + dice.int(6, widthUnits * 42 - 6),
          y: 84 - dice.int(6, depthUnits * 42 - 6)
        }
        const divider = {
          ...style,
          id,
          ...at,
          type: 'divider',
          length: 20,
          thickness: 1.2
        } as const
        engine.addShape(
          hollow
            ? { ...divider, rotation: dice.pick([0, 45, 90]) }
            : anyPocket(dice, id, at.x, at.y)
        )
        engine.addToGroup(id, `bin${b}`)
      }
    }
    for (let i = dice.int(0, 3); i > 0; i--) {
      engine.addShape(anyPocket(dice, `loose${i}`, dice.int(-60, 560), dice.int(-60, 180)))
    }
  })
  const row = (
    id: string,
    sourceId: string,
    direction: { x: number; y: number }
  ): LayoutPattern => ({
    id,
    sourceId,
    groupId: null,
    axes: [
      { direction, count: dice.int(2, 4), spacing: { mode: 'pitch', value: 15, measure: 'center' } }
    ]
  })
  for (const shape of engine.getAllShapes()) {
    if (shape.type === 'divider' || !dice.chance(0.3)) continue
    engine.addPattern(row(`row-${shape.id}`, shape.id, { x: 1, y: 0 }))
    if (dice.chance(0.4))
      engine.addPattern(row(`rows-${shape.id}`, `row-${shape.id}`, { x: 0, y: 1 }))
  }
  engine.setGridConfig({ enabled: dice.chance(0.8) })
  return engine.toSnapshot()
}

/**
 * Small bins in rows next to those there are, so that a drag can put one on another, and
 * baseplates under and beside them all, some of them over each other or with padding.
 */
function addBaseplates(dice: Dice): LayoutSnapshot {
  for (let cell = 0; cell < 20; cell++) {
    if (dice.chance(0.5)) continue
    engine.createGroup({
      id: `small${cell}`,
      x: (cell % 10) * 42,
      y: cell < 10 ? 126 : 168,
      width: 42,
      height: 42,
      rotation: 0,
      childIds: [],
      style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
      metadata: { widthUnits: 1, depthUnits: 1, heightUnits: 3, hasLip: true }
    })
  }
  for (let i = dice.int(1, 4); i > 0; i--) {
    engine.addBaseplate({
      id: `plate${i}`,
      name: `Baseplate ${i}`,
      x: dice.int(-1, 9) * 42,
      y: dice.int(1, 4) * 42,
      widthUnits: dice.int(1, 5),
      depthUnits: dice.int(1, 3),
      padding: { left: dice.pick([0, 7.5]), right: 0, front: dice.pick([0, 4]), back: 0 },
      features: []
    })
  }
  return engine.toSnapshot()
}

function selectBaseplates(dice: Dice): void {
  engine.select(engine.getAllBaseplates().flatMap(({ id }) => (dice.chance(0.5) ? id : [])))
}

function selectAny(dice: Dice): void {
  const [shapes, patterns] = [engine.getAllShapes(), engine.getPatterns()]
  const all = [...shapes, ...engine.getAllGroups(), ...patterns].map(({ id }) => id)
  const root = (id: string): string => {
    const pattern = patterns.find((each) => each.id === id)
    return pattern ? root(pattern.sourceId) : id
  }
  // A click takes one level of a pattern: its pocket, a row of it, or all of it.
  const taken = new Set<string>()
  const items = all
    .map((id) => ({ id, order: dice.next() }))
    .sort((a, b) => a.order - b.order)
    .flatMap(({ id }) => (taken.has(root(id)) ? [] : (taken.add(root(id)), id)))
  const inBins = shapes.filter((shape) => shape.groupId !== null)
  dice.pick([
    () => engine.select(items),
    () => engine.select([dice.pick(all)]),
    () => engine.select([dice.pick(all)]),
    () => engine.select(items.filter(() => dice.chance(0.4))),
    () => {
      const shape = inBins.length > 0 ? dice.pick(inBins) : null
      engine.select(shape ? [shape.id, shape.groupId!] : items)
    }
  ])()
}

interface Gesture {
  kind: string
  /** Move the mouse on by one step. */
  move(): Promise<void>
  letGo(): Promise<void>
}

/** Do this, and let what it put off finish, as between two events of a real mouse. */
const step = (what: () => unknown): Promise<void> => act(async () => void what())

/** Take hold of something on the canvas: a handle of the selection, or an item to drag. */
async function grabAny(dice: Dice): Promise<Gesture> {
  const frame = handles()
  const offered = HANDLES.filter((name) => frame.findOne(`.${name}`)?.isVisible())
  const handle = offered.length > 0 && dice.chance(0.6) ? dice.pick(offered) : null
  const draggable = stage().find(
    (node: Konva.Node) =>
      ['shape', 'group', 'pattern', 'baseplate'].includes(node.name()) &&
      node.draggable() &&
      node.isVisible() &&
      node.isListening()
  )
  const node = handle ? frame.findOne(`.${handle}`)! : dice.pick(draggable)
  const pointer = { ...node.getAbsolutePosition() }
  const keys = { ctrlKey: dice.chance(0.1), shiftKey: dice.chance(0.2), altKey: dice.chance(0.1) }
  const mouse = async (type: string): Promise<void> => {
    const at = { clientX: pointer.x, clientY: pointer.y }
    await step(() => window.dispatchEvent(new MouseEvent(type, { ...at, ...keys })))
  }
  stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
  await step(() => {
    if (handle) node.fire('mousedown', { evt: { button: 0 }, target: node })
    else node.startDrag()
  })
  return {
    kind: handle ?? `drag ${node.name()}`,
    move: async () => {
      // Now and then far enough to pull a handle past the other side, or to reach another bin.
      const far = dice.chance(0.4) ? 300 : 40
      pointer.x += dice.int(-far, far)
      pointer.y += dice.int(-far, far)
      await mouse('mousemove')
    },
    letGo: () => mouse('mouseup')
  }
}

/** What a node is when nothing says otherwise. */
const DEFAULTS: Record<string, unknown> = { scaleX: 1, scaleY: 1, opacity: 1, visible: true }
for (const key of ['x', 'y', 'rotation', 'skewX', 'skewY', 'offsetX', 'offsetY']) DEFAULTS[key] = 0

/** Everything drawn but the frames, with where it is. */
function drawn(): unknown[] {
  return frames().flatMap((frame) =>
    frame
      .getLayer()!
      .find((node: Konva.Node) => node !== frame && !frame.isAncestorOf(node))
      .map((node) => ({
        attrs: Object.entries(node.attrs).filter(([key, value]) => value !== DEFAULTS[key]),
        at: node.index,
        in: node.getParent()?.id()
      }))
  )
}

/** Everything a person could see or save. A frame is rounded: it is worked out each time. */
function everything(): unknown {
  const { history, canUndo, canRedo } = useUndoRedo.getState()
  const { isModified, project } = useProject.getState()
  return {
    saved: JSON.stringify(engine.toSnapshot()),
    selected: engine.getSelectedIds(),
    history: { ...history, canUndo, canRedo },
    unsaved: isModified,
    session: JSON.stringify(project?.layoutSnapshot),
    drawn: drawn(),
    frames: frames().map((frame) =>
      [frame.x(), frame.y(), frame.width(), frame.height(), frame.rotation()].map(
        (n) => Math.round(n * 1e6) / 1e6 + 0
      )
    )
  }
}

/** A project just opened with this layout, with one change made to it since. */
async function open(layout: LayoutSnapshot): Promise<void> {
  await act(async () => {
    engine.loadSnapshot(structuredClone(layout))
    useUndoRedo.getState().reset()
    const [bin] = engine.getAllGroups()
    engine.updateGroup(bin.id, { metadata: { ...bin.metadata, name: 'Renamed' } })
    useProject.setState({ isModified: false })
  })
}

/**
 * Make up a layout, a selection and a gesture on it, `RUNS` times over, call each gesture off
 * somewhere on the way, and check that it left no trace and that the next one works. Returns how
 * many of each kind of gesture there were, and how many had moved something by then.
 */
async function callOffMany(
  layoutFor: (dice: Dice) => LayoutSnapshot,
  selectFor: (dice: Dice) => void
): Promise<{ kinds: string[]; moved: number }> {
  const kinds = new Set<string>()
  let moved = 0
  for (let run = 0; run < RUNS; run++) {
    const make = new Dice(run)
    let layout!: LayoutSnapshot
    await act(async () => {
      layout = layoutFor(make)
    })
    const seeds = { select: make.int(0, 1e9), next: make.int(0, 1e9) }
    const next = async (): Promise<unknown> => {
      const dice = new Dice(seeds.next)
      const gesture = await grabAny(dice)
      for (let i = dice.int(1, 4); i > 0; i--) await gesture.move()
      await gesture.letGo()
      return everything()
    }

    await open(layout)
    selectFor(new Dice(seeds.select))
    const undisturbed = await next()
    await step(() => engine.callOffDrag())
    expect(everything(), `run ${run}: called off after the end`).toEqual(undisturbed)

    await open(layout)
    selectFor(new Dice(seeds.select))
    const before = everything()
    const drawnBefore = JSON.stringify(drawn())
    const view = { ...stage().position(), scaleX: stage().scaleX(), scaleY: stage().scaleY() }
    const gesture = await grabAny(make)
    const said = `run ${run}, ${gesture.kind}, selected ${engine.getSelectedIds().join(' ')}`
    for (let i = make.int(1, 5); i > 0; i--) {
      await gesture.move()
      if (make.chance(0.1)) engine.applyZoom(make.pick([-1, 1]), 400, 300)
    }
    if (JSON.stringify(drawn()) !== drawnBefore) moved++
    kinds.add(gesture.kind)
    const escape = new KeyboardEvent('keydown', { key: 'Escape' })
    await step(() => (make.chance(0.5) ? engine.callOffDrag() : window.dispatchEvent(escape)))
    // The frame is measured on the screen, so by how far the canvas is zoomed in.
    stage().setAttrs(view)
    expect(everything(), `${said}: called off`).toEqual(before)
    for (let i = make.int(0, 2); i > 0; i--) await gesture.move()
    await gesture.letGo()
    expect(everything(), `${said}: let go`).toEqual(before)
    expect(await next(), `${said}: the next gesture`).toEqual(undisturbed)
  }
  return { kinds: [...kinds].sort(), moved }
}

it(`${RUNS} gestures called off leave no trace, and the next one works`, async () => {
  const { kinds, moved } = await callOffMany(anyLayout, selectAny)
  // Every kind of gesture was among them, and most had moved something when called off.
  expect(kinds).toEqual([...HANDLES, 'drag group', 'drag pattern', 'drag shape'].sort())
  expect(moved).toBeGreaterThan(RUNS * 0.7)
}, 60_000)

it.each([
  ['with the bins on them', true],
  ['without their bins', false]
])(
  `${RUNS} gestures on baseplates %s called off leave no trace, and the next one works`,
  async (_, moveContents) => {
    engine.setBaseplateMode(true)
    engine.setMoveContents(moveContents)
    let bins = 0
    let refused = 0
    engine.on('groupMoved', () => bins++)
    engine.on('baseplateMoveRefused', () => refused++)
    const { kinds, moved } = await callOffMany((dice) => {
      anyLayout(dice)
      return addBaseplates(dice)
    }, selectBaseplates)
    const sides = HANDLES.filter((handle) => handle !== 'rotater')
    expect(kinds).toEqual([...sides, 'drag baseplate'].sort())
    expect(moved).toBeGreaterThan(RUNS * 0.6)
    // Of the gestures that were not called off, some took bins along and some were refused.
    if (moveContents) expect(Math.min(bins, refused)).toBeGreaterThan(20)
    else expect([bins, refused]).toEqual([0, 0])
  },
  60_000
)
