/**
 * What Preview shows and an export can take: every bin and every baseplate (spec 014), as one
 * list.
 */
import type { BinMetadata, LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import { baseThickness } from '../../../shared/baseplate-features'
import { outerRect } from '../../../shared/baseplates'
import { BASEPLATE_PROFILE_HEIGHT } from '../../../shared/gridfinity-dimensions'
import type { GridfinityConfig } from '../../../shared/types/project'
import { BASEPLATE_LABEL, baseplateUnder } from './baseplates'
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
  /** For a bin on a baseplate: which one, and how high the bin stands on it. */
  standsOn?: { id: string; lift: number }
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
      const plate = baseplateUnder(center, plates, unit)
      return {
        id: bin.id,
        kind: 'bin',
        name: storedName(bin.metadata),
        widthUnits,
        depthUnits,
        heightUnits,
        footprint: binFootprint(bin.metadata, gridfinity),
        center,
        ...(plate && { standsOn: { id: plate.id, lift: liftOn(plate, bin, unit) } })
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
        center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
      }
    })
  ]
}

/** How far off the plate's cells a bin still drops into the sockets, in mm. */
const ON_GRID = 0.01

/** A bin in line with the cells sits in the sockets, on the solid under them. Any other rests on top. */
function liftOn(plate: LayoutBaseplate, bin: { x: number; y: number }, unit: number): number {
  const base = baseThickness(plate.features)
  const off = (distance: number): number => Math.abs(distance - Math.round(distance / unit) * unit)
  const inLine = off(bin.x - plate.x) <= ON_GRID && off(bin.y - plate.y) <= ON_GRID
  return inLine ? base : base + BASEPLATE_PROFILE_HEIGHT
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
