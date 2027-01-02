// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import Module from 'manifold-3d'
import { EXAMPLE_PROJECTS } from '../example-projects'
import { buildBaseplateCSG } from '../baseplate-csg-builder'
import { baseplateWarnings, buildBaseplateParams } from '../baseplate-params'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { cannotBuild } from '../build-limit'
import { gridOriginFor, STARTING_ALIGN } from '../drawer'
import { edgeWarnings } from '../fit-edges'
import { planSpace } from '../new-project-space'
import { binPocketShapes, boxFromPosition, uncutCopyWarnings } from '../pattern-pockets'
import type { PocketLayout } from '../pattern-pockets'
import { binPocketWarnings, unevenWarning } from '../pocket-floor'
import { POCKET_LIBRARY, outlineShape } from '../pocket-library'
import type { PocketOptions } from '../pocket-reach'
import { wallWarnings } from '../wall-clearance'
import { binFrame } from '@/layout-engine/arrange-target'
import { isBinGroup } from '@/layout-engine/types'
import type { LayoutBaseplate, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { NO_PADDING, outerRect } from '../../../../shared/baseplates'
import { overBinLimits } from '../../../../shared/bin-limits'
import {
  layoutInstanceCount,
  levelCopies,
  outermostPatterns,
  patternRoot
} from '../../../../shared/patterns'
import type { ProjectData } from '../../../../shared/types/project'
import { repairProject, validateProject } from '../../../../shared/validation/project-validator'

/**
 * The examples are the first projects many people open, so each must be a valid project and
 * every pocket in it must cut.
 */

let manifold: unknown

beforeAll(async () => {
  const module = await Module()
  module.setup()
  manifold = module
})

/** Lengths nearer than this are the same, in mm. */
const NEAR = 1e-6

/** The example listed under this name, built. */
function built(name: string): ProjectData {
  return EXAMPLE_PROJECTS.find((example) => example.name === name)!.build()
}

/** What the bake loop reads to cut a bin's pockets, copies of a pattern included. */
function cutting(project: ProjectData): { layout: PocketLayout; options: PocketOptions } {
  const layout = project.layoutSnapshot as unknown as PocketLayout
  const byId = new Map(layout.shapes.map((shape) => [shape.id, shape]))
  return {
    layout,
    options: {
      baseUnit: project.gridfinity.baseUnit,
      tolerance: project.gridfinity.tolerance,
      shapeExtent: (id) => {
        const box = boxFromPosition(byId.get(id)!)
        return { width: box.maxX - box.minX, height: box.maxY - box.minY }
      }
    }
  }
}

it('lists the two examples that show a space, a baseplate, a pattern and a library pocket first', () => {
  expect(EXAMPLE_PROJECTS.map(({ name, description }) => [name, description])).toEqual([
    ['Desk drawer', 'A space, its baseplate and five bins'],
    ['Battery tray', 'AA and AAA pockets from the library, as patterns'],
    ['Socket tray', 'Round pockets in two rows'],
    ['Divided tray', 'Six compartments for small parts'],
    ['Tool tray', 'Two bins with mixed shapes']
  ])
  expect(new Set(EXAMPLE_PROJECTS.map(({ id }) => id)).size).toBe(EXAMPLE_PROJECTS.length)
})

describe.each(EXAMPLE_PROJECTS)('the $name example', (example) => {
  const project = example.build()
  const groups = project.layoutSnapshot.groups as unknown as LayoutGroup[]
  const shapes = project.layoutSnapshot.shapes as unknown as LayoutShape[]
  const { layout, options } = cutting(project)

  it('is a valid project that needs no repair', () => {
    expect(validateProject(project).errors).toEqual([])
    expect(repairProject(structuredClone(project))).toEqual(project)
    expect(project.settings.name).toBe(example.name)
  })

  it('is built afresh each time, so one opening cannot change the next', () => {
    const again = example.build()
    expect(again.layoutSnapshot).toEqual(project.layoutSnapshot)
    expect(again.layoutSnapshot.shapes[0]).not.toBe(project.layoutSnapshot.shapes[0])
  })

  it('puts every shape in a bin, inside that bin, clear of the stacking lip', () => {
    expect(groups.length).toBeGreaterThan(0)
    expect(shapes.length).toBeGreaterThan(0)
    for (const shape of shapes) {
      const bin = groups.find((group) => group.id === shape.groupId)!
      expect(bin, `${shape.id} has a bin`).toBeDefined()
      expect(bin.childIds).toContain(shape.id)
      const params = buildBinParams(
        bin as Parameters<typeof buildBinParams>[0],
        [shape],
        project.gridfinity
      )
      const { vertices, posX, posY, clearance } = params.pockets[0]
      // 3.1 mm in from the outside clears the lip's 2.85 mm and the pocket's own clearance.
      const halfWidth = bin.width / 2 - project.gridfinity.tolerance - 3.1
      const halfDepth = bin.height / 2 - project.gridfinity.tolerance - 3.1
      for (let i = 0; i < vertices.length; i += 2) {
        expect(Math.abs(posX + vertices[i]) + clearance).toBeLessThanOrEqual(halfWidth + 0.25)
        expect(Math.abs(posY + vertices[i + 1]) + clearance).toBeLessThanOrEqual(halfDepth + 0.25)
      }
    }
  })

  it('keeps bins from overlapping', () => {
    for (const a of groups) {
      for (const b of groups) {
        if (a === b) continue
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y <= b.y - b.height ||
          b.y <= a.y - a.height
        expect(apart, `${a.id} and ${b.id}`).toBe(true)
      }
    }
  })

  it('has no bin past the largest the app makes, or too large to build', () => {
    for (const bin of groups.filter(isBinGroup)) {
      expect(overBinLimits(bin.metadata), bin.id).toBe(false)
      expect(cannotBuild('bin', bin.metadata, project.gridfinity.baseUnit), bin.id).toBeNull()
    }
  })

  it('bakes every bin with every pocket cut, each copy of a pattern too, and nothing to warn of', () => {
    let cut = 0
    for (const bin of groups.filter(isBinGroup)) {
      // As the bake loop hands a bin to the geometry worker: a pattern's copies as pockets.
      const children = binPocketShapes(bin.id, layout, options)
      cut += children.length
      const params = buildBinParams(bin, children, project.gridfinity)
      expect(params.pockets).toHaveLength(children.length)
      const result = buildBinCSG(params, manifold)
      expect(result.skippedPockets).toEqual([])
      expect(result.indices.length).toBeGreaterThan(0)
      // What Preview lists under the bins, gathered as the geometry worker gathers it.
      expect(
        [
          ...uncutCopyWarnings(bin.id, layout, options),
          ...binPocketWarnings(params, params.pockets),
          ...wallWarnings(params),
          ...edgeWarnings(params, result.edgeLimits),
          ...(params.unevenCopies || result.unevenOverlap ? [unevenWarning(params)] : [])
        ],
        bin.id
      ).toEqual([])
    }
    // Every pocket of the layout, each copy counted, was in a bin and cut there.
    expect(cut).toBe(layoutInstanceCount(layout))
  })

  it('bakes every baseplate with nothing to warn of', () => {
    for (const plate of project.layoutSnapshot.baseplates) {
      const unit = project.gridfinity.baseUnit
      expect(cannotBuild('baseplate', plate, unit), plate.id).toBeNull()
      const params = buildBaseplateParams(plate, unit)
      expect(buildBaseplateCSG(params, manifold).indices.length).toBeGreaterThan(0)
      expect(baseplateWarnings(params), plate.id).toEqual([])
    }
  })
})

describe('Desk drawer: its space, its baseplate and its bins', () => {
  const project = built('Desk drawer')
  const { drawer, baseplates, gridConfig } = project.layoutSnapshot
  const bins = (project.layoutSnapshot.groups as unknown as LayoutGroup[]).filter(isBinGroup)
  const unit = project.gridfinity.baseUnit

  it('has a space with a size', () => {
    expect(drawer).toBeDefined()
    expect(drawer!.width).toBeGreaterThan(0)
    expect(drawer!.depth).toBeGreaterThan(0)
  })

  it('has one baseplate: the one New project plans for that space, with the grid in line with it', () => {
    const plan = planSpace(drawer!, STARTING_ALIGN, unit)
    expect(drawer).toEqual(plan.drawer)
    expect(plan.baseplate).not.toBeNull()
    expect(baseplates).toHaveLength(1)
    const [plate] = baseplates
    // A plain one, as Fill space adds it, and the first of the project by its name.
    expect(plate).toEqual({
      ...plan.baseplate,
      id: plate.id,
      name: 'Baseplate 1',
      padding: NO_PADDING,
      features: []
    })
    expect(gridOriginFor(plate, gridConfig)).toBeNull()
    expect(gridConfig.size).toBe(unit)
  })

  it('has five bins, each standing wholly on the baseplate and inside the space', () => {
    expect(bins).toHaveLength(5)
    const [plate] = baseplates
    const cells = outerRect(plate, unit)
    const space = {
      minX: drawer!.x,
      maxX: drawer!.x + drawer!.width,
      minY: drawer!.y - drawer!.depth,
      maxY: drawer!.y
    }
    for (const bin of bins) {
      const box = { minX: bin.x, maxX: bin.x + bin.width, minY: bin.y - bin.height, maxY: bin.y }
      for (const around of [cells, space]) {
        expect(box.minX, bin.id).toBeGreaterThanOrEqual(around.minX - NEAR)
        expect(box.maxX, bin.id).toBeLessThanOrEqual(around.maxX + NEAR)
        expect(box.minY, bin.id).toBeGreaterThanOrEqual(around.minY - NEAR)
        expect(box.maxY, bin.id).toBeLessThanOrEqual(around.maxY + NEAR)
      }
      // In the baseplate's cells, not across them: a whole number of cells from its corner.
      for (const offset of [(bin.x - plate.x) / unit, (plate.y - bin.y) / unit]) {
        expect(Math.abs(offset - Math.round(offset)), bin.id).toBeLessThan(NEAR)
      }
    }
  })

  it('names each bin for what goes in it, in bins of more than one size', () => {
    const names = bins.map((bin) => bin.metadata.name)
    expect(names.every((name) => name && !/^Bin \d+$/.test(name))).toBe(true)
    expect(new Set(names).size).toBe(bins.length)
    const sizes = bins.map((bin) => `${bin.metadata.widthUnits}×${bin.metadata.depthUnits}`)
    expect(new Set(sizes).size).toBeGreaterThan(1)
    expect(bins.some((bin) => bin.childIds.length > 0)).toBe(true)
  })
})

describe('Battery tray: its library pockets and their patterns', () => {
  const project = built('Battery tray')
  const { layout, options } = cutting(project)
  const bins = (layout.groups as LayoutGroup[]).filter(isBinGroup)
  const { tolerance } = project.gridfinity
  const item = (id: string): (typeof POCKET_LIBRARY)[number] =>
    POCKET_LIBRARY.find((entry) => entry.id === id)!

  it('has a pattern of AA pockets and one of AAA pockets, at the sizes the pocket library has today', () => {
    expect(layout.patterns).toHaveLength(2)
    // No pattern of a pattern: each repeats a pocket.
    expect(outermostPatterns(layout)).toHaveLength(2)
    const sources = layout.patterns.map((pattern) => {
      expect(patternRoot(pattern, layout)).toEqual({ kind: 'shape', id: pattern.sourceId })
      expect(levelCopies(pattern), `${pattern.id} repeats its pocket`).toBeGreaterThan(1)
      const source = layout.shapes.find((shape) => shape.id === pattern.sourceId)!
      // A pattern is in its pocket's bin.
      expect(pattern.groupId).toBe(source.groupId)
      return source
    })
    // Every pocket of the project is one of them.
    expect(sources).toHaveLength(layout.shapes.length)

    for (const [index, id] of ['aa', 'aaa'].entries()) {
      const { name, outline, clearance, depth } = item(id)
      // As the library adds it: its outline as it is, cut to the library's clearance and depth.
      expect(sources[index]).toMatchObject({
        ...outlineShape(outline, false),
        metadata: { name: `${name} 1`, pocket: { clearance, depth } }
      })
    }
  })

  it('keeps every copy of each pattern inside its bin, clear of its wall and lip', () => {
    for (const bin of bins) {
      const [source] = layout.shapes.filter((shape) => shape.groupId === bin.id)
      const pattern = layout.patterns.find((one) => one.sourceId === source.id)!
      const copies = binPocketShapes(bin.id, layout, options)
      // None is left out as outside the bin.
      expect(copies).toHaveLength(levelCopies(pattern))
      expect(uncutCopyWarnings(bin.id, layout, options)).toEqual([])

      const clearance = (source.metadata as { pocket: { clearance: number } }).pocket.clearance
      // Where Arrange and the library keep pockets: inside the wall and the lip.
      const frame = binFrame(bin, clearance, tolerance)
      const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
      for (const copy of copies) {
        const box = boxFromPosition(copy)
        expect(center.x + copy.x + box.minX, copy.id).toBeGreaterThanOrEqual(frame.minX - NEAR)
        expect(center.x + copy.x + box.maxX, copy.id).toBeLessThanOrEqual(frame.maxX + NEAR)
        expect(center.y + copy.y + box.minY, copy.id).toBeGreaterThanOrEqual(frame.minY - NEAR)
        expect(center.y + copy.y + box.maxY, copy.id).toBeLessThanOrEqual(frame.maxY + NEAR)
      }
    }
  })

  it('has no space and no baseplate: its bins start at the canvas origin', () => {
    expect(project.layoutSnapshot.drawer).toBeUndefined()
    expect(project.layoutSnapshot.baseplates as LayoutBaseplate[]).toEqual([])
    expect(Math.min(...bins.map((bin) => bin.x))).toBe(0)
    expect(Math.max(...bins.map((bin) => bin.y))).toBe(0)
  })
})
