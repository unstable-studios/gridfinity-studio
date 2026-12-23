/**
 * How far inside a bin's outside a pocket stays.
 */
import { OUTER_CORNER_RADIUS } from '../../../shared/gridfinity-dimensions'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'

export type BinOutline = Pick<
  CSGBinParams,
  'widthUnits' | 'depthUnits' | 'baseUnit' | 'tolerance' | 'hasLip'
>

/**
 * How far inside the bin's outer outline a point is, in mm. Negative when it is outside.
 * The outline is a rectangle with rounded corners, centered on the origin.
 */
function insideBy(x: number, y: number, bin: BinOutline): number {
  const halfWidth = (bin.widthUnits * bin.baseUnit) / 2 - bin.tolerance
  const halfDepth = (bin.depthUnits * bin.baseUnit) / 2 - bin.tolerance
  const radius = Math.min(OUTER_CORNER_RADIUS, halfWidth, halfDepth)
  const qx = Math.abs(x) - (halfWidth - radius)
  const qy = Math.abs(y) - (halfDepth - radius)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0))
  const inside = Math.min(Math.max(qx, qy), 0)
  return radius - outside - inside
}

/**
 * How far inside the bin's outline a pocket's drawn outline stays at its closest point, in
 * mm. The bin's outline is convex, so the closest point of a pocket is one of its corners.
 */
export function insetOfOutline(bin: BinOutline, pocket: PocketSpec): number {
  let least = Infinity
  for (let i = 0; i < pocket.vertices.length; i += 2) {
    const x = pocket.posX + pocket.vertices[i]
    const y = pocket.posY + pocket.vertices[i + 1]
    least = Math.min(least, insideBy(x, y, bin))
  }
  return least
}
