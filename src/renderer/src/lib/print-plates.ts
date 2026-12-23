/**
 * Print plates: the parts chosen for export, laid out on as many print beds as they need.
 * Preview draws a plan and the export writes the same one, so what is shown is what is
 * exported. A plan never touches the layout.
 *
 * Frame: mm from the bed's front-left corner, x to the right and y toward the back, as slicers
 * and the exported files have it. Sizes are the parts' own, not the grid cells they fill.
 */
import { pack } from './pack'
import type { PackItem } from './pack'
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
  /** The widest margin it would fit with, in mm to 0.1, or null when it is larger than the bed. */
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

/** The widest margin a `width` by `depth` part leaves on `bed`. Below 0, it doesn't fit. */
function marginLeft(width: number, depth: number, bed: PrintBed): number {
  return Math.min(bed.width - width, bed.depth - depth) / 2
}

/**
 * Lay `parts` out on beds. Each plate takes every part that still fits, largest first, and
 * what is on it is centered. Parts are turned a quarter turn when that saves a plate, or when
 * they fit no other way. The same parts in the same order always give the same plan.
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
  const fill = (allowRotation: boolean): PlacedPart[][] => {
    const plates: PlacedPart[][] = []
    let left = items
    while (left.length > 0) {
      const packed = pack(left, { ...region, gap, allowRotation })
      // Never the case: each item fits an empty plate. It would otherwise go on forever.
      if (packed.placed.length === 0) throw new Error('A part fits no plate')
      const dx = margin + (region.width - packed.width) / 2
      const dy = margin + (region.height - packed.height) / 2
      plates.push(
        packed.placed.map(({ id, x, y, turned }) => {
          const { width, height } = sizes.get(id)!
          return {
            id,
            x: dx + x + (turned ? height : width) / 2,
            y: dy + y + (turned ? width : height) / 2,
            turned: turned !== mustTurn.has(id)
          }
        })
      )
      const next = new Set(packed.unplaced)
      left = left.filter((item) => next.has(item.id))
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
