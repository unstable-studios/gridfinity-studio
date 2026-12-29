/**
 * Round, upright holes from the bottom up, as the parts they are cut in, for bins and baseplates
 * alike. How high a bin's holes reach, and how far to the sides, comes from here only.
 */
import type { GridfinityConfig } from './types/project'

/** One stretch of a round, upright hole: its radius at the bottom and at the top, in mm. */
export interface HolePart {
  bottom: number
  top: number
  from: number
  to: number
  /** Only what is within this far of the middle is cut, each way, in mm. Absent: all of it. */
  within?: { x: number; y: number }
}

/** A round hole: how wide, and how high it goes, in mm. */
interface RoundHole {
  radius: number
  top: number
}

/** The usual layer height, in mm. */
export const LAYER = 0.2

/** Sizes are compared this loosely, in mm. */
const NEAR = 1e-6

/**
 * A wide hole with a narrower one going on above it. The ceiling between them closes in two steps
 * of one layer, so it prints without support: first a slot as wide as the narrow hole, across the
 * whole wide one, then a square of that width, and the round hole over it. Every bridge then ends
 * on solid plastic. The same as `make_hole_printable` in
 * https://github.com/kennetek/gridfinity-rebuilt-openscad (src/core/gridfinity-rebuilt-holes.scad,
 * read on 2026-12-23). The steps go no higher than the narrow hole does.
 */
export function steppedHole(wide: RoundHole, narrow: RoundHole): HolePart[] {
  const [head, hole] = [wide.radius, narrow.radius]
  const [slot, square] = [wide.top + LAYER, wide.top + 2 * LAYER]
  const round = { from: head, to: head }
  const parts: HolePart[] = [
    { bottom: 0, top: wide.top, ...round },
    // Wider than the wide hole, so its walls are what ends the slot.
    { bottom: wide.top, top: slot, ...round, within: { x: 2 * head, y: hole } },
    { bottom: slot, top: square, ...round, within: { x: hole, y: hole } },
    { bottom: square, top: narrow.top, from: hole, to: hole }
  ]
  return parts
    .map((part) => ({ ...part, top: Math.min(part.top, narrow.top) }))
    .filter(({ bottom, top }) => top - bottom > NEAR)
}

/** The project's settings for the holes in the bottom of its bins. */
export type BinHoles = Pick<GridfinityConfig, 'magnetHoles' | 'screwHoles'>

type HoleSetting = BinHoles['magnetHoles']

/** The sizes of a hole setting that are 0. The app offers none, but a file can hold one. */
export function zeroHoleSizes({ diameter, depth }: HoleSetting): Array<'diameter' | 'depth'> {
  return [
    ...(diameter / 2 > NEAR ? [] : ['diameter' as const]),
    ...(depth > NEAR ? [] : ['depth' as const])
  ]
}

/**
 * Whether a hole setting cuts a hole. Ask this, not `enabled`: with a size of 0 it is no hole, as
 * when the setting is off.
 */
export function cutsHole(setting: HoleSetting): boolean {
  return setting.enabled && zeroHoleSizes(setting).length === 0
}

/**
 * What is cut at each corner of a bin's cells for its magnets and screws. Heights are above the
 * bottom of the bin.
 */
export function binHoleParts({ magnetHoles, screwHoles }: BinHoles): HolePart[] {
  const holes = [magnetHoles, screwHoles]
    .filter(cutsHole)
    .map(({ diameter, depth }): RoundHole => ({ radius: diameter / 2, top: depth }))
  const [narrow, wide] = [...holes].sort((a, b) => a.radius - b.radius)
  // Otherwise the ceiling has no hole in it.
  const goesOn = wide && wide.radius - narrow.radius > NEAR && narrow.top - wide.top > NEAR
  if (goesOn) return steppedHole(wide, narrow)
  return holes.map(({ radius, top }) => ({ bottom: 0, top, from: radius, to: radius }))
}

/** How far from the middle a part reaches, in mm. */
export function partReach({ from, to, within }: HolePart): number {
  const round = Math.max(from, to)
  return within ? Math.min(round, Math.hypot(within.x, within.y)) : round
}
