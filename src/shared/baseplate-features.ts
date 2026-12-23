/**
 * What a baseplate can have cut into it (spec 014): each feature is one module, which holds
 * everything about it. The file check, the properties and the 3D builder all go by this list,
 * so a new feature is a new module here, its type in `BaseplateFeature`, and a new version of
 * the file format.
 */
import type {
  BaseplateFeature,
  BinScrewHolesFeature,
  DrawerScrewHolesFeature,
  MagnetHolesFeature
} from './baseplates'
import { inRange, type NumberRange } from './file-limits'
import { BASEPLATE_PROFILE, MAGNET_HOLE_OFFSET } from './gridfinity-dimensions'
import type { GridfinityConfig } from './types/project'

/**
 * The solid left under a magnet and over a screw's head, in mm: `h_skel`, the least a baseplate has
 * in https://github.com/kennetek/gridfinity-rebuilt-openscad (src/core/standard.scad), read on
 * 2026-12-23.
 */
export const BASEPLATE_FLOOR = 1

/**
 * A hole an M3 screw passes through, in mm. The specification puts M3 screws in the corners
 * (https://gridfinity.xyz/specification/), and 3.4 mm is the normal fit for one in ASME B18.2.8
 * (https://amesweb.info/screws/Metric-Clearance-Hole-Chart.aspx). A bin's own hole is 3 mm, for
 * the screw to bite. Both read on 2026-12-23.
 */
const M3_CLEARANCE = 3.4

/**
 * The top of the countersink for one, in mm: `SCREW_HOLE_RADIUS` and
 * `BASEPLATE_SCREW_COUNTERSINK_ADDITIONAL_RADIUS` in the same file as `h_skel`, twice.
 */
const M3_COUNTERSINK = 8

/**
 * The recess for the head of a bin's screw, by the diameter of its hole. A cap head is as high
 * as its screw is wide, so a recess as deep as the hole is wide takes it whole. It is at most
 * 1.67 times as wide as the hole: 5.5 mm on M3, 7 on M4 and 8.5 on M5, in holes of 3.4, 4.5 and
 * 5.5 mm (ISO 4762, https://www.roymech.co.uk/Useful_Tables/Screws/cap_screws.htm, read on
 * 2026-12-23).
 */
const HEAD_WIDTH = 1.8

/**
 * The usual layer height, in mm. The recess is a whole number of layers deep, and its ceiling
 * closes in two steps of one layer, so it prints without support: first a slot as wide as the
 * hole, across the whole recess, then a square of that width, and the round hole over it. Every
 * bridge then ends on solid plastic. The same as `make_hole_printable` in
 * https://github.com/kennetek/gridfinity-rebuilt-openscad
 * (src/core/gridfinity-rebuilt-holes.scad, read on 2026-12-23).
 */
const LAYER = 0.2

/** How deep the recess for a screw's head is, under the steps of its ceiling. */
const recessDepth = (diameter: number): number => Math.ceil(diameter / LAYER - NEAR) * LAYER

/** Sizes are compared this loosely, in mm. */
const NEAR = 1e-6

/** The thinnest wall left between two holes, in mm: one line of a 0.4 mm nozzle. */
const LEAST_WALL = 0.4

/** How large a hole can be typed, in mm. A file can hold a larger one. */
const HOLE_SIZE: NumberRange = { least: 0.5, most: 50, unit: 'mm' }

/** One setting of a feature: a length in mm above 0, or a choice. `label` is its name in the app. */
export type FeatureField =
  | { key: string; label: string; kind: 'length'; range: NumberRange }
  | {
      key: string
      label: string
      kind: 'choice'
      options: ReadonlyArray<{ value: string; label: string }>
    }

/** One stretch of a round, upright hole: its radius at the bottom and at the top, in mm. */
export interface HolePart {
  bottom: number
  top: number
  from: number
  to: number
  /** Only what is within this far of the middle is cut, each way, in mm. Absent: all of it. */
  within?: { x: number; y: number }
}

/**
 * Holes in a cell, all alike. `at` is where they are from its middle, with y toward the back.
 * Heights in `parts` are above the bottom of the plate.
 */
export interface FeatureHoles {
  at: ReadonlyArray<{ x: number; y: number }>
  parts: readonly HolePart[]
}

export interface BaseplateFeatureModule<Feature extends BaseplateFeature = BaseplateFeature> {
  /** Stored in the file, never renamed. */
  type: Feature['type']
  label: string
  /** What it starts with in a project. */
  defaults(project: Pick<GridfinityConfig, 'magnetHoles'>): Feature
  fields: readonly FeatureField[]
  /** Where its holes are in a cell: under a bin's magnets and screws, or in the middle. */
  place: 'corners' | 'middle'
  /** How deep it cuts into the solid under the sockets, from above and from below, in mm. */
  depth(feature: Feature): { above: number; below: number }
  /** One of its holes. `base` is how thick the solid under the sockets is. */
  cut(feature: Feature, base: number): HolePart[]
  /** Whether it is in the cell this many from the left and the front. Absent means in all. */
  isIn?(feature: Feature, column: number, row: number): boolean
}

