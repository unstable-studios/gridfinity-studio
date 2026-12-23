/**
 * @vitest-environment jsdom
 */
import 'vitest-canvas-mock'

// jsdom doesn't provide ResizeObserver — stub it
globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { BinMetadata, LayoutGroup, LayoutShape, LayoutSnapshot } from '@/layout-engine/types'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { binFrame } from '@/layout-engine/arrange-target'
import { DEFAULT_GRIDFINITY_CONFIG, type GridfinityConfig } from '../../../../shared/types/project'
import { PATTERN_LIMITS } from '../../../../shared/patterns'
import { POCKET_LIBRARY, outlineBox, type LibraryItem } from '../pocket-library'
import {
  addLibraryPockets,
  libraryBin,
  planLibraryPockets,
  type LibraryLayout,
  type LibraryPlan
} from '../library-pockets'
import { wholeShapeBounds } from '../pattern-bounds'
import { binPocketShapes } from '../pattern-pockets'
import { engineExpandOptions } from '../pattern-edits'
import { shapeWallIssue } from '../wall-clearance'
import { stepName } from '../step-name'

const config = DEFAULT_GRIDFINITY_CONFIG
const item = (id: string): LibraryItem => POCKET_LIBRARY.find((entry) => entry.id === id)!

let engine: LayoutEngine
let container: HTMLDivElement
let empty: LayoutSnapshot

type Bin = LayoutGroup & { metadata: BinMetadata }

function addBin(w: number, d: number, metadata: Partial<BinMetadata> = {}): Bin {
  engine.createGroup({
    id: 'bin',
    x: 42,
    y: 210,
    width: 42 * w,
    height: 42 * d,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
    metadata: { widthUnits: w, depthUnits: d, heightUnits: 3, hasLip: true, ...metadata }
  } as Bin)
  return engine.getGroup('bin') as Bin
}

const plan = (
  bin: Bin,
  id: string | LibraryItem,
  layout: LibraryLayout,
  project: GridfinityConfig = config
): LibraryPlan => {
  const result = planLibraryPockets(
    engine,
    engine.getGroup(bin.id) as Bin,
    typeof id === 'string' ? item(id) : id,
    layout,
    project
  )
  if (!result.ok) throw new Error(result.problem)
  return result.plan
}
const problem = (
  bin: Bin,
  id: string,
  layout: LibraryLayout,
  project: GridfinityConfig = config
): string | null => {
  const result = planLibraryPockets(
    engine,
    engine.getGroup(bin.id) as Bin,
    item(id),
    layout,
    project
  )
  return result.ok ? null : result.problem
}

/** Every pocket the bin is cut with, copies included. */
const cutShapes = (): LayoutShape[] =>
  binPocketShapes(
    'bin',
    {
      shapes: engine.getAllShapes(),
      groups: engine.getAllGroups(),
      patterns: engine.getPatterns()
    },
    engineExpandOptions(engine)
  )

const clearLayout = (): void => {
  engine.loadSnapshot(empty)
}

const FILL: LibraryLayout = { kind: 'fill', spacing: 0.95 }

beforeEach(() => {
  container = document.createElement('div')
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(container)
  engine = createLayoutEngine()
  engine.mount(container)
  engine.setGridConfig({ size: 42 })
  empty = engine.toSnapshot()
})

afterEach(() => {
  engine.dispose()
  container.remove()
})

