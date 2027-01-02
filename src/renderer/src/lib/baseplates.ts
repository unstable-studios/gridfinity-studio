/**
 * Adding, changing, copying and pasting baseplates (spec 014). A change that is an undo step of
 * its own first records one that is still in progress, such as arrow-key steps of a size, which would
 * otherwise be part of it.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import { checkGroupCollision } from '@/layout-engine/collision'
import { shiftOntoGrid } from '@/layout-engine/input-math'
import type { GridConfig, LayoutBaseplate, LayoutGroup } from '@/layout-engine/types'
import {
  BASEPLATE_LIMITS,
  NO_PADDING,
  outerRect,
  overlappingBaseplates,
  resizedBaseplate,
  shiftWithinLimits
} from '../../../shared/baseplates'
import type { BaseplateFeature, BaseplatePadding, BaseplateRect } from '../../../shared/baseplates'
import { BASEPLATE_FEATURES, featureModule } from '../../../shared/baseplate-features'
import { intoRange } from '../../../shared/file-limits'
import type { GridfinityConfig } from '../../../shared/types/project'
import { copyName, planPasteBy } from './clipboard'
import type { ClipboardContent, PastePlan } from './clipboard'
import type { DrawnBin } from './draw-bin'
import type { Point } from './draw-box'
import { placeForNewBin, type NewBin } from './new-bin'
import { flushPendingCommits } from './pending-commits'

/** What the lists, menus and history call a baseplate with no name. */
export const BASEPLATE_LABEL = 'Baseplate'

export const BASEPLATE_OVERLAP_TEXT = 'Overlaps another baseplate.'

export function baseplateName(plate: LayoutBaseplate): string {
  return plate.name || BASEPLATE_LABEL
}

/** "Baseplate 4" when the highest numbered one is "Baseplate 3". */
export function nextBaseplateName(plates: readonly LayoutBaseplate[]): string {
  const numbers = plates.map((plate) => Number(plate.name?.match(/^Baseplate (\d+)$/)?.[1] ?? 0))
  return `${BASEPLATE_LABEL} ${Math.max(0, ...numbers) + 1}`
}

/**
 * The grid lines a baseplate's corner can be on along one axis, counted from the one at `origin`.
 * Cells can be so large that none of those is within the limits, and then they count from 0.
 */
function cornerLines(
  origin: number,
  unit: number
): { origin: number; first: number; last: number } {
  const limit = BASEPLATE_LIMITS.position
  let first = Math.ceil((-limit - origin) / unit)
  if (origin + first * unit < -limit) first++
  let last = Math.floor((limit - origin) / unit)
  if (origin + last * unit > limit) last--
  return first <= last ? { origin, first, last } : cornerLines(0, unit)
}

/**
 * The baseplate a drag draws, as a bin is drawn: every cell from the one under `start` to the
 * one under `current`, up to the limits on its size and place. `origin` is a corner of the grid.
 */
export function baseplateFromDrag(
  start: Point,
  current: Point,
  unit: number,
  origin: Point = { x: 0, y: 0 }
): DrawnBin {
  const across = cornerLines(origin.x, unit)
  const deep = cornerLines(origin.y, unit)
  /** The first and last cell along one axis, where the corner can be from line `min` to `max`. */
  const cells = (from: number, to: number, min: number, max: number): [number, number] => {
    const cell = (at: number): number => Math.min(max, Math.max(min, Math.floor(at / unit)))
    const first = cell(from)
    const reach = BASEPLATE_LIMITS.cells - 1
    const end = Math.min(first + reach, Math.max(first - reach, cell(to)))
    return [Math.min(first, end), Math.max(first, end)]
  }
  const [left, right] = cells(
    start.x - across.origin,
    current.x - across.origin,
    across.first,
    across.last
  )
  // The corner is at the front, the far side of the last row.
  const [back, front] = cells(
    start.y - deep.origin,
    current.y - deep.origin,
    deep.first - 1,
    deep.last - 1
  )
  const widthUnits = right - left + 1
  const depthUnits = front - back + 1
  return {
    x: across.origin + left * unit,
    y: deep.origin + (front + 1) * unit,
    width: widthUnits * unit,
    height: depthUnits * unit,
    widthUnits,
    depthUnits
  }
}

/**
 * Where a baseplate added by its size goes, as for a bin: the first place with room around. When
 * that is past the limits it goes as near as they allow, and can lie on another.
 */
export function placeForNewBaseplate(
  plates: readonly LayoutBaseplate[],
  widthUnits: number,
  depthUnits: number,
  unit: number,
  origin: Point = { x: 0, y: 0 }
): { x: number; y: number } {
  const taken = plates.map((plate) => {
    const { minX, maxX, minY, maxY } = outerRect(plate, unit)
    return { x: minX, y: maxY, width: maxX - minX, height: maxY - minY }
  })
  const place = placeForNewBin(taken, widthUnits, depthUnits, unit, origin)
  const { dx, dy } = shiftWithinLimits([place], 0, 0, unit)
  return { x: place.x + dx, y: place.y + dy }
}

