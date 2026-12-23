/**
 * @vitest-environment jsdom
 *
 * Splitting a bin with patterns or thick dividers (#676), through the real canvas engine and
 * Manifold: the pieces are cut as the bin was.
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

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import Module from 'manifold-3d'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import type { BinMetadata, LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { DEFAULT_GRIDFINITY_CONFIG, createEmptyProject } from '../../../../shared/types/project'
import type { LayoutSnapshotData, PatternAxis, ProjectData } from '../../../../shared/types/project'
import { expandPattern } from '../../../../shared/patterns'
import { WALL_THICKNESS } from '../../../../shared/gridfinity-dimensions'
import { repairLayout, validateProject } from '../../../../shared/validation/project-validator'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { describeChange } from '../describe-change'
import { engineExpandOptions } from '../pattern-edits'
import { binPocketShapes } from '../pattern-pockets'
import {
  notifyAutoDepthsKept,
  notifyDividersRemoved,
  notifyPatternsUnlocked,
  notifyPocketLimit
} from '../project-notices'
import { splitBin } from '../split-bin'
import type { SplitCuts } from '../split-bin'
import { solidFrom } from './edge-reference'
import type { Module3D } from './edge-reference'

vi.mock('../project-notices', () => ({
  notifyAutoDepthsKept: vi.fn(),
  notifyDividersRemoved: vi.fn(),
  notifyPatternsUnlocked: vi.fn(),
  notifyPocketLimit: vi.fn()
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const U = 42
/** How many random bins each test tries, times this. */
const RUNS = Number(process.env.SPLIT_RUNS ?? 1)
const config = DEFAULT_GRIDFINITY_CONFIG
type Bin = LayoutGroup & { metadata: BinMetadata }
type Solid = ReturnType<typeof solidFrom>

let M: Module3D
async function loadManifold(): Promise<void> {
  M = (await Module()) as unknown as Module3D
  ;(M as unknown as { setup(): void }).setup()
}
beforeAll(loadManifold)

let engine: LayoutEngine
let container: HTMLDivElement
let nextId = 1
const newId = (): string => `new-${nextId++}`

beforeEach(() => {
  vi.clearAllMocks()
  nextId = 1
  container = document.createElement('div')
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(container)
  engine = createLayoutEngine()
  engine.mount(container)
  engine.setGridConfig({ size: U })
  engine.setWallInset(config.tolerance + WALL_THICKNESS)
})

afterEach(() => {
  engine.dispose()
  container.remove()
})

/** A bin with its left edge at x 0 and its bottom edge at y 210. */
function addBin(widthUnits: number, depthUnits: number, metadata: Partial<BinMetadata> = {}): void {
  engine.createGroup({
    id: 'bin',
    x: 0,
    y: 210,
    width: widthUnits * U,
    height: depthUnits * U,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: { name: 'Bin 1', widthUnits, depthUnits, heightUnits: 3, hasLip: false, ...metadata }
  } as Bin)
}

/** A 10 × 8 pocket in the bin, from the bin's center with Y down. */
function addSocket(x: number, y: number, patch: Record<string, unknown> = {}): void {
  engine.addShape({
    id: 'socket',
    type: 'rect',
    x,
    y,
    width: 10,
    height: 8,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: 'bin',
    metadata: { name: 'Socket', pocket: { depth: 6, clearance: 0 } },
    ...patch
  } as LayoutShape)
}

const along = (
  x: number,
  y: number,
  count: number,
  value: number,
  measure: 'center' | 'gap' = 'center'
): PatternAxis => ({ direction: { x, y }, count, spacing: { mode: 'pitch', value, measure } })

const listed = (
  x: number,
  y: number,
  values: number[],
  measure: 'offset' | 'gap' = 'offset'
): PatternAxis => ({
  direction: { x, y },
  count: values.length,
  spacing: { mode: 'array', values, measure }
})

function addPattern(id: string, sourceId: string, axes: PatternAxis[], name?: string): void {
  const pattern = { id, sourceId, groupId: 'bin', axes, ...(name && { name }) }
  expect(engine.addPattern(pattern), `${id} is a pattern`).toBe(true)
}

const split = (cuts: SplitCuts, using = config): string[] =>
  splitBin(engine, 'bin', cuts, using, newId)

/** What a bin is cut with, copies included, as each one's outline and place on the canvas. */
function cutsIn(binId: string): LayoutShape[] {
  const { x, y, width, height } = engine.getGroup(binId)!
  return binPocketShapes(binId, engine.toSnapshot(), engineExpandOptions(engine)).map((shape) => ({
    ...shape,
    x: shape.x + x + width / 2,
    y: shape.y + y - height / 2
  }))
}

const places = (shapes: LayoutShape[]): string[] =>
  shapes.map(({ x, y }) => `${(x + 0).toFixed(3)}, ${(y + 0).toFixed(3)}`).sort()

