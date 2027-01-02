import type { FillRule } from '../../../shared/svg-path'
import type { ItemGroupData, LayoutPatternData } from '../../../shared/types/project'
import type { DrawerData, LayoutBaseplateData } from '../../../shared/baseplates'

// ─── Shape Types (discriminated union) ──────────────────────────────────────

export interface BaseShape {
  id: string
  x: number
  y: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  groupId: string | null
  /** The item group it is in, or null or absent for none. See `LayoutItemGroup`. */
  itemGroupId?: string | null
  scaleX?: number
  scaleY?: number
  lockAspectRatio?: boolean
  metadata?: Record<string, unknown>
}

export interface RectShape extends BaseShape {
  type: 'rect'
  width: number
  height: number
  cornerRadius?: number
}

export interface CircleShape extends BaseShape {
  type: 'circle'
  radiusX: number
  radiusY: number
}

export interface PolygonShape extends BaseShape {
  type: 'polygon'
  points: { x: number; y: number }[]
}

/**
 * One or more outlines, such as one drawn elsewhere and imported. `x`, `y` is the path's
 * origin: the center of the box around it, for a path the app made.
 */
export interface SvgPathShape extends BaseShape {
  type: 'svgPath'
  /** SVG path data, in mm. Every outline is closed. */
  pathData: string
  /** What the outlines enclose where they overlap. Absent means `nonzero`. */
  fillRule?: FillRule
}

export interface MeshImportShape extends BaseShape {
  type: 'meshImport'
  meshRef: string
  silhouettePath?: string
}

/**
 * A straight wall in a hollow bin, from its floor to the top of its walls. Stored as its line
 * (`src/shared/dividers.ts`): `x`, `y` is its center and `rotation` its angle. Its ends are
 * rounded.
 */
export interface DividerShape extends BaseShape {
  type: 'divider'
  /** From end to end of its line, in mm. */
  length: number
  /** Across, in mm. */
  thickness: number
}

export type LayoutShape =
  RectShape | CircleShape | PolygonShape | SvgPathShape | MeshImportShape | DividerShape

/** Whether a shape is a divider rather than a pocket. */
export function isDivider(shape: Pick<LayoutShape, 'type'>): shape is DividerShape {
  return shape.type === 'divider'
}

// ─── Group ──────────────────────────────────────────────────────────────────

export interface GroupStyle {
  fill: string
  stroke: string
  strokeWidth: number
  cornerRadius?: number
}

/**
 * Layout group (bin container).
 *
 * **Coordinate convention**: `x, y` is the **lower-left corner** in screen
 * space (smallest x, largest y). The bin extends rightward (+x) by `width`
 * and upward (−y) by `height`.
 *
 * Centroid (when needed): `(x + width/2, y − height/2)`.
 */
export interface LayoutGroup {
  id: string
  /** X of lower-left corner */
  x: number
  /** Y of lower-left corner (largest y — bottom in screen coords) */
  y: number
  width: number
  height: number
  rotation: number
  childIds: string[]
  /** The item group it is in, or null or absent for none. See `LayoutItemGroup`. */
  itemGroupId?: string | null
  style: GroupStyle
  metadata?: Record<string, unknown>
}

/**
 * Where `placeGroups` puts a group: its new lower-left corner, and whether it first turns a
 * quarter turn clockwise on the canvas.
 */
export interface GroupPlacement {
  id: string
  x: number
  y: number
  turn?: boolean
}

// ─── Bin Metadata (stored in LayoutGroup.metadata) ──────────────────────────

export interface BinMetadata extends Record<string, unknown> {
  widthUnits: number
  depthUnits: number
  heightUnits: number
  hasLip: boolean
  /** Walls and floor only, with no pockets. Absent means solid. */
  hollow?: boolean
  name?: string
}

/**
 * Type guard: checks if a group's metadata contains BinMetadata fields.
 */