/** Where the holes of a feature are in a cell, from its middle. */
function holesAt(place: BaseplateFeatureModule['place'], unit: number): FeatureHoles['at'] {
  if (place === 'middle') return [{ x: 0, y: 0 }]
  const at = unit / 2 - MAGNET_HOLE_OFFSET
  return [-at, at].flatMap((x) => [-at, at].map((y) => ({ x, y })))
}

const magnetHoles: BaseplateFeatureModule<MagnetHolesFeature> = {
  type: 'magnetHoles',
  label: 'Magnet holes',
  defaults: ({ magnetHoles: { diameter, depth } }) => ({
    type: 'magnetHoles',
    // The project's settings take a size of 0, which is no hole.
    diameter: inRange(diameter, HOLE_SIZE) ? diameter : 6.5,
    depth: inRange(depth, HOLE_SIZE) ? depth : 2.4
  }),
  fields: [
    { key: 'diameter', label: 'Diameter', kind: 'length', range: HOLE_SIZE },
    { key: 'depth', label: 'Depth', kind: 'length', range: HOLE_SIZE }
  ],
  place: 'corners',
  depth: ({ depth }) => ({ above: depth, below: 0 }),
  // Open to the socket, so nothing is between the magnet and the one in the bin. The same in
  // https://github.com/kennetek/gridfinity-rebuilt-openscad (gridfinity-rebuilt-baseplate.scad).
  cut: ({ diameter, depth }, base) => [
    { bottom: base - depth, top: base, from: diameter / 2, to: diameter / 2 }
  ]
}

/** How deep a 90° countersink is. None when the head is no wider than the hole. */
const countersinkDepth = ({ diameter, headDiameter }: DrawerScrewHolesFeature): number =>
  Math.max(0, headDiameter - diameter) / 2

const drawerScrewHoles: BaseplateFeatureModule<DrawerScrewHolesFeature> = {
  type: 'drawerScrewHoles',
  label: 'Drawer screw holes',
  defaults: () => ({
    type: 'drawerScrewHoles',
    diameter: M3_CLEARANCE,
    headDiameter: M3_COUNTERSINK,
    cells: 'all'
  }),
  fields: [
    { key: 'diameter', label: 'Diameter', kind: 'length', range: HOLE_SIZE },
    { key: 'headDiameter', label: 'Head diameter', kind: 'length', range: HOLE_SIZE },
    {
      key: 'cells',
      label: 'Cells',
      kind: 'choice',
      options: [
        { value: 'all', label: 'Every' },
        { value: 'alternate', label: 'Every other' }
      ]
    }
  ],
  place: 'middle',
  depth: (feature) => ({ above: countersinkDepth(feature), below: 0 }),
  cut: (feature, base) => {
    const radius = feature.diameter / 2
    const depth = countersinkDepth(feature)
    const hole = { bottom: 0, top: base - depth, from: radius, to: radius }
    return depth > 0
      ? [hole, { bottom: base - depth, top: base, from: radius, to: radius + depth }]
      : [hole]
  },
  isIn: ({ cells }, column, row) => cells === 'all' || (column + row) % 2 === 0
}

const binScrewHoles: BaseplateFeatureModule<BinScrewHolesFeature> = {
  type: 'binScrewHoles',
  label: 'Bin screw holes',
  defaults: () => ({ type: 'binScrewHoles', diameter: M3_CLEARANCE }),
  fields: [{ key: 'diameter', label: 'Diameter', kind: 'length', range: HOLE_SIZE }],
  place: 'corners',
  depth: ({ diameter }) => ({ above: 0, below: recessDepth(diameter) + 2 * LAYER }),
  // From below, with the head in a recess, so the plate lies flat.
  cut: ({ diameter }, base) => {
    const [hole, head] = [diameter / 2, (diameter * HEAD_WIDTH) / 2]
    const recess = recessDepth(diameter)
    const [slot, square] = [recess + LAYER, recess + 2 * LAYER]
    const wide = { from: head, to: head }
    return [
      { bottom: 0, top: recess, ...wide },
      // Wider than the recess, so its walls are what ends the slot.
      { bottom: recess, top: slot, ...wide, within: { x: 2 * head, y: hole } },
      { bottom: slot, top: square, ...wide, within: { x: hole, y: hole } },
      { bottom: square, top: base, from: hole, to: hole }
    ]
  }
}

/** Every feature, in the order the properties list them and a baseplate stores them. */
export const BASEPLATE_FEATURES: readonly BaseplateFeatureModule[] = [
  magnetHoles,
  drawerScrewHoles,
  binScrewHoles
]

/** The module for a feature. */
export function featureModule(type: BaseplateFeature['type']): BaseplateFeatureModule {
  return BASEPLATE_FEATURES.find((module) => module.type === type)!
}