/** A plain baseplate at `place`, under a new id, named as the next after `plates`. */
export function plainBaseplate(place: NewBin, plates: readonly LayoutBaseplate[]): LayoutBaseplate {
  return {
    id: crypto.randomUUID(),
    name: nextBaseplateName(plates),
    x: place.x,
    y: place.y,
    widthUnits: place.widthUnits,
    depthUnits: place.depthUnits,
    padding: { ...NO_PADDING },
    features: []
  }
}

/** Add a plain baseplate, select it, and return its id. One undo step. */
export function addBaseplate(engine: LayoutEngine, place: NewBin): string {
  flushPendingCommits()
  const plate = plainBaseplate(place, engine.getAllBaseplates())
  engine.addBaseplate(plate)
  engine.select([plate.id])
  return plate.id
}

/** Give all these baseplates one name. One undo step. */
export function renameBaseplates(engine: LayoutEngine, ids: readonly string[], name: string): void {
  flushPendingCommits()
  engine.batch(() => {
    for (const id of ids) engine.updateBaseplate(id, { name })
  })
}

/**
 * Give a baseplate another size. Its lower-left corner stays put, as a bin's does. With
 * `transient` it is one step of a change still in progress, for `finishAdjusting` to record:
 * `cutsFrom` is the baseplate as that began, so that cuts outside a size passed on the way stay.
 */
export function resizeBaseplate(
  engine: LayoutEngine,
  id: string,
  size: { widthUnits?: number; depthUnits?: number },
  options?: { transient?: boolean; cutsFrom?: LayoutBaseplate }
): void {
  if (!options?.transient) flushPendingCommits()
  const now = engine.getBaseplate(id)
  if (!now) return
  const plate = { ...now, cuts: (options?.cutsFrom ?? now).cuts }
  const to = { x: plate.x, y: plate.y, widthUnits: plate.widthUnits, depthUnits: plate.depthUnits }
  const next = resizedBaseplate(plate, { ...to, ...size }, engine.getGridConfig().size)
  // Named, so that cuts that are gone are taken away.
  engine.updateBaseplate(id, { ...next, cuts: next.cuts }, { transient: options?.transient })
}

/**
 * Set the padding on one side of each of these baseplates, as one change. `valueFor` gives the
 * width for each of `ids` by its place there, and it goes as near as the limits allow. With
 * `transient` it is one step of a change still in progress, for `finishAdjusting` to record.
 */
export function setPadding(
  engine: LayoutEngine,
  ids: readonly string[],
  side: keyof BaseplatePadding,
  valueFor: (index: number) => number,
  options?: { transient?: boolean }
): void {
  engine.batch(() => {
    ids.forEach((id, i) => {
      const plate = engine.getBaseplate(id)
      if (!plate) return
      const width = Math.min(BASEPLATE_LIMITS.padding, Math.max(0, valueFor(i)))
      engine.updateBaseplate(id, { padding: { ...plate.padding, [side]: width } }, options)
    })
  })
}

/** Record what transient changes made of these baseplates, as one change. */
export function finishAdjusting(engine: LayoutEngine, ids: readonly string[]): void {
  engine.batch(() => {
    for (const id of ids) engine.updateBaseplate(id, {})
  })
}

/**
 * Give baseplates a feature, as a project's settings start it, or take it away. One undo step.
 * One that has the feature already keeps it as it is.
 */
export function toggleFeature(
  engine: LayoutEngine,
  ids: readonly string[],
  type: BaseplateFeature['type'],
  on: boolean,
  project: GridfinityConfig
): void {
  flushPendingCommits()
  engine.batch(() => {
    for (const id of ids) {
      const features = engine.getBaseplate(id)?.features ?? []
      const has = features.some((feature) => feature.type === type)
      if (has === on) continue
      const wanted = BASEPLATE_FEATURES.flatMap((module) => {
        if (module.type === type) return on ? [module.defaults(project)] : []
        return features.filter((feature) => feature.type === module.type)
      })
      engine.updateBaseplate(id, { features: wanted })
    }
  })
}

/**
 * Change one setting of a feature on each of the baseplates that have it, as one change.
 * `valueFor` gives the value for each of `ids` by its place there. A length stays in the range
 * of its field. With `transient` it is one step of a change still in progress, for
 * `finishAdjusting` to record.
 */
export function setFeatureField(
  engine: LayoutEngine,
  ids: readonly string[],
  type: BaseplateFeature['type'],
  key: string,
  valueFor: (index: number) => number | string,
  options?: { transient?: boolean }
): void {
  if (!options?.transient) flushPendingCommits()
  const field = featureModule(type).fields.find((one) => one.key === key)
  engine.batch(() => {
    ids.forEach((id, i) => {
      const plate = engine.getBaseplate(id)
      if (!plate) return
      const wanted = valueFor(i)
      const value =
        typeof wanted === 'number' && field?.kind === 'length'
          ? intoRange(wanted, field.range)
          : wanted
      const features = plate.features.map((feature) =>
        feature.type === type ? ({ ...feature, [key]: value } as BaseplateFeature) : feature
      )
      engine.updateBaseplate(id, { features }, options)
    })
  })
}