export function isBinGroup(group: LayoutGroup): group is LayoutGroup & { metadata: BinMetadata } {
  const m = group.metadata as Record<string, unknown> | undefined
  return (
    m !== undefined &&
    typeof m.widthUnits === 'number' &&
    typeof m.depthUnits === 'number' &&
    typeof m.heightUnits === 'number' &&
    typeof m.hasLip === 'boolean'
  )
}

// ─── Group Decorations (non-interactive artwork within groups) ───────────────

export interface CircleDecoration {
  type: 'circle'
  cx: number
  cy: number
  radius: number
  stroke: string
  strokeWidth: number
  fill: string
  dash?: number[]
}

export interface RectDecoration {
  type: 'rect'
  x: number
  y: number
  width: number
  height: number
  cornerRadius?: number
  stroke: string
  strokeWidth: number
  fill: string
  dash?: number[]
}

export type GroupDecoration = CircleDecoration | RectDecoration

// ─── Viewport Insets ────────────────────────────────────────────────────────

/**
 * Insets describe UI elements (sidebar, toolbar) that overlap the canvas.
 * The engine uses these to position the origin near the bottom-left of the
 * unoccluded area (with padding) and to derive the default viewport when
 * resetView() runs or the engine is initially mounted.
 *
 * Values are in screen pixels.
 */
export interface ViewportInsets {
  left?: number
  right?: number
  top?: number
  bottom?: number
}

// ─── Grid ───────────────────────────────────────────────────────────────────

export interface GridConfig {
  size: number
  enabled: boolean
  visible: boolean
  /** Where a corner of the grid is. It follows a baseplate that is lined up with the drawer. */
  origin: { x: number; y: number }
}

// ─── Viewport ───────────────────────────────────────────────────────────────

export interface ViewportState {
  panX: number
  panY: number
  zoom: number
}

