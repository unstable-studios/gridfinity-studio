/**
 * Adding, copying and pasting baseplates (spec 014).
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutBaseplate } from '@/layout-engine/types'
import {
  NO_PADDING,
  outerRect,
  overlappingBaseplates,
  resizedBaseplate
} from '../../../shared/baseplates'
import type { BaseplateRect } from '../../../shared/baseplates'
import { copyName } from './clipboard'
import { placeForNewBin, type NewBin } from './new-bin'

/** What the lists, menus and history call a baseplate with no name. */
export const BASEPLATE_LABEL = 'Baseplate'

/** Shown where someone would look for their baseplates in Preview or an export. */
export const BASEPLATES_NOT_EXPORTED = 'Baseplates can’t be previewed or exported yet.'

export const BASEPLATE_OVERLAP_TEXT = 'Overlaps another baseplate.'

export function baseplateName(plate: LayoutBaseplate): string {
  return plate.name || BASEPLATE_LABEL
}

/** "Baseplate 4" when the highest numbered one is "Baseplate 3". */
export function nextBaseplateName(plates: readonly LayoutBaseplate[]): string {
  const numbers = plates.map((plate) => Number(plate.name?.match(/^Baseplate (\d+)$/)?.[1] ?? 0))
  return `${BASEPLATE_LABEL} ${Math.max(0, ...numbers) + 1}`
}

/** Where a baseplate added by its size goes, as for a bin: the first place with room around. */
export function placeForNewBaseplate(
  plates: readonly LayoutBaseplate[],
  widthUnits: number,
  depthUnits: number,
  unit: number
): { x: number; y: number } {
  const taken = plates.map((plate) => {
    const { minX, maxX, minY, maxY } = outerRect(plate, unit)
    return { x: minX, y: maxY, width: maxX - minX, height: maxY - minY }
  })
  return placeForNewBin(taken, widthUnits, depthUnits, unit)
}

/** Add a plain baseplate and select it. One undo step. */
export function addBaseplate(engine: LayoutEngine, place: NewBin): void {
  const id = crypto.randomUUID()
  engine.addBaseplate({
    id,
    name: nextBaseplateName(engine.getAllBaseplates()),
    x: place.x,
    y: place.y,
    widthUnits: place.widthUnits,
    depthUnits: place.depthUnits,
    padding: { ...NO_PADDING },
    features: []
  })
  engine.select([id])
}

/** Give a baseplate another size. Its lower-left corner stays put, as a bin's does. */
export function resizeBaseplate(
  engine: LayoutEngine,
  id: string,
  size: { widthUnits?: number; depthUnits?: number }
): void {
  const plate = engine.getBaseplate(id)
  if (!plate) return
  const to = { x: plate.x, y: plate.y, widthUnits: plate.widthUnits, depthUnits: plate.depthUnits }
  const next = resizedBaseplate(plate, { ...to, ...size }, engine.getGridConfig().size)
  // Named, so that cuts that are gone are taken away.
  engine.updateBaseplate(id, { ...next, cuts: next.cuts })
}

/** The box around several baseplates. */
function boxAround(plates: readonly LayoutBaseplate[], unit: number): BaseplateRect {
  const rects = plates.map((plate) => outerRect(plate, unit))
  return {
    minX: Math.min(...rects.map((rect) => rect.minX)),
    maxX: Math.max(...rects.map((rect) => rect.maxX)),
    minY: Math.min(...rects.map((rect) => rect.minY)),
    maxY: Math.max(...rects.map((rect) => rect.maxY))
  }
}

function isFree(
  plates: readonly LayoutBaseplate[],
  existing: readonly LayoutBaseplate[],
  unit: number
): boolean {
  return plates.every((plate) => !overlappingBaseplates([plate, ...existing], unit).has(plate.id))
}

/** `copied` moved by `dx`, `dy`, as new baseplates. */
function placed(
  copied: readonly LayoutBaseplate[],
  dx: number,
  dy: number,
  isCopy: boolean,
  newId: () => string
): LayoutBaseplate[] {
  return copied.map((plate) => ({
    ...structuredClone(plate),
    id: newId(),
    ...(isCopy && plate.name && { name: copyName(plate.name) }),
    x: plate.x + dx,
    y: plate.y + dy
  }))
}

/**
 * The baseplates a paste adds. They keep their arrangement and go back where they were copied
 * from when that space is free, as after a cut, and otherwise to the right of every baseplate,
 * at least a cell clear. They move by whole cells, so they stay on the grid they were on.
 *
 * `isCopy` is false for the first paste after a cut, which puts back the things themselves.
 */
export function planBaseplatePaste(
  copied: readonly LayoutBaseplate[],
  existing: readonly LayoutBaseplate[],
  unit: number,
  isCopy: boolean,
  newId: () => string
): LayoutBaseplate[] {
  const there = placed(copied, 0, 0, isCopy, newId)
  if (isFree(there, existing, unit)) return there
  const room = boxAround(existing, unit).maxX + unit - boxAround(copied, unit).minX
  return placed(copied, Math.ceil(room / unit - 1e-6) * unit, 0, isCopy, newId)
}

/**
 * The baseplates a paste adds with the middle of them all near `point`, as near as whole cells
 * allow, or null when one would lie on another.
 */
export function planBaseplatePasteAt(
  copied: readonly LayoutBaseplate[],
  existing: readonly LayoutBaseplate[],
  unit: number,
  point: { x: number; y: number },
  isCopy: boolean,
  newId: () => string
): LayoutBaseplate[] | null {
  const box = boxAround(copied, unit)
  const cells = (distance: number): number => Math.round(distance / unit) * unit
  const plates = placed(
    copied,
    cells(point.x - (box.minX + box.maxX) / 2),
    cells(point.y - (box.minY + box.maxY) / 2),
    isCopy,
    newId
  )
  return isFree(plates, existing, unit) ? plates : null
}
