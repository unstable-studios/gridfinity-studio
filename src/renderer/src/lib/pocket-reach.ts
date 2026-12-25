/**
 * How far around its outline a pocket cuts. A pocket beside a bin can still cut it: its
 * clearance and its top edge reach past what is drawn.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutShape } from '@/layout-engine/types'
import type { PocketConfig } from '../../../shared/types/project'
import type { ExpandOptions } from '../../../shared/patterns'
import { DEFAULT_CLEARANCE } from './bin-params'

/** What it takes to tell which copies of a pattern cut their bin. */
export interface PocketOptions extends ExpandOptions {
  /** `gridfinity.tolerance`: a bin's solid starts this far inside its edge on the canvas. */
  tolerance: number
}

const configOf = (shape: Pick<LayoutShape, 'metadata'>): Partial<PocketConfig> | undefined =>
  (shape.metadata as { pocket?: Partial<PocketConfig> } | undefined)?.pocket

/** How much wider than it is drawn a pocket is cut on every side, in mm. */
export const clearanceOf = (shape: Pick<LayoutShape, 'metadata'>): number =>
  Math.max(0, configOf(shape)?.clearance ?? DEFAULT_CLEARANCE)

/** How far past a bin's edge on the canvas a pocket outside it can be and still cut it, in mm. */
export function pocketReach(shape: Pick<LayoutShape, 'metadata'>, tolerance: number): number {
  return Math.max(0, clearanceOf(shape) + (configOf(shape)?.edge?.size ?? 0) - tolerance)
}

/** A box `by` mm larger on every side. */
export function grownBox({ minX, minY, maxX, maxY }: ShapeAABB, by: number): ShapeAABB {
  return { minX: minX - by, minY: minY - by, maxX: maxX + by, maxY: maxY + by }
}
