/**
 * @vitest-environment jsdom
 *
 * The space a new project starts with and the baseplate that fills it, against what Set size and
 * Fill space make on a real engine.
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate, LayoutSnapshot } from '@/layout-engine/types'
import { createEmptyProject } from '../../../../shared/types/project'
import type { LayoutSnapshotData } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'
import { fillDrawer, newDrawer } from '../drawer'
import type { DrawerAlign } from '../drawer'
import { NO_SIZE_TO_FILL, planSpace, withSpace } from '../new-project-space'

const CENTERED: DrawerAlign = { across: 'center', deep: 'middle' }
const ACROSS = ['left', 'center', 'right'] as const
const DEEP = ['front', 'middle', 'back'] as const
const ALIGNS: DrawerAlign[] = ACROSS.flatMap((across) => DEEP.map((deep) => ({ across, deep })))

/** An empty project's layout at this base unit, as New project has it before the space. */
function emptyLayout(unit: number): LayoutSnapshotData {
  const { layoutSnapshot } = createEmptyProject()
  return { ...layoutSnapshot, gridConfig: { ...layoutSnapshot.gridConfig, size: unit } }
}

/** A baseplate whatever its id, which is new each time one is made. */
const anyId = (plate: LayoutBaseplate): LayoutBaseplate => ({ ...plate, id: '' })

describe('the space New project is given', () => {
  it('is the one Set size adds, at the size typed', () => {
    const { drawer } = planSpace({ width: 250, depth: 180.5 }, CENTERED, 42)

    expect(drawer).toEqual({ ...newDrawer([], 42), width: 250, depth: 180.5 })
    expect(drawer).toMatchObject({ x: 0, y: 0, clearance: 0.5 })
  })

  it('says what fills 400 × 300 mm at 42 mm', () => {
    const plan = planSpace({ width: 400, depth: 300 }, CENTERED, 42)

    expect(plan.baseplate).toMatchObject({ widthUnits: 9, depthUnits: 7 })
    expect(plan.fillLine).toBe('A 9×7 baseplate fits, centered in the space.')
  })

  it.each<[DrawerAlign, string]>([
    [{ across: 'left', deep: 'front' }, 'at the front left of the space'],
    [{ across: 'right', deep: 'back' }, 'at the back right of the space'],
    [{ across: 'center', deep: 'front' }, 'at the front of the space'],
    [{ across: 'center', deep: 'back' }, 'at the back of the space'],
    [{ across: 'left', deep: 'middle' }, 'at the left of the space'],
    [{ across: 'right', deep: 'middle' }, 'at the right of the space'],
    [CENTERED, 'centered in the space']
  ])('says where the baseplate goes for %o', (align, place) => {
    const { fillLine } = planSpace({ width: 400, depth: 300 }, align, 42)

    expect(fillLine).toBe(`A 9×7 baseplate fits, ${place}.`)
  })

  it('counts the cells of the base unit it is given', () => {
    // 399 × 299 mm less the clearance: 7 × 5 cells of 50 mm, and 15 × 11 of 25.4 mm.
    expect(planSpace({ width: 400, depth: 300 }, CENTERED, 50).fillLine).toBe(
      'A 7×5 baseplate fits, centered in the space.'
    )
    expect(planSpace({ width: 400, depth: 300 }, CENTERED, 25.4).fillLine).toBe(
      'A 15×11 baseplate fits, centered in the space.'
    )
  })

  it('has no baseplate for a space smaller than a cell, and says what to change', () => {
    const plan = planSpace({ width: 400, depth: 42.9 }, CENTERED, 42)

    expect(plan.baseplate).toBeNull()
    expect(plan.fillLine).toBe('No 42 mm cell fits in the space. Make the space larger to fill it.')
    // A cell fits once its side and the clearance on both sides do.
    expect(planSpace({ width: 400, depth: 43 }, CENTERED, 42).baseplate).not.toBeNull()
  })

  it('has a line for when there is no size yet, which asks for one', () => {
    expect(NO_SIZE_TO_FILL).toBe('Enter a width and a depth to fill it.')
  })
})

