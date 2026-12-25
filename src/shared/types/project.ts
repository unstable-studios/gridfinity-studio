/**
 * Canonical Project Data Model. docs/PROJECT_SCHEMA.md describes the file it is saved as.
 * Single source of truth for Gridfinity Studio projects
 */

import { limitBinUnits } from '../bin-limits'
import { BASE_PROFILE_HEIGHT, FLOOR_THICKNESS } from '../gridfinity-dimensions'
import type { FillRule } from '../svg-path'
import { DEFAULT_BASEPLATE_SETTINGS } from '../baseplates'
import type { BaseplateSettings, DrawerData, LayoutBaseplateData } from '../baseplates'

/**
 * Schema version for project file format. It is not the app's version: raise it only when
 * the format changes in a way an older app would misread. Raising it needs a step in
 * `validation/migrations.ts`, so files written before the change still open.
 */
export const CURRENT_SCHEMA_VERSION = '0.13.0'

/**
 * Global settings for the project
 */
export interface GlobalSettings {
  name: string
  description?: string
  author?: string
  createdAt: string
  modifiedAt: string
  units: 'mm' | 'cm' | 'in'
}

/**
 * Gridfinity-specific configuration
 */
export interface GridfinityConfig {
  baseUnit: number
  gridSpacing: number
  unitHeight: number
  tolerance: number
  magnetHoles: {
    enabled: boolean
    diameter: number
    depth: number
  }
  screwHoles: {
    enabled: boolean
    diameter: number
    depth: number
  }
  /** What a bin added to the project starts with. Absent in files from before it existed. */
  newBin?: NewBinDefaults
}

export interface NewBinDefaults {
  heightUnits: number
  hasLip: boolean
}

export const DEFAULT_NEW_BIN: NewBinDefaults = { heightUnits: 3, hasLip: true }

/** What a bin added to a project with these settings starts with. */
export function newBinDefaults(config: Pick<GridfinityConfig, 'newBin'>): NewBinDefaults {
  const newBin = config.newBin ?? DEFAULT_NEW_BIN
  return { ...newBin, heightUnits: limitBinUnits('heightUnits', newBin.heightUnits) }
}

/**
 * Named tolerance presets for different printer/fit requirements
 */
export type TolerancePreset = 'standard' | 'loose' | 'tight'

export const TOLERANCE_PRESETS: Record<TolerancePreset, number> = {
  standard: 0.5,
  loose: 0.6,
  tight: 0.3
}

export const GRIDFINITY_PRESETS: Record<TolerancePreset, GridfinityConfig> = {
  standard: {
    baseUnit: 42,
    gridSpacing: 42,
    unitHeight: 7,
    tolerance: 0.5,
    magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 }
  },
  loose: {
    baseUnit: 42,
    gridSpacing: 42,
    unitHeight: 7,
    tolerance: 0.6,
    magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 }
  },
  tight: {
    baseUnit: 42,
    gridSpacing: 42,
    unitHeight: 7,
    tolerance: 0.3,
    magnetHoles: { enabled: true, diameter: 6.5, depth: 2.4 },
    screwHoles: { enabled: false, diameter: 3, depth: 6 }
  }
}

// ─── Pocket ───────────────────────────────────────────────────────

/** How the edge around the top of a pocket is cut. A pocket without one has a sharp edge. */
export interface PocketEdge {
  style: 'chamfer' | 'fillet'
  /** How far the edge reaches out from the pocket, and down its walls, in mm. */
  size: number
}

export interface PocketConfig {
  depth: number
  clearance: number
  edge?: PocketEdge
}

// ─── Layout Snapshot (engine-agnostic 2D canvas state) ────────────

/**
 * Typed layout snapshot for project persistence.
 * Shape and group types mirror the engine's LayoutShape/LayoutGroup interfaces
 * but are defined here in shared/ so they're available to all processes.
 */
export interface LayoutShapeData {
  id: string
  type: 'rect' | 'circle' | 'polygon' | 'svgPath' | 'meshImport' | 'divider'
  x: number
  y: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  groupId: string | null
  /** The item group the shape is in; null or absent when it is in none. */
  itemGroupId?: string | null
  scaleX?: number
  scaleY?: number
  lockAspectRatio?: boolean
  metadata?: Record<string, unknown>
  // Type-specific fields (present depending on type)
  width?: number
  height?: number
  cornerRadius?: number
  radiusX?: number
  radiusY?: number
  points?: { x: number; y: number }[]
  pathData?: string
  fillRule?: FillRule
  meshRef?: string
  silhouettePath?: string
  length?: number
  thickness?: number
}

export interface LayoutGroupData {
  id: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  childIds: string[]
  /** The item group the bin is in; null or absent when it is in none. */
  itemGroupId?: string | null
  style: {
    fill: string
    stroke: string
    strokeWidth: number
    cornerRadius?: number
  }
  metadata?: Record<string, unknown>
}

/**
 * How far apart a pattern's copies are along one axis. In mm for a pattern of pockets, in
 * whole grid units for a pattern of bins.
 * - `pitch`: one value, measured center to center or as the gap between neighbors.
 * - `array`: one value per copy. `values[0]` is the source and is always 0. The values are
 *   offsets from the source, or the gap before each copy.
 */