/** The names, sources and sizes of the patterns left. */
const patternsLeft = (): unknown[] =>
  engine.getPatterns().map((p) => [p.id, p.sourceId, p.groupId, p.axes.map((a) => a.count)])

/** The layout a file saved now opens as. */
function reopened(): LayoutSnapshotData {
  const project: ProjectData = {
    ...createEmptyProject(),
    layoutSnapshot: engine.toSnapshot() as unknown as LayoutSnapshotData
  }
  expect(validateProject(project)).toMatchObject({ valid: true })
  return repairLayout(project.layoutSnapshot!)
}

describe('splitting a bin with patterns', () => {
  it('keeps a pattern that lies in one piece, exactly as it was', () => {
    addBin(4, 2)
    addSocket(20, 0)
    addPattern('row', 'socket', [listed(1, 0, [0, 12, 40])], 'Row')
    addPattern('grid', 'row', [along(0, 1, 2, 4, 'gap')], 'Grid')
    const before = engine.getPatterns()
    const cut = places(cutsIn('bin'))

    const [left, right] = split({ x: [2], y: [] })

    expect(engine.getPatterns()).toEqual(before.map((p) => ({ ...p, groupId: right })))
    expect(engine.getAllShapes().map((s) => [s.id, s.groupId])).toEqual([['socket', right]])
    expect(cutsIn(left)).toEqual([])
    expect(places(cutsIn(right))).toEqual(cut)
    expect(notifyPatternsUnlocked).not.toHaveBeenCalled()
  })

  it('unlocks a pattern that runs across pieces, and names it', () => {
    addBin(4, 2)
    addSocket(-60, 0)
    addPattern('row', 'socket', [along(1, 0, 4, 30)], 'Row')
    const cut = places(cutsIn('bin'))

    const [left, right] = split({ x: [2], y: [] })

    expect(engine.getPatterns()).toEqual([])
    // At -60, -30, 0 and 30 from the cut: the third is cut in two there.
    const names = (id: string): unknown[] => cutsIn(id).map((s) => s.metadata?.name)
    expect(names(left)).toEqual(['Socket', 'Socket 2', 'Socket 3'])
    expect(names(right)).toEqual(['Socket 3', 'Socket 4'])
    expect(cut).toHaveLength(4)
    expect(cutsIn(right).every((s) => s.metadata?.pocket)).toBe(true)
    expect(notifyPatternsUnlocked).toHaveBeenCalledExactlyOnceWith(
      [{ name: 'Row', pocket: 'Socket' }],
      true
    )
  })

  it('cuts every copy of a pocket that crosses the cut', () => {
    addBin(2, 2)
    addSocket(0, 20)
    addPattern('column', 'socket', [along(0, 1, 3, 20)])

    const [left, right] = split({ x: [1], y: [] })

    expect(engine.getPatterns()).toEqual([])
    for (const id of [left, right]) {
      expect(cutsIn(id)).toHaveLength(3)
      expect(cutsIn(id).every((s) => s.type === 'rect' && Math.abs(s.width - 5) < 1e-9)).toBe(true)
    }
    expect(notifyPatternsUnlocked).toHaveBeenCalledExactlyOnceWith(
      [{ name: undefined, pocket: 'Socket' }],
      true
    )
  })

  it('unlocks only the outer of two patterns when only that one runs across pieces', () => {
    addBin(4, 2)
    addSocket(-70, 0)
    addPattern('pair', 'socket', [along(1, 0, 2, 5, 'gap')], 'Pair')
    addPattern('row', 'pair', [along(1, 0, 2, 60, 'gap')], 'Row')
    const cut = places(cutsIn('bin'))

    const [left, right] = split({ x: [2], y: [] })

    expect(patternsLeft()).toEqual([
      ['pair', 'socket', left, [2]],
      ['new-4', 'new-3', right, [2]]
    ])
    expect(places([...cutsIn(left), ...cutsIn(right)])).toEqual(cut)
    expect(notifyPatternsUnlocked).toHaveBeenCalledExactlyOnceWith(
      [{ name: 'Row', pocket: 'Socket' }],
      false
    )
  })

  it.each([
    ['a pitch', along(0, 1, 3, 6, 'gap')],
    ['a list', listed(0, 1, [0, 3, 9], 'gap')]
  ])('unlocks only the inner one, keeping the one around it, spaced by %s', (_, up) => {
    addBin(4, 2)
    addSocket(-60, 30)
    // The inner one also climbs, so the gap of the outer is measured from a taller box.
    addPattern('row', 'socket', [along(1, 0.05, 4, 25)], 'Row')
    addPattern('grid', 'row', [up], 'Grid')
    const cut = places(cutsIn('bin'))

    const [left, right] = split({ x: [2], y: [] })

    // 4 columns of 3, not 12 pockets.
    expect(engine.getPatterns().map((p) => [p.name, p.axes[0].count])).toEqual([
      ['Grid', 3],
      ['Grid 2', 3],
      ['Grid 3', 3],
      ['Grid 4', 3]
    ])
    expect(places([...cutsIn(left), ...cutsIn(right)])).toEqual(cut)
    expect(notifyPatternsUnlocked).toHaveBeenCalledExactlyOnceWith(
      [{ name: 'Row', pocket: 'Socket' }],
      false
    )
    const { patterns } = engine.toSnapshot()
    expect(reopened().patterns, 'the file opens as it was').toEqual(patterns)
  })

  it('keeps a pattern whose only copies in another piece are outside the bin', () => {
    addBin(2, 2)
    // Copies at -30, 10 and 50 along a line that leaves the bin before it reaches the cut.
    addSocket(-30, -30)
    addPattern('steps', 'socket', [along(1, 1, 3, 60)])
    const cut = places(cutsIn('bin'))
    expect(cut).toHaveLength(1)

    const [left, right] = split({ x: [1], y: [] })

    expect(patternsLeft()).toEqual([['steps', 'socket', left, [3]]])
    expect(places([...cutsIn(left), ...cutsIn(right)])).toEqual(cut)
    expect(notifyPatternsUnlocked).not.toHaveBeenCalled()
  })

  it('leaves a copy that is wholly outside the bin loose, as unlocking does', () => {
    addBin(2, 2)
    addSocket(-20, 0)
    addPattern('row', 'socket', [along(1, 0, 3, 40)])

    const [left, right] = split({ x: [1], y: [] })

    expect(engine.getAllShapes().map((s) => [s.metadata?.name, s.groupId])).toEqual([
      ['Socket', left],
      ['Socket 2', right],
      ['Socket 3', null]
    ])
    // The bin's center is at 42, 168.
    const loose = engine.getAllShapes().find((s) => s.groupId === null)!
    expect([loose.x, loose.y]).toEqual([102, 168])
  })

  it('gives each piece the patterns of the bin, with its copies in the same places', () => {
    addBin(4, 2)
    addSocket(0, 0)
    const units = (count: number, gap: number): PatternAxis => along(1, 0, count, gap, 'gap')
    engine.addPattern({ id: 'bins', sourceId: 'bin', groupId: null, axes: [units(3, 1)] })
    engine.addPattern({ id: 'rows', sourceId: 'bins', groupId: null, axes: [units(2, 2)] })
    const offsets = (id: string): number[] => {
      const layout = engine.toSnapshot()
      const pattern = layout.patterns.find((p) => p.id === id)!
      return expandPattern(pattern, layout, engineExpandOptions(engine)).map(({ dx }) => dx)
    }
    const before = offsets('rows')
    expect(before).toEqual([0, 5, 10, 16, 21, 26].map((units) => units * U))

    const pieces = split({ x: [1], y: [] })

    const outer = engine.getPatterns().filter((p) => p.axes[0].count === 2)
    expect(outer.map((p) => offsets(p.id))).toEqual([before, before])
    const inner = engine.getPatterns().filter((p) => p.axes[0].count === 3)
    expect(inner.map((p) => p.sourceId)).toEqual(pieces)
    expect(notifyPatternsUnlocked).not.toHaveBeenCalled()
  })

  it('is one step, named for the bin, and one undo brings the bin back exactly', async () => {
    addBin(4, 2)
    addSocket(-60, 0)
    addPattern('row', 'socket', [along(1, 0, 4, 30)])
    const root = createRoot(document.createElement('div'))
    let history: ReturnType<typeof useEngineUndoRedo> | undefined
    function Recorder(): null {
      history = useEngineUndoRedo(engine)
      return null
    }
    await act(async () => root.render(createElement(Recorder)))
    const before = JSON.stringify(engine.toSnapshot())

    await act(async () => void split({ x: [2], y: [] }))
    expect(describeChange(JSON.parse(before), engine.toSnapshot())).toBe('Split Bin 1')
    expect(JSON.stringify(engine.toSnapshot())).not.toBe(before)

    await act(async () => history?.undo())
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
    expect(history?.canUndo).toBe(false)
    await act(async () => root.unmount())
  })

  it('splits a pattern of 10,000 pockets in a few seconds', () => {
    addBin(10, 10)
    addSocket(-200, 200, { width: 2, height: 2 })
    addPattern('grid', 'socket', [along(1, 0, 100, 4), along(0, 1, 100, 4)])
    const start = performance.now()
    split({ x: [5], y: [5] })
    expect(performance.now() - start).toBeLessThan(20_000)
    expect(engine.getAllShapes().length).toBeGreaterThanOrEqual(10_000)
  }, 60_000)

  it('refuses a split that leaves too many pockets without cutting them all first', () => {
    addBin(32, 31)
    addSocket(-630, 600, { type: 'circle', radiusX: 5, radiusY: 4 })
    addPattern('grid', 'socket', [along(1, 0, 250, 5), along(0, 1, 200, 6)])
    const before = engine.toSnapshot()
    const every = (units: number): number[] => Array.from({ length: units - 1 }, (_, i) => i + 1)
    const start = performance.now()
    expect(split({ x: every(32), y: every(31) })).toEqual([])
    expect(performance.now() - start).toBeLessThan(8000)
    expect(notifyPocketLimit).toHaveBeenCalledTimes(1)
    expect(engine.toSnapshot()).toEqual(before)
  }, 120_000)

  it('gives the pieces 5,000 patterns in a few seconds', () => {
    addBin(10, 10)
    addSocket(-200, 200, { width: 1, height: 1 })
    addPattern('pair', 'socket', [along(1, 0, 2, 1.5)])
    addPattern('grid', 'pair', [along(1, 0, 100, 4), along(0, 1, 50, 8)])
    const start = performance.now()
    split({ x: [5], y: [] })
    expect(performance.now() - start).toBeLessThan(5000)
    expect(engine.getPatterns().length).toBeGreaterThan(4900)
  }, 60_000)
})

