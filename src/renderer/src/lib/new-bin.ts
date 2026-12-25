/**
 * Adding a bin to the layout, from the sidebar's size grid or by drawing it on the canvas.
 */
import { boxCenter, groupContainsPoint } from '@/layout-engine/containment'
import { onGrid } from '@/layout-engine/input-math'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutShape } from '@/layout-engine/types'
import type { LayoutEngine } from '@/layout-engine/interface'
import { storedName } from './item-name'
import type { NewBinDefaults } from '../../../shared/types/project'

export interface NewBin {
  /** Lower-left corner. */
  x: number
  y: number
  widthUnits: number
  depthUnits: number
}

/**
 * "Bin 4" when the highest numbered bin is "Bin 3", so a name is not handed out twice. The
 * pieces of a split bin, such as "Bin 3 (1 of 2)", "Bin 3b (1 of 2)", "Bin 3b 2 (1 of 2)" or
 * "Bin 3b 2b (1 of 2)", count as Bin 3.
 */
export function nextBinName(names: Array<string | undefined>): string {
  let highest = 0
  for (const name of names) {
    const number = Number(
      name?.match(/^Bin (\d+)(?:[b-z]?(?: \d+[b-z]?)* \(\d+ of \d+\))?$/)?.[1] ?? 0
    )
    if (number > highest) highest = number
  }
  return `Bin ${highest + 1}`
}

/** A row of new bins is at least this many grid units wide before the next row starts. */
const ROW_UNITS = 12

interface Placed {
  /** Lower-left corner. */
  x: number
  y: number
  width: number
  height: number
}

/**
 * Where a bin added from the size grid goes: the first free place reading left to right, then
 * down a row, that leaves one grid unit clear around the new bin. Rows start at the left
 * edge of the layout and are as wide as it, or `ROW_UNITS` if that is wider, so bins wrap
 * instead of running off in one line. `origin` is a corner of the grid, where the first bin
 * goes. Returns the lower-left corner.
 */
export function placeForNewBin(
  existing: Placed[],
  widthUnits: number,
  depthUnits: number,
  unit: number,
  origin: { x: number; y: number } = { x: 0, y: 0 }
): { x: number; y: number } {
  if (existing.length === 0) return { x: origin.x, y: origin.y }

  const width = widthUnits * unit
  const height = depthUnits * unit
  // Rows and columns stay on the canvas grid even if the bin they start from is off it.
  const left = onGrid(Math.min(...existing.map((bin) => bin.x)), unit, origin.x)
  const right = Math.max(...existing.map((bin) => bin.x + bin.width))
  // Rows are counted down from the bottom edge of the highest bin.
  const firstBaseline = onGrid(Math.min(...existing.map((bin) => bin.y)), unit, origin.y)
  const lowest = Math.max(...existing.map((bin) => bin.y))
  const columns = Math.max(ROW_UNITS, Math.ceil((right - left) / unit), widthUnits)
  // Slightly less than a unit, so a bin exactly one unit away is far enough.
  const gap = unit - 1e-6
  /** The first step after `step`, counted in units from `start`, that is a gap past `edge`. */
  const stepPast = (step: number, start: number, edge: number): number => {
    let next = Math.max(step + 1, Math.floor((edge + gap - start) / unit))
    // One more, or two where rounding went the other way.
    for (let more = 0; more < 2 && start + next * unit - gap < edge; more++) next++
    return next
  }

  // Each search of a row goes from bin to bin, and a row without room is followed by the first
  // one that is clear of a bin in its way. So the size of the layout doesn't matter, only the
  // number of bins, and there are no more rows to search than bins.
  const leftToRight = [...existing].sort((a, b) => a.x - b.x)
  // One row past the lowest bin is always free, so the search ends.
  const rows = Math.ceil((lowest - firstBaseline) / unit) + depthUnits + 2
  let row = 0
  for (let searched = 0; searched <= existing.length && row <= rows; searched++) {
    const y = firstBaseline + row * unit
    const inWay = leftToRight.filter(
      (bin) => !(y + gap <= bin.y - bin.height || bin.y <= y - height - gap)
    )
    let column = 0
    for (const bin of inWay) {
      const x = left + column * unit
      if (x + width + gap <= bin.x) break
      if (bin.x + bin.width > x - gap) column = stepPast(column, left, bin.x + bin.width)
    }
    if (column + widthUnits <= columns) return { x: left + column * unit, y }
    row = Math.min(...inWay.map((bin) => stepPast(row, firstBaseline, bin.y + height)))
  }
  return { x: left, y: lowest + height + unit }
}

/**
 * Add a bin, select it, and return its id. One undo step.
 *
 * With `adoptShapes`, shapes that are in no bin and whose middle is inside the new one become
 * its pockets: drawing a bin around a shape puts the shape in the bin.
 */
export function addBin(
  engine: LayoutEngine,
  bin: NewBin,
  baseUnit: number,
  /** The height and lip the bin starts with: the project's defaults for new bins. */
  defaults: NewBinDefaults,
  options: { adoptShapes?: boolean } = {}
): string {
  const id = crypto.randomUUID()
  const width = bin.widthUnits * baseUnit
  const height = bin.depthUnits * baseUnit
  const metadata: BinMetadata = {
    widthUnits: bin.widthUnits,
    depthUnits: bin.depthUnits,
    heightUnits: defaults.heightUnits,
    hasLip: defaults.hasLip,
    name: nextBinName(
      engine
        .getAllGroups()
        .filter(isBinGroup)
        .map((group) => storedName(group.metadata))
    )
  }
  // A shape is in the bin when the center of the box around it is, as when it is dropped.
  const area = { x: bin.x, y: bin.y, width, height }
  const inside = (shape: LayoutShape): boolean => {
    const box = engine.getShapeBounds(shape.id)
    if (!box) return false
    const { x, y } = boxCenter(box)
    return groupContainsPoint(area, x, y)
  }
  const adopted = options.adoptShapes
    ? engine.getAllShapes().filter((shape) => shape.groupId === null && inside(shape))
    : []

  engine.batch(() => {
    engine.createGroup({
      id,
      x: bin.x,
      y: bin.y,
      width,
      height,
      rotation: 0,
      childIds: [],
      style: {
        fill: 'rgba(96, 165, 250, 0.05)',
        stroke: '#60a5fa',
        strokeWidth: 1,
        cornerRadius: 4
      },
      metadata
    })
    for (const shape of adopted) engine.addToGroup(shape.id, id)
  })
  engine.select([id])
  return id
}
