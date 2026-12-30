/**
 * The grid cells a bin stands on, and where the holes for its magnets and screws are in them.
 * The canvas, the solid and every check on holes go by these.
 *
 * Cells are counted from the bin's left and front, because that corner is the one on the grid:
 * bins snap by it, and a baseplate's cells start at one. A side in a file need not be a whole
 * number of units. The cell that is only partly under the bin is then the last, at the right or
 * the back.
 *
 * Places are in mm from the bin's middle, x to the right and y to the back.
 */
import { MAGNET_HOLE_OFFSET } from './gridfinity-dimensions'

/** How many cells a side of so many units takes: a part of a unit counts as one. */
export function cellsAlong(units: number): number {
  return Math.max(0, Math.ceil(units))
}

/** The middle of a cell along a side of `units`, counted from 0 at the left or the front. */
export function cellMiddle(index: number, units: number, baseUnit: number): number {
  return baseUnit * (index + 0.5 - units / 2)
}

/** How far from the middle of its cell a hole is, along either side. */
const holeOffset = (baseUnit: number): number => baseUnit / 2 - MAGNET_HOLE_OFFSET

/** The two places that the holes of one cell have along a side of `units`. */
export function cellHoles(index: number, units: number, baseUnit: number): [number, number] {
  const middle = cellMiddle(index, units, baseUnit)
  const offset = holeOffset(baseUnit)
  return [middle - offset, middle + offset]
}

/** The middle of every cell of a bin, column by column, each from the front. */
export function binCellMiddles(
  size: { widthUnits: number; depthUnits: number },
  baseUnit: number
): Array<[number, number]> {
  const { widthUnits, depthUnits } = size
  const middles: Array<[number, number]> = []
  for (let column = 0; column < cellsAlong(widthUnits); column++) {
    for (let row = 0; row < cellsAlong(depthUnits); row++) {
      middles.push([
        cellMiddle(column, widthUnits, baseUnit),
        cellMiddle(row, depthUnits, baseUnit)
      ])
    }
  }
  return middles
}

/** The holes of one kind, for magnets or screws, in each cell: one in each corner. */
export const HOLES_PER_CELL = 4

/** The middle of every magnet or screw hole of a bin: `HOLES_PER_CELL` in each cell. */
export function binHoleCenters(
  size: { widthUnits: number; depthUnits: number },
  baseUnit: number
): Array<[number, number]> {
  const offset = holeOffset(baseUnit)
  return binCellMiddles(size, baseUnit).flatMap(([x, y]): Array<[number, number]> => [
    [x - offset, y - offset],
    [x + offset, y - offset],
    [x + offset, y + offset],
    [x - offset, y + offset]
  ])
}
