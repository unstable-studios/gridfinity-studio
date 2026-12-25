/**
 * Print plates: the parts chosen for export, laid out on as many print beds as they need.
 * Preview draws a plan and the export writes the same one, so what is shown is what is
 * exported. A plan never touches the layout.
 *
 * Frame: mm from the bed's front-left corner, x to the right and y toward the back, as slicers
 * and the exported files have it. Sizes are the parts' own, not the grid cells they fill.
 */
import { pack } from './pack'
import type { PackItem, PackRect } from './pack'
import type { PrintBed } from './print-bed'

/** Something to print: a bin, by the size of the box around it. Its mesh is centered on 0, 0. */
export interface PlatePart {
  id: string
  width: number
  depth: number
}

export interface PlateSpacing {
  /** Kept free along each edge of the bed, in mm. */
  margin: number
  /** Kept free between two parts, in mm. */
  gap: number
}

/** Small enough that 6 grid units still fit across a 256 mm bed, and 5 across a 220 mm one. */
export const DEFAULT_PLATE_SPACING: PlateSpacing = { margin: 2, gap: 2 }

/** The least and most of either, in mm. The smallest bed keeps 10 mm to print on. */
export const PLATE_SPACING_LIMITS = { min: 0, max: 20 }

/** Where a part goes on its plate: its center, and whether it is a quarter turn from Design. */
export interface PlacedPart {
  id: string
  x: number
  y: number
  /** Turned 90° counterclockwise, seen from above. */
  turned: boolean
}

export interface UnplacedPart {
  id: string
  /** The widest margin it would fit with, in mm to 0.1, or null when it fits with none. */
  fitsMargin: number | null
}

export interface PlatePlan {
  bed: PrintBed
  /** Each plate's parts. No plate is empty, and each part is on one plate or in `unplaced`. */
  plates: PlacedPart[][]
  /** Parts too large for a plate, in the order given. */
  unplaced: UnplacedPart[]
}

const NEAR = 1e-6

/** Kept between a part and the margin of the excluded corner, so rounding can't make them touch. */
const CORNER_SLACK = 0.01

/**
 * The widest margin a `width` by `depth` part leaves in the middle of `bed`, along its edges and
 * around its excluded corner. Below 0, it doesn't fit there.
 */
function marginLeft(width: number, depth: number, bed: PrintBed): number {
  const beside = (bed.width - width) / 2
  const behind = (bed.depth - depth) / 2
  const edges = Math.min(beside, behind)
  if (!bed.excluded) return edges
  const { excluded } = bed
  return Math.min(edges, Math.max(beside - excluded.width, behind - excluded.depth) - CORNER_SLACK)
}

/** The largest parts that fit in the middle of `bed` with no margin: see `marginLeft`. */
export function largestInMiddle({
  width,
  depth,
  excluded
}: PrintBed): Array<{ width: number; depth: number }> {
  if (!excluded) return [{ width, depth }]
  return [
    { width: width - 2 * (excluded.width + CORNER_SLACK), depth },
    { width, depth: depth - 2 * (excluded.depth + CORNER_SLACK) }
  ]
}

/** A part in the middle of its plate, as far as `rect` says, turned from what `pack` was given. */
interface Placed {
  id: string
  rect: PackRect
  turned: boolean
}

/** `placed` with the box around it in the middle of `region`. */
function centered(placed: readonly Placed[], region: { width: number; height: number }): Placed[] {
  const side = (from: number, to: number, size: number): number => (size - from - to) / 2
  const dx = side(
    Math.min(...placed.map(({ rect }) => rect.x)),
    Math.max(...placed.map(({ rect }) => rect.x + rect.width)),
    region.width
  )
  const dy = side(
    Math.min(...placed.map(({ rect }) => rect.y)),
    Math.max(...placed.map(({ rect }) => rect.y + rect.height)),
    region.height
  )
  return placed.map((part) => ({
    ...part,
    rect: { ...part.rect, x: part.rect.x + dx, y: part.rect.y + dy }
  }))
}

/**
 * The first way to put `placed`, already centered, in the middle of `region` that keeps it out
 * of `corner`, the far corner of what is excluded at 0, 0: as it is, then mirrored so that
 * another of its corners is at the front left, then the whole of it turned a quarter turn. Null
 * when each of them reaches in.
 */
