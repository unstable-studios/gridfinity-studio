/**
 * Compute decorative artwork shapes for a Gridfinity bin.
 *
 * These are non-interactive visual elements rendered inside bin groups:
 * magnet holes, screw holes, and the lip-inset boundary. They communicate
 * bin configuration at a glance on the 2D canvas.
 *
 * All positions are in **group-local coordinates** relative to the centroid
 * (matching how the engine positions children within groups).
 */

import { binCells } from '../../../shared/bin-limits'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { BinMetadata } from './types'
import { LIP_INSET, MAGNET_HOLE_OFFSET as HOLE_OFFSET } from '../../../shared/gridfinity-dimensions'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ArtworkCircle {
  cx: number
  cy: number
  radius: number
  kind: 'magnet' | 'screw'
}

export interface ArtworkLipInset {
  /** Inward offset from the bin edge (mm) */
  inset: number
}

export interface BinArtwork {
  circles: ArtworkCircle[]
  lipInset: ArtworkLipInset | null
}

// ─── Which bins show their holes ────────────────────────────────────────────

/** How many grid cells on the canvas can show holes, all bins together: 8.8 by 4 m of them. */
export const HOLE_CELL_LIMIT = 20_000

/**
 * The bins that show their holes. A hole is a circle of its own on the canvas, and a million
 * of them would freeze the app, so a bin that would take the layout past the limit shows none.
 * Bins are taken in layout order: a new bin never takes the holes from one that was there.
 */
export function binsWithHoles(
  bins: ReadonlyArray<{ id: string; metadata: BinMetadata }>
): Set<string> {
  const shown = new Set<string>()
  let left = HOLE_CELL_LIMIT
  for (const { id, metadata } of bins) {
    const cells = binCells(metadata)
    if (cells > left) continue
    left -= cells
    shown.add(id)
  }
  return shown
}

// ─── Computation ────────────────────────────────────────────────────────────

/**
 * Compute artwork for a bin group.
 *
 * @param meta - Bin metadata (widthUnits, depthUnits, hasLip)
 * @param config - Global gridfinity config (baseUnit, hole settings)
 * @param showHoles - Whether to draw its holes (`binsWithHoles`)
 * @returns Artwork shapes in group-local coordinates (origin at centroid)
 */
export function computeBinArtwork(
  meta: BinMetadata,
  config: GridfinityConfig,
  showHoles: boolean
): BinArtwork {
  const { baseUnit, magnetHoles, screwHoles } = config
  const circles: ArtworkCircle[] = []

  const widthMm = meta.widthUnits * baseUnit
  const depthMm = meta.depthUnits * baseUnit

  // Hole positions: four corners of each grid cell, offset from cell edges.
  // Coordinates relative to centroid (0,0 = center of bin).
  for (let gx = 0; showHoles && gx < meta.widthUnits; gx++) {
    for (let gy = 0; gy < meta.depthUnits; gy++) {
      const cellLeft = gx * baseUnit - widthMm / 2
      const cellBottom = gy * baseUnit - depthMm / 2

      const corners = [
        { cx: cellLeft + HOLE_OFFSET, cy: cellBottom + HOLE_OFFSET },
        { cx: cellLeft + baseUnit - HOLE_OFFSET, cy: cellBottom + HOLE_OFFSET },
        { cx: cellLeft + HOLE_OFFSET, cy: cellBottom + baseUnit - HOLE_OFFSET },
        { cx: cellLeft + baseUnit - HOLE_OFFSET, cy: cellBottom + baseUnit - HOLE_OFFSET }
      ]

      for (const pos of corners) {
        if (magnetHoles.enabled) {
          circles.push({ cx: pos.cx, cy: pos.cy, radius: magnetHoles.diameter / 2, kind: 'magnet' })
        }
        if (screwHoles.enabled) {
          circles.push({ cx: pos.cx, cy: pos.cy, radius: screwHoles.diameter / 2, kind: 'screw' })
        }
      }
    }
  }

  // The bin is smaller than its grid squares by the tolerance, and the guide is drawn from
  // the edge of the grid squares, so the tolerance is part of the distance.
  const lipInset: ArtworkLipInset | null = meta.hasLip
    ? { inset: LIP_INSET + config.tolerance }
    : null

  return { circles, lipInset }
}