/** A part of the canvas, in mm as positions are stored: Y increases down. */
export interface ViewArea {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** How `fitView` shows an area. Every value is in screen pixels. */
export interface ViewFit {
  /** What floats over the sides of the canvas. The area is shown whole between them. */
  insets?: ViewportInsets
  /**
   * What can come to float over its sides, measured as `insets` is. The area is centered in the
   * room clear of these too, and reaches under them only as far as it has to at the size it gets
   * between `insets`: the size never goes by them.
   */
  clearOf?: ViewportInsets
  /** What stays free around the area. */
  margin?: number
}

// ─── Pattern ────────────────────────────────────────────────────────────────

/** A linear pattern (spec 015). The file format defines it; the engine holds it as it is. */
export type LayoutPattern = LayoutPatternData

// ─── Item group ─────────────────────────────────────────────────────────────

/**
 * Pockets, or bins, selected and moved as one (spec 016). Not a `LayoutGroup`, which is a bin.
 * The file format defines it; the engine holds it as it is.
 */
export type LayoutItemGroup = ItemGroupData

// ─── Baseplate ──────────────────────────────────────────────────────────────

/** A baseplate (spec 014). The file format defines it; the engine holds it as it is. */
export type LayoutBaseplate = LayoutBaseplateData

// ─── Snapshot (serialization) ───────────────────────────────────────────────

export interface LayoutSnapshot {
  version: string
  shapes: LayoutShape[]
  groups: LayoutGroup[]
  patterns: LayoutPattern[]
  itemGroups: LayoutItemGroup[]
  baseplates: LayoutBaseplate[]
  drawer?: DrawerData
  gridConfig: GridConfig
}

// ─── Events ─────────────────────────────────────────────────────────────────

export type EngineEventMap = {
  selectionChanged: { ids: string[] }
  shapeMoved: { id: string; x: number; y: number }
  shapeResized: {
    id: string
    width?: number
    height?: number
    radiusX?: number
    radiusY?: number
  }
  shapeCreated: { shape: LayoutShape }
  shapeDeleted: { id: string }
  /**
   * A finished change made through `updateShape`, such as a pocket's depth
   * or name. Recorded for undo and saved with the project.
   */
  shapeUpdated: { id: string }
  /**
   * One step of a change still in progress, made through `updateShape` with
   * `transient`. Listeners refresh what they show; nothing is recorded.
   */
  shapeAdjusting: { id: string }
  groupChanged: { groupId: string; childIds: string[] }
  groupMoved: { id: string; x: number; y: number }
  groupResized: { id: string; width: number; height: number }
  /**
   * `placeGroups` rotated these groups a quarter turn. Raised before every other event of
   * the change, even inside an outer `batch`, so the undo history can name the step "Rotate".
   */
  groupsRotated: { ids: string[] }
  collisionRejected: { id: string; reason: 'move' | 'resize' }
  shapeReassigned: { shapeId: string; oldGroupId: string | null; newGroupId: string | null }
  /**
   * Shapes were kept out of a bin that can't hold them (`bin-contents.ts`). A drop, move or
   * transform that would have put them there was undone (`moved`); a bin resized over them,
   * or adding them, left them out.
   */
  shapesRefused: { groupId: string | null; shapeIds: string[]; moved: boolean }
  viewportChanged: { panX: number; panY: number; zoom: number }
  /**
   * Patterns were added, changed or removed, the ones around a removed pattern or a removed
   * source included. Recorded for undo and saved with the project.
   */
  patternsChanged: { ids: string[] }
  /** A transient pattern change: drawn, but not recorded for undo or saved. */
  patternAdjusting: { ids: string[] }
  /**
   * Item groups were made, renamed or taken apart, or items joined or left them. Recorded for
   * undo and saved with the project.
   */
  itemGroupsChanged: { ids: string[] }
  /** Baseplates were added, changed or removed. Recorded for undo and saved with the project. */
  baseplatesChanged: { ids: string[] }
  /** A transient change to baseplates: drawn, but not recorded for undo or saved. */
  baseplatesAdjusting: { ids: string[] }
  /** The drawer was set, changed or removed. Recorded for undo and saved with the project. */
  drawerChanged: Record<string, never>
  /** A transient change to the drawer: drawn, but not recorded for undo or saved. */
  drawerAdjusting: Record<string, never>
  /** The grid's origin moved. Recorded for undo and saved with the project. */
  gridMoved: Record<string, never>
  /**
   * Baseplates were dragged, or were to be moved, to where these bins on them would land on
   * other bins. Everything is where it was.
   */
  baseplateMoveRefused: { groupIds: string[] }
  /**
   * Pockets were kept out of a patterned bin: the layout would have held more than `max`
   * pockets, every copy counted. A drop, move or transform that would have put them there was
   * undone (`moved`); a bin resized over them left them out.
   */
  pocketLimitRefused: { max: number; moved: boolean }
  /** `loadSnapshot` replaced every bin and shape: anything kept about the old ones is stale. */
  snapshotLoaded: Record<string, never>
  /**
   * Work on the baseplates started or ended, with nothing selected by then. From
   * `setBaseplateMode` it comes after the `selectionChanged` that cleared the selection, and
   * from `select` before the one with the new selection. Not a change to the layout: nothing
   * is recorded or saved.
   */
  baseplateModeChanged: { on: boolean }
}

/**
 * The events that say the layout changed in a way the history records: one of these is raised
 * by every such change. `groupsRotated` comes with others of them, ahead of them.
 */
export const LAYOUT_CHANGE_EVENTS = [
  'shapeMoved',
  'shapeResized',
  'groupMoved',
  'groupResized',
  'shapeCreated',
  'shapeDeleted',
  'shapeUpdated',
  'groupChanged',
  'patternsChanged',
  'itemGroupsChanged',
  'baseplatesChanged',
  'drawerChanged',
  'gridMoved'
] as const satisfies readonly (keyof EngineEventMap)[]
