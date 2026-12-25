/**
 * @vitest-environment jsdom
 *
 * Any gesture on any layout, called off at any moment, leaves no trace: the layout, the drawing,
 * the selection, the undo history and the unsaved mark are as before it, and the next gesture
 * does what it does without it. Any drag of any selection, let go anywhere, is one clean change or
 * none. The layouts, selections and gestures are made up at random, the same ones every time.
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
    itemGroups: [],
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

/** Small bins in rows next to those there are, so that a drag can put one on another. */
function addSmallBins(dice: Dice): void {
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
}

/** Baseplates under and beside all the bins, some of them over each other or with padding. */
function addBaseplates(dice: Dice): LayoutSnapshot {
  addSmallBins(dice)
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

interface Placed {
  x: number
  y: number
  /** The bin a shape is in. */
  groupId?: string | null
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6

/** Where a saved layout puts everything on the canvas: its bins' corners and its shapes. */
function whereSaved({ shapes, groups }: LayoutSnapshot): Map<string, Placed> {
  const bins = new Map(groups.map((bin) => [bin.id, bin]))
  return new Map<string, Placed>([
    ...groups.map(({ id, x, y }) => [id, { x, y }] as const),
    ...shapes.map(({ id, x, y, groupId }) => {
      const bin = groupId === null ? undefined : bins.get(groupId)
      const center = bin ? [bin.x + bin.width / 2, bin.y - bin.height / 2] : [0, 0]
      return [id, { x: x + center[0], y: y + center[1], groupId }] as const
    })
  ])
}

/** Where everything is drawn, copies of patterns too, and in which bin, to a millionth of a mm. */
function whereDrawn(): string[] {
  const { x, y } = stage().position()
  const scale = stage().scaleX()
  const round = (n: number): number => Math.round(n * 1e6) / 1e6 + 0
  return stage()
    .find((node: Konva.Node) => ['shape', 'group', 'patternCopy'].includes(node.name()))
    .map((node) => {
      const at = node.getAbsolutePosition()
      const bin = node.findAncestor('.group')?.id() ?? ''
      const place = [round((at.x - x) / scale), round((at.y - y) / scale), node.isVisible()]
      return [node.name(), node.id(), bin, ...place].join(' ')
    })
    .sort()
}

function overlappingBins({ groups }: LayoutSnapshot): string[] {
  return groups.flatMap((a, i) =>
    groups.slice(i + 1).flatMap((b) => {
      const wide = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const deep = Math.min(a.y, b.y) - Math.max(a.y - a.height, b.y - b.height)
      return wide > 1e-6 && deep > 1e-6 ? `${a.id} on ${b.id}` : []
    })
  )
}

/** The pocket a pattern repeats, or the item itself. */
function rootOf(id: string): string {
  const pattern = engine.getPattern(id)
  return pattern ? rootOf(pattern.sourceId) : id
}

/** Select as a person can: several bins, shapes and patterns, on the canvas or in the sidebar. */
function selectSome(dice: Dice): string[] {
  const [shapes, bins, patterns] = [
    engine.getAllShapes(),
    engine.getAllGroups(),
    engine.getPatterns()
  ].map((items) => items.map(({ id }) => id))
  const some = (ids: string[], odds: number): string[] => ids.filter(() => dice.chance(odds))
  const inBins = shapes.filter((id) => engine.getShape(id)?.groupId)
  const levels = patterns.length > 0 ? dice.pick(patterns) : null
  const ids = dice.pick([
    () => some(bins, 0.3),
    () => [...some(bins, 0.2), ...some(shapes, 0.4)],
    () => [...some(bins, 0.2), ...some(shapes, 0.2), ...some(patterns, 0.6)],
    // Two levels of a pattern, and at times more.
    () =>
      levels
        ? [levels, engine.getPattern(levels)!.sourceId, ...some(bins, dice.pick([0, 0.2]))]
        : some(shapes, 0.5),
    // A pocket together with its own bin, and at times other bins.
    () => {
      const pocket = inBins.length > 0 ? dice.pick(inBins) : null
      const own = pocket ? [pocket, engine.getShape(pocket)!.groupId!] : []
      return [...own, ...some(bins, dice.pick([0, 0.2]))]
    },
    () => [dice.pick([...shapes, ...bins, ...patterns])]
  ])()
  const selected = [...new Set(ids)]
  engine.select(selected)
  return selected
}

/**
 * What a drag of `grabbed` should move, each bin and shape by its id: everything selected when
 * it is a part of that, and only itself when it is not. Dragging any copy moves the pattern.
 */
function movedBy(grabbed: string, selected: string[]): Set<string> {
  const ofPattern = (id: string): boolean => engine.getPattern(id) !== undefined
  const isPart =
    selected.includes(grabbed) ||
    (ofPattern(grabbed) && selected.some((id) => ofPattern(id) && rootOf(id) === rootOf(grabbed)))
  const ids = isPart && selected.length > 1 ? selected : [grabbed]
  return new Set(ids.map(rootOf))
}

interface Drag {
  grabbed: string
  /** How far the mouse took it, in mm. */
  far: { x: number; y: number }
}

/**
 * How far a drag took the bins and the shapes that go with it, each distance once. What is in one
 * of those bins keeps its place there, and everything else stays where it is.
 */
function wentFrom(
  saved: LayoutSnapshot,
  moving: Set<string>,
  said: string
): Record<'bins' | 'shapes', string[]> {
  const now = engine.toSnapshot()
  const [from, to] = [whereSaved(saved), whereSaved(now)]
  const went = { bins: new Set<string>(), shapes: new Set<string>() }
  for (const [id, start] of from) {
    const end = to.get(id)!
    const own = saved.shapes.find((shape) => shape.id === id)
    if (own?.groupId != null && moving.has(own.groupId)) {
      const { x, y, groupId } = now.shapes.find((shape) => shape.id === id)!
      const place = { x: own.x, y: own.y, groupId: own.groupId }
      expect({ x, y, groupId }, `${said}: ${id} keeps its place in its bin`).toEqual(place)
    } else if (!moving.has(id)) {
      const stays = near(start.x, end.x) && near(start.y, end.y) && start.groupId === end.groupId
      expect(stays, `${said}: ${id} stays`).toBe(true)
    } else if (own?.type !== 'divider') {
      went[own ? 'shapes' : 'bins'].add(distance(end.x - start.x, end.y - start.y))
    }
  }
  return { bins: [...went.bins], shapes: [...went.shapes] }
}

const distance = (x: number, y: number): string =>
  [x, y].map((n) => (Math.round(n * 1e5) / 1e5 + 0).toFixed(5)).join()

/** Drag something, and let go of it over nothing, over a bin or nearby. */
async function dragAny(dice: Dice, selected: string[]): Promise<Drag> {
  const draggable = stage().find(
    (node: Konva.Node) =>
      ['shape', 'group', 'pattern'].includes(node.name()) && node.draggable() && node.isVisible()
  )
  const chosen = draggable.filter((node) => movedBy(node.id(), selected).size > 1)
  const node = dice.pick(chosen.length > 0 && dice.chance(0.7) ? chosen : draggable)
  const pointer = { ...node.getAbsolutePosition() }
  const inWorld = (): { x: number; y: number } => engine.screenToWorld(pointer.x, pointer.y)
  const start = inWorld()
  const saved = engine.toSnapshot()
  const moving = movedBy(node.id(), selected)
  const mouse = async (type: string): Promise<void> => {
    const at = { clientX: pointer.x, clientY: pointer.y }
    await step(() => window.dispatchEvent(new MouseEvent(type, at)))
    if (type !== 'mousemove') return
    // On the way too, the bins go together and what is in them goes along.
    const said = `on the way, drag ${node.id()}, selected ${selected.join(' ')}`
    const { bins } = wentFrom(saved, moving, said)
    expect(bins.length, `${said}: bins went ${bins.join(' and ')}`).toBeLessThan(2)
  }
  stage().setPointersPositions({ clientX: pointer.x, clientY: pointer.y })
  await step(() => node.startDrag())
  // At times let go after a single move, when Konva has only just begun to move the rest.
  for (let i = dice.int(0, 2); i > 0; i--) {
    pointer.x += dice.int(-60, 60)
    pointer.y += dice.int(-60, 60)
    await mouse('mousemove')
    if (dice.chance(0.1)) engine.applyZoom(dice.pick([-1, 1]), 400, 300)
  }
  const bin = dice.pick(engine.getAllGroups())
  const world = dice.pick([
    { x: dice.int(-300, 800), y: dice.int(300, 700) },
    { x: bin.x + dice.int(0, bin.width), y: bin.y - dice.int(0, bin.height) },
    null
  ])
  const { x, y } = stage().position()
  pointer.x = world ? world.x * stage().scaleX() + x : pointer.x + dice.int(-40, 40)
  pointer.y = world ? world.y * stage().scaleY() + y : pointer.y + dice.int(-40, 40)
  await mouse('mousemove')
  const end = inWorld()
  await mouse('mouseup')
  return { grabbed: node.id(), far: { x: end.x - start.x, y: end.y - start.y } }
}

/**
 * Make up a layout, a selection and a drag of part of it, `RUNS` times over, and check that the
 * drop is one change that moves what was dragged and nothing else, or no change at all.
 */
it(`${RUNS} drags let go are one clean change or none, and undo and redo match`, async () => {
  const seen = { together: 0, alone: 0, refused: 0, withOwnBin: 0, levels: 0 }
  let refusals = 0
  for (const event of ['collisionRejected', 'shapesRefused', 'pocketLimitRefused'] as const) {
    engine.on(event, () => refusals++)
  }
  for (let run = 0; run < RUNS; run++) {
    const dice = new Dice(run)
    let layout!: LayoutSnapshot
    await act(async () => {
      anyLayout(dice)
      if (dice.chance(0.6)) addSmallBins(dice)
      layout = engine.toSnapshot()
    })
    await open(layout)
    let selected!: string[]
    await step(() => (selected = selectSome(dice)))
    const before = everything() as Record<string, unknown> & { history: { labels: string[] } }
    const saved = engine.toSnapshot()
    const drawnBefore = whereDrawn()
    refusals = 0
    const view = { ...stage().position(), scaleX: stage().scaleX(), scaleY: stage().scaleY() }
    const { grabbed, far } = await dragAny(dice, selected)
    stage().setAttrs(view)
    const said = `run ${run}, drag ${grabbed}, selected ${selected.join(' ')}`

    const after = everything() as typeof before
    const now = engine.toSnapshot()
    const changed = JSON.stringify(now) !== JSON.stringify(saved)
    const steps = after.history.labels.length - before.history.labels.length
    expect(steps, `${said}: undo steps`).toBe(changed ? 1 : 0)
    if (refusals > 0) expect(changed, `${said}: refused`).toBe(false)
    if (!changed) {
      // All but how it looks: bins that were refused are red for a moment. A drop back in the
      // same place, which nothing refused, may say there is unsaved work.
      const ignored = { drawn: null, frames: null, ...(refusals === 0 && { unsaved: null }) }
      expect({ ...after, ...ignored }, `${said}: no change`).toEqual({ ...before, ...ignored })
      expect(whereDrawn(), `${said}: drawn as before`).toEqual(drawnBefore)
    }
    expect(overlappingBins(now), `${said}: overlap`).toEqual([])
    const session = useProject.getState().project!.layoutSnapshot
    if (changed) expect(session, `${said}: project`).toEqual(JSON.parse(JSON.stringify(now)))

    const moving = movedBy(grabbed, selected)
    const went = wentFrom(saved, moving, said)
    if (changed) {
      // As far as the mouse, all of it. Bins go on from there to the grid, and a bin dragged on
      // its own stops at another.
      const shapes = went.shapes.filter((each) => each !== distance(far.x, far.y))
      expect(shapes, `${said}: shapes went`).toEqual([])
      expect(went.bins.length, `${said}: bins went ${went.bins.join(' and ')}`).toBeLessThan(2)
      const [x, y] = (went.bins[0] ?? distance(far.x, far.y)).split(',').map(Number)
      const off = Math.max(Math.abs(x - far.x), Math.abs(y - far.y))
      const ownBin = (id: string): string | null =>
        saved.shapes.find((shape) => shape.id === id)?.groupId ?? null
      const onItsOwn = [...moving].every((id) => id === grabbed || ownBin(id) === grabbed)
      if (!onItsOwn) expect(off, `${said}: bins to the mouse`).toBeLessThan(21.001)
    }

    if (changed) {
      const { undo, redo } = useUndoRedo.getState()
      // Not with a pattern's pocket shown for editing: undo leaves nothing selected.
      await step(() => engine.clearSelection())
      const dropped = whereDrawn()
      await step(undo)
      expect(engine.toSnapshot(), `${said}: undo`).toEqual(saved)
      await step(redo)
      expect(engine.toSnapshot(), `${said}: redo`).toEqual(now)
      // Drawn from the project data alone now, and it is what was on the canvas at the drop.
      expect(whereDrawn(), `${said}: drawn`).toEqual(dropped)
    }

    const riders = selected.filter((id) => {
      const { groupId } = saved.shapes.find((shape) => shape.id === rootOf(id)) ?? {}
      return groupId != null && selected.includes(groupId)
    })
    if (refusals > 0) seen.refused++
    else if (changed && moving.size > 1) seen.together++
    else if (changed) seen.alone++
    if (riders.length > 0) seen.withOwnBin++
    if (selected.some((id) => selected.includes(engine.getPattern(id)?.sourceId ?? ''))) {
      seen.levels++
    }
  }
  for (const [kind, times] of Object.entries(seen)) {
    expect(times, `${kind} of ${JSON.stringify(seen)}`).toBeGreaterThan(RUNS / 15)
  }
}, 60_000)
