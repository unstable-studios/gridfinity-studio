/**
 * How large a bin can be. Both sets of limits are far past anything a person could print or
 * use: they keep a slip, such as six zeros too many, from freezing the app.
 */

/** The sizes of a bin, as its `metadata` names them. */
export type BinSizeKey = 'widthUnits' | 'depthUnits' | 'heightUnits'

/**
 * The largest bin that can be made, in units. At the usual 42 mm a side of 100 units is 4.2 m.
 * Height goes further, because a project can have a height unit of 1 mm, and height costs
 * nothing to draw.
 */
export const BIN_LIMITS: Readonly<Record<BinSizeKey, number>> = {
  widthUnits: 100,
  depthUnits: 100,
  heightUnits: 1000
}

/**
 * Past these a project file is refused. They are much further out than `BIN_LIMITS`, which
 * came later: a file saved before them can hold a larger bin, and still opens.
 */
export const BIN_FILE_LIMITS = {
  /** Grid units on a side. */
  sideUnits: 1_000_000,
  /** A bin's position and size on the canvas, in mm, either way from 0. */
  mm: 1_000_000_000_000
} as const

/**
 * `units` kept within the limit for that size. A bin that is past the limit already, from an
 * older file, can be anything up to the size it has `now`: made smaller, not larger.
 */
export function limitBinUnits(key: BinSizeKey, units: number, now = 0): number {
  return Math.min(units, Math.max(BIN_LIMITS[key], now))
}

/** Whether any of the sizes in a bin's `metadata` is past the limit. */
export function overBinLimits(metadata: Record<string, unknown> | undefined): boolean {
  return (Object.keys(BIN_LIMITS) as BinSizeKey[]).some((key) => {
    const units = metadata?.[key]
    return typeof units === 'number' && units > BIN_LIMITS[key]
  })
}

/** A size of so many units, written out: "1,000". */
const count = (units: number): string => units.toLocaleString('en-US')

/** "100 × 100 units" */
export const BIN_AREA_LIMIT_TEXT = `${count(BIN_LIMITS.widthUnits)} × ${count(BIN_LIMITS.depthUnits)} units`

/** "1,000 units" */
export const BIN_HEIGHT_LIMIT_TEXT = `${count(BIN_LIMITS.heightUnits)} units`