describe('planLibraryPockets', () => {
  it('fills a bin with as many as fit, in one pattern', () => {
    // 2 × 2 with a lip: 84 mm less 2 × (0.25 tolerance + 2.85 lip) is 77.8 mm, and an AA takes
    // 14.5 + 2 × 0.25 + 0.95 = 15.95 mm: 1 + floor((77.8 − 14.5) / 15.95) = 4 each way.
    const made = plan(addBin(2, 2), 'aa', FILL, { ...config, tolerance: 0.25 })
    expect([made.columns, made.rows, made.count]).toEqual([4, 4, 16])
    expect(made.axes).toHaveLength(2)
    expect(made.axes[0]).toMatchObject({ count: 4, spacing: { mode: 'pitch', measure: 'center' } })
  })

  it('turns an item a quarter turn when more fit that way', () => {
    const across = plan(addBin(4, 1), 'sd', FILL)
    clearLayout()
    const up = plan(addBin(1, 4), 'sd', FILL)
    expect(up.count).toBe(across.count)
    expect(up.turned).not.toBe(across.turned)
    expect([up.columns, up.rows]).toEqual([across.rows, across.columns])
  })

  it.each(POCKET_LIBRARY.map((entry) => [entry.id]))(
    'keeps every %s clear of the walls, the lip and each other, with and without a lip',
    (id) => {
      for (const hasLip of [true, false]) {
        for (const [w, d] of [
          [1, 1],
          [2, 1],
          [3, 2]
        ]) {
          for (const spacing of [0.95, 3]) {
            const bin = addBin(w, d, { hasLip })
            const made = plan(bin, id, { kind: 'fill', spacing })
            expect(addLibraryPockets(engine, made)).toBe(true)
            const cut = cutShapes()
            expect(cut).toHaveLength(made.count)
            const issues = cut.map((shape) =>
              shapeWallIssue(engine.getGroup('bin') as Bin, shape, config)
            )
            expect(new Set(issues), `${w}×${d}, lip ${hasLip}`).toEqual(new Set([null]))
            // The box around them all is inside the margin Arrange keeps.
            const source = engine.getAllShapes()[0]
            const box = wholeShapeBounds(engine, [source.id]).get(source.id)!
            const frame = binFrame(bin, item(id).clearance, config.tolerance)
            expect(box.minX).toBeGreaterThan(frame.minX - 1e-6)
            expect(box.maxX).toBeLessThan(frame.maxX + 1e-6)
            expect(box.minY).toBeGreaterThan(frame.minY - 1e-6)
            expect(box.maxY).toBeLessThan(frame.maxY + 1e-6)
            // Between cut pockets, at least the spacing asked for.
            const size = outlineBox(item(id).outline, made.turned)
            for (const axis of made.axes) {
              const length = axis.direction.x === 1 ? size.width : size.height
              const pitch = (axis.spacing as { value: number }).value
              expect(pitch - length - 2 * item(id).clearance).toBeGreaterThan(spacing - 1e-6)
            }
            clearLayout()
          }
        }
      }
    }
  )

  it('leaves room for what sits on top of the bin, such as a plug’s grip', () => {
    const made = plan(addBin(3, 3), 'usb-a', FILL)
    const above = item('usb-a').above!
    for (const axis of made.axes) {
      const alongX = axis.direction.x === 1
      const grip = alongX !== made.turned ? above.width : above.height
      expect((axis.spacing as { value: number }).value).toBeGreaterThanOrEqual(grip)
    }
  })

  it('sets rows and columns at the spacing given', () => {
    const made = plan(addBin(2, 2), 'hex-bit', { kind: 'grid', columns: 3, rows: 2, spacing: 2 })
    expect([made.columns, made.rows, made.count, made.turned]).toEqual([3, 2, 6, false])
    expect((made.axes[0].spacing as { value: number }).value).toBeCloseTo(6.35 + 0.5 + 2, 6)
  })

  it('makes one pocket with no pattern, in the middle of an empty bin', () => {
    const bin = addBin(1, 1)
    const made = plan(bin, 'aa', { kind: 'one' })
    expect(made.axes).toEqual([])
    expect(made.shape).toMatchObject({ x: bin.x + 21, y: bin.y - 21, type: 'circle' })
  })

  it('puts the next pocket clear of the ones there, until there is no room', () => {
    const bin = addBin(1, 1)
    let added = 0
    while (added < 50) {
      if (problem(bin, 'aaa', { kind: 'one' })) break
      expect(addLibraryPockets(engine, plan(bin, 'aaa', { kind: 'one' }))).toBe(true)
      added++
    }
    expect(added).toBeGreaterThan(1)
    const boxes = engine.getAllShapes().map((shape) => engine.getShapeBounds(shape.id)!)
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const apart = Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY)
        expect(apart).toBeGreaterThan(0.5 + 0.95 - 1e-6)
      }
    }
    expect(problem(bin, 'aaa', { kind: 'one' })).toBe('No room for AAA in this bin.')
  })

  it('uses the room between the copies of a spread-out pattern', () => {
    const bin = addBin(4, 4)
    addLibraryPockets(engine, plan(bin, 'aa', { kind: 'grid', columns: 2, rows: 2, spacing: 100 }))
    const made = plan(bin, 'aa', { kind: 'one' })
    expect(made.shape).toMatchObject({ x: bin.x + 84, y: bin.y - 84 })
  })

  it('leaves room for the grip of a plug already there', () => {
    const bin = addBin(2, 1)
    addLibraryPockets(engine, plan(bin, 'usb-a', { kind: 'one' }))
    const plug = engine.getShapeBounds(engine.getAllShapes()[0].id)!
    const turned = plug.maxX - plug.minX < plug.maxY - plug.minY
    const grip = outlineBox({ type: 'rect', ...item('usb-a').above! }, turned)
    const x = (plug.minX + plug.maxX) / 2
    const y = (plug.minY + plug.maxY) / 2
    while (!problem(bin, 'aa', { kind: 'one' })) {
      const { shape } = plan(bin, 'aa', { kind: 'one' })
      const apart = Math.max(
        Math.abs(shape.x - x) - grip.width / 2 - 7.25,
        Math.abs(shape.y - y) - grip.height / 2 - 7.25
      )
      expect(apart).toBeGreaterThan(0)
      addLibraryPockets(engine, plan(bin, 'aa', { kind: 'one' }))
    }
    expect(engine.getAllShapes().length).toBeGreaterThan(1)
  })

  it('finds the one place left among many pockets, or says there is none', () => {
    const bin = addBin(8, 8)
    addLibraryPockets(engine, plan(bin, 'aa', FILL))
    const [{ id }] = engine.getPatterns()
    expect(problem(bin, 'aa', { kind: 'one' })).toBe('No room for AA in this bin.')
    engine.select([id])
    engine.unlockPattern(id)
    const gone = engine.getAllShapes()[100]
    const at = engine.getShapeBounds(gone.id)!
    engine.removeShape(gone.id)
    const { shape } = plan(bin, 'aa', { kind: 'one' })
    expect(Math.abs(shape.x - (at.minX + at.maxX) / 2)).toBeLessThan(5)
    expect(Math.abs(shape.y - (at.minY + at.maxY) / 2)).toBeLessThan(5)
  })

  it('says when an item or a grid does not fit, and when a bin to fill has pockets', () => {
    const bin = addBin(1, 1)
    expect(problem(bin, 'aa', { kind: 'grid', columns: 3, rows: 3, spacing: 0.95 })).toBe(
      'No room for 3 × 3. Use fewer columns or rows.'
    )
    addLibraryPockets(engine, plan(bin, 'microsd', { kind: 'one' }))
    expect(problem(bin, 'microsd', FILL)).toBe('This bin has pockets. Use One or Grid.')
    expect(problem(bin, 'd', { kind: 'one' })).toBe('No room for D in this bin.')
  })

  it('refuses a hollow bin', () => {
    const text = 'This bin is hollow. Turn off Hollow to add pockets.'
    expect(problem(addBin(2, 2, { hollow: true }), 'aa', FILL)).toBe(text)
  })

  it('cuts to the full depth where there is room, and says so where there is not', () => {
    expect(plan(addBin(1, 1), 'aa', { kind: 'one' })).toMatchObject({ depth: 12, note: null })
    clearLayout()
    // 2 units: 14 mm less the 4.95 mm base and 1 mm floor.
    const shallow = plan(addBin(1, 1, { heightUnits: 2 }), 'aa', { kind: 'one' })
    expect(shallow).toMatchObject({
      depth: 8,
      note: 'Cut 8 mm deep, not 12 mm. A bin 3 units tall fits the full depth.'
    })
    expect((shallow.shape.metadata as { pocket: { depth: number } }).pocket.depth).toBe(8)
    clearLayout()
    expect(problem(addBin(1, 1, { heightUnits: 1 }), 'aa', { kind: 'one' })).toBe(
      'Too shallow for AA. Make the bin 3 units tall.'
    )
  })

  it('keeps a floor over screw holes deeper than the base', () => {
    const deep = { ...config, screwHoles: { enabled: true, diameter: 3, depth: 6 } }
    const bin = addBin(1, 1, { heightUnits: 2 })
    expect(plan(bin, 'aa', { kind: 'one' }, deep).depth).toBe(7)
  })

  it('never makes more copies than a pattern holds', () => {
    const tiny: LibraryItem = { ...item('microsd'), outline: { type: 'round', diameter: 1 } }
    const bin = addBin(8, 8, { hasLip: false })
    const made = plan(bin, tiny, FILL)
    expect(made.count).toBeLessThanOrEqual(PATTERN_LIMITS.instances)
    expect(made.count).toBeGreaterThan(PATTERN_LIMITS.instances * 0.9)
    const grid: LibraryLayout = { kind: 'grid', columns: 101, rows: 100, spacing: 0.95 }
    const result = planLibraryPockets(engine, bin, tiny, grid, config)
    expect(result).toEqual({
      ok: false,
      problem: 'A pattern holds at most 10,000 copies. Use fewer copies.'
    })
  })
})

