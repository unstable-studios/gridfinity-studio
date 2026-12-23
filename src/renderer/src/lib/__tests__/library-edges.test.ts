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

import { afterAll, describe, expect, it, vi } from 'vitest'
import Module from 'manifold-3d'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { PocketEdge } from '../../../../shared/types/project'
import type { CSGBinParams } from '../bin-csg-builder'
import { buildBinCSG } from '../bin-csg-builder'
import { buildBinParams } from '../bin-params'
import { edgeWarnings } from '../fit-edges'
import { addLibraryPockets, planLibraryPockets } from '../library-pockets'
import { engineExpandOptions } from '../pattern-edits'
import { binPocketShapes } from '../pattern-pockets'
import { edgeAdjuster } from '../pocket-edge'
import { POCKET_LIBRARY } from '../pocket-library'
import type { LibraryItem } from '../pocket-library'
import { flaws, sheets, solidFrom } from './edge-reference'
import type { Module3D } from './edge-reference'

/** Edges on pockets from the library, set on a filled bin's one pocket as the sidebar does. */

vi.setConfig({ testTimeout: 120_000 })

type Bin = LayoutGroup & { metadata: BinMetadata }

/** What a 2 × 2 bin filled with an item is cut with, once its pocket has this edge. */
function filled(item: LibraryItem, spacing: number, edge: PocketEdge): CSGBinParams {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const engine = createLayoutEngine()
  try {
    engine.mount(container)
    engine.setGridConfig({ size: 42 })
    engine.createGroup({
      id: 'bin',
      x: 42,
      y: 210,
      width: 84,
      height: 84,
      rotation: 0,
      childIds: [],
      style: { fill: 'transparent', stroke: '#666', strokeWidth: 1 },
      metadata: { name: 'Bin 1', widthUnits: 2, depthUnits: 2, heightUnits: 3, hasLip: true }
    } as Bin)
    const bin = (): Bin => engine.getGroup('bin') as Bin
    const config = DEFAULT_GRIDFINITY_CONFIG
    const result = planLibraryPockets(engine, bin(), item, { kind: 'fill', spacing }, config)
    if (!result.ok) throw new Error(result.problem)
    addLibraryPockets(engine, result.plan)
    const ids = engine.getAllShapes().map((shape) => shape.id)
    const adjuster = edgeAdjuster(engine)
    adjuster.setStyle(ids, edge.style)
    adjuster.adjustSize(ids, edge.size)
    adjuster.commit()
    const layout = {
      shapes: engine.getAllShapes(),
      groups: engine.getAllGroups(),
      patterns: engine.getPatterns()
    }
    return buildBinParams(
      bin(),
      binPocketShapes('bin', layout, engineExpandOptions(engine)),
      config
    )
  } finally {
    engine.dispose()
    container.remove()
  }
}

describe('edges on pockets that fill a bin', () => {
  const limited = new Set<boolean>()
  afterAll(() => {
    // Both happen among these, so neither side of the check above goes untried.
    expect(limited.size).toBe(2)
  })

  it.each(
    POCKET_LIBRARY.flatMap((item) => [
      [item.name, 0.95, { style: 'chamfer', size: 1 }, item] as const,
      [item.name, 3, { style: 'fillet', size: 2 }, item] as const
    ])
  )('%s, %d mm apart: %o', async (_name, spacing, edge, item) => {
    const module = await Module()
    module.setup()
    const params = filled(item, spacing, edge)
    const count = params.pockets.length
    expect(params.pockets.every((pocket) => pocket.edge?.size === edge.size)).toBe(true)

    const baked = buildBinCSG(params, module)
    expect({ ...flaws(baked), sheets: sheets(baked) }).toEqual({ openEdges: 0, flat: 0, sheets: 0 })

    // Just under the top every pocket still stands alone, with a flat top around it.
    const solid = solidFrom(baked, module as unknown as Module3D)
    const top = solid.slice(params.pockets[0].zTop - 0.002)
    expect(top.toPolygons()).toHaveLength(1 + count)
    expect(top.offset(-0.19, 'Round', 2, 64).toPolygons()).toHaveLength(1 + count)

    // The edge as set has room where the sharp bin's material is wide enough for two of them
    // and a flat top. Everywhere else it is cut smaller, and Preview says so.
    const sharp = params.pockets.map((pocket) => ({ ...pocket, edge: undefined }))
    const uncut = solidFrom(buildBinCSG({ ...params, pockets: sharp }, module), module as unknown as Module3D) // prettier-ignore
    const material = uncut.slice(params.pockets[0].zTop - 0.002)
    const between = material.offset(-(edge.size + 0.2), 'Round', 2, 64).toPolygons().length
    const smaller = baked.edgeLimits.filter(({ size }) => size < edge.size)
    expect(smaller.length > 0).toBe(between !== 1 + count)
    expect(edgeWarnings(params, smaller).length > 0).toBe(smaller.length > 0)
    limited.add(smaller.length > 0)
  })
})