// ─── The solids ─────────────────────────────────────────────────────────────

function solidOf(binId: string, shapes?: LayoutShape[], using = config): Solid {
  const bin = engine.getGroup(binId) as Bin
  const cut = shapes ?? binPocketShapes(binId, engine.toSnapshot(), engineExpandOptions(engine))
  return solidFrom(buildBinCSG(buildBinParams(bin, cut, using), M), M)
}

/** How much two solids differ by, in mm³. */
const difference = (a: Solid, b: Solid): number => a.subtract(b).volume() + b.subtract(a).volume()

/** Shown when more bins are asked for. */
const report = (text: string): void => {
  if (RUNS > 1) process.stdout.write(`${text}\n`)
}

/** A repeatable stream of numbers from 0 to 1. */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const POCKETS: Array<Record<string, unknown>> = [
  { type: 'rect', width: 14, height: 9 },
  { type: 'rect', width: 16, height: 10, cornerRadius: 3 },
  { type: 'circle', radiusX: 7, radiusY: 5 },
  {
    type: 'polygon',
    points: [
      { x: -8, y: -6 },
      { x: 8, y: -6 },
      { x: 8, y: 6 },
      { x: 3, y: 6 },
      { x: 3, y: -1 },
      { x: -8, y: -1 }
    ]
  },
  // An outline with a hole, as an SVG import or two pockets made into one leaves it.
  { type: 'svgPath', pathData: 'M-9 -7H9V7H-9ZM-5 -3V3H5V-3Z' },
  { type: 'svgPath', pathData: 'M-9 -7H9V7H-9ZM-5 -3H5V3H-5Z', fillRule: 'evenodd' }
]

