import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '../../types/project'
import type { LayoutGroupData, LayoutPatternData, LayoutShapeData, ProjectData } from '../../types/project' // prettier-ignore
import { repairLayout, repairProject, validateProject } from '../project-validator'

/** A 4×2 bin, 168 by 84, its lower-left corner at 42, 126. */
const bin = (rotation: number, more: Partial<LayoutGroupData> = {}): LayoutGroupData => ({
  id: 'bin',
  x: 42,
  y: 126,
  width: 168,
  height: 84,
  rotation,
  childIds: [],
  style: { fill: '', stroke: '', strokeWidth: 1 },
  metadata: { widthUnits: 4, depthUnits: 2, heightUnits: 3, hasLip: true },
  ...more
})

const shape = (id: string, more: Partial<LayoutShapeData> = {}): LayoutShapeData => ({
  id,
  type: 'rect',
  x: 30,
  y: -12,
  width: 20,
  height: 8,
  rotation: 0,
  fill: '',
  stroke: '',
  strokeWidth: 1,
  groupId: 'bin',
  ...more
})

const pattern = (id: string, sourceId: string, groupId: string | null): LayoutPatternData => ({
  id,
  sourceId,
  groupId,
  axes: [
    { direction: { x: 1, y: 0 }, count: 3, spacing: { mode: 'pitch', value: 2, measure: 'gap' } },
    { direction: { x: 0, y: -1 }, count: 2, spacing: { mode: 'array', values: [0, 1], measure: 'gap' } } // prettier-ignore
  ]
})

function projectWith(
  groups: LayoutGroupData[],
  shapes: LayoutShapeData[] = [],
  patterns: LayoutPatternData[] = []
): ProjectData {
  const project = createEmptyProject()
  const listed = groups.map((group) => ({
    ...group,
    childIds: shapes.filter(({ groupId }) => groupId === group.id).map(({ id }) => id)
  }))
  return {
    ...project,
    layoutSnapshot: { ...project.layoutSnapshot, groups: listed, shapes, patterns }
  }
}

const layoutWith = (...parts: Parameters<typeof projectWith>): ProjectData['layoutSnapshot'] =>
  projectWith(...parts).layoutSnapshot

describe('a file with a bin saved upside down', () => {
  it.each([-180, 180, 540, 180.000001, -179.999999])('opens with the bin at %d upright', (turn) => {
    const project = projectWith([bin(turn)], [shape('a')])
    expect(validateProject(project).errors).toEqual([])
    const { groups, shapes } = repairProject(project).layoutSnapshot
    // Turned about its middle, the bin covers the same squares.
    expect(groups).toEqual([bin(0, { childIds: ['a'] })])
    expect(shapes).toEqual([shape('a', { x: -30, y: 12 })])
    // The file as read is left alone.
    expect(project.layoutSnapshot.groups[0].rotation).toBe(turn)
  })

  it('turns every kind of shape in the bin, and no other', () => {
    const shapes = [
      shape('rect', { rotation: 30 }),
      shape('circle', { type: 'circle', radiusX: 4, radiusY: 2, rotation: 10 }),
      shape('polygon', { type: 'polygon', rotation: 20, points: [] }),
      shape('path', { type: 'svgPath', rotation: 270, pathData: 'M0 0H4V3Z', scaleX: 2 }),
      shape('mesh', { type: 'meshImport', meshRef: 'part' }),
      shape('middle', { x: 0, y: 0 }),
      shape('loose', { groupId: null }),
      shape('elsewhere', { groupId: 'upright' })
    ]
    const groups = [bin(-180), bin(0, { id: 'upright', x: 420 })]
    const { shapes: turned } = repairLayout(layoutWith(groups, shapes))
    // Half a turn leaves a rectangle or an ellipse as it was: only its place changes.
    expect(turned.map(({ id, x, y, rotation }) => [id, x, y, rotation])).toEqual([
      ['rect', -30, 12, 30],
      ['circle', -30, 12, 10],
      ['polygon', -30, 12, 200],
      ['path', -30, 12, 90],
      ['mesh', -30, 12, 180],
      ['middle', 0, 0, 0],
      ['loose', 30, -12, 0],
      ['elsewhere', 30, -12, 0]
    ])
    expect(turned[3]).toEqual({ ...shapes[3], x: -30, y: 12, rotation: 90 })
  })

  it('turns the dividers of a hollow bin', () => {
    const divider = shape('d', { type: 'divider', length: 20, thickness: 1.2, rotation: 90 })
    const hollow = bin(-180, { metadata: { ...bin(0).metadata, hollow: true } })
    expect(repairLayout(layoutWith([hollow], [divider])).shapes).toEqual([
      { ...divider, x: -30, y: 12 }
    ])
  })

  it('turns the patterns of its pockets at every level, but not one that repeats the bin', () => {
    const patterns = [
      pattern('inner', 'a', 'bin'),
      pattern('outer', 'inner', 'bin'),
      pattern('bins', 'bin', null),
      pattern('elsewhere', 'b', 'upright')
    ]
    const shapes = [shape('a'), shape('b', { groupId: 'upright' })]
    const groups = [bin(-180), bin(0, { id: 'upright', x: 420 })]
    const turned = repairLayout(layoutWith(groups, shapes, patterns)).patterns
    const ways = turned.map(({ axes }) => axes.map(({ direction }) => [direction.x, direction.y]))
    const kept = [[1, 0], [0, -1]] // prettier-ignore
    const opposite = [[-1, 0], [0, 1]] // prettier-ignore
    expect(ways).toEqual([opposite, opposite, kept, kept])
    expect(turned[0].axes.map(({ spacing }) => spacing)).toEqual(
      patterns[0].axes.map(({ spacing }) => spacing)
    )
  })

  it('turns the bin once, and leaves a file without one as it is', () => {
    const turned = layoutWith([bin(-180)], [shape('a')], [pattern('p', 'a', 'bin')])
    const once = repairLayout(turned)
    expect(repairLayout(once)).toBe(once)
    const upright = layoutWith([bin(0)], [shape('a')], [pattern('p', 'a', 'bin')])
    expect(repairLayout(upright)).toBe(upright)
  })

  it('takes a whole turn for no turn', () => {
    const { groups, shapes } = repairLayout(layoutWith([bin(360)], [shape('a')]))
    expect(groups[0].rotation).toBe(0)
    expect(shapes).toEqual([shape('a')])
  })
})

describe('a file with a bin at any other angle', () => {
  it.each([45, 90, -90, 270, 179])('is refused at %d, saying what to change', (turn) => {
    const { errors } = validateProject(projectWith([bin(0), bin(turn, { id: 'b', x: 420 })]))
    expect(errors).toEqual([
      {
        field: 'layoutSnapshot.groups[1].rotation',
        message: `A bin can't be turned. Set its rotation to 0, not ${turn}`,
        value: turn
      }
    ])
  })
})
