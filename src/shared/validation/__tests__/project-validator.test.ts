import { describe, it, expect } from 'vitest'
import {
  ProjectValidator,
  repairProject,
  repairLayout,
  validateProject
} from '../project-validator'
import {
  createEmptyProject,
  newBinDefaults,
  type LayoutGroupData,
  type LayoutShapeData,
  type ProjectData
} from '../../types/project'
import { DRAWER_ID } from '../../baseplates'
import { dividerEnds } from '../../dividers'

// ─── Helpers ────────────────────────────────────────────────────────

function projectWith(overrides: Partial<ProjectData>): ProjectData {
  return { ...createEmptyProject('Test'), ...overrides }
}

// ─── Tests ──────────────────────────────────────────────────────────

describe('ProjectValidator', () => {
  describe('empty project baseline', () => {
    it('accepts a valid empty project', () => {
      const result = ProjectValidator.validate(createEmptyProject())
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it('exports a convenience function', () => {
      const result = validateProject(createEmptyProject())
      expect(result.valid).toBe(true)
    })
  })

  describe('required fields', () => {
    it('rejects null', () => {
      const result = ProjectValidator.validate(null)
      expect(result.valid).toBe(false)
    })

    it('rejects empty object', () => {
      const result = ProjectValidator.validate({})
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.message.includes('Missing required field'))).toBe(true)
    })

    it('requires schemaVersion, settings, gridfinity, layoutSnapshot', () => {
      const result = ProjectValidator.validate({})
      const missing = result.errors.map((e) => e.field)
      expect(missing).toContain('schemaVersion')
      expect(missing).toContain('settings')
      expect(missing).toContain('gridfinity')
      expect(missing).toContain('layoutSnapshot')
    })
  })

  describe('schema version', () => {
    it('rejects non-semver schema version', () => {
      const result = ProjectValidator.validate(projectWith({ schemaVersion: 'not-a-version' }))
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'schemaVersion')).toBe(true)
    })

    it('rejects a version that is missing, empty or not text', () => {
      // Such a file used to open, and would then skip every conversion.
      for (const schemaVersion of [
        '',
        null,
        undefined,
        0,
        5,
        false,
        '0.5',
        'v0.5.0',
        '0.6.0-beta.1'
      ]) {
        const result = validateProject({ ...createEmptyProject(), schemaVersion })
        expect(result.valid, String(schemaVersion)).toBe(false)
        expect(result.errors.map((e) => e.field)).toContain('schemaVersion')
      }
    })

    it('accepts valid semver schema version', () => {
      const result = ProjectValidator.validate(createEmptyProject())
      expect(result.valid).toBe(true)
    })
  })

  describe('settings validation', () => {
    it('rejects empty project name', () => {
      const project = createEmptyProject()
      project.settings.name = ''
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'settings.name')).toBe(true)
    })

    it('rejects invalid units', () => {
      const result = ProjectValidator.validate(
        projectWith({
          settings: {
            name: 'Test',
            createdAt: new Date().toISOString(),
            modifiedAt: new Date().toISOString(),
            units: 'ft' as 'mm'
          }
        })
      )
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'settings.units')).toBe(true)
    })
  })

  describe('gridfinity config', () => {
    it('rejects negative baseUnit', () => {
      const project = createEmptyProject()
      project.gridfinity.baseUnit = -1
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'gridfinity.baseUnit')).toBe(true)
    })

    it('rejects non-boolean magnet hole enabled', () => {
      const project = createEmptyProject()
      ;(project.gridfinity.magnetHoles as Record<string, unknown>).enabled = 'yes'
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'gridfinity.magnetHoles.enabled')).toBe(true)
    })

    it('accepts a project with no defaults for new bins, as older files have none', () => {
      const project = createEmptyProject()
      expect('newBin' in project.gridfinity).toBe(false)
      expect(ProjectValidator.validate(project).valid).toBe(true)
    })

    it('accepts defaults for new bins', () => {
      const project = createEmptyProject()
      project.gridfinity.newBin = { heightUnits: 6, hasLip: false }
      expect(ProjectValidator.validate(project).valid).toBe(true)
    })

    it.each([0, -2, 2.5, '3', null])('rejects a new-bin height of %s', (heightUnits) => {
      const project = createEmptyProject()
      ;(project.gridfinity as Record<string, unknown>).newBin = { heightUnits, hasLip: true }
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'gridfinity.newBin.heightUnits')).toBe(true)
    })

    it('rejects a new-bin lip that is not on or off', () => {
      const project = createEmptyProject()
      ;(project.gridfinity as Record<string, unknown>).newBin = { heightUnits: 3, hasLip: 'yes' }
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'gridfinity.newBin.hasLip')).toBe(true)
    })

    it('rejects new-bin defaults that are not an object', () => {
      const project = createEmptyProject()
      ;(project.gridfinity as Record<string, unknown>).newBin = 3
      const result = ProjectValidator.validate(project)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.field === 'gridfinity.newBin')).toBe(true)
    })
  })

  it('starts new bins no higher than the size limit, whatever the project says', () => {
    const newBin = { heightUnits: 1e12, hasLip: false }
    expect(newBinDefaults({ newBin })).toEqual({ heightUnits: 1000, hasLip: false })
  })

  describe('a new project', () => {
    it('starts with the settings it is given, as its own copy', () => {
      const mine = {
        ...structuredClone(createEmptyProject().gridfinity),
        baseUnit: 50,
        gridSpacing: 50,
        newBin: { heightUnits: 6, hasLip: false }
      }
      const project = createEmptyProject('Mine', mine)
      expect(project.gridfinity).toEqual(mine)
      expect(project.gridfinity).not.toBe(mine)
      expect(project.gridfinity.magnetHoles).not.toBe(mine.magnetHoles)
      expect(project.layoutSnapshot.gridConfig.size).toBe(50)
      expect(ProjectValidator.validate(project).valid).toBe(true)
    })
  })

  describe('empty or missing sections', () => {
    it('rejects a section that is present but holds nothing', () => {
      for (const field of ['settings', 'gridfinity', 'layoutSnapshot'] as const) {
        const result = validateProject({ ...createEmptyProject(), [field]: null })
        expect(result.valid, field).toBe(false)
        expect(result.errors.map((e) => e.field)).toContain(field)
      }
    })
  })

  describe('layout', () => {
    const bin = (overrides: Partial<LayoutGroupData> = {}): LayoutGroupData => ({
      id: 'bin',
      x: 0,
      y: 0,
      width: 84,
      height: 42,
      rotation: 0,
      childIds: ['rect'],
      style: { fill: '#fff', stroke: '#000', strokeWidth: 1 },
      metadata: { widthUnits: 2, depthUnits: 1, heightUnits: 3, hasLip: true },
      ...overrides
    })
    const rect = (overrides: Partial<LayoutShapeData> = {}): LayoutShapeData => ({
      id: 'rect',
      type: 'rect',
      x: -21,
      y: 0,
      width: 20,
      height: 12,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 1,
      groupId: 'bin',
      ...overrides
    })
    const withLayout = (
      shapes: unknown[],
      groups: unknown[],
      more: Record<string, unknown> = {}
    ): unknown => {
      const project = createEmptyProject()
      return { ...project, layoutSnapshot: { ...project.layoutSnapshot, shapes, groups, ...more } }
    }
    const fields = (data: unknown): string[] => validateProject(data).errors.map((e) => e.field)

    it('accepts a bin with a pocket of each kind', () => {
      const shapes = [
        rect(),
        rect({ id: 'ellipse', type: 'circle', radiusX: 5, radiusY: 3 }),
        rect({
          id: 'polygon',
          type: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 5, y: 0 },
            { x: 0, y: 5 }
          ]
        }),
        rect({ id: 'loose', groupId: null })
      ]
      const result = validateProject(withLayout(shapes, [bin()]))
      expect(result.errors).toEqual([])
    })

    it('accepts a bin past the size limit, from before there was one', () => {
      const metadata = { widthUnits: 150, depthUnits: 1, heightUnits: 1e12, hasLip: true }
      expect(fields(withLayout([rect()], [bin({ x: 5_000_000, metadata })]))).toEqual([])
    })

    it('rejects a bin so large, or so far off, that it would freeze the app', () => {
      const size = { widthUnits: 1_000_001, depthUnits: Infinity, heightUnits: Infinity }
      const far = bin({ x: 1e13, y: -1e13, metadata: { ...size, hasLip: true } })
      const { errors } = validateProject(withLayout([rect()], [far]))
      expect(errors.map(({ field, message }) => `${field}: ${message}`)).toEqual([
        'layoutSnapshot.groups[0].metadata.widthUnits: widthUnits must be at most 1,000,000, not 1,000,001',
        'layoutSnapshot.groups[0].metadata.depthUnits: depthUnits must be at most 1,000,000, not Infinity',
        'layoutSnapshot.groups[0].metadata.heightUnits: heightUnits must be from -1,000,000,000,000 to 1,000,000,000,000, not Infinity',
        'layoutSnapshot.groups[0].x: x must be from -1,000,000,000,000 to 1,000,000,000,000 mm, not 10,000,000,000,000 mm',
        'layoutSnapshot.groups[0].y: y must be from -1,000,000,000,000 to 1,000,000,000,000 mm, not -10,000,000,000,000 mm'
      ])
    })

    it('rejects a layout whose lists are not lists', () => {
      expect(fields(withLayout([], [], { shapes: {}, groups: 'none' }))).toEqual([
        'layoutSnapshot.shapes',
        'layoutSnapshot.groups'
      ])
    })

    it('rejects a grid with no size', () => {
      const broken = withLayout([], [], { gridConfig: { size: 0, enabled: true, visible: 'yes' } })
      expect(fields(broken)).toEqual([
        'layoutSnapshot.gridConfig.size',
        'layoutSnapshot.gridConfig.visible',
        'layoutSnapshot.gridConfig.origin'
      ])
    })

    it('rejects two things with the same id, bin or shape', () => {
      const twoShapes = withLayout([rect(), rect()], [bin()])
      expect(validateProject(twoShapes).errors[0].message).toBe('Duplicate id: rect')
      const shapeAndBin = withLayout([rect({ id: 'bin', groupId: null })], [bin()])
      expect(validateProject(shapeAndBin).errors[0].message).toBe('Duplicate id: bin')
    })

    it('rejects the id the drawer has in the selection, whatever has it', () => {
      const plate = {
        id: DRAWER_ID,
        name: 'Baseplate 1',
        x: 0,
        y: 84,
        widthUnits: 2,
        depthUnits: 2,
        padding: { left: 0, right: 0, front: 0, back: 0 },
        features: []
      }
      const pattern = { id: DRAWER_ID, sourceId: 'rect', groupId: 'bin', axes: [] }
      const itemGroup = { id: DRAWER_ID, name: 'Group 1' }
      const refused: [string, unknown][] = [
        ['groups[0].id', withLayout([], [bin({ id: DRAWER_ID, childIds: [] })])],
        ['shapes[0].id', withLayout([rect({ id: DRAWER_ID })], [bin({ childIds: [DRAWER_ID] })])],
        ['patterns[0].id', withLayout([rect()], [bin()], { patterns: [pattern] })],
        ['itemGroups[0].id', withLayout([rect()], [bin()], { itemGroups: [itemGroup] })],
        ['baseplates[0].id', withLayout([], [], { baseplates: [plate] })]
      ]
      for (const [field, project] of refused) {
        const errors = validateProject(project).errors
        expect(errors, field).toContainEqual(
          expect.objectContaining({
            field: `layoutSnapshot.${field}`,
            message: `Reserved id: ${DRAWER_ID}`
          })
        )
      }
      // The same file with any other id is sound, so it is the id that was refused.
      expect(fields(withLayout([], [], { baseplates: [{ ...plate, id: 'plate' }] }))).toEqual([])
    })

    it('accepts a shape that says it is in a bin that is not there', () => {
      // `repairLayout` puts it in no bin. Refusing would stop the project being saved.
      expect(fields(withLayout([rect({ groupId: 'gone' })], [bin()]))).toEqual([])
    })

    it('rejects a groupId that is not an id', () => {
      const shapes = [
        rect({ id: 'a', groupId: 5 as unknown as string }),
        rect({ id: 'b', groupId: undefined as unknown as string })
      ]
      expect(fields(withLayout(shapes, [bin()]))).toEqual([
        'layoutSnapshot.shapes[0].groupId',
        'layoutSnapshot.shapes[1].groupId'
      ])
    })

    it('accepts metadata left undefined but not metadata set to nothing', () => {
      const shapes = [
        rect({ id: 'a', metadata: undefined }),
        rect({ id: 'b', metadata: null as never })
      ]
      expect(fields(withLayout(shapes, [bin()]))).toEqual(['layoutSnapshot.shapes[1].metadata'])
    })

    it('leaves lists and objects out of what it reports', () => {
      const { errors } = validateProject(withLayout([], [], { shapes: { a: 1 } }))
      expect(errors[0]).toEqual({
        field: 'layoutSnapshot.shapes',
        message: 'shapes must be a list'
      })
    })

    it('rejects a position or size that is not a number', () => {
      // JSON has no NaN: a broken number is saved as null.
      const broken = withLayout(
        [rect({ x: null as unknown as number, width: '20' as unknown as number })],
        [bin({ height: Infinity })]
      )
      expect(fields(broken)).toEqual([
        'layoutSnapshot.groups[0].height',
        'layoutSnapshot.shapes[0].x',
        'layoutSnapshot.shapes[0].width'
      ])
    })

    it('rejects a shape of an unknown kind or missing what its kind needs', () => {
      const shapes = [
        rect({ id: 'a', type: 'star' as LayoutShapeData['type'] }),
        rect({ id: 'b', type: 'constructor' as LayoutShapeData['type'] }),
        rect({ id: 'c', type: 'circle' }),
        rect({ id: 'd', type: 'polygon', points: [{ x: 0, y: 'up' as unknown as number }] }),
        rect({ id: 'e', type: 'svgPath' })
      ]
      expect(fields(withLayout(shapes, [bin()]))).toEqual([
        'layoutSnapshot.shapes[0].type',
        'layoutSnapshot.shapes[1].type',
        'layoutSnapshot.shapes[2].radiusX',
        'layoutSnapshot.shapes[2].radiusY',
        'layoutSnapshot.shapes[3].points',
        'layoutSnapshot.shapes[4].pathData'
      ])
    })

    it('rejects a path whose data, fill rule or scale can’t be used', () => {
      const path = (id: string, fields: object): LayoutShapeData =>
        rect({ id, type: 'svgPath', pathData: 'M0 0H10V10Z', ...fields })
      const shapes = [
        path('a', {}),
        path('b', { fillRule: 'evenodd', scaleX: 2, scaleY: 0.5 }),
        path('c', { pathData: 'M0 0 L' }),
        path('d', { pathData: `M0 0${'h1'.repeat(200_000)}` }),
        path('e', { fillRule: 'positive' }),
        path('f', { scaleX: null })
      ]
      expect(fields(withLayout(shapes, [bin()]))).toEqual([
        'layoutSnapshot.shapes[2].pathData',
        'layoutSnapshot.shapes[3].pathData',
        'layoutSnapshot.shapes[4].fillRule',
        'layoutSnapshot.shapes[5].scaleX'
      ])
    })

    it('takes a chamfer or a fillet around a pocket, and rejects any other edge', () => {
      const edges = [
        { style: 'chamfer', size: 1 },
        { style: 'fillet', size: 0.4 },
        { style: 'bevel', size: 1 },
        { style: 'chamfer' },
        { style: 'fillet', size: 0 },
        null
      ]
      const shapes = edges.map((edge, i) =>
        rect({ id: `${i}`, metadata: { pocket: { clearance: 0.25, edge } } })
      )
      expect(fields(withLayout(shapes, [bin()]))).toEqual(
        [2, 3, 4, 5].map((i) => `layoutSnapshot.shapes[${i}].metadata.pocket.edge`)
      )
    })

    it('rejects an edge far larger than any pocket, and keeps one within the limit', () => {
      const sizes = [10, 1000, 1000.01, 3e7, 1e300]
      const shapes = sizes.map((size, i) =>
        rect({ id: `${i}`, metadata: { pocket: { edge: { style: 'chamfer', size } } } })
      )
      const { errors } = validateProject(withLayout(shapes, [bin()]))
      expect(errors.map(({ field, message }) => `${field}: ${message}`)).toEqual(
        ['1,000.01', '30,000,000', '1e+300'].map(
          (found, i) =>
            `layoutSnapshot.shapes[${i + 2}].metadata.pocket.edge.size: size must be at most 1,000 mm, not ${found} mm`
        )
      )
    })

    it('rejects entries that are not objects', () => {
      expect(fields(withLayout([null, 'shape'], [[]]))).toEqual([
        'layoutSnapshot.groups[0]',
        'layoutSnapshot.shapes[0]',
        'layoutSnapshot.shapes[1]'
      ])
    })

    it('reports only the first problems of a badly broken layout', () => {
      const shapes = Array.from({ length: 100 }, () => null)
      const { errors } = validateProject(withLayout(shapes, []))
      expect(errors).toHaveLength(21)
      expect(errors.at(-1)!.message).toBe('and 80 more problems')
    })

    it('accepts a divider, and refuses one without a length and a thickness', () => {
      const divider = (overrides: Partial<LayoutShapeData> = {}): LayoutShapeData =>
        rect({ type: 'divider', width: undefined, height: undefined, ...overrides })
      const hollow = bin({ metadata: { ...bin().metadata, hollow: true } })
      expect(
        validateProject(withLayout([divider({ length: 30, thickness: 1 })], [hollow])).valid
      ).toBe(true)
      expect(fields(withLayout([divider({ thickness: 1 })], [hollow]))).toEqual([
        'layoutSnapshot.shapes[0].length'
      ])
      expect(
        fields(withLayout([divider({ length: 30, thickness: '1' as never })], [hollow]))
      ).toEqual(['layoutSnapshot.shapes[0].thickness'])
    })

    it('accepts a hollow bin and a solid one, and refuses hollow that is not true or false', () => {
      const hollow = (value: unknown): unknown =>
        withLayout([], [bin({ childIds: [], metadata: { ...bin().metadata, hollow: value } })])
      expect(validateProject(hollow(true)).valid).toBe(true)
      expect(validateProject(hollow(false)).valid).toBe(true)
      expect(fields(hollow('yes'))).toEqual(['layoutSnapshot.groups[0].metadata.hollow'])
      expect(fields(hollow(1))).toEqual(['layoutSnapshot.groups[0].metadata.hollow'])
    })

    it('accepts a bin whose list of shapes has drifted from the shapes', () => {
      const drifted = withLayout([rect()], [bin({ childIds: ['other', 'rect', 'rect'] })])
      expect(validateProject(drifted).valid).toBe(true)
    })
  })

  describe('repairLayout', () => {
    const layout = (
      shapes: Array<{ id: string; groupId: string | null }>,
      groups: Array<{ id: string; childIds: string[] }>
    ): ProjectData['layoutSnapshot'] =>
      ({ ...createEmptyProject().layoutSnapshot, shapes, groups }) as ProjectData['layoutSnapshot']

    it('returns the same layout when nothing needs repair', () => {
      const good = layout([{ id: 's', groupId: 'bin' }], [{ id: 'bin', childIds: ['s'] }])
      expect(repairLayout(good)).toBe(good)
    })

    it('lists the shapes that say they are in the bin, keeping the order it had', () => {
      const drifted = layout(
        [
          { id: 'a', groupId: 'bin' },
          { id: 'b', groupId: 'bin' },
          { id: 'c', groupId: null },
          { id: 'd', groupId: 'bin' }
        ],
        [{ id: 'bin', childIds: ['d', 'gone', 'c', 'a', 'd'] }]
      )
      expect(repairLayout(drifted).groups[0].childIds).toEqual(['d', 'a', 'b'])
      // The file as read is left alone.
      expect(drifted.groups[0].childIds).toHaveLength(5)
    })

    it('puts a shape in no bin when its bin is not in the file', () => {
      const dangling = layout(
        [
          { id: 'a', groupId: 'gone' },
          { id: 'b', groupId: 'bin' }
        ],
        [{ id: 'bin', childIds: ['a', 'b'] }]
      )
      const repaired = repairLayout(dangling)
      expect(repaired.shapes.map((shape) => shape.groupId)).toEqual([null, 'bin'])
      expect(repaired.groups[0].childIds).toEqual(['b'])
      expect(dangling.shapes[0].groupId).toBe('gone')
    })

    it('keeps the shapes of each bin apart when there are several bins', () => {
      const two = layout(
        [
          { id: 'a', groupId: 'one' },
          { id: 'b', groupId: 'two' }
        ],
        [
          { id: 'one', childIds: ['b'] },
          { id: 'two', childIds: [] }
        ]
      )
      expect(repairLayout(two).groups.map((group) => group.childIds)).toEqual([['a'], ['b']])
    })

    it('makes a hollow bin with pockets solid, keeping the pockets', () => {
      const hollowWithPocket = {
        ...layout([{ id: 's', groupId: 'bin' }], [{ id: 'bin', childIds: ['s'] }]),
        groups: [{ id: 'bin', childIds: ['s'], metadata: { hasLip: true, hollow: true } }]
      } as ProjectData['layoutSnapshot']
      const repaired = repairLayout(hollowWithPocket)
      expect(repaired.groups[0].metadata).toEqual({ hasLip: true, hollow: false })
      expect(repaired.groups[0].childIds).toEqual(['s'])
      expect(repaired.shapes).toEqual(hollowWithPocket.shapes)
      expect(hollowWithPocket.groups[0].metadata?.hollow).toBe(true)
      // An empty hollow bin is as it should be.
      const empty = {
        ...layout([], []),
        groups: [{ id: 'bin', childIds: [], metadata: { hollow: true } }]
      } as ProjectData['layoutSnapshot']
      expect(repairLayout(empty)).toBe(empty)
    })

    describe('with dividers', () => {
      /** A 2×1 hollow bin, 84 by 42, holding `shapes`. */
      const divided = (
        shapes: Array<Partial<LayoutShapeData>>,
        metadata: Record<string, unknown> = { hollow: true }
      ): ProjectData['layoutSnapshot'] =>
        ({
          ...createEmptyProject().layoutSnapshot,
          shapes: shapes.map((shape, i) => ({
            id: `d${i}`,
            type: 'divider',
            x: 0,
            y: 0,
            rotation: 0,
            length: 20,
            thickness: 1,
            groupId: 'bin',
            ...shape
          })),
          groups: [
            {
              id: 'bin',
              x: 0,
              y: 42,
              width: 84,
              height: 42,
              childIds: shapes.map((_, i) => `d${i}`),
              metadata
            }
          ]
        }) as ProjectData['layoutSnapshot']

      it('leaves dividers inside a hollow bin as they are', () => {
        const good = divided([{}, { x: 10, rotation: 90 }])
        expect(repairLayout(good)).toBe(good)
      })

      it('cuts a divider back to the edge of its bin, keeping its angle', () => {
        // From x -50 to 10: the bin's left edge is at -42.
        const repaired = repairLayout(divided([{ x: -20, length: 60, rotation: 180 }]))
        const [shape] = repaired.shapes
        expect(shape.length).toBeCloseTo(52)
        expect(shape.x).toBeCloseTo(-16)
        expect(shape.rotation).toBe(180)
      })

      it('brings a thickness a printer can’t make to the nearest one it can', () => {
        const repaired = repairLayout(divided([{ thickness: 0 }, { thickness: 500 }, {}]))
        expect(repaired.shapes.map((shape) => shape.thickness)).toEqual([0.8, 10, 1])
      })

      it('turns a divider with a negative length half a turn, so it is the same line', () => {
        const given = divided([{ x: 5, y: -3, length: -20, rotation: 30 }])
        const repaired = repairLayout(given)
        const [shape] = repaired.shapes
        expect(shape.length).toBeCloseTo(20)
        expect(shape.rotation).toBeCloseTo(-150)
        expect(shape.x).toBeCloseTo(5)
        expect(shape.y).toBeCloseTo(-3)
        const ends = (line: LayoutShapeData): number[][] =>
          dividerEnds({ ...line, length: line.length! })
            .map((end) => [end.x, end.y])
            .sort((p, q) => p[0] - q[0])
        expect(ends(shape)).toEqual(
          ends(given.shapes[0]).map((end) => end.map((v) => expect.closeTo(v)))
        )
        expect(repairLayout(repaired)).toBe(repaired)
      })

      it('removes a divider entirely outside its bin, or in no bin', () => {
        const repaired = repairLayout(
          divided([{ x: 100 }, { groupId: null }, { groupId: 'gone' }, {}])
        )
        expect(repaired.shapes.map((shape) => shape.id)).toEqual(['d3'])
        expect(repaired.groups[0].childIds).toEqual(['d3'])
      })

      it('removes a divider from a bin with pockets, which stays solid', () => {
        const layout = divided([{}], {})
        const mixed = {
          ...layout,
          shapes: [...layout.shapes, { id: 'p', type: 'rect', groupId: 'bin' }],
          groups: [{ ...layout.groups[0], childIds: ['d0', 'p'] }]
        } as ProjectData['layoutSnapshot']
        const repaired = repairLayout(mixed)
        expect(repaired.shapes.map((shape) => shape.id)).toEqual(['p'])
        expect(repaired.groups[0].childIds).toEqual(['p'])
        expect(repaired.groups[0].metadata).toEqual({})
      })

      it('makes a solid bin that holds only dividers hollow, keeping them', () => {
        const repaired = repairLayout(divided([{}], { hasLip: true }))
        expect(repaired.groups[0].metadata).toEqual({ hasLip: true, hollow: true })
        expect(repaired.shapes).toHaveLength(1)
        expect(repairLayout(repaired)).toBe(repaired)
      })
    })

    it('gives the same layout when run on its own result', () => {
      const broken = {
        ...layout(
          [
            { id: 'a', groupId: 'bin' },
            { id: 'b', groupId: 'gone' }
          ],
          []
        ),
        groups: [{ id: 'bin', childIds: ['b'], metadata: { hollow: true } }]
      } as ProjectData['layoutSnapshot']
      const once = repairLayout(broken)
      expect(once).not.toBe(broken)
      expect(repairLayout(once)).toBe(once)
    })

    it('runs when a project is opened', () => {
      const project = createEmptyProject()
      project.layoutSnapshot = layout([{ id: 's', groupId: 'bin' }], [{ id: 'bin', childIds: [] }])
      expect(repairProject(project).layoutSnapshot.groups[0].childIds).toEqual(['s'])
      // A project with nothing to repair comes back as it is.
      const sound = createEmptyProject()
      expect(repairProject(sound)).toBe(sound)
    })
  })
})