function clearOf(
  corner: { x: number; y: number },
  placed: readonly Placed[],
  region: { width: number; height: number }
): Placed[] | null {
  const mirrored = (parts: readonly Placed[], x: boolean, y: boolean): Placed[] =>
    parts.map((part) => ({
      ...part,
      rect: {
        ...part.rect,
        x: x ? region.width - part.rect.x - part.rect.width : part.rect.x,
        y: y ? region.height - part.rect.y - part.rect.height : part.rect.y
      }
    }))
  const turned = centered(
    placed.map(({ id, rect, turned }) => ({
      id,
      rect: { x: rect.y, y: rect.x, width: rect.height, height: rect.width },
      turned: !turned
    })),
    region
  )
  for (const parts of [placed, turned]) {
    const inside = parts.every(
      ({ rect }) =>
        rect.x > -NEAR &&
        rect.y > -NEAR &&
        rect.x + rect.width < region.width + NEAR &&
        rect.y + rect.height < region.height + NEAR
    )
    if (!inside) continue
    for (const [x, y] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true]
    ]) {
      const way = mirrored(parts, x, y)
      if (way.every(({ rect }) => rect.x >= corner.x - NEAR || rect.y >= corner.y - NEAR)) {
        return way
      }
    }
  }
  return null
}

/**
 * Lay `parts` out on beds. Each plate takes every part that still fits, largest first, and
 * what is on it is centered. Parts are turned a quarter turn when that saves a plate, or when
 * they fit no other way. The same parts in the same order always give the same plan.
 *
 * Nothing goes in the bed's excluded corner or within the margin of it, and no plate is moved off
 * center for that: a slicer centers what it opens, so it would not stay there. BambuStudio does
 * for a 3MF file from another program (`center_instances_around_point` in `Plater.cpp`).
 */
export function planPlates(
  parts: readonly PlatePart[],
  bed: PrintBed,
  { margin, gap }: PlateSpacing
): PlatePlan {
  const unplaced: UnplacedPart[] = []
  /** Every part that fits, as `pack` takes it: turned already where that is the only way. */
  const items: PackItem[] = []
  const mustTurn = new Set<string>()
  for (const { id, width, depth } of parts) {
    const asDrawn = marginLeft(width, depth, bed)
    const turned = marginLeft(depth, width, bed)
    if (asDrawn >= margin - NEAR) {
      items.push({ id, width, height: depth })
    } else if (turned >= margin - NEAR) {
      items.push({ id, width: depth, height: width })
      mustTurn.add(id)
    } else {
      const most = Math.max(asDrawn, turned)
      // Rounded down, so it fits with the margin named. As above, a part may be `NEAR` too large.
      const fitsMargin = most < -NEAR ? null : Math.max(0, Math.floor(most * 10 + NEAR) / 10)
      unplaced.push({ id, fitsMargin })
    }
  }

  const region = { width: bed.width - 2 * margin, height: bed.depth - 2 * margin }
  const sizes = new Map(items.map((item) => [item.id, item]))
  // Inside the margin, the margin around what is excluded ends as far in as the bare corner.
  const corner = bed.excluded
    ? { x: bed.excluded.width + CORNER_SLACK, y: bed.excluded.depth + CORNER_SLACK }
    : null
  /** The next plate: what of `left` goes on it, and where. */
  const nextPlate = (left: PackItem[], allowRotation: boolean): Placed[] => {
    const packed = (
      within: { width: number; height: number },
      obstacles: PackRect[] = []
    ): Placed[] => {
      const { placed } = pack(left, { ...within, gap, allowRotation, obstacles })
      const parts = placed.map(({ id, x, y, turned }) => {
        const { width, height } = sizes.get(id)!
        const rect = turned ? { x, y, width: height, height: width } : { x, y, width, height }
        return { id, rect, turned: turned !== mustTurn.has(id) }
      })
      return centered(parts, region)
    }
    const full = packed(region)
    if (!corner) return full
    const clear = clearOf(corner, full, region)
    if (clear) return clear
    // Too full for that, so it is packed around the corner, or between it and as much on the
    // far side, where all that is centered is clear of it. `pack` keeps `gap` from an obstacle,
    // which is taken off here.
    const obstacle = { x: -gap - 1, y: -gap - 1, width: corner.x + 1, height: corner.y + 1 }
    const tries = [
      packed(region, [obstacle]),
      packed({ ...region, width: region.width - 2 * corner.x }),
      packed({ ...region, height: region.height - 2 * corner.y })
    ]
    const area = (parts: Placed[]): number =>
      parts.reduce((sum, { rect }) => sum + rect.width * rect.height, 0)
    return tries
      .map((parts) => clearOf(corner, parts, region) ?? [])
      .reduce((most, parts) => (area(parts) > area(most) + NEAR ? parts : most))
  }
  const fill = (allowRotation: boolean): PlacedPart[][] => {
    const plates: PlacedPart[][] = []
    let left = items
    while (left.length > 0) {
      const plate = nextPlate(left, allowRotation)
      // Never the case: each item fits an empty plate. It would otherwise go on forever.
      if (plate.length === 0) throw new Error('A part fits no plate')
      plates.push(
        plate.map(({ id, rect, turned }) => ({
          id,
          x: margin + rect.x + rect.width / 2,
          y: margin + rect.y + rect.height / 2,
          turned
        }))
      )
      const placed = new Set(plate.map(({ id }) => id))
      left = left.filter((item) => !placed.has(item.id))
    }
    return plates
  }
  const asDrawn = fill(false)
  const turned = asDrawn.length > 1 ? fill(true) : asDrawn
  return { bed, plates: turned.length < asDrawn.length ? turned : asDrawn, unplaced }
}

