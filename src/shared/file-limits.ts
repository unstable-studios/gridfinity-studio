/**
 * How far the numbers in a project file can go. Past these a file is refused: it is damaged or
 * made up, and could freeze the app.
 *
 * They are not what the app's fields allow (`BIN_LIMITS`, `BASEPLATE_LIMITS`), but far past it.
 * Fields have had other limits, or none, in earlier versions, and every file a person can have
 * made still opens. So a limit here can be raised, never lowered.
 */
export interface NumberRange {
  /** Absent when only a large number does harm. */
  least?: number
  most: number
  unit?: 'mm'
}

const upTo = (most: number, unit?: 'mm'): NumberRange => ({ least: 0, most, unit })
const eitherWay = (most: number, unit?: 'mm'): NumberRange => ({ least: -most, most, unit })

export const FILE_LIMITS = {
  /**
   * One grid square. The settings take any number. 1 also lets through a unit typed in inches
   * or centimeters, 1.65 or 4.2. A bin on a smaller grid has no width left after the tolerance.
   */
  baseUnit: { least: 1, most: 100_000, unit: 'mm' },
  /** One height unit. The settings take any number, and thin ones cost nothing to build. */
  unitHeight: { least: 0.01, most: 100_000, unit: 'mm' },
  /**
   * The settings take any number. Below 0 a bin is larger than its grid squares, and past half
   * the base unit nothing is left of it.
   */
  tolerance: eitherWay(100, 'mm'),
  /** A magnet or screw hole's diameter and depth. The app writes 6.5 mm at most. */
  hole: upTo(1000, 'mm'),
  /** A bin's sides, in units. The fields had no limit before `BIN_LIMITS`. */
  binSide: { most: 1_000_000 },
  /**
   * The edge around a pocket's top. The properties go to 10 mm. Working out where an edge fits
   * takes longer the larger it is.
   */
  edge: { most: 1000, unit: 'mm' },
  /** Every other length and position: a bin can be 1,000,000 units of 100,000 mm. */
  length: eitherWay(1_000_000_000_000, 'mm'),
  /** Every other number: a bin's height in units, an angle, a scale, a direction. */
  number: eitherWay(1_000_000_000_000)
} as const satisfies Record<string, NumberRange>

/**
 * How far a position, a size or a spacing can be typed, in mm. A thousand meters is past any
 * drawer, and leaves room to `FILE_LIMITS.length` for what is worked out from it, such as the
 * place of the last of 10,000 copies. A file can hold more, from before the fields had a limit.
 */
const FIELD_REACH = 1_000_000

/** How far a field can go that has the values `now`: it never cuts down what is there already. */
export const typedReach = (...now: number[]): number =>
  now.reduce((most, value) => Math.max(most, Math.abs(value)), FIELD_REACH)

/** The nearest to `value` in the range. */
export const intoRange = (value: number, { least = -Infinity, most }: NumberRange): number =>
  Math.min(most, Math.max(least, value))

export function inRange(value: number, { least, most }: NumberRange): boolean {
  return value <= most && (least === undefined || value >= least)
}

/** "from 1 to 100,000 mm", or "at most 1,000 mm" */
export function rangeText({ least, most, unit }: NumberRange): string {
  const [from, to] = [least, most].map((value) =>
    value === undefined ? undefined : numberText(value)
  )
  return `${from === undefined ? 'at most' : `from ${from} to`} ${to}${unit ? ` ${unit}` : ''}`
}

/** "100,000", "0.5" or "1e-9" */
export function numberText(value: number): string {
  const size = Math.abs(value)
  // Very small or large ones as they are written in a file, not as a row of zeros.
  if (size !== 0 && !(size >= 1e-4 && size < 1e15)) return String(value)
  return value.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

/** "Base unit must be from 1 to 100,000 mm, not 0.5 mm" */
export function rangeProblem(label: string, value: number, range: NumberRange): string {
  const found = `${numberText(value)}${range.unit ? ` ${range.unit}` : ''}`
  return `${label} must be ${rangeText(range)}, not ${found}`
}