/** A bin of 2 to 4 by 1 to 3 units with 1 to 3 pockets, each in 1 to 3 patterns. */
function addRandomBin(random: () => number, clearance: number, edges: boolean): SplitCuts {
  const between = (low: number, high: number): number => low + random() * (high - low)
  const whole = (low: number, high: number): number => Math.floor(between(low, high + 1))
  const [columns, rows] = [whole(2, 4), whole(1, 3)]
  addBin(columns, rows)
  for (let i = 0; i < whole(1, 3); i++) {
    const id = `pocket-${i}`
    const edge = { style: random() < 0.5 ? 'chamfer' : 'fillet', size: between(0.3, 1) }
    addSocket(between(-columns, columns) * 18, between(-rows, rows) * 18, {
      ...POCKETS[whole(0, POCKETS.length - 1)],
      id,
      rotation: random() < 0.5 ? 0 : between(0, 360),
      metadata: {
        name: `Pocket ${i}`,
        pocket: { depth: between(3, 9), clearance, ...(edges && { edge }) }
      }
    })
    let sourceId = id
    for (let level = 0; level < whole(1, 3); level++) {
      const axis = (x: number, y: number): PatternAxis =>
        random() < 0.5
          ? along(x, y, whole(2, 3), between(3, 40), random() < 0.5 ? 'gap' : 'center')
          : listed(x, y, [0, between(3, 20), between(20, 60)], random() < 0.5 ? 'gap' : 'offset')
      const turn = random() < 0.3 ? between(0, 6) : whole(0, 3) * (Math.PI / 2)
      const direction = [
        Math.round(Math.cos(turn) * 1e9) / 1e9,
        Math.round(Math.sin(turn) * 1e9) / 1e9
      ]
      const axes = [axis(direction[0], direction[1])]
      if (random() < 0.3) axes.push(axis(-direction[1], direction[0]))
      addPattern(`${id}-${level}`, sourceId, axes, `Level ${level}`)
      sourceId = `${id}-${level}`
    }
  }
  const some = (units: number): number[] =>
    Array.from({ length: units - 1 }, (_, i) => i + 1).filter(() => random() < 0.6)
  const cuts = { x: some(columns), y: some(rows) }
  return cuts.x.length + cuts.y.length > 0 ? cuts : { x: [1], y: [] }
}