/** "1 plate", "3 plates" */
export function platesCount({ plates }: PlatePlan): string {
  return `${plates.length} ${plates.length === 1 ? 'plate' : 'plates'}`
}

/** Said where plates would be, while no print bed is chosen. */
export const NO_BED_TEXT = 'Choose a printer in Edit > Preferences…, under Printer.'

/** Space between two plates in Preview, as a share of the bed's longer side. */
const PLATE_APART = 0.15

/**
 * Where each plate is drawn in Preview: its front-left corner in the scene, where z goes
 * toward the viewer. Plates go in rows from the back left, so they read like text, in about
 * as many rows as columns.
 */
export function plateCorners(count: number, bed: PrintBed): Array<{ x: number; z: number }> {
  const columns = Math.ceil(Math.sqrt(count))
  const apart = Math.max(bed.width, bed.depth) * PLATE_APART
  return Array.from({ length: count }, (_, i) => ({
    x: (i % columns) * (bed.width + apart),
    z: Math.floor(i / columns) * (bed.depth + apart)
  }))
}

/**
 * How a part's mesh is placed in the 3D scene, for a plate with its front-left corner at
 * `corner`: a position, and Euler angles that stand the mesh up (it is built z-up) after its
 * quarter turn. `combineBakedMeshes` places the same part the same way in the exported file.
 */
export function partInScene(
  part: PlacedPart,
  corner: { x: number; z: number }
): { position: [number, number, number]; rotation: [number, number, number] } {
  return {
    position: [corner.x + part.x, 0, corner.z - part.y],
    rotation: [-Math.PI / 2, 0, part.turned ? Math.PI / 2 : 0]
  }
}

const STORAGE_KEY = 'gfstudio:plateSpacing'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The spacing kept on this computer, or the default for what is missing or unsound. */
export function loadPlateSpacing(store?: Store): PlateSpacing {
  try {
    // Inside the `try`: where there is no browser storage, naming it throws.
    const saved = JSON.parse((store ?? localStorage).getItem(STORAGE_KEY) ?? '{}') as unknown
    const { margin, gap } = saved as Record<string, unknown>
    const sound = (value: unknown, fallback: number): number =>
      typeof value === 'number' &&
      value >= PLATE_SPACING_LIMITS.min &&
      value <= PLATE_SPACING_LIMITS.max
        ? value
        : fallback
    return {
      margin: sound(margin, DEFAULT_PLATE_SPACING.margin),
      gap: sound(gap, DEFAULT_PLATE_SPACING.gap)
    }
  } catch {
    return DEFAULT_PLATE_SPACING
  }
}

/** Keep the spacing on this computer, for every project. */
export function savePlateSpacing(spacing: PlateSpacing, store?: Store): void {
  try {
    ;(store ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(spacing))
  } catch {
    // Without storage it lasts until the app closes.
  }
}