describe('a bin from a file, a million units wide', () => {
  it('is filled up to the pattern limit', () => {
    const bin = addBin(1_000_000, 1_000_000)
    const result = plan(bin, item('aa'), FILL)
    expect(result.count).toBeLessThanOrEqual(PATTERN_LIMITS.instances)
    expect(result.count).toBeGreaterThan(PATTERN_LIMITS.instances / 2)
  })
})

describe('addLibraryPockets', () => {
  it('is one change, named for what it added, and selects the pattern', () => {
    const made = plan(addBin(2, 2), 'aa', FILL)
    const changes: Array<[string, number, string | null]> = []
    const note = (event: string) => (): void => {
      changes.push([event, engine.getRevision(), stepName()])
    }
    engine.on('shapeCreated', note('shape'))
    engine.on('patternsChanged', note('pattern'))
    expect(addLibraryPockets(engine, made)).toBe(true)
    const [, revision] = changes[0]
    const name = `Add ${made.count} × AA`
    expect(changes).toEqual([
      ['shape', revision, name],
      ['pattern', revision, name]
    ])
    expect(engine.getSelectedIds()).toEqual([engine.getPatterns()[0].id])
    expect(engine.getAllShapes()[0]).toMatchObject({
      groupId: 'bin',
      metadata: { name: 'AA 1', pocket: { clearance: 0.25, depth: 12 } }
    })
  })
})

describe('libraryBin', () => {
  it('is the bin selected, or the bin of the pocket or pattern selected', () => {
    const bin = addBin(2, 2)
    expect(libraryBin(engine, [])).toBeNull()
    expect(libraryBin(engine, ['bin'])?.id).toBe('bin')
    addLibraryPockets(engine, plan(bin, 'aa', FILL))
    expect(libraryBin(engine, engine.getSelectedIds())?.id).toBe('bin')
    expect(libraryBin(engine, [engine.getAllShapes()[0].id])?.id).toBe('bin')
  })
})
