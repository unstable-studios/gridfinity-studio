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
import { MAGNET_HOLE_OFFSET } from './gridfinity-dimensions'
import type { GridfinityConfig } from './types/project'

/**
 * The solid left over a magnet and around a screw, in mm: `h_skel`, the least a baseplate has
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

/**
 * Round, upright holes, all alike. `at` is where they are in a cell, from its middle, with y
 * toward the back. `profile` is how wide they are, from the bottom up: a radius at a height
 * above the bottom of the plate.
 */
export interface FeatureHoles {
  at: ReadonlyArray<{ x: number; y: number }>
  profile: ReadonlyArray<readonly [height: number, radius: number]>
}

export interface BaseplateFeatureModule<Feature extends BaseplateFeature = BaseplateFeature> {
  /** Stored in the file, never renamed. */
  type: Feature['type']
  label: string
  /** What it starts with in a project. */
  defaults(project: Pick<GridfinityConfig, 'magnetHoles'>): Feature
  fields: readonly FeatureField[]
  /** How thick the solid under the sockets has to be, in mm. */
  baseThickness(feature: Feature): number
  /** The holes it cuts in each cell it is in. `base` is how thick the solid under them is. */
  cut(feature: Feature, unit: number, base: number): FeatureHoles
  /** Whether it is in the cell this many from the left and the front. Absent means in all. */
  isIn?(feature: Feature, column: number, row: number): boolean
}

/** The four corners of a cell where a bin has its magnet and screw holes. */
function corners(unit: number): Array<{ x: number; y: number }> {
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
  baseThickness: ({ depth }) => depth + BASEPLATE_FLOOR,
  // From below, so the solid over a magnet keeps it from being pulled out with a bin.
  cut: ({ diameter, depth }, unit) => ({
    at: corners(unit),
    profile: [
      [0, diameter / 2],
      [depth, diameter / 2]
    ]
  })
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
  baseThickness: (feature) => countersinkDepth(feature) + BASEPLATE_FLOOR,
  cut: (feature, _unit, base) => {
    const radius = feature.diameter / 2
    const depth = countersinkDepth(feature)
    const hole = [
      [0, radius],
      [base - depth, radius]
    ] as const
    return {
      at: [{ x: 0, y: 0 }],
      profile: depth > 0 ? [...hole, [base, radius + depth]] : hole
    }
  },
  isIn: ({ cells }, column, row) => cells === 'all' || (column + row) % 2 === 0
}

const binScrewHoles: BaseplateFeatureModule<BinScrewHolesFeature> = {
  type: 'binScrewHoles',
  label: 'Bin screw holes',
  defaults: () => ({ type: 'binScrewHoles', diameter: M3_CLEARANCE }),
  fields: [{ key: 'diameter', label: 'Diameter', kind: 'length', range: HOLE_SIZE }],
  baseThickness: () => BASEPLATE_FLOOR,
  cut: ({ diameter }, unit, base) => ({
    at: corners(unit),
    profile: [
      [0, diameter / 2],
      [base, diameter / 2]
    ]
  })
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

/** How thick the solid under the sockets is, in mm: as much as any feature needs, or none. */
export function baseThickness(features: readonly BaseplateFeature[]): number {
  return Math.max(0, ...features.map((feature) => featureModule(feature.type).baseThickness(feature))) // prettier-ignore
}