describe('the solids of a split bin', () => {
  /** What is cut out of a bin, in mm³. */
  const cutOutOf = (id: string): number => solidOf(id, []).volume() - solidOf(id).volume()
  const chamfered = (size: number): Record<string, unknown> => ({
    metadata: {
      name: 'Socket',
      pocket: { depth: 12, clearance: 0, edge: { style: 'chamfer', size } }
    }
  })

  it.each([
    ['in one piece', [along(1, 0, 2, 30)], 1],
    ['in both pieces', [along(0, -1, 2, 40)], 0]
  ])('keep the cut of an edge that reaches in from outside the bin: %s', (_, axes, kept) => {
    addBin(2, 2)
    // Flush with the right edge.
    addSocket(47, -20, chamfered(10))
    addPattern('row', 'socket', axes)
    // A bin beside it that the pocket is wholly over, and that is not to take it.
    engine.createGroup({ ...engine.getGroup('bin')!, id: 'beside', x: 84, childIds: [] })
    const cut = cutOutOf('bin')
    expect(cut).toBeGreaterThan(300)
    const start = engine.toSnapshot()
    const pieces = split({ x: [], y: [1] })
    expect(pieces.reduce((sum, id) => sum + cutOutOf(id), 0)).toBeCloseTo(cut, 2)
    expect(engine.getPatterns()).toHaveLength(kept)
    expect(engine.getAllShapes().filter((shape) => shape.groupId === 'beside')).toEqual([])

    engine.loadSnapshot(start)
    engine.unlockPattern('row', newId)
    expect(cutOutOf('bin')).toBeCloseTo(cut, 2)
  })

  it(
    'are cut with exactly what the bin was cut with, in random bins',
    async () => {
      let [kept, unlocked, worst] = [0, 0, 0]
      for (let seed = 1; seed <= 6 * RUNS; seed++) {
        // Its solids are never freed here, so it starts afresh before it is full.
        if (seed % 10 === 0) await loadManifold()
        const cuts = addRandomBin(randomFrom(seed), 0, false)
        const bin = engine.getGroup('bin')!
        // What the pockets take out of the bin.
        const taken = solidOf('bin', []).subtract(solidOf('bin'))
        const pieces = split(cuts)
        for (const id of pieces) {
          const piece = engine.getGroup(id)!
          // The solid's y runs toward the back, the canvas's toward the front.
          const expected = solidOf(id, []).subtract(
            taken.translate([
              bin.x + bin.width / 2 - (piece.x + piece.width / 2),
              piece.y - piece.height / 2 - (bin.y - bin.height / 2),
              0
            ])
          )
          const off = difference(solidOf(id), expected)
          worst = Math.max(worst, off)
          expect(off, `seed ${seed}, ${id}`).toBeLessThan(0.05)
        }
        kept += engine.getPatterns().length
        unlocked += vi.mocked(notifyPatternsUnlocked).mock.calls.length
        vi.mocked(notifyPatternsUnlocked).mockClear()
        engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], patterns: [] })
      }
      // Both halves of the rule were tried.
      expect(kept).toBeGreaterThan(1)
      expect(unlocked).toBeGreaterThan(1)
      report(`split solids: ${kept} patterns kept, ${unlocked} unlocked, ${worst} mm³ off`)
    },
    120_000 * RUNS
  )

  it(
    'match those of the same pockets drawn one by one, with edges and clearance',
    async () => {
      let worst = 0
      for (let seed = 1001; seed <= 1000 + 4 * RUNS; seed++) {
        // Its solids are never freed here, so it starts afresh before it is full.
        if (seed % 10 === 0) await loadManifold()
        const cuts = addRandomBin(randomFrom(seed), 0.25, true)
        const start = engine.toSnapshot()
        const solids = split(cuts).map((id) => solidOf(id))
        engine.loadSnapshot(start)
        for (let outer: LayoutPattern | undefined; ;) {
          const all = engine.getPatterns()
          outer = all.find((p) => !all.some((other) => other.sourceId === p.id))
          if (!outer) break
          engine.unlockPattern(outer.id, newId)
        }
        split(cuts).forEach((id, i) => {
          const off = difference(solidOf(id), solids[i])
          worst = Math.max(worst, off)
          expect(off, `seed ${seed}, piece ${i}`).toBeLessThan(0.05)
        })
        engine.loadSnapshot({ ...start, shapes: [], groups: [], patterns: [] })
      }
      report(`split solids with edges: ${worst} mm³ off`)
    },
    120_000 * RUNS
  )
})

