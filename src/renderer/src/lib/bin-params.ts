/**
 * Turns a bin and its shapes, as laid out in the editor, into the parameters of the solid.
 */
import { isDivider } from '@/layout-engine/types'
import type { LayoutGroup, LayoutShape, BinMetadata } from '@/layout-engine/types'
import { autoPocketDepth, holesUnder } from './pocket-holes'
import { copySourceId } from './pattern-pockets'
import { shapeToPocketOutline } from './pocket-vertices'
import { storedName } from './item-name'
import type { CSGBinParams, DividerSpec, PocketSpec } from '../../../shared/types/worker'
import { dividerEnds } from '../../../shared/dividers'
import { computeDefaultPocketDepth } from '../../../shared/types/project'
import type { GridfinityConfig, PocketConfig } from '../../../shared/types/project'

/** How much bigger than drawn a pocket is cut, in mm, when the shape does not say. */
export const DEFAULT_CLEARANCE = 0.25

interface ShapePocketMetadata {
  pocket?: Partial<PocketConfig>
}

/**
 * What the geometry worker needs to build a bin: its size, the project's Gridfinity settings,
 * a pocket for each of its shapes that can be cut, and, in a hollow bin, its dividers.
 */
export function buildBinParams(
  bin: LayoutGroup & { metadata: BinMetadata },
  childShapes: LayoutShape[],
  config: GridfinityConfig
): CSGBinParams {
  const { widthUnits, depthUnits, heightUnits } = bin.metadata
  const size = { ...config, widthUnits, depthUnits, heightUnits }
  const totalH = heightUnits * config.unitHeight
  const standardDepth = computeDefaultPocketDepth(heightUnits, config.unitHeight)
  /** For each patterned shape, how deep the first of its copies is. */
  const depthOfCopies = new Map<string, number>()
  let unevenCopies = false
  const pockets: PocketSpec[] = []
  const dividers: DividerSpec[] = []
  const hollow = bin.metadata.hollow === true
  const names = new Map(childShapes.map(({ id, metadata }) => [id, storedName(metadata)]))

  for (const shape of childShapes) {
    if (isDivider(shape)) {
      if (!hollow) continue
      // y flipped, as for pockets below.
      const [a, b] = dividerEnds(shape)
      dividers.push({ ax: a.x, ay: -a.y, bx: b.x, by: -b.y, thickness: shape.thickness })
      continue
    }
    const outline = shapeToPocketOutline(shape)
    if (!outline) continue

    const meta = shape.metadata as ShapePocketMetadata | undefined
    const setDepth = meta?.pocket?.depth ?? undefined
    const clearance = meta?.pocket?.clearance ?? DEFAULT_CLEARANCE
    const edge = meta?.pocket?.edge

    const source = copySourceId(shape.id)
    const copyOf = source === shape.id ? undefined : names.get(source)
    const pocket: PocketSpec = {
      name: storedName(shape.metadata),
      ...(copyOf !== undefined && { copyOf }),
      ...outline,
      depth: setDepth ?? standardDepth,
      clearance,
      ...(edge && { edge }),
      // The CSG builder works in math y-up (positive cy = "back" of the bin
      // in slicer convention), but the editor stores shape.y in screen-y-down
      // convention (small y = "top of design"). Flip the Y sign at the
      // boundary so a shape drawn at the top of the design lands at the
      // back of the bin in 3D, not the front. Vertex Y is normalized
      // separately in shapeToPocketOutline.
      posX: shape.x,
      posY: -shape.y,
      zTop: totalH
    }
    if (setDepth === undefined) {
      pocket.depth = autoPocketDepth(size, holesUnder(pocket, size).floorZ)
      if (pocket.depth < standardDepth) pocket.raised = true
      const others = depthOfCopies.get(source)
      if (others === undefined) depthOfCopies.set(source, pocket.depth)
      else if (others !== pocket.depth) unevenCopies = true
    }
    pockets.push(pocket)
  }

  return {
    name: storedName(bin.metadata),
    widthUnits,
    depthUnits,
    heightUnits,
    baseUnit: config.baseUnit,
    unitHeight: config.unitHeight,
    tolerance: config.tolerance,
    hasLip: bin.metadata.hasLip,
    hollow,
    magnetHoles: config.magnetHoles,
    screwHoles: config.screwHoles,
    pockets,
    ...(unevenCopies && { unevenCopies }),
    dividers
  }
}
