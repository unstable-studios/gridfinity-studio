/**
 * The print bed: how big it is, and which bins do not fit on it. The bed belongs to the
 * person's printer, not to a project, so it is kept on this computer and not in any project
 * file. With no bed chosen nothing is checked.
 */
import type { GridfinityConfig } from '../../../shared/types/project'

interface Size {
  width: number
  depth: number
}

/** The printable area of a bed, in mm. */
export interface PrintBed extends Size {
  /** The part of it at the front-left corner that the printer needs for itself, if any. */
  excluded?: Size
}

export interface Printer {
  id: string
  name: string
  bed: PrintBed
}

/**
 * A few common printers, with the printable area each maker gives. Checked 2026-11-25:
 * - Bambu Lab: https://bambulab.com/hu/a1-mini/tech-specs (A1 mini), and
 *   https://wiki.polymaker.com/the-basics/3d-printers/popular-printers/bambu-lab (A1, P1, X1)
 * - Prusa: https://www.prusa3d.com/en/product/prusa-core-one-5/ (CORE One),
 *   https://www.prusa3d.com/product/original-prusa-xl-3d-printer/ (XL), and
 *   https://wiki.polymaker.com/the-basics/3d-printers/popular-printers/prusa (MK4S, MINI+)
 * - Creality: https://creality.com/compare/compare-ender-3-v3-series (Ender-3 V3), and
 *   https://all3dp.com/2/creality-k1-vs-k1-max-differences-comparison/ (K1 Max)
 *
 * The excluded corner is `bed_exclude_area` in BambuStudio's printer profiles, which refuses to
 * slice what reaches into it. It is the same for the P1P, P1S, X1, X1 Carbon and X1E, and the
 * A1 and A1 mini have none. Checked 2026-12-24:
 * https://github.com/bambulab/BambuStudio/blob/9d78c04efd9d0bb9354c1b7ee547a291c5d9f50e/resources/profiles/BBL/machine/Bambu%20Lab%20X1%20Carbon%200.4%20nozzle.json
 */
export const PRINTERS: readonly Printer[] = [
  { id: 'bambu-a1-mini', name: 'Bambu Lab A1 mini', bed: { width: 180, depth: 180 } },
  { id: 'bambu-a1', name: 'Bambu Lab A1', bed: { width: 256, depth: 256 } },
  {
    // The id of what was one printer with the A1. A saved choice of it gets the smaller of the
    // two beds, which is safe on either.
    id: 'bambu-a1-p1-x1',
    name: 'Bambu Lab P1, X1',
    bed: { width: 256, depth: 256, excluded: { width: 18, depth: 28 } }
  },
  { id: 'creality-ender-3-v3', name: 'Creality Ender-3 V3', bed: { width: 220, depth: 220 } },
  { id: 'creality-k1-max', name: 'Creality K1 Max', bed: { width: 300, depth: 300 } },
  { id: 'prusa-mini', name: 'Prusa MINI+', bed: { width: 180, depth: 180 } },
  { id: 'prusa-mk4s', name: 'Prusa MK4S', bed: { width: 250, depth: 210 } },
  { id: 'prusa-core-one', name: 'Prusa CORE One', bed: { width: 250, depth: 220 } },
  { id: 'prusa-xl', name: 'Prusa XL', bed: { width: 360, depth: 360 } }
]

/** The smallest and largest bed side that can be entered, in mm. */
export const BED_SIDE_LIMITS = { min: 50, max: 2000 }

/** Whether `bed` is a size a printer could have. */
export function isUsableBed(bed: unknown): bed is PrintBed {
  if (typeof bed !== 'object' || bed === null) return false
  const { width, depth } = bed as Record<string, unknown>
  return [width, depth].every(
    (side) =>
      typeof side === 'number' &&
      Number.isFinite(side) &&
      side >= BED_SIDE_LIMITS.min &&
      side <= BED_SIDE_LIMITS.max
  )
}

/**
 * What the person chose: a bed, and the listed printer it was chosen as. `printer` is null for
 * a size they typed in, even one that happens to match a listed printer.
 */
export interface BedChoice {
  bed: PrintBed
  printer: string | null
}

/** The name of the listed printer a bed was chosen as. None for a size typed in. */
export function printerName(choice: BedChoice | null): string | undefined {
  return PRINTERS.find(({ id }) => id === choice?.printer)?.name
}

const STORAGE_KEY = 'gfstudio:printBed'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** The saved choice, or none when nothing is saved or what is saved is unsound. */
export function loadBedChoice(store?: Store): BedChoice | null {
  try {
    // Inside the `try`: where there is no browser storage, naming it throws.
    const raw = (store ?? localStorage).getItem(STORAGE_KEY)
    if (raw) {
      const saved: unknown = JSON.parse(raw)
      if (isUsableBed(saved)) {
        const size = { width: saved.width, depth: saved.depth }
        // A printer that is no longer listed, or whose bed has changed, leaves a typed-in size.
        const named = PRINTERS.find((p) => p.id === (saved as { printer?: unknown }).printer)
        return named?.bed.width === size.width && named.bed.depth === size.depth
          ? { bed: named.bed, printer: named.id }
          : { bed: size, printer: null }
      }
    }
  } catch {
    // No storage, unreadable storage or bad JSON: no bed.
  }
  return null
}