describe('splitting a bin with screw holes', () => {
  const withHoles = (depth: number): typeof config => ({
    ...config,
    screwHoles: { enabled: true, diameter: 3, depth }
  })
  let holes = withHoles(6)
  beforeEach(() => {
    holes = withHoles(6)
  })

  /** How far each piece is from what the bin before the split was cut to there, in mm³. */
  function offBy(cuts: SplitCuts): { pieces: string[]; off: number[] } {
    const bin = engine.getGroup('bin')!
    const taken = solidOf('bin', [], holes).subtract(solidOf('bin', undefined, holes))
    const pieces = split(cuts, holes)
    const off = pieces.map((id) => {
      const piece = engine.getGroup(id)!
      const there = taken.translate([
        bin.x + bin.width / 2 - (piece.x + piece.width / 2),
        piece.y - piece.height / 2 - (bin.y - bin.height / 2),
        0
      ])
      return difference(solidOf(id, undefined, holes), solidOf(id, [], holes).subtract(there))
    })
    return { pieces, off }
  }

  /** The material missing from the `floor` mm above every screw hole of a bin, in mm³. */
  function missingOverHoles(id: string, floor: number): number {
    const { widthUnits, depthUnits } = (engine.getGroup(id) as Bin).metadata
    const solid = solidOf(id, undefined, holes)
    let missing = 0
    for (let i = 0; i < widthUnits; i++) {
      for (let j = 0; j < depthUnits; j++) {
        for (const x of [8, U - 8]) {
          for (const y of [8, U - 8]) {
            const over = M.Manifold.cylinder(floor - 0.002, 1.49, 1.49, 32).translate([
              (i - widthUnits / 2) * U + x,
              (j - depthUnits / 2) * U + y,
              6.001
            ])
            missing += over.subtract(solid as never).volume()
          }
        }
      }
    }
    return missing
  }

  const pocketsLeft = (): unknown[] => engine.getAllShapes().map((s) => s.metadata?.pocket)
  const onAuto = (pocket: Record<string, unknown> = {}): Record<string, unknown> => ({
    metadata: { name: 'Socket', pocket: { clearance: 0.25, ...pocket } }
  })

  it('keeps one floor for a pocket on Auto that is over a hole in one piece only', () => {
    addBin(2, 1)
    // A hole is 8 mm right of the cut, and none is within reach on the left.
    addSocket(4, 13, { width: 14, ...onAuto() })
    const { pieces, off } = offBy({ x: [1], y: [] })
    expect(Math.max(...off)).toBeLessThan(0.05)
    expect(pocketsLeft()).toEqual([
      { clearance: 0.25, depth: 14 },
      { clearance: 0.25, depth: 14 }
    ])
    for (const id of pieces) expect(missingOverHoles(id, 1)).toBeLessThan(0.001)
    expect(notifyAutoDepthsKept).toHaveBeenCalledExactlyOnceWith(['Socket'])
  })

  it('leaves the parts on Auto when each is cut as deep as the whole', () => {
    addBin(2, 1)
    addSocket(0, 0, onAuto())
    expect(Math.max(...offBy({ x: [1], y: [] }).off)).toBeLessThan(0.05)
    expect(pocketsLeft()).toEqual([{ clearance: 0.25 }, { clearance: 0.25 }])
    expect(notifyAutoDepthsKept).not.toHaveBeenCalled()
  })

  it('counts each pocket that leaves Auto once, however many parts it is cut into', () => {
    addBin(2, 2)
    addSocket(4, 13, { width: 14, ...onAuto() })
    // In all four pieces, and over a hole in one.
    addSocket(4, 4, { id: 'cross', width: 14, height: 14, metadata: { pocket: { clearance: 0 } } })
    // In one piece, over a hole, so it stays on Auto.
    addSocket(34, 34, { id: 'one', ...onAuto() })
    split({ x: [1], y: [1] }, holes)
    expect(notifyAutoDepthsKept).toHaveBeenCalledExactlyOnceWith(['Socket', undefined])
    const depths = (pocketsLeft() as Array<{ depth?: number }>).map(({ depth }) => depth)
    expect(depths.filter((depth) => depth === 14)).toHaveLength(6)
    expect(depths.filter((depth) => depth === undefined)).toHaveLength(1)
  })

  it('keeps the size set for an edge far too large, which every piece cuts alike', () => {
    addBin(2, 2)
    const edge = { style: 'chamfer', size: 1e6 }
    addSocket(6, 17, { width: 14, ...onAuto({ depth: 9, edge }) })
    split({ x: [1], y: [] }, holes)
    expect(pocketsLeft()).toEqual([
      { clearance: 0.25, depth: 9, edge },
      { clearance: 0.25, depth: 9, edge }
    ])
    expect(notifyAutoDepthsKept).not.toHaveBeenCalled()
  })

  it('keeps an edge as small in every piece as a hole beside the pocket made it', () => {
    holes = withHoles(10)
    addBin(2, 2)
    // Its chamfer would leave less than 1 mm above a hole beside it, on the right only.
    const edge = { style: 'chamfer', size: 14 }
    addSocket(6, 17, { width: 14, ...onAuto({ edge }) })
    expect(Math.max(...offBy({ x: [1], y: [] }).off)).toBeLessThan(0.5)
    const sizes = (pocketsLeft() as Array<{ edge: { size: number } }>).map((p) => p.edge.size)
    expect(sizes[0]).toBeLessThan(14)
    expect(sizes[1]).toBe(sizes[0])
  })

  it(
    'cuts the pieces as the bin was, with 1 mm left over every hole, in random bins',
    async () => {
      let worst = 0
      for (let seed = 2001; seed <= 2000 + 4 * RUNS; seed++) {
        // Its solids are never freed here, so it starts afresh before it is full.
        if (seed % 5 === 0) await loadManifold()
        const random = randomFrom(seed)
        const cuts = addRandomBin(random, 0, false)
        // Every third bin is 1 unit tall, where the pocket keeps 0.1 mm of depth.
        const low = seed % 3 === 0
        const { metadata } = engine.getGroup('bin') as Bin
        if (low) engine.updateGroup('bin', { metadata: { ...metadata, heightUnits: 1 } })
        for (const { id, metadata: meta } of engine.getAllShapes()) {
          engine.updateShape(id, { metadata: { ...meta, pocket: { clearance: 0 } } })
        }
        const { pieces, off } = offBy(cuts)
        worst = Math.max(worst, ...off)
        expect(Math.max(...off), `seed ${seed}`).toBeLessThan(0.1)
        for (const id of pieces) {
          expect(missingOverHoles(id, low ? 0.9 : 1), `seed ${seed}, ${id}`).toBeLessThan(0.001)
        }
        engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], patterns: [] })
      }
      report(`split solids on Auto over holes: ${worst} mm³ off`)
    },
    120_000 * RUNS
  )

  it(
    'cuts the edge of a pocket across a cut as in the bin, in random bins',
    async () => {
      let [worst, limited] = [0, 0]
      for (let seed = 3001; seed <= 3000 + 6 * RUNS; seed++) {
        if (seed % 10 === 0) await loadManifold()
        const random = randomFrom(seed)
        const between = (low: number, high: number): number => low + random() * (high - low)
        holes = withHoles(10)
        addBin(2, 2)
        const edge = { style: random() < 0.5 ? 'chamfer' : 'fillet', size: between(11, 14.9) }
        const width = between(8, 24)
        // Across the cut, with more of it on one side, and close to the holes 8 mm from there.
        addSocket(between(-1, 1) * (width / 2 - 1), between(12, 17), {
          width,
          height: 6,
          ...onAuto({ edge })
        })
        const cut = solidOf('bin', [], holes).volume() - solidOf('bin', undefined, holes).volume()
        // The facets of a rounded corner fall a little differently, so by share of the cut.
        const off = Math.max(...offBy({ x: [1], y: [] }).off) / cut
        worst = Math.max(worst, off)
        const [left] = pocketsLeft() as Array<{ edge?: { size: number } }>
        if (left.edge?.size !== edge.size) limited++
        expect(off, `seed ${seed}`).toBeLessThan(0.001)
        engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], patterns: [] })
      }
      expect(limited).toBeGreaterThan(0)
      report(`split edges: ${worst * 100}% off, ${limited} of ${6 * RUNS} cut smaller`)
    },
    120_000 * RUNS
  )
})