export type PatternSpacing =
  | { mode: 'pitch'; value: number; measure: 'center' | 'gap' }
  | { mode: 'array'; values: number[]; measure: 'offset' | 'gap' }

export interface PatternAxis {
  /**
   * Unit direction in the frame shown to the person (Y up): {1,0} is X, {0,1} is Y. Turning
   * the bin can leave {-1,0} or {0,-1}: X or Y, run the other way.
   */
  direction: { x: number; y: number }
  /** Copies along this axis, the source included. For an array, `values.length`. */
  count: number
  spacing: PatternSpacing
}

/**
 * One item repeated along one or more axes. Its copies are not stored: they are worked out
 * from the source and the axes (`shared/patterns.ts`).
 */
export interface LayoutPatternData {
  id: string
  name?: string
  /** The item repeated: a shape id, a bin (group) id, or another pattern's id. */
  sourceId: string
  /** The bin the pattern is in: its root source's. Null for a pattern of bins or on the canvas. */
  groupId: string | null
  /** The item group the pattern is in; null or absent when it is in none. */
  itemGroupId?: string | null
  /** One entry per direction. Today [x], [y] or [x, y]. */
  axes: PatternAxis[]
}

/**
 * Pockets, or whole bins, selected and moved as one (spec 016). Its members carry its id as
 * their `itemGroupId`; how they are kept in step is in `shared/item-groups.ts`.
 */
export interface ItemGroupData {
  id: string
  name?: string
  /** What it holds. Never both. */
  kind: 'pockets' | 'bins'
  /** The group it is in. Always null: kept so groups can nest without a new format. */
  parentId: string | null
}

export interface LayoutSnapshotData {
  version: string
  shapes: LayoutShapeData[]
  groups: LayoutGroupData[]
  patterns: LayoutPatternData[]
  itemGroups: ItemGroupData[]
  /** Under the bins. Which bins stand on one is worked out, not stored (spec 014). */
  baseplates: LayoutBaseplateData[]
  /** Absent when the project has none set. */
  drawer?: DrawerData
  gridConfig: {
    size: number
    enabled: boolean
    visible: boolean
    /** Where on the canvas a corner of the grid is. Bins and baseplates snap to it. */
    origin: { x: number; y: number }
  }
}

// ─── Project ───────────────────────────────────────────────────────

export interface ProjectData {
  schemaVersion: string
  settings: GlobalSettings
  gridfinity: GridfinityConfig
  baseplates: BaseplateSettings
  layoutSnapshot: LayoutSnapshotData
}

// ─── Defaults & factories ──────────────────────────────────────────

/**
 * Compute the default pocket depth for a bin: the full interior cavity height.
 * totalH = heightUnits * unitHeight, interior = totalH - floor - baseProfile
 */
export function computeDefaultPocketDepth(heightUnits: number, unitHeight: number): number {
  const totalH = heightUnits * unitHeight
  const depth = totalH - FLOOR_THICKNESS - BASE_PROFILE_HEIGHT
  return Math.max(0.1, Math.round(depth * 10) / 10)
}

/**
 * Map a pocket's depth (mm) to a render-time opacity in [0.5, 1.0].
 *
 *   depth ≈ 0    → 0.50 (very faint)
 *   depth = max  → 1.00 (full)
 *
 * `null`/`undefined` (auto) returns 1.0 — the default IS the max safe depth,
 * so visually the shape sits at the deeper end of the spectrum.
 *
 * Used by the layout engine's shape renderers to give an at-a-glance
 * visual cue for relative pocket depths.
 */
export function depthToOpacity(
  depth: number | null | undefined,
  heightUnits: number,
  unitHeight: number
): number {
  if (depth === null || depth === undefined) return 1
  const max = computeDefaultPocketDepth(heightUnits, unitHeight)
  if (max <= 0) return 1
  const ratio = Math.max(0, Math.min(1, depth / max))
  return 0.5 + 0.5 * ratio
}

export const DEFAULT_GRIDFINITY_CONFIG: GridfinityConfig = GRIDFINITY_PRESETS.standard

/** `gridfinity` is what the project starts with: the app's defaults unless given. */
export function createEmptyProject(
  name: string = 'Untitled project',
  gridfinity: GridfinityConfig = DEFAULT_GRIDFINITY_CONFIG
): ProjectData {
  const now = new Date().toISOString()

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    settings: {
      name,
      description: '',
      author: '',
      createdAt: now,
      modifiedAt: now,
      units: 'mm'
    },
    // A full copy: the hole settings are objects, and a project must not share them with
    // the settings every other new project starts from.
    gridfinity: structuredClone(gridfinity),
    baseplates: { ...DEFAULT_BASEPLATE_SETTINGS },
    layoutSnapshot: {
      version: '1.0.0',
      shapes: [],
      groups: [],
      patterns: [],
      itemGroups: [],
      baseplates: [],
      gridConfig: {
        size: gridfinity.baseUnit,
        enabled: true,
        visible: true,
        origin: { x: 0, y: 0 }
      }
    }
  }
}
