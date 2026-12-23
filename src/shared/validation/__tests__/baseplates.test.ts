import { describe, expect, it } from 'vitest'
import { createEmptyProject, type ProjectData } from '../../types/project'
import { BASEPLATE_LIMITS, NO_PADDING, type LayoutBaseplateData } from '../../baseplates'
import { bringUpToDate } from '../migrations'
import { repairProject, validateProject } from '../project-validator'

/** A plate with every part of the format in use. */
function plate(overrides: Record<string, unknown> = {}): LayoutBaseplateData {
  return {
    id: 'plate',
    name: 'Baseplate 1',
    x: 0,
    y: 84,
    widthUnits: 4,
    depthUnits: 2,
    padding: { left: 0, right: 2.5, front: 0, back: 15.5 },
    features: [
      { type: 'magnetHoles', diameter: 6.5, depth: 2.4 },
      { type: 'drawerScrewHoles', diameter: 3.5, headDiameter: 7, cells: 'alternate' },
      { type: 'binScrewHoles', diameter: 3 }
    ],
    cuts: { x: [2], y: [1] },
    ...overrides
  } as LayoutBaseplateData
}

function withLayout(layout: Record<string, unknown>): ProjectData {
  const project = createEmptyProject()
  return {
    ...project,
    layoutSnapshot: { ...project.layoutSnapshot, ...layout }
  } as ProjectData
}

const errorsOf = (project: unknown): Array<{ field: string; message: string }> =>
  validateProject(project).errors.map(({ field, message }) => ({ field, message }))

describe('a project of format 0.10.0', () => {
  /** A project as 0.10.0 wrote it: none of the parts 0.11.0 adds. */
  function old(): Record<string, unknown> {
    const project = structuredClone(createEmptyProject()) as unknown as Record<string, unknown>
    const layout = project.layoutSnapshot as Record<string, unknown>
    delete project.baseplates
    delete layout.baseplates
    delete (layout.gridConfig as Record<string, unknown>).origin
    return { ...project, schemaVersion: '0.10.0' }
  }

  it('opens with no baseplates, the grid at the canvas origin and contents set to move', () => {
    const file = old()
    const before = structuredClone(file)
    const result = bringUpToDate(file)
    expect(result.ok).toBe(true)
    const project = (result as { project: ProjectData }).project
    expect(project.layoutSnapshot.baseplates).toEqual([])
    expect(project.layoutSnapshot.gridConfig.origin).toEqual({ x: 0, y: 0 })
    expect(project.layoutSnapshot).not.toHaveProperty('drawer')
    expect(project.baseplates).toEqual({ moveContents: true })
    expect(errorsOf(project)).toEqual([])
    expect(repairProject(project)).toBe(project)
    expect(file, 'what was read is not changed').toEqual(before)
  })

  it('is left for validation to refuse when its layout or grid is missing', () => {
    for (const layoutSnapshot of [undefined, null, 'text', { gridConfig: 5 }]) {
      const result = bringUpToDate({ ...old(), layoutSnapshot })
      expect(result.ok).toBe(true)
      expect(validateProject((result as { project: unknown }).project).valid).toBe(false)
    }
  })
})

