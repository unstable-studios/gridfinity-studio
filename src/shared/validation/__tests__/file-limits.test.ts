import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../../types/project'
import { bringUpToDate } from '../migrations'
import { numberText } from '../../file-limits'
import { repairProject, validateProject } from '../project-validator'

/** How far each number in a project file can go, and that what people have made still opens. */

type Json = Record<string, unknown>

/** A project with one of everything a file has numbers in. */
function fullProject(): Json {
  const project = createEmptyProject('Everything')
  const look = { rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1, groupId: 'bin' }
  const pocket = { depth: 8, clearance: 0.25, edge: { style: 'chamfer', size: 1 } }
  const at = { ...look, x: 5, y: 5, metadata: { pocket } }
  return JSON.parse(
    JSON.stringify({
      ...project,
      gridfinity: { ...project.gridfinity, newBin: { heightUnits: 3, hasLip: true } },
      layoutSnapshot: {
        ...project.layoutSnapshot,
        shapes: [
          { ...at, id: 'rect', type: 'rect', width: 20, height: 12, cornerRadius: 1 },
          { ...at, id: 'ellipse', type: 'circle', radiusX: 5, radiusY: 3 },
          { ...at, id: 'corner', type: 'polygon', points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }] }, // prettier-ignore
          { ...at, id: 'path', type: 'svgPath', pathData: 'M0 0H5V5Z', scaleX: 1, scaleY: 1 },
          { ...look, id: 'wall', groupId: 'tray', type: 'divider', x: 0, y: 0, length: 20, thickness: 1 } // prettier-ignore
        ],
        groups: ['bin', 'tray'].map((id, i) => ({
          id,
          x: i * 126,
          y: 0,
          width: 126,
          height: 84,
          rotation: 0,
          childIds: id === 'tray' ? ['wall'] : ['rect', 'ellipse', 'corner', 'path'],
          style: { fill: '#fff', stroke: '#000', strokeWidth: 1, cornerRadius: 4 },
          metadata: { widthUnits: 3, depthUnits: 2, heightUnits: 3, hasLip: true, hollow: i === 1 }
        })),
        patterns: [
          {
            id: 'row',
            sourceId: 'rect',
            groupId: 'bin',
            axes: [
              { direction: { x: 1, y: 0 }, count: 2, spacing: { mode: 'pitch', value: 25, measure: 'center' } }, // prettier-ignore
              { direction: { x: 0, y: 1 }, count: 2, spacing: { mode: 'array', values: [0, 15], measure: 'offset' } } // prettier-ignore
            ]
          }
        ],
        baseplates: [
          {
            id: 'plate',
            x: 0,
            y: 0,
            widthUnits: 4,
            depthUnits: 2,
            padding: { left: 0, right: 5, front: 0, back: 0 },
            features: [
              { type: 'magnetHoles', diameter: 6.5, depth: 2.4 },
              { type: 'drawerScrewHoles', diameter: 3, headDiameter: 6, cells: 'all' },
              { type: 'binScrewHoles', diameter: 3 }
            ],
            cuts: { x: [2], y: [1] }
          }
        ],
        drawer: { x: 0, y: 0, width: 300, depth: 200, clearance: 1 }
      }
    })
  ) as Json
}

/** The path to every number in `value`, such as `layoutSnapshot.shapes.0.x`. */
function numbersIn(value: unknown, path = ''): string[] {
  if (typeof value === 'number') return [path]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) =>
    numbersIn(inner, path ? `${path}.${key}` : key)
  )
}

/** The full project with another value at `path`, as it comes out of a file. */
function withNumber(path: string, value: number): Json {
  const project = fullProject()
  const keys = path.split('.')
  const last = keys.pop()!
  const holder = keys.reduce((at, key) => at[key] as Json, project)
  holder[last] = value
  return project
}

const messages = (project: unknown): string[] =>
  validateProject(project).errors.map(({ field, message }) => `${field}: ${message}`)

/** Set by `repairLayout`, whatever they are: a list's count, and the place of its source. */
const REPLACED = ['count', 'spacing.values.0'].map(
  (name) => `layoutSnapshot.patterns.0.axes.1.${name}`
)
const NUMBERS = numbersIn(fullProject()).filter((path) => !REPLACED.includes(path))

