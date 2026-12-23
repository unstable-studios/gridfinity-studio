/**
 * The parts of a pocket cut by a split, made as deep as the pocket was. On **Auto** a pocket goes
 * by the holes under it, and its edge by the holes beside it. Each part has only the holes of its
 * own piece, so without this the floor and the edge could step where the pieces meet.
 */
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { tooLargeToBuild } from '../../../shared/bin-limits'
import type { GridfinityConfig, PocketConfig } from '../../../shared/types/project'
import { buildBinParams } from './bin-params'
import { MIN_EDGE_SIZE, roomFor } from './fit-edges'
import { hollowFloorZ } from './hollow-room'
import { withPocketDepth } from './pocket-depth'
import { STANDARD_FLOOR_Z, edgeClearsHoles } from './pocket-holes'

type Bin = LayoutGroup & { metadata: BinMetadata }

/** A pocket, placed from the center of its bin. */
export interface PocketInBin {
  shape: LayoutShape
  bin: Bin
}

/** How deep a pocket is cut, and how large the holes beside it let its edge be. */
function limitsOf({ shape, bin }: PocketInBin, config: GridfinityConfig) {
  const params = buildBinParams(bin, [shape], config)
  const [pocket] = params.pockets
  if (!pocket) return null
  const size = pocket.edge?.size ?? 0
  const clears = edgeClearsHoles(pocket, params)
  return { depth: pocket.depth, edge: clears ? roomFor(size, clears) : size }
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
  const own = parts.flatMap((part) => limitsOf(part, config) ?? [])
  // In a bin too large to build, what is under the pocket is not worked out.
  const before = tooLargeToBuild(whole.bin.metadata) ? null : limitsOf(whole, config)
  const all = before ? [...own, before] : own
  const depth = Math.min(...all.map((limits) => limits.depth))
  const edge = Math.min(...all.map((limits) => limits.edge))

  let kept = metadata
  if (own.some((limits) => limits.depth !== depth)) kept = withPocketDepth(kept, depth)
  if (own.some((limits) => limits.edge !== edge)) {
    const pocket = { ...(kept?.pocket as PocketConfig) }
    if (pocket.edge && edge >= MIN_EDGE_SIZE) pocket.edge = { ...pocket.edge, size: edge }
    else delete pocket.edge
    kept = { ...kept, pocket }
  }
  return kept
}
