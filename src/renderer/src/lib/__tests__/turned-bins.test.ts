/**
 * @vitest-environment jsdom
 *
 * A bin saved upside down by 1.34.0 or earlier, opened (#779): its pockets are cut where the
 * canvas showed them. The canvas still draws a bin turned if it is given one, so it says where
 * that was.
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
import Module from 'manifold-3d'
import { describe, expect, it } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { LayoutSnapshot } from '@/layout-engine/types'
import { createEmptyProject, DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { LayoutShapeData, ProjectData } from '../../../../shared/types/project'
import { repairProject, validateProject } from '../../../../shared/validation/project-validator'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { binPocketShapes } from '../pattern-pockets'
import { engineExpandOptions } from '../pattern-edits'

type Point = [number, number]

const config = { ...DEFAULT_GRIDFINITY_CONFIG, tolerance: 0.5 }

const pocket = (id: string, more: Partial<LayoutShapeData>): LayoutShapeData =>
  ({
    id,
    x: 0,
    y: 0,
    rotation: 0,
    fill: '',
    stroke: '',
    strokeWidth: 1,
    groupId: 'bin',
    metadata: { pocket: { depth: 8, clearance: 0 } },
    ...more
  }) as LayoutShapeData

/** A 4×2 bin off the origin, as 1.34.0 saved it, with nothing in it the same both ways up. */
function upsideDown(): ProjectData {
  const project = createEmptyProject()
  const shapes = [
    pocket('slot', { type: 'rect', x: -50, y: -26, width: 24, height: 8, rotation: 15 }),
    pocket('wedge', {
      type: 'polygon',
      x: 50,
      y: 20,
      rotation: 20,
      // prettier-ignore
      points: [{ x: 0, y: 16 }, { x: 24, y: 16 }, { x: 0, y: 0 }]
    }),
    pocket('corner', {
      type: 'svgPath',
      x: 50,
      y: -22,
      scaleX: 1.5,
      pathData: 'M-8 -8H8V-2H-3V8H-8Z'
    }),
    pocket('dot', { type: 'circle', x: -60, y: 4, radiusX: 4, radiusY: 2 })
  ]
  project.layoutSnapshot = {
    ...project.layoutSnapshot,
    shapes,
    groups: [
      {
        id: 'bin',
        x: 84,
        y: 210,
        width: 168,
        height: 84,
        rotation: -180,
        childIds: shapes.map(({ id }) => id),
        style: { fill: '', stroke: '', strokeWidth: 1 },
        metadata: { widthUnits: 4, depthUnits: 2, heightUnits: 3, hasLip: false }
      }
    ],
    // prettier-ignore
    patterns: [
      {
        id: 'row',
        sourceId: 'dot',
        groupId: 'bin',
        axes: [{ direction: { x: 1, y: 0 }, count: 3, spacing: { mode: 'pitch', value: 4, measure: 'gap' } }]
      },
      {
        id: 'rows',
        sourceId: 'row',
        groupId: 'bin',
        axes: [{ direction: { x: 0, y: -1 }, count: 2, spacing: { mode: 'array', values: [0, 9], measure: 'offset' } }]
      }
    ]
  }
  return project
}

/** Points of a node's own outline: the corners, or for an ellipse the ends of its axes. */
function outline(node: Konva.Node): Point[] {
  if (node instanceof Konva.Ellipse) {
    const [rx, ry] = [node.radiusX(), node.radiusY()]
    return [[rx, 0], [0, ry], [-rx, 0], [0, -ry]] // prettier-ignore
  }
  if (node instanceof Konva.Line) {
    const flat = node.points()
    return flat.flatMap((x, i): Point[] => (i % 2 === 0 ? [[x, flat[i + 1]]] : []))
  }
  if (node instanceof Konva.Path) {
    return [[-8, -8], [8, -8], [8, -2], [-3, -2], [-3, 8], [-8, 8]] // prettier-ignore
  }
  const { width, height } = node.size()
  return [[0, 0], [width, 0], [width, height], [0, height]] // prettier-ignore
}

const byPlace = (a: Point, b: Point): number =>
  Math.abs(a[0] - b[0]) > 1e-4 ? a[0] - b[0] : a[1] - b[1]

/** The outline of the bin, and of each pocket and copy in it, in mm on the canvas. */
function drawn(engine: KonvaEngine): { bin: Point[]; pockets: Point[][] } {
  const layer = (engine as unknown as { mainLayer: Konva.Layer }).mainLayer
  const node = layer.findOne<Konva.Group>('#bin')!
  const placed = (child: Konva.Node): Point[] => {
    const transform = child.getAbsoluteTransform(layer)
    return outline(child)
      .map(([x, y]): Point => {
        const at = transform.point({ x, y })
        return [at.x, at.y]
      })
      .sort(byPlace)
  }
  const pockets = node
    .find('.shape, .patternCopy')
    .filter((child) => child.visible())
    .map(placed)
    .sort((a, b) => byPlace(a[0], b[0]))
  return { bin: placed(node.findOne('.__groupBg')!), pockets }
}

const near = (points: Point[]): unknown[] => points.map((p) => p.map((v) => expect.closeTo(v, 4)))

function withEngine<T>(project: ProjectData, read: (engine: KonvaEngine) => T): T {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const engine = new KonvaEngine()
  engine.mount(container)
  try {
    engine.loadSnapshot(project.layoutSnapshot as unknown as LayoutSnapshot)
    return read(engine)
  } finally {
    engine.dispose()
    container.remove()
  }
}

describe('a bin saved upside down', () => {
  const file = upsideDown()

  it('is a sound file', () => {
    expect(validateProject(file).errors).toEqual([])
  })

  it('is drawn where it was once it is opened, with every pocket and copy in it', () => {
    const before = withEngine(file, drawn)
    const after = withEngine(repairProject(file), drawn)
    expect(before.pockets, 'three pockets, and six copies of a fourth').toHaveLength(9)
    expect(after.bin).toEqual(near(before.bin))
    expect(after.pockets).toEqual(before.pockets.map(near))
  })

  it('is cut where the canvas showed its pockets', async () => {
    const shown = withEngine(file, drawn)
    const params = withEngine(repairProject(file), (engine) => {
      const bin = engine.getGroup('bin')!
      if (!isBinGroup(bin)) throw new Error('not a bin')
      const options = { ...engineExpandOptions(engine), tolerance: config.tolerance }
      return buildBinParams(bin, binPocketShapes('bin', engine.toSnapshot(), options), config)
    })
    expect(params.pockets).toHaveLength(shown.pockets.length)
    const manifold = await Module()
    manifold.setup()
    const { positions } = buildBinCSG(params, manifold)

    // The solid is around the middle of the bin, with Y up. Its middle is at 168, 168.
    const top = params.heightUnits * params.unitHeight
    const solid: Point[] = []
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i + 2] - (top - 8)) > 0.01) continue
      solid.push([168 + positions[i], 168 - positions[i + 1]])
    }
    const missing = shown.pockets
      .flat()
      .filter(([x, y]) => !solid.some((at) => Math.hypot(at[0] - x, at[1] - y) < 0.01))
    expect(missing, 'corners of a pocket’s floor on the canvas that the solid lacks').toEqual([])
  })
})
