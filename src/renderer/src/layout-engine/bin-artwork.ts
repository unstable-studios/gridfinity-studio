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

import { HOLES_PER_CELL, binHoleCenters } from '../../../shared/bin-cells'
import { binCells } from '../../../shared/bin-limits'
import { cutsHole } from '../../../shared/hole-parts'
import type { GridfinityConfig } from '../../../shared/types/project'
import type { BinMetadata } from './types'
import { LIP_INSET } from '../../../shared/gridfinity-dimensions'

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

/**
 * How many holes the canvas can show, all bins together. With magnet holes alone that is 20,000
 * grid cells, 8.4 by 4.2 m of them, and half as many with screw holes too.
 */
export const HOLE_LIMIT = 80_000

/**
 * The bins that show their holes, as `config` has them cut. A hole is a circle of its own on the
 * canvas, and a million of them would freeze the app, so a bin that would take the layout past
 * the limit shows none. Bins are taken in layout order: a new bin never takes the holes from one
 * that was there. None shows any when no holes are cut: then nothing is worked out for a bin of
 * any size.
 */
export function binsWithHoles(
  bins: ReadonlyArray<{ id: string; metadata: BinMetadata }>,
  config: Pick<GridfinityConfig, 'magnetHoles' | 'screwHoles'>
): Set<string> {
  const shown = new Set<string>()
  const kinds = [config.magnetHoles, config.screwHoles].filter(cutsHole).length
  if (kinds === 0) return shown
  let left = HOLE_LIMIT
  for (const { id, metadata } of bins) {
    const holes = binCells(metadata) * HOLES_PER_CELL * kinds
    if (holes > left) continue
    left -= holes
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

  const cut = cutsHole(magnetHoles) || cutsHole(screwHoles)
  for (const [cx, back] of showHoles && cut ? binHoleCenters(meta, baseUnit) : []) {
    // On the canvas y goes down, to the front of the bin.
    const cy = -back
    if (cutsHole(magnetHoles)) {
      circles.push({ cx, cy, radius: magnetHoles.diameter / 2, kind: 'magnet' })
    }
    if (cutsHole(screwHoles)) {
      circles.push({ cx, cy, radius: screwHoles.diameter / 2, kind: 'screw' })
    }
  }

  // The bin is smaller than its grid squares by the tolerance, and the guide is drawn from
  // the edge of the grid squares, so the tolerance is part of the distance.
  const lipInset: ArtworkLipInset | null = meta.hasLip
    ? { inset: LIP_INSET + config.tolerance }
    : null

  return { circles, lipInset }
}
