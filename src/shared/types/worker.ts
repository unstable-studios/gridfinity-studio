/**
 * Worker message types for the geometry Web Worker.
 *
 * The geometry worker builds each bin's and baseplate's solid off the main thread.
 */
import type { BaseplateFeature, BaseplatePadding } from '../baseplates'
import type { FillRule } from '../svg-path'
import type { PocketEdge } from './project'

// ─── Mesh transfer format ─────────────────────────────────────────

/** A baked bin or baseplate, as it crosses from the worker. */
export interface BakedMesh {
  positions: Float32Array
  indices: Uint32Array
  normals: Float32Array
  colors: Float32Array
  /** For each vertex, the vertex of the closed solid it came from. */
  solidVertices: Uint32Array
}

// ─── Request types ────────────────────────────────────────────────

/**
 * A divider in a hollow bin: the line its middle runs along, from (ax, ay) to (bx, by) from
 * the bin's center with y toward the back, and its thickness, in mm.
 */
export interface DividerSpec {
  ax: number
  ay: number
  bx: number
  by: number
  thickness: number
}

export interface PocketSpec {
  /** The shape's id, for its copies to be matched to. */
  id?: string
  /** The shape's name, to say which one could not be cut. */
  name?: string
  /** The id of the shape this is a copy of, in a pattern. Absent on the shape itself. */
  copyOf?: string
  /** Every outline's points, one outline after another. */
  vertices: Float32Array
  /** The point each outline after the first starts at. Absent when there is only one. */
  starts?: number[]
  /** What the outlines enclose where they overlap. Absent means `nonzero`. */
  fillRule?: FillRule
  depth: number
  /** On Auto and made shallower for a hole. Absent means not. It is cut the same either way. */
  raised?: true
  clearance: number
  /** The edge around its top. Absent means sharp. */
  edge?: PocketEdge
  posX: number
  posY: number
  zTop: number
}

/** Full bin parameters for CSG building in the worker */
export interface CSGBinParams {
  /** The bin's name, to say which bin a warning is about. */
  name?: string
  widthUnits: number
  depthUnits: number
  heightUnits: number
  baseUnit: number
  unitHeight: number
  tolerance: number
  hasLip: boolean
  /** Walls and floor only: the inside is empty. Absent means solid. */
  hollow?: boolean
  magnetHoles: { enabled: boolean; diameter: number; depth: number }
  screwHoles: { enabled: boolean; diameter: number; depth: number }
  pockets: PocketSpec[]
  /** Copies of one pocket on Auto have different depths, for the holes under some. */
  unevenCopies?: true
  /** Walls inside a hollow bin. None in a solid bin. */
  dividers?: DividerSpec[]
}

/** What the worker needs to build a baseplate (spec 014). Lengths are in mm. */
export interface CSGBaseplateParams {
  /** The baseplate's name, to say which one a warning is about. */
  name: string
  widthUnits: number
  depthUnits: number
  baseUnit: number
  padding: BaseplatePadding
  features: BaseplateFeature[]
}

export type WorkerRequest =
  | { type: 'init' }
  | { type: 'bake-baseplate'; id: string; plate: CSGBaseplateParams }
  | {
      type: 'bake-pockets'
      id: string
      binParams: CSGBinParams
    }

// ─── Response types ───────────────────────────────────────────────

export type WorkerResponse =
  | { type: 'init'; success: boolean; error?: string }
  | ({
      type: 'baked'
      id: string
      warnings: string[]
    } & BakedMesh)
  | {
      type: 'error'
      id?: string
      error: string
      /** Whether the geometry module broke down, rather than a builder calling the build off. */
      crashed?: boolean
    }