describe('the numbers in a project file', () => {
  it('are sound in the project these tests change', () => {
    expect(messages(fullProject())).toEqual([])
    expect(NUMBERS.length).toBeGreaterThan(70)
  })

  // 1e999 in a file is read as Infinity. JSON has no way to write NaN.
  it.each(NUMBERS)('has a limit for %s', (path) => {
    for (const value of [1e300, Infinity, NaN]) {
      const found = messages(withNumber(path, value))
      expect(found, `${value}`).not.toEqual([])
    }
  })

  const g = 'gridfinity'
  it.each([
    [`${g}.baseUnit`, [1e-9, 0, -42, 1e6], 'Base unit must be from 1 to 100,000 mm'],
    [`${g}.gridSpacing`, [1e-9, 1e6], 'Grid spacing must be from 1 to 100,000 mm'],
    [`${g}.unitHeight`, [1e-9, 0, -7, 1e6], 'Unit height must be from 0.01 to 100,000 mm'],
    [`${g}.tolerance`, [-1e9, 101], 'Tolerance must be from -100 to 100 mm'],
    [`${g}.magnetHoles.diameter`, [-1, 1e6], 'Magnet hole diameter must be from 0 to 1,000 mm'],
    [`${g}.screwHoles.depth`, [-1, 1e6], 'Screw hole depth must be from 0 to 1,000 mm']
  ])('names %s and its limit', (path, values, message) => {
    for (const value of values) {
      const unit = `${numberText(value)} mm`
      const found = messages(withNumber(path, value))
      expect(found, `${value}`).toEqual([`${path}: ${message}, not ${unit}`])
    }
  })

  it.each([
    [1e-9, '1e-9'],
    [0.5, '0.5'],
    [0, '0'],
    [-500, '-500'],
    [1234567.25, '1,234,567.25'],
    [1e300, '1e+300'],
    [Infinity, 'Infinity']
  ])('writes %d as %s', (value, text) => {
    expect(numberText(value)).toBe(text)
  })

  it('names a number in the layout, where it is, and its limit', () => {
    const far = 'must be from -1,000,000,000,000 to 1,000,000,000,000'
    expect(messages(withNumber('layoutSnapshot.shapes.1.radiusX', 1e13))).toEqual([
      `layoutSnapshot.shapes[1].radiusX: radiusX ${far} mm, not 10,000,000,000,000 mm`
    ])
    expect(messages(withNumber('layoutSnapshot.shapes.0.metadata.pocket.depth', -1e13))).toEqual([
      `layoutSnapshot.shapes[0].metadata.pocket.depth: depth ${far} mm, not -10,000,000,000,000 mm`
    ])
    expect(messages(withNumber('layoutSnapshot.shapes.0.rotation', 1e13))).toEqual([
      `layoutSnapshot.shapes[0].rotation: rotation ${far}, not 10,000,000,000,000`
    ])
  })
})

describe('a file made with a released version', () => {
  /** What the settings, which take any number, could sensibly be given. */
  it.each([
    ['baseUnit', [1, 1.65, 4.2, 10, 21, 25, 50, 100, 1000]],
    ['gridSpacing', [1.65, 42, 1000]],
    ['unitHeight', [0.1, 0.2756, 0.7, 1, 3.5, 7, 100]],
    ['tolerance', [-1, -0.1, 0, 0.05, 0.25, 0.5, 5, 21]]
  ])('opens with any %s it can have', (field, values) => {
    for (const value of values) {
      expect(messages(withNumber(`gridfinity.${field}`, value)), `${value}`).toEqual([])
    }
  })

  // From 1.7.0, the first with this format, until 1.33.0 these fields had no upper limit.
  it.each([
    ['groups.0.metadata.widthUnits', 5000],
    ['groups.0.metadata.heightUnits', 1e9],
    ['groups.0.x', -5_000_000],
    ['shapes.0.x', 250_000],
    ['shapes.0.width', 0.1],
    ['shapes.0.width', 1e6],
    ['shapes.0.rotation', -720],
    ['shapes.0.metadata.pocket.depth', 0.1],
    ['shapes.0.metadata.pocket.depth', 5000],
    ['shapes.0.metadata.pocket.clearance', 0],
    ['patterns.0.axes.0.spacing.value', 0.1],
    ['patterns.0.axes.0.spacing.value', 100_000]
  ])('opens with %s at %d', (path, value) => {
    expect(messages(withNumber(`layoutSnapshot.${path}`, value))).toEqual([])
  })

  it('is not changed by being opened', () => {
    const project = withNumber('gridfinity.baseUnit', 1.65)
    const layout = project.layoutSnapshot as Json
    // 0.5.0 had no patterns and no baseplates.
    delete layout.patterns
    delete layout.baseplates
    delete layout.drawer
    delete project.baseplates
    project.schemaVersion = '0.5.0'
    const before = structuredClone(project)
    const opened = bringUpToDate(project)
    if (!opened.ok) throw new Error(opened.reason)
    expect(messages(opened.project)).toEqual([])
    const kept = repairProject(opened.project as never)
    expect(kept).toBe(opened.project)
    expect(kept.gridfinity).toEqual(before.gridfinity)
    expect(kept.layoutSnapshot).toMatchObject(before.layoutSnapshot as Json)
  })
})