describe('the layout a new project starts with', () => {
  let engine: LayoutEngine

  beforeEach(() => {
    engine = createLayoutEngine()
    engine.mount(document.body.appendChild(document.createElement('div')))
  })
  afterEach(() => {
    engine.dispose()
    document.body.replaceChildren()
  })

  it('has the space alone when no baseplate is asked for', () => {
    const empty = emptyLayout(42)
    const layout = withSpace(empty, { width: 400, depth: 300, fill: false, align: CENTERED })

    expect(layout).toEqual({
      ...empty,
      drawer: { x: 0, y: 0, width: 400, depth: 300, clearance: 0.5 }
    })
  })

  it('has the space alone when a baseplate is asked for and no cell fits', () => {
    const layout = withSpace(emptyLayout(42), {
      width: 30,
      depth: 300,
      fill: true,
      align: CENTERED
    })

    expect(layout.drawer).toMatchObject({ width: 30, depth: 300 })
    expect(layout.baseplates).toEqual([])
    expect(layout.gridConfig.origin).toEqual({ x: 0, y: 0 })
  })

  it('has one 9×7 baseplate in 400 × 300 mm at 42 mm, with nothing else in it', () => {
    const layout = withSpace(emptyLayout(42), {
      width: 400,
      depth: 300,
      fill: true,
      align: CENTERED
    })

    expect(layout.baseplates).toHaveLength(1)
    expect(layout.baseplates[0]).toMatchObject({
      name: 'Baseplate 1',
      widthUnits: 9,
      depthUnits: 7,
      features: []
    })
    expect(layout.groups).toEqual([])
    expect(layout.shapes).toEqual([])
  })

  it('is what Set size and Fill space make, at every alignment and base unit', () => {
    const sizes = [
      { width: 400, depth: 300 },
      { width: 517.5, depth: 233 },
      { width: 84.9, depth: 1200 }
    ]
    for (const unit of [42, 25.4, 50]) {
      for (const align of ALIGNS) {
        for (const size of sizes) {
          // In the window: a project with no size, Set size at this size, then Fill space.
          engine.loadSnapshot(emptyLayout(unit) as unknown as LayoutSnapshot)
          engine.setDrawer(newDrawer(engine.getAllBaseplates(), unit, size))
          fillDrawer(engine, align)
          const inWindow = engine.toSnapshot()

          const plan = planSpace(size, align, unit)
          const layout = withSpace(emptyLayout(unit), { ...size, fill: true, align })
          const where = `${size.width} × ${size.depth} at ${unit}, ${align.across} ${align.deep}`

          expect(layout.drawer, where).toEqual(inWindow.drawer)
          expect(layout.baseplates.map(anyId), where).toEqual(inWindow.baseplates.map(anyId))
          expect(layout.gridConfig, where).toEqual(inWindow.gridConfig)
          // The line names the baseplate that is made.
          const [made] = layout.baseplates
          expect(plan.fillLine, where).toContain(`A ${made.widthUnits}×${made.depthUnits} `)
        }
      }
    }
  }, 30_000)

  it('is a layout a project file may hold, and the engine reads back as it is', () => {
    const project = createEmptyProject()
    for (const align of ALIGNS) {
      const layoutSnapshot = withSpace(emptyLayout(42), {
        width: 400,
        depth: 300,
        fill: true,
        align
      })
      expect(validateProject({ ...project, layoutSnapshot }).errors).toEqual([])

      engine.loadSnapshot(layoutSnapshot as unknown as LayoutSnapshot)
      const read = engine.toSnapshot()
      expect(read.drawer).toEqual(layoutSnapshot.drawer)
      expect(read.baseplates).toEqual(layoutSnapshot.baseplates)
      expect(read.gridConfig).toEqual(layoutSnapshot.gridConfig)
      expect(engine.getSelectedIds()).toEqual([])
    }
  })
})