/** Keep `choice` as the person's print bed, or forget it when there is none. */
export function saveBedChoice(choice: BedChoice | null, store?: Store): void {
  try {
    if (choice) {
      const { width, depth } = choice.bed
      const saved = { width, depth, printer: choice.printer }
      ;(store ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(saved))
    } else {
      ;(store ?? localStorage).removeItem(STORAGE_KEY)
    }
  } catch {
    // Without storage the choice lasts until the app closes.
  }
}

/** How much of the bed a bin covers, in mm: its grid size less the gap left on each side. */
export function binFootprint(
  bin: { widthUnits: number; depthUnits: number },
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>
): Size {
  return {
    width: bin.widthUnits * gridfinity.baseUnit - 2 * gridfinity.tolerance,
    depth: bin.depthUnits * gridfinity.baseUnit - 2 * gridfinity.tolerance
  }
}

/** Sizes are compared this loosely, in mm, so a bin exactly as wide as the bed fits. */
const EPSILON = 1e-6

/**
 * The largest rectangles on `bed` that are clear of its excluded corner, square to it: beside
 * the corner and behind it. The whole bed when nothing is excluded.
 */
export function clearAreas({ width, depth, excluded }: PrintBed): Size[] {
  if (!excluded) return [{ width, depth }]
  return [
    { width: width - excluded.width, depth },
    { width, depth: depth - excluded.depth }
  ]
}

/**
 * Whether a rectangle `footprint` big fits on `bed`, turned to any angle. A long, narrow bin
 * that is longer than the bed can still fit laid from corner to corner.
 */
export function fitsBed(footprint: Size, bed: PrintBed): boolean {
  // The long and short sides of each.
  const long = Math.max(footprint.width, footprint.depth)
  const short = Math.min(footprint.width, footprint.depth)
  const bedLong = Math.max(bed.width, bed.depth) + EPSILON
  const bedShort = Math.min(bed.width, bed.depth) + EPSILON

  // Too wide for the bed's short side, it fits at no angle.
  if (short > bedShort) return false
  // Square to the bed.
  if (long <= bedLong) {
    return clearAreas(bed).some(
      (area) =>
        long <= Math.max(area.width, area.depth) + EPSILON &&
        short <= Math.min(area.width, area.depth) + EPSILON
    )
  }
  // Longer than the bed, it may fit at an angle. The condition for one rectangle to fit in
  // another is from Carver, "On Fitting One Rectangle Inside Another", Mathematics Magazine
  // 30 (1957). Here `long` is more than `short`, since it is more than the bed's long side.
  // It can lie along either diagonal, and one of them is clear of the excluded corner.
  const sums = (bedLong + bedShort) / (long + short)
  const differences = (bedLong - bedShort) / (long - short)
  return sums * sums + differences * differences >= 2
}

/**
 * What is said about a `footprint` that no plate takes, even with no margin, after its name and
 * without a period. Plates are centered on the bed.
 */
export function noPlateText(footprint: Size, bed: PrintBed): string {
  if (!fitsBed(footprint, bed)) return `is ${tooBigText(footprint, bed)}`
  const straight =
    Math.max(footprint.width, footprint.depth) <= Math.max(bed.width, bed.depth) + EPSILON
  return `fits the print bed only ${straight ? 'off center' : 'at an angle'}`
}

/** Whether a bin is too big for `bed`. Never, when no bed is chosen. */
export function binTooBig(
  bin: { widthUnits: number; depthUnits: number },
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>,
  bed: PrintBed | null
): boolean {
  return bed !== null && !fitsBed(binFootprint(bin, gridfinity), bed)
}

/** The ids of the bins that are too big for `bed`, in the order of `bins`. */
export function tooBigBinIds(
  bins: readonly { id: string; metadata: { widthUnits: number; depthUnits: number } }[],
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>,
  bed: PrintBed | null
): string[] {
  return bins.filter((bin) => binTooBig(bin.metadata, gridfinity, bed)).map((bin) => bin.id)
}

/** "256 × 256 mm", and what is excluded: "256 × 256 mm, less 18 × 28 mm at the front left" */
export function bedSizeText({ width, depth, excluded }: PrintBed): string {
  const less = excluded ? `, less ${excluded.width} × ${excluded.depth} mm at the front left` : ''
  return `${width} × ${depth} mm${less}`
}

/** What is said about a `footprint` that does not fit `bed`, without a period. */
export function tooBigText(footprint: Size, { width, depth }: PrintBed): string {
  return fitsBed(footprint, { width, depth })
    ? 'too large to clear the corner the printer keeps free'
    : 'larger than the print bed'
}

/**
 * How many of a split bin's `pieces` are too big for `bed`, with a sentence for each reason.
 * Null when they all fit.
 */
export function tooBigPiecesText(
  pieces: readonly { widthUnits: number; depthUnits: number }[],
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>,
  bed: PrintBed
): string | null {
  const counts = new Map<string, number>()
  for (const piece of pieces) {
    if (!binTooBig(piece, gridfinity, bed)) continue
    const why = tooBigText(binFootprint(piece, gridfinity), bed)
    counts.set(why, (counts.get(why) ?? 0) + 1)
  }
  if (counts.size === 0) return null
  return [...counts]
    .map(([why, count]) => `${count === 1 ? '1 piece is' : `${count} pieces are`} ${why}.`)
    .join(' ')
}