describe('splitting a bin with thick dividers', () => {
  /** A divider from front to back of a 4 × 2 bin, `x` mm from the bin's left edge. */
  const divider = (x: number, thickness: number, patch: Record<string, unknown> = {}): void => {
    engine.addShape({
      id: 'divider',
      type: 'divider',
      x: x - 84,
      y: 0,
      rotation: 90,
      length: 84 - 2 * 1.2,
      thickness,
      fill: '#000',
      stroke: '#000',
      strokeWidth: 1,
      groupId: 'bin',
      metadata: { name: 'Divider 1' },
      ...patch
    } as LayoutShape)
  }
  /** Each piece's dividers, as their place across it from the canvas's left, and thickness. */
  const dividersIn = (pieces: string[]): number[][][] =>
    pieces.map((id) => {
      const { x, width } = engine.getGroup(id)!
      return engine
        .getAllShapes()
        .flatMap((s) =>
          s.type === 'divider' && s.groupId === id
            ? [[x + width / 2 + s.x, s.thickness].map((v) => Math.round(v * 1e3) / 1e3)]
            : []
        )
    })
  const INSET = config.tolerance + WALL_THICKNESS

  it.each<[string, number, number, number[][][]]>([
    // The cut is at 84. Inside each piece the walls end INSET from it.
    ['on the cut', 84, 5, [[[84 - INSET, 5 - 2 * INSET]], [[84 + INSET, 5 - 2 * INSET]]]],
    ['in one piece, reaching into the other', 87, 10, [[[84 - INSET, 4 - 2 * INSET]], [[87, 10]]]],
    ['too thin to show by 0.4 mm on one side', 85, 5, [[], [[84 + INSET, 7 - 2 * INSET]]]]
  ])('keeps what shows of one %s as a thicker wall', (_, x, thickness, expected) => {
    addBin(4, 2, { hollow: true })
    divider(x, thickness)
    const rounded = expected.map((piece) =>
      piece.map((each) => each.map((v) => Math.round(v * 1e3) / 1e3))
    )
    expect(dividersIn(split({ x: [2], y: [] }))).toEqual(rounded)
    expect(notifyDividersRemoved).not.toHaveBeenCalled()
  })

  it('names one that shows in no piece', () => {
    addBin(4, 2, { hollow: true })
    divider(84, 2 * INSET + 0.7)
    expect(dividersIn(split({ x: [2], y: [] }))).toEqual([[], []])
    expect(notifyDividersRemoved).toHaveBeenCalledExactlyOnceWith(['Divider 1'], [])
  })

  it('adds nothing for the rounded end of one that stops at the cut', () => {
    addBin(4, 2, { hollow: true })
    divider(64, 10, { rotation: 0, length: 40 })
    expect(dividersIn(split({ x: [2], y: [] }))[1]).toEqual([])
    expect(notifyDividersRemoved).not.toHaveBeenCalled()
  })

  it.each([
    [WALL_THICKNESS, []],
    [3, [expect.any(Array)]]
  ])(
    'for a stub under 2 mm of one %s mm thick, adds a thicker wall only if it is thick',
    (thickness, right) => {
      addBin(4, 2, { hollow: true })
      // At 30° to the cut's wall, with its line 1.5 mm past it.
      divider(84, thickness, {
        rotation: 30,
        length: 40,
        x: INSET + 1.5 * Math.cos(Math.PI / 6) - 20 * Math.cos(Math.PI / 6)
      })
      expect(dividersIn(split({ x: [2], y: [] }))[1]).toEqual(right)
      const calls = right.length > 0 ? [] : [[[], ['Divider 1']]]
      expect(vi.mocked(notifyDividersRemoved).mock.calls).toEqual(calls)
    }
  )

  it('keeps the average depth of one at an angle', () => {
    addBin(4, 2, { hollow: true })
    // Turned 1° on the cut: over 60 mm its line stays within 0.53 mm of the cut.
    divider(84, 6, { rotation: 91, length: 60 })
    const [left, right] = dividersIn(split({ x: [2], y: [] }))
    expect(left).toHaveLength(1)
    expect(right).toHaveLength(1)
    expect(left[0][1]).toBeGreaterThan(5.9 - 2 * INSET)
    expect(left[0][1]).toBeLessThan(6.1 - 2 * INSET)
  })

  it(
    'leaves the pieces the solid the bin had there, for random dividers',
    async () => {
      let worst = 0
      for (let seed = 1; seed <= 4 * RUNS; seed++) {
        // Its solids are never freed here, so it starts afresh before it is full.
        if (seed % 10 === 0) await loadManifold()
        const random = randomFrom(seed)
        const thickness = 1 + random() * 9
        const x = 84 + (random() - 0.5) * 16
        addBin(4, 2, { hollow: true })
        const empty = solidOf('bin', [])
        divider(x, thickness)
        const added = solidOf('bin').subtract(empty)
        const cuts = { x: [2], y: random() < 0.5 ? [1] : [] }
        for (const id of split(cuts)) {
          const piece = engine.getGroup(id)!
          const expected = added
            .translate([84 - (piece.x + piece.width / 2), piece.y - piece.height / 2 - 168, 0])
            .add(solidOf(id, []))
          // Only what is inside the piece, whose corners are rounded where the bin had none.
          const solid = { ...piece, metadata: { ...piece.metadata, hollow: false } } as Bin
          const room = solidFrom(buildBinCSG(buildBinParams(solid, [], config), M), M)
          const off = difference(solidOf(id), expected.intersect(room))
          // How far it reaches into this piece. A part under 0.4 mm is left out.
          const reach = thickness / 2 + (piece.x < 84 ? 84 - x : x - 84) - INSET
          const leftOut = reach > 0 && reach < 0.4 ? reach * piece.height * 21 : 0
          if (!leftOut) worst = Math.max(worst, off)
          expect(off, `seed ${seed}, ${id}`).toBeLessThan(leftOut + 0.05)
        }
        engine.loadSnapshot({ ...engine.toSnapshot(), shapes: [], groups: [], patterns: [] })
      }
      report(`split dividers: ${worst} mm³ off`)
    },
    120_000 * RUNS
  )
})
