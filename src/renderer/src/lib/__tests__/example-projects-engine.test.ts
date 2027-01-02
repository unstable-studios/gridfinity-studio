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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { LayoutSnapshot } from '@/layout-engine/types'
import type { ProjectData } from '../../../../shared/types/project'
import { EXAMPLE_PROJECTS } from '../example-projects'
import { MIN_SPACING, addLibraryPockets, planLibraryPockets } from '../library-pockets'
import { POCKET_LIBRARY } from '../pocket-library'

/**
 * The examples are built with no engine. These hold them against the window: an example is
 * a layout the engine reads back as it is, and the library pockets in one are the pockets
 * the Library adds to the same bin, which it does through the engine.
 */

let engine: LayoutEngine
let container: HTMLDivElement

const built = (name: string): ProjectData =>
  EXAMPLE_PROJECTS.find((example) => example.name === name)!.build()

beforeEach(() => {
  container = document.createElement('div')
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
  document.body.appendChild(container)
  engine = createLayoutEngine()
  engine.mount(container)
})

afterEach(() => {
  engine.dispose()
  container.remove()
})

describe.each(EXAMPLE_PROJECTS)('the $name example, loaded', (example) => {
  it('is read back by the engine as it was built', () => {
    const { layoutSnapshot } = example.build()
    engine.loadSnapshot(layoutSnapshot as unknown as LayoutSnapshot)
    const read = engine.toSnapshot()

    expect(read.groups).toEqual(layoutSnapshot.groups)
    expect(read.shapes).toEqual(layoutSnapshot.shapes)
    expect(read.patterns).toEqual(layoutSnapshot.patterns)
    expect(read.baseplates).toEqual(layoutSnapshot.baseplates)
    expect(read.drawer).toEqual(layoutSnapshot.drawer)
    expect(read.gridConfig).toEqual(layoutSnapshot.gridConfig)
    expect(engine.getSelectedIds()).toEqual([])
  })
})

describe('the Battery tray example', () => {
  it('holds what Fill bin in the Library adds to the same bins, ids aside', () => {
    const project = built('Battery tray')
    const { layoutSnapshot } = project
    // The bins alone, as a person has them before opening the Library.
    engine.loadSnapshot({
      ...layoutSnapshot,
      shapes: [],
      patterns: [],
      groups: layoutSnapshot.groups.map((group) => ({ ...group, childIds: [] }))
    } as unknown as LayoutSnapshot)

    const bins = engine.getAllGroups().filter(isBinGroup)
    expect(bins).toHaveLength(2)
    for (const [index, id] of ['aa', 'aaa'].entries()) {
      const item = POCKET_LIBRARY.find((entry) => entry.id === id)!
      const bin = engine.getAllGroups().filter(isBinGroup)[index]
      const result = planLibraryPockets(
        engine,
        bin,
        item,
        { kind: 'fill', spacing: MIN_SPACING },
        project.gridfinity
      )
      if (!result.ok) throw new Error(result.problem)
      expect(result.plan.note).toBeNull()
      expect(addLibraryPockets(engine, result.plan)).toBe(true)
    }

    const added = engine.toSnapshot()
    expect(added.shapes).toHaveLength(layoutSnapshot.shapes.length)
    expect(added.patterns).toHaveLength(layoutSnapshot.patterns.length)
    added.shapes.forEach((shape, index) => {
      const ours = layoutSnapshot.shapes[index]
      // All but the id, and the place, which the engine stores after a round trip through its own.
      expect({ ...shape, id: ours.id, x: ours.x, y: ours.y }).toEqual(ours)
      expect(shape.x).toBeCloseTo(ours.x, 9)
      expect(shape.y).toBeCloseTo(ours.y, 9)
    })
    added.patterns.forEach((pattern, index) => {
      const ours = layoutSnapshot.patterns[index]
      expect(pattern.groupId).toBe(ours.groupId)
      expect(pattern.axes).toEqual(ours.axes)
      // Each repeats its own bin's pocket.
      const source = added.shapes.findIndex((shape) => shape.id === pattern.sourceId)
      expect(layoutSnapshot.shapes[source].id).toBe(ours.sourceId)
    })
  })
})
