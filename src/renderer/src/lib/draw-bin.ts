/**
 * The bin a drag on the canvas draws: the whole grid cells between where the drag started
 * and where the pointer is.
 */
import type { Point } from './draw-box'
import { checkGroupCollision } from '@/layout-engine/collision'
import type { LayoutGroup } from '@/layout-engine/types'
import { BIN_LIMITS } from '../../../shared/bin-limits'

export interface DrawnBin {
  /** Lower-left corner, as a `LayoutGroup` stores it: the largest y, since y grows downward. */
  x: number
  y: number
  width: number
  height: number
  widthUnits: number
  depthUnits: number
}

/**
 * Bin covering every grid cell from the one under `start` to the one under `current`.
 * A drag that never leaves its cell makes a 1×1 bin, and one that goes past the largest bin
 * there is makes that, from the cell it started in. `origin` is a corner of the grid.
 */
export function binFromDrag(
  start: Point,
  current: Point,
  baseUnit: number,
  origin: Point = { x: 0, y: 0 }
): DrawnBin {
  const cell = (value: number): number => Math.floor(value / baseUnit)
  /** The cell to reach to: the one at `to`, or as near it as a bin of `most` cells goes. */
  const reach = (from: number, to: number, most: number): number =>
    Math.min(from + most - 1, Math.max(from - most + 1, to))
  const column = cell(start.x - origin.x)
  const row = cell(start.y - origin.y)
  const toColumn = reach(column, cell(current.x - origin.x), BIN_LIMITS.widthUnits)
  const toRow = reach(row, cell(current.y - origin.y), BIN_LIMITS.depthUnits)
  const firstColumn = Math.min(column, toColumn)
  const lastColumn = Math.max(column, toColumn)
  const firstRow = Math.min(row, toRow)
  const lastRow = Math.max(row, toRow)
  const widthUnits = lastColumn - firstColumn + 1
  const depthUnits = lastRow - firstRow + 1
  return {
    x: origin.x + firstColumn * baseUnit,
    y: origin.y + (lastRow + 1) * baseUnit,
    width: widthUnits * baseUnit,
    height: depthUnits * baseUnit,
    widthUnits,
    depthUnits
  }
}

/** Whether a bin drawn there would sit on one of `groups`. */
export function binOverlaps(groups: LayoutGroup[], bin: DrawnBin): boolean {
  return checkGroupCollision(bin, '', groups) !== null
}