/** Baseplates that were cut or copied, with the bins that go along, if any do. */
export interface CopiedBaseplates {
  plates: LayoutBaseplate[]
  contents: ClipboardContent | null
}

/** What a paste adds, all under new ids. */
export interface BaseplatePastePlan {
  plates: LayoutBaseplate[]
  contents: PastePlan | null
}

/** What is on the canvas already, for a paste to keep clear of. */
interface Existing {
  plates: readonly LayoutBaseplate[]
  bins: LayoutGroup[]
}

/** The box around several baseplates. */
export function boxAround(plates: readonly LayoutBaseplate[], unit: number): BaseplateRect {
  const rects = plates.map((plate) => outerRect(plate, unit))
  return {
    minX: Math.min(...rects.map((rect) => rect.minX)),
    maxX: Math.max(...rects.map((rect) => rect.maxX)),
    minY: Math.min(...rects.map((rect) => rect.minY)),
    maxY: Math.max(...rects.map((rect) => rect.maxY))
  }
}

/** Whether no bin of a paste lands on a bin that is there. */
function binsAreFree(plan: BaseplatePastePlan, existing: Existing): boolean {
  const bins = plan.contents?.groups ?? []
  return bins.every((bin) => checkGroupCollision(bin, bin.id, existing.bins) === null)
}

function isFree(plan: BaseplatePastePlan, existing: Existing, unit: number): boolean {
  return (
    plan.plates.every(
      (plate) => !overlappingBaseplates([plate, ...existing.plates], unit).has(plate.id)
    ) && binsAreFree(plan, existing)
  )
}

/** `copied` moved by `dx`, `dy`, as new baseplates and bins. */
function placed(
  { plates, contents }: CopiedBaseplates,
  dx: number,
  dy: number,
  isCopy: boolean,
  newId: () => string
): BaseplatePastePlan {
  return {
    plates: plates.map((plate) => ({
      ...structuredClone(plate),
      id: newId(),
      ...(isCopy && plate.name && { name: copyName(plate.name) }),
      x: plate.x + dx,
      y: plate.y + dy
    })),
    contents: contents && planPasteBy(contents, { x: dx, y: dy }, isCopy, newId)
  }
}

/** The canvas grid, for pasted baseplates to go on. */
type PasteGrid = Pick<GridConfig, 'size' | 'origin'>

/**
 * What a paste of baseplates adds. They keep their arrangement and go back where they were copied
 * from when that space is free, as after a cut, and otherwise to the right of every baseplate,
 * at least a cell clear, as far as the limits allow. Either way the first one goes on `grid`,
 * which can have moved since. With bins on them they also go to the right of every bin, as pasted
 * bins do, and null is for when the limits leave no place where none lands on another bin.
 *
 * `isCopy` is false for the first paste after a cut, which puts back the things themselves.
 */
export function planBaseplatePaste(
  copied: CopiedBaseplates,
  existing: Existing,
  grid: PasteGrid,
  isCopy: boolean,
  newId: () => string
): BaseplatePastePlan | null {
  const unit = grid.size
  const back = shiftOntoGrid(copied.plates, 0, 0, grid)
  const there = placed(copied, back.dx, back.dy, isCopy, newId)
  if (isFree(there, existing, unit)) return there
  const bins = copied.contents?.groups ?? []
  const inWay = bins.length > 0 ? existing.bins : []
  const right = Math.max(
    boxAround(existing.plates, unit).maxX,
    ...inWay.map((bin) => bin.x + bin.width)
  )
  const left = Math.min(boxAround(copied.plates, unit).minX, ...bins.map((bin) => bin.x)) + back.dx
  const cells = Math.ceil((right + unit - left) / unit - 1e-6)
  const { dx, dy } = shiftOntoGrid(copied.plates, back.dx + cells * unit, 0, grid)
  const plan = placed(copied, dx, dy, isCopy, newId)
  return binsAreFree(plan, existing) ? plan : null
}

/**
 * What a paste adds with the middle of all the baseplates near `point`, as near as puts the
 * first one on the grid, or null when one would lie on another, or a bin on another bin.
 */
export function planBaseplatePasteAt(
  copied: CopiedBaseplates,
  existing: Existing,
  grid: PasteGrid,
  point: { x: number; y: number },
  isCopy: boolean,
  newId: () => string
): BaseplatePastePlan | null {
  const unit = grid.size
  const box = boxAround(copied.plates, unit)
  const { dx, dy } = shiftOntoGrid(
    copied.plates,
    point.x - (box.minX + box.maxX) / 2,
    point.y - (box.minY + box.maxY) / 2,
    grid
  )
  const plan = placed(copied, dx, dy, isCopy, newId)
  return isFree(plan, existing, unit) ? plan : null
}