/** Why the holes of a feature are left out of a baseplate. */
export interface LeftOut {
  type: BaseplateFeature['type']
  /** The feature whose holes they run into. Absent when they don't fit in a cell at all. */
  runsInto?: BaseplateFeature['type']
}

/** What is cut into a baseplate. */
export interface BaseplateCuts {
  /** How thick the solid under the sockets is, in mm. */
  base: number
  built: Array<{ feature: BaseplateFeature; holes: FeatureHoles }>
  leftOut: LeftOut[]
}

/**
 * Which features are cut into a baseplate with cells of `unit` mm, and how thick that makes it.
 * Holes that would break into a socket's walls or into each other are left out. Where two
 * features don't go together, the first in the list stays.
 */
export function baseplateCuts(features: readonly BaseplateFeature[], unit: number): BaseplateCuts {
  const holesOf = (feature: BaseplateFeature, base: number): FeatureHoles => {
    const module = featureModule(feature.type)
    return { at: holesAt(module.place, unit), parts: module.cut(feature, base) }
  }
  const kept: BaseplateFeature[] = []
  const leftOut: LeftOut[] = []
  for (const { type } of BASEPLATE_FEATURES) {
    const feature = features.find((one) => one.type === type)
    if (!feature) continue
    // A feature more only makes the solid thicker, and what is cut from above and from below
    // farther apart, so the ones kept so far still go together.
    const base = thickness([...kept, feature])
    const holes = holesOf(feature, base)
    const other = kept.find((one) => runInto(holes, holesOf(one, base)))
    if (!fitInCell(holes, unit)) leftOut.push({ type })
    else if (other) leftOut.push({ type, runsInto: other.type })
    else kept.push(feature)
  }
  const base = thickness(kept)
  return {
    base,
    built: kept.map((feature) => ({ feature, holes: holesOf(feature, base) })),
    leftOut
  }
}

/** The solid the features need: what is cut above and below in the same place, and a floor between. */
function thickness(features: readonly BaseplateFeature[]): number {
  if (features.length === 0) return 0
  const deepest = (place: BaseplateFeatureModule['place'], side: 'above' | 'below'): number =>
    Math.max(
      0,
      ...features.map((feature) => {
        const module = featureModule(feature.type)
        return module.place === place ? module.depth(feature)[side] : 0
      })
    )
  const places = ['corners', 'middle'] as const
  return (
    Math.max(...places.map((place) => deepest(place, 'above') + deepest(place, 'below'))) +
    BASEPLATE_FLOOR
  )
}

/** Whether holes stay on the floor of a socket, with a wall between any two of them. */
function fitInCell(holes: FeatureHoles, unit: number): boolean {
  const [opened] = BASEPLATE_PROFILE[BASEPLATE_PROFILE.length - 1]
  const radius = Math.max(...holes.parts.flatMap(({ from, to }) => [from, to]))
  return holes.at.every(
    (one, i) =>
      Math.max(Math.abs(one.x), Math.abs(one.y)) + radius <= unit / 2 - opened + NEAR &&
      holes.at.slice(i + 1).every((other) => distance(one, other) - 2 * radius > LEAST_WALL - NEAR)
  )
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

/** As if `within` weren't there: a step of a ceiling is never wider than the part under it. */
const radiusAt = ({ bottom, top, from, to }: HolePart, z: number): number =>
  from + ((to - from) * (z - bottom)) / (top - bottom)

/**
 * Whether the holes of two features break into each other, or leave too thin a wall. Around the
 * same middle they are meant to meet, as a magnet's and the screw's under it, unless one takes
 * up the whole of the other: a magnet would fall through.
 */
function runInto(a: FeatureHoles, b: FeatureHoles): boolean {
  const meets = (one: HolePart, other: HolePart, apart: number): boolean => {
    const [low, high] = [Math.max(one.bottom, other.bottom), Math.min(one.top, other.top)]
    if (high <= low) return false
    const reach = Math.max(...[low, high].map((z) => radiusAt(one, z) + radiusAt(other, z)))
    return apart - reach < LEAST_WALL - NEAR
  }
  const inside = (one: HolePart, other: HolePart): boolean =>
    other.bottom <= one.bottom + NEAR &&
    other.top >= one.top - NEAR &&
    [one.bottom, one.top].every((z) => radiusAt(other, z) > radiusAt(one, z) - LEAST_WALL + NEAR)
  const swallowed = (one: FeatureHoles, other: FeatureHoles): boolean =>
    one.parts.every((part) => other.parts.some((around) => inside(part, around)))
  return a.at.some((from) =>
    b.at.some((to) => {
      const apart = distance(from, to)
      if (apart < NEAR) return swallowed(a, b) || swallowed(b, a)
      return a.parts.some((one) => b.parts.some((other) => meets(one, other, apart)))
    })
  )
}
