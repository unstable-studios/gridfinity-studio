/**
 * The parts of a pocket cut by a split, made as deep as the pocket was. On **Auto** a pocket goes
 * by the holes under it, and its edge by the holes beside it. Each part has only the holes of its
 * own piece, so without this the floor and the edge could step where the pieces meet.
 */
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { tooLargeToBuild } from '../../../shared/bin-limits'
import type { GridfinityConfig, PocketConfig } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'
import { buildBinParams } from './bin-params'
import { MIN_EDGE_SIZE, MIN_WALL_BELOW, roomFor } from './fit-edges'
import { hollowFloorZ } from './hollow-room'
import { withPocketDepth } from './pocket-depth'
import { STANDARD_FLOOR_Z, edgeClearsHoles } from './pocket-holes'

type Bin = LayoutGroup & { metadata: BinMetadata }

/** A pocket, placed from the center of its bin. */
export interface PocketInBin {
  shape: LayoutShape
  bin: Bin
}

/** A pocket as it is cut in its bin: none for a shape that cuts nothing. */
function cutIn({ shape, bin }: PocketInBin, config: GridfinityConfig): Cut[] {
  const params = buildBinParams(bin, [shape], config)
  return params.pockets.map((pocket) => ({ pocket, params }))
}

interface Cut {
  pocket: PocketSpec
  params: CSGBinParams
}

/** How large the holes beside a pocket cut `depth` mm deep let its edge be. */
function edgeRoom({ pocket, params }: Cut, depth: number): number {
  if (!pocket.edge) return 0
  // No larger than the pocket has room for, as `fitEdges` has it.
  const size = Math.max(0, Math.min(pocket.edge.size, depth - MIN_WALL_BELOW))
  const clears = edgeClearsHoles({ ...pocket, depth, edge: { ...pocket.edge, size } }, params)
  return clears ? roomFor(size, clears) : size
}

/**
 * The metadata for every part of a pocket: its own, unless the parts would be cut to different
 * depths, or with different edges, than the pocket `whole`. Then it is set to what the pocket had.
 */
export function partsMetadata(
  whole: PocketInBin,
  parts: readonly PocketInBin[],
  config: GridfinityConfig
): LayoutShape['metadata'] {
  const { metadata } = whole.shape
  const { heightUnits } = whole.bin.metadata
  // Most bins have no hole that matters.
  if (hollowFloorZ({ ...config, heightUnits }) <= STANDARD_FLOOR_Z) return metadata
  const own = parts.flatMap((part) => cutIn(part, config))
  // In a bin too large to build, what is under the pocket is not worked out.
  const before = tooLargeToBuild(whole.bin.metadata) ? [] : cutIn(whole, config)
  const all = [...own, ...before]
  const depth = Math.min(...all.map(({ pocket }) => pocket.depth))
  const edges = all.map((cut) => edgeRoom(cut, depth))
  const edge = Math.min(...edges)

  let kept = metadata
  if (own.some(({ pocket }) => pocket.depth !== depth)) kept = withPocketDepth(kept, depth)
  if (edges.slice(0, own.length).some((size) => size !== edge)) {
    const pocket = { ...(kept?.pocket as PocketConfig) }
    if (pocket.edge && edge >= MIN_EDGE_SIZE) pocket.edge = { ...pocket.edge, size: edge }
    else delete pocket.edge
    kept = { ...kept, pocket }
  }
  return kept
}