describe('baseplates in a project file', () => {
  it('may use every part of the format', () => {
    const project = withLayout({
      baseplates: [plate(), plate({ id: 'plain', name: undefined, features: [], cuts: undefined })],
      drawer: { x: -10, y: 90, width: 300, depth: 200, clearance: 0.5 },
      gridConfig: { size: 42, enabled: true, visible: true, origin: { x: 3, y: -5.5 } }
    })
    expect(errorsOf(project)).toEqual([])
    expect(errorsOf({ ...project, baseplates: { moveContents: false } })).toEqual([])
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['no id', { id: '' }, 'id'],
    ['a name that is not text', { name: 5 }, 'name'],
    ['a position that is not a number', { x: '0' }, 'x'],
    ['part of a cell', { widthUnits: 2.5 }, 'widthUnits'],
    ['no cells', { depthUnits: 0 }, 'depthUnits'],
    ['more cells than anyone could build', { widthUnits: 101 }, 'widthUnits'],
    ['cells without end', { depthUnits: 1e308 }, 'depthUnits'],
    ['a place past the limit', { x: -100_001 }, 'x'],
    ['a place without end', { y: 1e308 }, 'y'],
    ['padding past the limit', { padding: { ...NO_PADDING, back: 1001 } }, 'padding.back'],
    ['no padding', { padding: undefined }, 'padding'],
    ['padding below 0', { padding: { left: -1, right: 0, front: 0, back: 0 } }, 'padding.left'],
    ['padding on three sides', { padding: { left: 1, right: 0, front: 0 } }, 'padding.back'],
    ['no list of features', { features: undefined }, 'features'],
    ['a feature that is not an object', { features: ['magnetHoles'] }, 'features[0]'],
    ['an unknown feature', { features: [{ type: 'weights' }] }, 'features[0].type'],
    [
      'a feature named like an object part',
      { features: [{ type: 'toString' }] },
      'features[0].type'
    ],
    ['a hole with no size', { features: [{ type: 'binScrewHoles' }] }, 'features[0].diameter'],
    [
      'a hole of no size',
      { features: [{ type: 'magnetHoles', diameter: 0, depth: 2 }] },
      'features[0].diameter'
    ],
    [
      'screw holes in cells it does not know',
      { features: [{ type: 'drawerScrewHoles', diameter: 3, headDiameter: 6, cells: 'odd' }] },
      'features[0].cells'
    ],
    [
      'the same feature twice',
      {
        features: [
          { type: 'binScrewHoles', diameter: 3 },
          { type: 'binScrewHoles', diameter: 4 }
        ]
      },
      'features[1].type'
    ],
    ['cuts that are not lists', { cuts: { x: 2, y: [] } }, 'cuts.x'],
    ['a cut at the edge', { cuts: { x: [4], y: [] } }, 'cuts.x'],
    ['a cut through a cell', { cuts: { x: [], y: [0.5] } }, 'cuts.y'],
    ['cuts out of order', { cuts: { x: [3, 1], y: [] } }, 'cuts.x'],
    ['the same cut twice', { cuts: { x: [1, 1], y: [] } }, 'cuts.x']
  ])('are refused with %s, naming the part', (_what, overrides, part) => {
    const errors = errorsOf(withLayout({ baseplates: [plate(overrides)] }))
    expect(errors.map((e) => e.field)).toContain(`layoutSnapshot.baseplates[0].${part}`)
  })

  it('may be as large and as far off as the limits, and a message gives the limit passed', () => {
    const { cells, position, padding } = BASEPLATE_LIMITS
    const largest = plate({
      x: -position,
      y: position,
      widthUnits: cells,
      depthUnits: cells,
      padding: { left: padding, right: padding, front: padding, back: padding }
    })
    expect(errorsOf(withLayout({ baseplates: [largest] }))).toEqual([])
    const over = { ...largest, widthUnits: 1e12, x: 1e308 }
    expect(errorsOf(withLayout({ baseplates: [over] }))).toEqual([
      {
        field: 'layoutSnapshot.baseplates[0].x',
        message: 'x must be a number from -100,000 to 100,000, not 1e+308'
      },
      {
        field: 'layoutSnapshot.baseplates[0].widthUnits',
        message: 'widthUnits must be a whole number from 1 to 100, not 1,000,000,000,000'
      }
    ])
  })

  it('are refused when the list is missing, or holds something else', () => {
    expect(errorsOf(withLayout({ baseplates: undefined }))).toEqual([
      { field: 'layoutSnapshot.baseplates', message: 'baseplates must be a list' }
    ])
    expect(errorsOf(withLayout({ baseplates: [null] }))).toEqual([
      { field: 'layoutSnapshot.baseplates[0]', message: 'A baseplate must be an object' }
    ])
  })

  it('share one set of ids with bins, shapes and patterns', () => {
    const errors = errorsOf(withLayout({ baseplates: [plate(), plate()] }))
    expect(errors).toEqual([
      { field: 'layoutSnapshot.baseplates[1].id', message: 'Duplicate id: plate' }
    ])
  })

  it.each<[string, unknown, string]>([
    ['a drawer that is not an object', 300, 'drawer'],
    ['no width', { x: 0, y: 0, depth: 1, clearance: 0 }, 'drawer.width'],
    ['no room', { x: 0, y: 0, width: 5, depth: 0, clearance: 0 }, 'drawer.depth'],
    ['clearance below 0', { x: 0, y: 0, width: 5, depth: 5, clearance: -1 }, 'drawer.clearance']
  ])('are refused with a drawer that has %s', (_what, drawer, part) => {
    const errors = errorsOf(withLayout({ drawer }))
    expect(errors.map((e) => e.field)).toEqual([`layoutSnapshot.${part}`])
  })

  it('are refused with a grid origin or settings that cannot be read', () => {
    const grid = { size: 42, enabled: true, visible: true }
    for (const origin of [undefined, null, 5, { x: 1 }]) {
      const errors = errorsOf(withLayout({ gridConfig: { ...grid, origin } }))
      expect(errors.map((e) => e.field)).toEqual(['layoutSnapshot.gridConfig.origin'])
    }
    const without: Partial<ProjectData> = createEmptyProject()
    delete without.baseplates
    expect(errorsOf(without).map((e) => e.field)).toEqual(['baseplates'])
    for (const baseplates of [null, 5, {}, { moveContents: 'yes' }]) {
      expect(errorsOf({ ...createEmptyProject(), baseplates })).toHaveLength(1)
    }
  })
})
