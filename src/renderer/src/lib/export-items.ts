/**
 * What Preview shows and an export can take: every bin and every baseplate (spec 014), as one
 * list.
 */
import { TOUCH_TOLERANCE } from '@/layout-engine/collision'
import type { BinMetadata, LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import { baseplateCuts } from '../../../shared/baseplate-features'
import { outerRect } from '../../../shared/baseplates'
import type { BaseplateRect } from '../../../shared/baseplates'
import { BASEPLATE_PROFILE_HEIGHT } from '../../../shared/gridfinity-dimensions'
import type { GridfinityConfig } from '../../../shared/types/project'
import { BASEPLATE_LABEL } from './baseplates'
import { storedName } from './item-name'
import { binFootprint } from './print-bed'
import type { PrintBed } from './print-bed'

export type ItemKind = 'bin' | 'baseplate'

export interface ExportItem {
  id: string
  kind: ItemKind
  /** The name the person gave it, if any. */
  name?: string
  widthUnits: number
  depthUnits: number
  /** Height in units. A baseplate has none. */
  heightUnits?: number
  /** The size of the box around it, seen from above, in mm. */
  footprint: PrintBed
  /** Its middle on the canvas, where its mesh is centered. */
  center: { x: number; y: number }
  /** The baseplates under a bin, and how high it stands on each. */
  standsOn: Array<{ id: string; lift: number }>
}

export function exportItems(
  bins: ReadonlyArray<LayoutGroup & { metadata: BinMetadata }>,
  plates: readonly LayoutBaseplate[],
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>
): ExportItem[] {
  const unit = gridfinity.baseUnit
  return [
    ...bins.map((bin): ExportItem => {
      const { widthUnits, depthUnits, heightUnits } = bin.metadata
      const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
      const footprint = binFootprint(bin.metadata, gridfinity)
      return {
        id: bin.id,
        kind: 'bin',
        name: storedName(bin.metadata),
        widthUnits,
        depthUnits,
        heightUnits,
        footprint,
        center,
        standsOn: plates
          .filter((plate) => isUnder(outerRect(plate, unit), center, footprint))
          .map((plate) => ({ id: plate.id, lift: liftOn(plate, bin, unit) }))
      }
    }),
    ...plates.map((plate): ExportItem => {
      const { minX, maxX, minY, maxY } = outerRect(plate, unit)
      return {
        id: plate.id,
        kind: 'baseplate',
        name: plate.name || undefined,
        widthUnits: plate.widthUnits,
        depthUnits: plate.depthUnits,
        footprint: { width: maxX - minX, depth: maxY - minY },
        center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
        standsOn: []
      }
    })
  ]
}

/** How far off the plate's cells a bin still drops into the sockets, in mm. */
const ON_GRID = 0.01

/**
 * Whether a plate is under any of a bin, its padding included. One that only touches it is
 * beside it. The margin is for rounding alone, as on a 25.4 mm grid: padding can be as narrow
 * as `ON_GRID`, and a bin over that does stand on the plate.
 */
function isUnder(
  plate: BaseplateRect,
  center: ExportItem['center'],
  { width, depth }: PrintBed
): boolean {
  return (
    center.x + width / 2 > plate.minX + TOUCH_TOLERANCE &&
    center.x - width / 2 < plate.maxX - TOUCH_TOLERANCE &&
    center.y + depth / 2 > plate.minY + TOUCH_TOLERANCE &&
    center.y - depth / 2 < plate.maxY - TOUCH_TOLERANCE
  )
}

/**
 * How high a bin stands on a plate. In line with the cells it sits in the sockets, on the solid
 * under them. Any other rests on top, and so does one that reaches over the padding.
 */
function liftOn(plate: LayoutBaseplate, bin: LayoutGroup, unit: number): number {
  const { base } = baseplateCuts(plate.features, unit)
  const off = (distance: number): number => Math.abs(distance - Math.round(distance / unit) * unit)
  const inLine = off(bin.x - plate.x) <= ON_GRID && off(bin.y - plate.y) <= ON_GRID
  const { left, right, front, back } = plate.padding
  const [width, depth] = [plate.widthUnits * unit, plate.depthUnits * unit]
  const overPadding =
    (left > 0 && bin.x < plate.x - ON_GRID) ||
    (right > 0 && bin.x + bin.width > plate.x + width + ON_GRID) ||
    (front > 0 && bin.y > plate.y + ON_GRID) ||
    (back > 0 && bin.y - bin.height < plate.y - depth - ON_GRID)
  return inLine && !overPadding ? base : base + BASEPLATE_PROFILE_HEIGHT
}

/**
 * How high a bin stands: on the highest of the baseplates under it. `present` are the ones that
 * count, all of them when absent.
 */
export function liftOf({ standsOn }: ExportItem, present?: ReadonlySet<string>): number {
  return Math.max(
    0,
    ...standsOn.flatMap(({ id, lift }) => ((present?.has(id) ?? true) ? [lift] : []))
  )
}

/** Whether an export of `items` in one file has a bin in place on a baseplate. */
export function hasBinsInPlace(items: readonly ExportItem[]): boolean {
  const inFile = new Set(items.map((item) => item.id))
  return items.some(({ standsOn }) => standsOn.some(({ id }) => inFile.has(id)))
}

/** "Bin 2", or "Bin" for one with no name. */
export function itemLabel(item: Pick<ExportItem, 'kind' | 'name'> | undefined): string {
  return item?.name ?? (item?.kind === 'baseplate' ? BASEPLATE_LABEL : 'Bin')
}

/** What to call `items` together: "bin", "baseplates", or "items" when there are both. */
export function itemNoun(items: ReadonlyArray<{ kind: ItemKind }>, count = items.length): string {
  const mixed = items.some((item) => item.kind !== items[0].kind)
  const noun = mixed ? 'item' : (items[0]?.kind ?? 'bin')
  return count === 1 ? noun : `${noun}s`
}
