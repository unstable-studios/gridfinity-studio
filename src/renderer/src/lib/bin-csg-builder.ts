/**
 * CSG-first Gridfinity bin builder using Manifold primitives.
 *
 * Builds a proper manifold-valid solid via boolean operations:
 *   union(feet, trunk) - difference(lip groove) - difference(hollow inside) + union(dividers)
 *   - difference(holes) - difference(pockets)
 *
 * Tapers (the feet and the lip groove) are hulls of the outlines at their two ends.
 *
 * All dimensions in millimetres. Returns positions/indices/normals ready for Three.js.
 */

import { circleSegments } from './curve-segments'
import { insetOfOutline } from './bin-inset'
import { bandAround } from './edge-band'
import type { BandMesh, Outline, Point as Point2 } from './edge-band'
import { MIN_LAND, fitEdges } from './fit-edges'
import type { EdgeLimit, EdgedPile, PocketCuts } from './fit-edges'
import { hasRoomInside, hollowFloorZ } from './hollow-room'
import { edgeClearsHoles } from './pocket-holes'
import { MIN_STAMPED_COPIES, planStamps, stampCells, stampFrom, standingClear } from './stamped-pockets' // prettier-ignore
import type { Box, IndexedMesh, Stamp, StampPlan } from './stamped-pockets'
import {
  BASE_HEIGHT,
  BASE_PROFILE,
  BASE_PROFILE_HEIGHT,
  FLOOR_THICKNESS,
  LIP_HEIGHT,
  LIP_INSET,
  LIP_OFFSET,
  LIP_PROFILE,
  OUTER_CORNER_RADIUS,
  WALL_THICKNESS
} from '../../../shared/gridfinity-dimensions'
import { binCellMiddles, binHoleCenters } from '../../../shared/bin-cells'
import { binHoleParts, partReach } from '../../../shared/hole-parts'
import type { HolePart } from '../../../shared/hole-parts'
import type { Point } from '../../../shared/dividers'
import type { FillRule } from '../../../shared/svg-path'
import { computeDefaultPocketDepth } from '../../../shared/types/project'
import type { PocketEdge } from '../../../shared/types/project'

/** Points closer to the outline than this are dropped after an offset, in mm. */
const OFFSET_CLEANUP = 1e-5

/**
 * The same for a pocket with an edge, in mm. A fillet repeats every point of the outline at
 * each of its steps, and the offset leaves two for each one a curve needs.
 */
const EDGED_CLEANUP = 0.002

// ─── Types ───────────────────────────────────────────────────────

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

/** A solid's triangles, ready for Three.js. */
export interface CSGMesh {
  positions: Float32Array
  indices: Uint32Array
  normals: Float32Array
  /**
   * For each vertex, the vertex of the Manifold solid it was split from. Vertices are split
   * for shading, so this is the only record of which triangles the solid joins.
   */
  solidVertices: Uint32Array
}

export interface CSGMeshResult extends CSGMesh {
  /** Which pockets, by their place in `pockets`, were left out because they cut nothing. */
  skippedPockets: number[]
  /** The pockets whose top edge is not cut as it is set. */
  edgeLimits: EdgeLimit[]
  /** Pockets on Auto that overlap have different depths, for the holes under some. */
  unevenOverlap: boolean
}

// ─── Manifold type aliases (avoid importing manifold-3d types) ───
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ManifoldModule = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Manifold = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CrossSection = any

// ─── Memory ──────────────────────────────────────────────────────

/** Something Manifold made on its own heap. JavaScript never frees it: `delete` does. */
interface Disposable {
  delete(): void
}

/**
 * Everything the bake in progress has made. The geometry worker keeps one Manifold module
 * for as long as the app is open, so a bake that left its solids behind would use the
 * module's memory up, and after a few hundred bakes every bake would fail.
 */
let madeThisBake: Disposable[] | null = null

/** Run a bake, then free everything it noted with `keep`. */
export function freeingAll<T>(bake: () => T): T {
  const made: Disposable[] = []
  madeThisBake = made
  try {
    return bake()
  } finally {
    // Also when the bake threw: what was made up to then is still on Manifold's heap.
    madeThisBake = null
    for (const item of made) {
      try {
        item.delete()
      } catch {
        // Already freed. Carry on: one bad entry must not leave the rest behind, or hide
        // the error the bake itself threw.
      }
    }
  }
}

/** Note a solid or outline so it is freed when the bake ends. Returns it. */
export function keep<T extends Disposable>(made: T): T {
  if (!madeThisBake) throw new Error('keep() was called outside a bake: nothing would free this')
  madeThisBake.push(made)
  return made
}

/**
 * manifold-3d's number for the "NonZero" fill rule: everything an outline goes around is
 * inside it, whichever way it runs and even where it crosses itself. That is also how the
 * canvas fills a shape. The default, "Positive", reads a clockwise outline as empty.
 */
const FILL_NON_ZERO = 1

/** And for "EvenOdd": inside is what an odd number of outlines go around. */
const FILL_EVEN_ODD = 0

/**
 * An outline from the points of one polygon or several.
 *
 * manifold-3d 3.5.5's own `new CrossSection(polygons)` puts each polygon's points in a list
 * on its heap and frees only a copy of that list. The lists are made here instead and
 * handed to the constructor underneath, so both can be freed. If a later version changes
 * what is underneath, this falls back to `new CrossSection`, and the test that counts what
 * a bake leaves behind says so.
 */
export function outlineOf(
  outlines: Array<Array<[number, number]>>,
  M: ManifoldModule,
  fillRule: FillRule = 'nonzero'
): CrossSection {
  const Underneath = Object.getPrototypeOf(M.CrossSection.prototype ?? null)?.constructor
  const polygons =
    typeof Underneath === 'function' && Underneath !== Object ? pointLists(outlines, M) : null
  const evenOdd = fillRule === 'evenodd'
  if (!polygons) return keep(new M.CrossSection(outlines, evenOdd ? 'EvenOdd' : 'NonZero'))
  return keep(new Underneath(polygons, evenOdd ? FILL_EVEN_ODD : FILL_NON_ZERO))
}

/** Outlines as lists on Manifold's heap, or null when this version has no such lists. */
function pointLists(outlines: Outline[], M: ManifoldModule): Disposable | null {
  if (typeof M.Vector_vec2 !== 'function' || typeof M.Vector2_vec2 !== 'function') return null
  const polygons = keep(new M.Vector2_vec2())
  for (const outline of outlines) {
    const points = keep(new M.Vector_vec2())
    for (const [x, y] of outline) points.push_back({ x, y })
    polygons.push_back(points)
  }
  return polygons
}

/**
 * Extrude an outline straight up from z = 0.
 *
 * manifold-3d 3.5.5's own `extrude` copies the outline's points onto its heap and never
 * frees the copy. Its two inner calls are used here instead, so the copy can be freed. If a
 * later version drops them, this falls back to `extrude`, and the test that counts what a
 * bake leaves behind says so.
 */
export function extrudeOutline(outline: CrossSection, height: number, M: ManifoldModule): Manifold {
  if (typeof M._Extrude !== 'function' || typeof outline._ToPolygons !== 'function') {
    return keep(M.Manifold.extrude(outline, height))
  }
  const points = keep(outline._ToPolygons())
  return keep(M._Extrude(points, height, 0, 0, { x: 1, y: 1 }))
}

/** Extrude outlines straight up from z = 0 with their points exactly as given. */
function extrudePoints(outlines: Outline[], height: number, M: ManifoldModule): Manifold {
  const points = typeof M._Extrude === 'function' ? pointLists(outlines, M) : null
  if (!points) return keep(M.Manifold.extrude(outlines, height))
  return keep(M._Extrude(points, height, 0, 0, { x: 1, y: 1 }))
}

/** An outline's points: the area is on the left along each of its polygons. */
function pointsOf(outline: CrossSection): Outline[] {
  if (typeof outline._ToPolygons !== 'function') return outline.toPolygons()
  const lists = keep(outline._ToPolygons())
  return Array.from({ length: lists.size() }, (_, i) => {
    const list = keep(lists.get(i))
    return Array.from({ length: list.size() }, (_, j): [number, number] => {
      const { x, y } = list.get(j)
      return [x, y]
    })
  })
}

// ─── Rounded Rectangle CrossSection ─────────────────────────────

/**
 * Build a rounded rectangle polygon (CCW) as an array of [x,y] points.
 * hw/hd = half-width/half-depth of the rectangle.
 * cornerRadius is clamped to fit within the rectangle.
 *
 * Each corner is a full quarter arc, so the walls between corners are straight and parallel
 * to the axes.
 */
export function roundedRectPolygon(
  hw: number,
  hd: number,
  cornerRadius: number
): Array<[number, number]> {
  const r = Math.min(Math.max(0, cornerRadius), hw, hd)
  const segments = circleSegments(r) / 4
  const points: Array<[number, number]> = []

  // Four corners CCW: top-right, top-left, bottom-left, bottom-right.
  // `from` and `to` are the [x, y] directions from the center to the two ends of the arc.
  const corners: Array<{ cx: number; cy: number; from: [number, number]; to: [number, number] }> = [
    { cx: hw - r, cy: hd - r, from: [1, 0], to: [0, 1] },
    { cx: -(hw - r), cy: hd - r, from: [0, 1], to: [-1, 0] },
    { cx: -(hw - r), cy: -(hd - r), from: [-1, 0], to: [0, -1] },
    { cx: hw - r, cy: -(hd - r), from: [0, -1], to: [1, 0] }
  ]

  const add = (x: number, y: number): void => {
    const last = points[points.length - 1]
    if (last && last[0] === x && last[1] === y) return
    points.push([x, y])
  }

  for (const { cx, cy, from, to } of corners) {
    const startAngle = Math.atan2(from[1], from[0])
    // The two ends are placed without sin and cos, so both ends of a wall get the same
    // coordinate.
    add(cx + r * from[0], cy + r * from[1])
    for (let i = 1; i < segments; i++) {
      const angle = startAngle + (i / segments) * (Math.PI / 2)
      add(cx + r * Math.cos(angle), cy + r * Math.sin(angle))
    }
    add(cx + r * to[0], cy + r * to[1])
  }

  // A corner that fills the whole side ends where the first one began.
  const first = points[0]
  const last = points[points.length - 1]
  if (points.length > 1 && first[0] === last[0] && first[1] === last[1]) points.pop()

  return points
}

// ─── Build Steps ─────────────────────────────────────────────────

/** A rounded rectangle's outline as points in space, centered on (cx, cy) at height z. */
function ringAt(
  hw: number,
  hd: number,
  radius: number,
  cx: number,
  cy: number,
  z: number
): Array<[number, number, number]> {
  return roundedRectPolygon(hw, hd, radius).map(([x, y]) => [x + cx, y + cy, z])
}

/**
 * The feet: one under each grid square, each a stack of tapers following BASE_PROFILE.
 * A taper is the hull of the outlines at its bottom and top, so it is exact.
 */
function buildBaseFeet(params: CSGBinParams, M: ManifoldModule): Manifold {
  const { Manifold } = M
  const { baseUnit, tolerance } = params

  const cellHW = baseUnit / 2 - tolerance
  const cellHD = baseUnit / 2 - tolerance
  const maxInset = BASE_PROFILE[BASE_PROFILE.length - 1][0]
  const feet: Manifold[] = []

  for (const [ccx, ccy] of binCellMiddles(params, baseUnit)) {
    /** The foot's outline at a step of the profile. It is full size at the top step. */
    const ring = (step: number): Array<[number, number, number]> => {
      const [inset, z] = BASE_PROFILE[step]
      const grow = inset - maxInset
      return ringAt(
        cellHW + grow,
        cellHD + grow,
        Math.max(0.01, OUTER_CORNER_RADIUS + grow),
        ccx,
        ccy,
        z
      )
    }

    for (let step = 0; step < BASE_PROFILE.length - 1; step++) {
      feet.push(keep(Manifold.hull([...ring(step), ...ring(step + 1)])))
    }
  }

  return keep(Manifold.union(feet))
}

/**
 * Everything above the feet: one prism from the top of the feet to the top of the bin. It is
 * one piece so that no seam runs around the bin where a base and a body would meet.
 */
function buildTrunk(params: CSGBinParams, M: ManifoldModule): Manifold {
  const { widthUnits, depthUnits, baseUnit, tolerance, heightUnits, unitHeight, hasLip } = params

  const hw = (widthUnits * baseUnit - tolerance * 2) / 2
  const hd = (depthUnits * baseUnit - tolerance * 2) / 2
  const totalH = heightUnits * unitHeight
  // The trunk runs through the lip height: the groove is cut out of it afterwards. The
  // groove and the pockets are placed from `totalH`, so the height itself is not changed
  // here: only a bin that would end below the top of its base is brought up to it.
  const topZ = Math.max(hasLip ? totalH + LIP_HEIGHT : totalH, BASE_HEIGHT)
  const outline = outlineOf([roundedRectPolygon(hw, hd, OUTER_CORNER_RADIUS)], M)
  const prism = extrudeOutline(outline, topZ - BASE_PROFILE_HEIGHT, M)
  return keep(prism.translate([0, 0, BASE_PROFILE_HEIGHT]))
}

/**
 * Build the lip groove cutter — the tapered inner volume to subtract from
 * the solid trunk so the stacking lip profile remains.
 *
 * The trunk extends through the full lip height as a solid block, so we
 * subtract the groove (the inner tapered shape that follows LIP_PROFILE)
 * to leave the correct annular lip behind.
 *
 * The groove is the union of hulled inner cross-section frustums for each
 * profile segment, from totalH to totalH + LIP_HEIGHT.
 */
function buildLipGroove(params: CSGBinParams, M: ManifoldModule): Manifold | null {
  if (!params.hasLip) return null

  const { Manifold } = M
  const { widthUnits, depthUnits, baseUnit, tolerance, heightUnits, unitHeight } = params

  const outerW = widthUnits * baseUnit - tolerance * 2
  const outerD = depthUnits * baseUnit - tolerance * 2
  const hw = outerW / 2
  const hd = outerD / 2
  const totalH = heightUnits * unitHeight
  const maxLipInset = LIP_PROFILE[LIP_PROFILE.length - 1][0] // 2.6

  const grooveParts: Manifold[] = []

  for (let i = 0; i < LIP_PROFILE.length - 1; i++) {
    const [inset0, z0] = LIP_PROFILE[i]
    const [inset1, z1] = LIP_PROFILE[i + 1]

    // Inner face inset from outer wall at each profile height.
    // At bottom (inset=0): LIP_OFFSET + maxLipInset = 2.85mm (widest)
    // At top (inset=2.6): LIP_OFFSET + 0 = 0.25mm (thin tip)
    const innerInset0 = LIP_OFFSET + maxLipInset - inset0
    const innerInset1 = LIP_OFFSET + maxLipInset - inset1
    const r0 = Math.max(0.01, OUTER_CORNER_RADIUS - innerInset0)
    const r1 = Math.max(0.01, OUTER_CORNER_RADIUS - innerInset1)

    grooveParts.push(
      keep(
        Manifold.hull([
          ...ringAt(hw - innerInset0, hd - innerInset0, r0, 0, 0, totalH + z0),
          ...ringAt(hw - innerInset1, hd - innerInset1, r1, 0, 0, totalH + z1)
        ])
      )
    )
  }

  return keep(Manifold.union(grooveParts))
}

/**
 * The inside of a hollow bin, to cut out of the trunk: everything inside the standard wall,
 * from the top of the standard floor up. Magnet or screw holes that reach past the base
 * keep the standard floor over them, so the floor is that much higher and no hole opens
 * into the bin.
 *
 * With a stacking lip, the lip reaches further in than the wall. Its underside is cut at 45°
 * from the wall out to the lip's widest reach, so it prints without support, and the cut runs
 * a little way into the lip's groove so the two meet without a seam.
 */
function buildCavity(params: CSGBinParams, M: ManifoldModule): Manifold | null {
  const { Manifold } = M
  const { widthUnits, depthUnits, baseUnit, tolerance, heightUnits, unitHeight, hasLip } = params

  const hw = (widthUnits * baseUnit - tolerance * 2) / 2
  const hd = (depthUnits * baseUnit - tolerance * 2) / 2
  const totalH = heightUnits * unitHeight
  // A bin too low for its floor stays solid.
  if (!hasRoomInside(params)) return null
  const floorZ = hollowFloorZ(params)
  /** The inside's outline at `inset` from the outer wall, at height z. */
  const ring = (inset: number, z: number): Array<[number, number, number]> =>
    ringAt(hw - inset, hd - inset, Math.max(0.01, OUTER_CORNER_RADIUS - inset), 0, 0, z)

  if (!hasLip) {
    // Up through the top, so no skin is left there.
    const topZ = Math.max(totalH, BASE_HEIGHT) + 1
    return keep(Manifold.hull([...ring(WALL_THICKNESS, floorZ), ...ring(WALL_THICKNESS, topZ)]))
  }

  // The support starts this far below the lip: at 45°, as far down as it reaches in. In a bin
  // too low for that it starts at the floor.
  const support = LIP_INSET - WALL_THICKNESS
  const supportZ = Math.max(floorZ, totalH - support)
  // Into the groove, which is wider than the cut there, so the two overlap.
  const topZ = totalH + LIP_HEIGHT / 10
  // A bin whose lip starts below its floor has no room inside.
  if (topZ <= supportZ) return null
  const insetAt = (z: number): number => WALL_THICKNESS + z - (totalH - support)
  const parts: Manifold[] = [
    keep(Manifold.hull([...ring(insetAt(supportZ), supportZ), ...ring(insetAt(topZ), topZ)]))
  ]
  if (supportZ > floorZ) {
    parts.push(
      keep(Manifold.hull([...ring(WALL_THICKNESS, floorZ), ...ring(WALL_THICKNESS, supportZ)]))
    )
  }
  return keep(Manifold.union(parts))
}

/**
 * A hollow bin's dividers, to add to it: each a wall along its line, rounded at both ends,
 * from inside the floor up to the top of the bin's walls, which is where a stacking lip
 * starts. They are cut off halfway into the outer wall, so an end that reaches a wall is
 * joined to it and nothing shows outside the bin, and at the far face of a thinner divider
 * they end on. An end a little short of a wall gets a foot to it (`wallFeet`). Null when there
 * are none to add.
 */
function buildDividers(params: CSGBinParams, M: ManifoldModule): Manifold | null {
  const { Manifold } = M
  const dividers = (params.dividers ?? []).filter(
    (d) => [d.ax, d.ay, d.bx, d.by, d.thickness].every(Number.isFinite) && d.thickness > 0
  )
  // A bin too low for its floor is solid, with nothing to add to.
  if (!params.hollow || dividers.length === 0 || !hasRoomInside(params)) return null

  const { widthUnits, depthUnits, baseUnit, tolerance, heightUnits, unitHeight, hasLip } = params
  const hw = (widthUnits * baseUnit - tolerance * 2) / 2
  const hd = (depthUnits * baseUnit - tolerance * 2) / 2
  const totalH = heightUnits * unitHeight
  // Into the floor, so the two are one solid.
  const bottomZ = hollowFloorZ(params) - FLOOR_THICKNESS / 2
  const topZ = hasLip ? totalH : Math.max(totalH, BASE_HEIGHT)
  const height = topZ - bottomZ

  const walls = dividers.map((d) => {
    const radius = d.thickness / 2
    const end = ({ x, y }: Point): Manifold =>
      keep(
        keep(Manifold.cylinder(height, radius, radius, circleSegments(radius))).translate([
          x,
          y,
          bottomZ
        ])
      )
    const between = (from: Point, to: Point): Manifold => keep(Manifold.hull([end(from), end(to)]))
    let wall = between({ x: d.ax, y: d.ay }, { x: d.bx, y: d.by })
    const feet = wallFeet(d, hw, hd)
    if (feet.length > 0) {
      wall = keep(Manifold.union([wall, ...feet.map(([from, to]) => between(from, to))]))
    }
    for (const face of farFaces(d, dividers)) {
      wall = keep(wall.trimByPlane([face.normal[0], face.normal[1], 0], face.offset))
    }
    return wall
  })
  const inset = WALL_THICKNESS / 2
  const ring = (z: number): Array<[number, number, number]> =>
    ringAt(hw - inset, hd - inset, OUTER_CORNER_RADIUS - inset, 0, 0, z)
  const within = keep(Manifold.hull([...ring(bottomZ), ...ring(topZ)]))
  return keep(Manifold.intersection(keep(Manifold.union(walls)), within))
}

/** An end no further than this from the inside of a wall is meant to meet it, in mm. */
const WALL_REACH = 1

/**
 * A divider closer to a wall's direction than this only runs along it. The sine of 0.05°: below
 * that the angle shows as 0 in the properties.
 */
const ALONG_WALL = Math.sin((0.05 * Math.PI) / 180)

/**
 * The feet of a divider: from an end that stops just short of a wall the divider heads for,
 * straight to the middle of that wall, so the two are joined. An end is stored where the inside
 * of the wall was when it was drawn, and a smaller tolerance since then has moved the wall out.
 * A foot goes straight across, not on along the divider: that way has no limit as the angle to
 * the wall narrows. In a corner an end can have two. `hw` and `hd` are half the bin's outside
 * width and depth.
 */
function wallFeet({ ax, ay, bx, by }: DividerSpec, hw: number, hd: number): Array<[Point, Point]> {
  // A divider of no length heads for no wall.
  const length = Math.hypot(bx - ax, by - ay) || 1
  /** Whether an end at `at` across a wall, heading `toward` it, stops just short of its inside. */
  const stopsShort = (at: number, toward: number, half: number): boolean => {
    const short = half - WALL_THICKNESS - Math.abs(at)
    return short > 1e-6 && short <= WALL_REACH && toward * Math.sign(at) > ALONG_WALL
  }
  const feetOf = (end: Point, toward: Point): Array<[Point, Point]> => {
    const middle = (at: number, half: number): number => Math.sign(at) * (half - WALL_THICKNESS / 2)
    const feet: Array<[Point, Point]> = []
    if (stopsShort(end.x, toward.x, hw)) feet.push([end, { x: middle(end.x, hw), y: end.y }])
    if (stopsShort(end.y, toward.y, hd)) feet.push([end, { x: end.x, y: middle(end.y, hd) }])
    return feet
  }
  const [ux, uy] = [(bx - ax) / length, (by - ay) / length]
  return [
    ...feetOf({ x: ax, y: ay }, { x: -ux, y: -uy }),
    ...feetOf({ x: bx, y: by }, { x: ux, y: uy })
  ]
}

/**
 * The far faces of the thinner dividers that `divider` ends on, as planes to cut it at: an end
 * snapped to another divider is on that divider's center line, and its round end would show
 * through the far side of a thinner one. Each plane keeps `normal · p >= offset`. An end that
 * meets another divider's end is a joint, and is left round.
 */
export function farFaces(
  divider: DividerSpec,
  dividers: readonly DividerSpec[]
): Array<{ normal: [number, number]; offset: number }> {
  const near = 1e-3
  const ends: Array<[[number, number], [number, number]]> = [
    [
      [divider.ax, divider.ay],
      [divider.bx, divider.by]
    ],
    [
      [divider.bx, divider.by],
      [divider.ax, divider.ay]
    ]
  ]
  const faces: Array<{ normal: [number, number]; offset: number }> = []
  for (const [end, other] of ends) {
    for (const met of dividers) {
      if (met === divider || met.thickness >= divider.thickness) continue
      const length = Math.hypot(met.bx - met.ax, met.by - met.ay)
      if (length < near) continue
      const along: [number, number] = [(met.bx - met.ax) / length, (met.by - met.ay) / length]
      let normal: [number, number] = [-along[1], along[0]]
      const from = (p: [number, number], axis: [number, number]): number =>
        (p[0] - met.ax) * axis[0] + (p[1] - met.ay) * axis[1]
      const at = from(end, along)
      if (at <= near || at >= length - near || Math.abs(from(end, normal)) > near) continue
      // Kept on the side the divider comes from.
      const side = from(other, normal)
      if (Math.abs(side) <= near) continue
      if (side < 0) normal = [-normal[0], -normal[1]]
      const offset = met.ax * normal[0] + met.ay * normal[1] - met.thickness / 2
      faces.push({ normal, offset })
    }
  }
  return faces
}

/** A circle's points around 0, 0, as Manifold makes a cylinder's. */
function circlePoints(radius: number): Outline {
  const segments = circleSegments(radius)
  return Array.from({ length: segments }, (_, i): Point2 => {
    const angle = (i / segments) * Math.PI * 2
    return [radius * Math.cos(angle), radius * Math.sin(angle)]
  })
}

/** One part of a hole as a solid, around 0, 0. */
export function holePart(part: HolePart, segments: number, M: ManifoldModule): Manifold {
  const { bottom, top, from, to, within } = part
  const height = top - bottom
  const round = keep(M.Manifold.cylinder(height, from, to, segments))
  if (!within) return keep(round.translate([0, 0, bottom]))
  // Taller than the part, so the ends of the part are its own.
  const across = keep(M.Manifold.cube([2 * within.x, 2 * within.y, 3 * height], true))
  return keep(keep(round.intersect(across)).translate([0, 0, bottom]))
}

/** The outline of a part of an upright hole at `x`, `y`. */
function partOutline(part: HolePart, [x, y]: Point2, M: ManifoldModule): CrossSection {
  const points = circlePoints(part.from).map(([px, py]): Point2 => [x + px, y + py])
  const round = outlineOf([points], M)
  if (!part.within) return round
  const { x: hw, y: hd } = part.within
  const across: Outline = [[x - hw, y - hd], [x + hw, y - hd], [x + hw, y + hd], [x - hw, y + hd]] // prettier-ignore
  return keep(round.intersect(outlineOf([across], M)))
}

function subtractHoles(bin: Manifold, params: CSGBinParams, M: ManifoldModule): Manifold {
  const { Manifold } = M

  const parts = binHoleParts(params)
  if (parts.length === 0) return bin

  const holes: Manifold[] = []
  const centers = binHoleCenters(params, params.baseUnit)

  for (const part of parts) {
    const reach = partReach(part)
    const boxes = centers.map(([x, y]): Box => ({ minX: x - reach, minY: y - reach, maxX: x + reach, maxY: y + reach })) // prettier-ignore
    const clear = standingClear(boxes)
    // Holes that run into each other, on a small grid, are joined flat, as pockets are.
    const piled = clear.filter((isClear) => !isClear).length >= MIN_STAMPED_COPIES
    const outlines: CrossSection[] = []
    // Made once and then copied.
    let solid: Manifold = null
    centers.forEach(([hx, hy], i) => {
      if (piled && !clear[i]) {
        outlines.push(partOutline(part, [hx, hy], M))
        return
      }
      solid ??= holePart(part, circleSegments(part.from), M)
      holes.push(keep(solid.translate([hx, hy, 0])))
    })
    if (outlines.length > 0) {
      const flat = extrudeOutline(joined(outlines), part.top - part.bottom, M)
      holes.push(keep(flat.translate([0, 0, part.bottom])))
    }
  }

  return keep(Manifold.difference(bin, keep(Manifold.union(holes))))
}

/** An outline enclosing less than this is not a pocket, in mm². */
const MIN_POCKET_AREA = 1e-6

/**
 * A pocket's outlines in the bin, leaving out any with fewer than three points. Null when
 * that is all of them, or a point is not a number.
 */
export function pocketOutlines(pocket: PocketSpec): Array<Array<[number, number]>> | null {
  const starts = new Set(pocket.starts)
  const outlines: Array<Array<[number, number]>> = [[]]
  for (let i = 0; i < Math.floor(pocket.vertices.length / 2); i++) {
    const x = pocket.posX + pocket.vertices[i * 2]
    const y = pocket.posY + pocket.vertices[i * 2 + 1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    if (starts.has(i)) outlines.push([])
    outlines[outlines.length - 1].push([x, y])
  }
  const usable = outlines.filter((outline) => outline.length >= 3)
  return usable.length > 0 ? usable : null
}

interface PlannedStamp {
  plan: StampPlan
  stamp: Stamp
}

/** A pocket's outline as it is cut, clearance included, or null when it would cut nothing. */
function cutOutline(pocket: PocketSpec, M: ManifoldModule): CrossSection | null {
  const outlines = pocketOutlines(pocket)
  const hasDepth = pocket.depth > 0 && Number.isFinite(pocket.depth) && Number.isFinite(pocket.zTop)
  if (!outlines || !hasDepth) return null

  let cs = outlineOf(outlines, M, pocket.fillRule)
  // What Manifold made of the outline is what counts, not what the points look like.
  if (cs.isEmpty() || cs.area() < MIN_POCKET_AREA) return null

  if (pocket.clearance > 0) {
    // The offset leaves pairs of points a few nanometers apart where a rounded corner
    // meets an edge. simplify() removes them, so they don't become zero-area triangles.
    const grown = keep(cs.offset(pocket.clearance, 'Round', 2, circleSegments(pocket.clearance)))
    cs = keep(grown.simplify(OFFSET_CLEANUP))
  }
  return pocket.edge ? keep(cs.simplify(EDGED_CLEANUP)) : cs
}

/** What to cut out of the bin for a pocket, or null when the pocket would cut nothing. */
function pocketCutter(
  pocket: PocketSpec,
  params: CSGBinParams,
  M: ManifoldModule
): Manifold | null {
  const cs = cutOutline(pocket, M)
  if (!cs) return null
  if (pocket.edge) {
    // Made in the bin's middle and moved: the same points `fitEdges` found the edge to fit.
    const outlines = outlinesInPlace(pocket, M) ?? []
    const at: Point2 = [pocket.posX, pocket.posY]
    const { depth, zTop, edge } = pocket
    const inset = insetAsCut(params, pocket)
    return edgedCutter({ outlines, at, cs, inset, depth, zTop, edge }, params, M)
  }

  const prism = extrudeOutline(cs, pocket.depth + lipExtension(params), M)
  return keep(prism.translate([0, 0, pocket.zTop - pocket.depth]))
}

/** What to cut for pockets that lie on each other and have the same edge. */
function pileCutter(
  { pockets: members, outlines, edge }: EdgedPile,
  params: CSGBinParams,
  M: ManifoldModule
): Manifold {
  const pockets = members.map((index) => params.pockets[index])
  const { depth, zTop } = pockets[0]
  const cs = outlineOf(outlines, M)
  const inset = insetOfAll(params, pockets)
  return edgedCutter({ outlines, at: [0, 0], cs, inset, depth, zTop, edge }, params, M)
}

/** A pocket with an edge, or several that are cut as one. */
interface EdgedPocket {
  /** What is cut, from the point `at`. */
  outlines: Outline[]
  at: Point2
  /** The same in the bin. */
  cs: CrossSection
  /** How far inside the bin's outline it stays. */
  inset: number
  depth: number
  zTop: number
  edge: PocketEdge
}

/**
 * What to cut for a pocket with an edge around its top: the pocket straight up, and the band
 * beside its walls. The edge starts on those walls, so both are made from the same points.
 */
function edgedCutter(pocket: EdgedPocket, params: CSGBinParams, M: ManifoldModule): Manifold {
  const { Manifold } = M
  const { outlines, at, zTop, depth, edge } = pocket
  // Past the top without a lip too, so the cut has no face lying in the bin's own top.
  const zEnd = zTop + (lipExtension(params) || 1)
  const parts = [keep(extrudePoints(outlines, zEnd - (zTop - depth), M).translate([0, 0, zTop - depth]))] // prettier-ignore
  const meshes = outlines.map((outline) => {
    const mesh = bandMesh(outline, edge, zTop, zEnd, M)
    if (!mesh) throw new Error('An edge was cut larger than its pocket has room for')
    return mesh
  })
  for (const mesh of joinedWhereClear(meshes)) {
    parts.push(keep(new Manifold(new M.Mesh({ numProp: 3, ...mesh }))))
  }
  const [straight, ...bands] = parts.map((part) => keep(part.translate([...at, 0])))
  const stop = edgeStop(pocket, params, M)
  if (!stop) return keep(Manifold.union([straight, ...bands]))
  const from = zTop - edge.size - 1
  const within = keep(extrudePoints(pointsOf(stop.within), zEnd + 1 - from, M).translate([0, 0, from])) // prettier-ignore
  const stopped = keep(Manifold.intersection(keep(Manifold.union(bands)), within))
  return keep(Manifold.union([straight, stopped]))
}

/**
 * The bands that touch no other as one mesh, then each of the rest. A pile of pockets can have
 * thousands of islands of material in it, and a solid for the band around each takes far longer
 * than one for them all. The widest band is not compared: it goes around the others.
 */
function joinedWhereClear(bands: readonly BandMesh[]): BandMesh[] {
  const boxes = bands.map(({ vertProperties: at }): Box => {
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    for (let i = 0; i < at.length; i += 3) {
      box.minX = Math.min(box.minX, at[i])
      box.maxX = Math.max(box.maxX, at[i])
      box.minY = Math.min(box.minY, at[i + 1])
      box.maxY = Math.max(box.maxY, at[i + 1])
    }
    return box
  })
  const widths = boxes.map(({ minX, maxX }) => maxX - minX)
  const widest = widths.indexOf(widths.reduce((most, width) => Math.max(most, width), 0))
  const clear = standingClear(boxes.map((box, i) => (i === widest ? null : box)))
  const apart = bands.filter((_, i) => clear[i])
  if (apart.length < 2) return [...bands]
  const joinedBand: BandMesh = {
    vertProperties: new Float32Array(apart.reduce((sum, band) => sum + band.vertProperties.length, 0)), // prettier-ignore
    triVerts: new Uint32Array(apart.reduce((sum, band) => sum + band.triVerts.length, 0))
  }
  let [atPoint, atTriangle] = [0, 0]
  for (const { vertProperties, triVerts } of apart) {
    joinedBand.vertProperties.set(vertProperties, atPoint)
    joinedBand.triVerts.set(triVerts.map((v) => v + atPoint / 3), atTriangle) // prettier-ignore
    atPoint += vertProperties.length
    atTriangle += triVerts.length
  }
  return [joinedBand, ...bands.filter((_, i) => !clear[i])]
}

/** The band around an outline, or null when the edge has no room there. */
function bandMesh(
  outline: Outline,
  edge: PocketEdge,
  zTop: number,
  zEnd: number,
  M: ManifoldModule
): BandMesh | null {
  return bandAround(outline, edge, zTop, zEnd, (loop) => goesAroundOnce(loop, M))
}

/** What a pocket with an edge is cut to, from its own position, or null when it cuts nothing. */
function outlinesInPlace(pocket: PocketSpec, M: ManifoldModule): Outline[] | null {
  const cs = cutOutline({ ...pocket, posX: 0, posY: 0 }, M)
  return cs && pointsIn32Bits(cs)
}

/**
 * An outline's points rounded to 32 bits, as a mesh takes them to Manifold, less any that are
 * then the same as the last.
 */
function pointsIn32Bits(cs: CrossSection): Outline[] {
  return pointsOf(cs)
    .flatMap((outline) => {
      const rounded = outline.map(([x, y]): Point2 => [Math.fround(x), Math.fround(y)])
      return loopsOf(
        rounded.filter(([x, y], i) => {
          const [lastX, lastY] = rounded[(i + rounded.length - 1) % rounded.length]
          return x !== lastX || y !== lastY
        })
      )
    })
    .filter((outline) => outline.length >= 3)
}

/** An outline cut apart where it comes back to one of its points: an edge goes around each part. */
function loopsOf(outline: Outline): Outline[] {
  const loops: Outline[] = []
  const path: Outline = []
  const at = new Map<string, number>()
  for (const point of outline) {
    const start = at.get(point.join())
    if (start !== undefined) {
      const loop = path.splice(start)
      for (const each of loop) at.delete(each.join())
      loops.push(loop)
    }
    at.set(point.join(), path.length)
    path.push(point)
  }
  return [...loops, path]
}

/**
 * Whether an outline goes once around one area and nowhere crosses itself: only then is what
 * it encloses, counted by how often it goes around, the same as the area it covers.
 */
function goesAroundOnce(outline: Outline, M: ManifoldModule): boolean {
  let enclosed = 0
  outline.forEach(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length]
    enclosed += (x * nextY - nextX * y) / 2
  })
  const covered = outlineOf([outline], M)
  return covered.numContour() === 1 && Math.abs(covered.area() - Math.abs(enclosed)) < 1e-6
}

/** How far inside the bin's outline a pocket stays, clearance included. */
function insetAsCut(params: CSGBinParams, pocket: PocketSpec): number {
  return insetOfOutline(params, pocket) - Math.max(0, pocket.clearance)
}

/** The same for the pocket of several that comes closest to it. */
function insetOfAll(params: CSGBinParams, pockets: readonly PocketSpec[]): number {
  return pockets.reduce((least, pocket) => Math.min(least, insetAsCut(params, pocket)), Infinity)
}

/**
 * The space a pocket's edge has to stay in, when it reaches the stacking lip, or the wall of a
 * bin without one. Null when it reaches neither. Where the pocket itself is open at the side
 * of a bin with no lip, the edge runs out there with it.
 */
function edgeStop(
  { cs, inset: room, edge: { size } }: Pick<EdgedPocket, 'cs' | 'inset' | 'edge'>,
  params: CSGBinParams,
  M: ManifoldModule
): { issue: 'lip' | 'wall'; within: CrossSection; lost: CrossSection } | null {
  const inset = params.hasLip ? LIP_INSET : WALL_THICKNESS
  // Most pockets are nowhere near, and need no more than this.
  if (room >= inset + size) return null

  const { widthUnits, depthUnits, baseUnit, tolerance } = params
  const half = [widthUnits, depthUnits].map((units) => (units * baseUnit) / 2 - tolerance)
  const [hw, hd] = half
  const line = [hw - inset, hd - inset]
  const radius = Math.max(0.01, OUTER_CORNER_RADIUS - inset)
  const space: Outline[] = [roundedRectPolygon(line[0], line[1], radius)]
  if (!params.hasLip) {
    for (const axis of [0, 1]) {
      for (const side of [1, -1]) {
        for (const [from, to] of openingsAt(pointsOf(cs), axis, side, half[axis] - 0.01)) {
          // Along a side, up to the walls at its ends, or as far as the pocket is open.
          const end = line[1 - axis]
          const [low, high] = [
            Math.min(from, Math.max(from - size, -end)),
            Math.max(to, Math.min(to + size, end))
          ]
          const [near, far] = [line[axis] - 1, half[axis] + size + 1].map((d) => d * side)
          const [d0, d1] = [Math.min(near, far), Math.max(near, far)]
          space.push(
            axis === 0
              ? [[d0, low], [d1, low], [d1, high], [d0, high]] // prettier-ignore
              : [[low, d0], [high, d0], [high, d1], [low, d1]] // prettier-ignore
          )
        }
      }
    }
  }
  const within = outlineOf(space, M)
  // What the edge would cut inside the bin but outside that space.
  const reach = keep(cs.offset(size, 'Round', 2, circleSegments(size)))
  const bin = outlineOf([roundedRectPolygon(hw, hd, OUTER_CORNER_RADIUS)], M)
  const lost = keep(keep(keep(reach.intersect(bin)).subtract(cs)).subtract(within))
  if (lost.area() < 1e-3) return null
  return { issue: params.hasLip ? 'lip' : 'wall', within, lost }
}

/**
 * Where outlines go out through one side of the bin, as stretches along that side: from where
 * each leaves the bin, at `outside`, to where it comes back in.
 */
function openingsAt(outlines: Outline[], axis: number, side: number, outside: number): Point2[] {
  const openings: Point2[] = []
  for (const outline of outlines) {
    const out = outline.map((point) => point[axis] * side)
    const along = outline.map((point) => point[1 - axis])
    const inside = out.findIndex((d) => d <= outside)
    if (inside === -1) {
      openings.push([Math.min(...along), Math.max(...along)])
      continue
    }
    let stretch: Point2 | null = null
    for (let n = 0; n < outline.length; n++) {
      const i = (inside + n) % outline.length
      const next = (i + 1) % outline.length
      const crossing =
        along[i] + ((outside - out[i]) / (out[next] - out[i])) * (along[next] - along[i])
      if (out[i] <= outside && out[next] > outside) stretch = [crossing, crossing]
      if (!stretch) continue
      const at = out[next] > outside ? along[next] : crossing
      stretch = [Math.min(stretch[0], at), Math.max(stretch[1], at)]
      if (out[next] > outside) continue
      openings.push(stretch)
      stretch = null
    }
  }
  return openings
}

/** What `fitEdges` needs to know of the pockets as they are cut. */
function pocketCuts(params: CSGBinParams, M: ManifoldModule): PocketCuts {
  let reach: ReturnType<typeof reachOf>[] | null = null
  const stopOfOne = (pocket: PocketSpec): ReturnType<typeof edgeStop> => {
    const cs = cutOutline(pocket, M)
    if (!cs || !pocket.edge) return null
    return edgeStop({ cs, inset: insetAsCut(params, pocket), edge: pocket.edge }, params, M)
  }
  /** What the pockets other than `own` leave of `area`, or null when that is next to nothing. */
  const leftOf = (area: CrossSection, own: ReadonlySet<number>): CrossSection | null => {
    reach ??= params.pockets.map(reachOf)
    const left = remainder(area, params.pockets, reach, own, M)
    return left.area() < 1e-3 ? null : left
  }
  return {
    outlinesOf: (pocket) => outlinesInPlace(pocket, M),
    losesTop: (own, others, size) => losesTop(own, others, size, M),
    clearsHoles: (pocket) => edgeClearsHoles(pocket, params),
    canFollow: (own, edge) => own.every((outline) => bandMesh(outline, edge, 0, 1, M) !== null),
    stopOf: (pocket, index) => {
      const stop = stopOfOne(pocket)
      return stop && leftOf(stop.lost, new Set([index])) ? stop.issue : null
    },
    outlinesOfAll: (pockets) => {
      const outlines = pockets.flatMap((pocket) => cutOutline(pocket, M) ?? [])
      if (outlines.length === 0) return null
      return pointsIn32Bits(keep(joined(outlines).simplify(EDGED_CLEANUP)))
    },
    stopsOf: ({ pockets: members, outlines, edge }) => {
      const pockets = members.map((index) => params.pockets[index])
      const inset = insetOfAll(params, pockets)
      const stop = edgeStop({ cs: outlineOf(outlines, M), inset, edge }, params, M)
      const lost = stop && leftOf(stop.lost, new Set(members))
      if (!lost) return new Map()
      return new Map(
        members.flatMap((index, i) => {
          const own = stopOfOne({ ...pockets[i], edge })
          return own && keep(own.lost.intersect(lost)).area() > SPECK ? [[index, stop.issue]] : []
        })
      )
    }
  }
}

/** The box a pocket is cut within. */
function reachOf({ vertices, clearance, posX, posY }: PocketSpec): { min: Point2; max: Point2 } {
  const [min, max]: [Point2, Point2] = [[Infinity, Infinity], [-Infinity, -Infinity]] // prettier-ignore
  for (let i = 0; i < vertices.length; i++) {
    const at = vertices[i] + (i % 2 === 0 ? posX : posY)
    min[i % 2] = Math.min(min[i % 2], at - clearance)
    max[i % 2] = Math.max(max[i % 2], at + clearance)
  }
  return { min, max }
}

/** Whether a pocket made shallower for a hole overlaps one on Auto that is cut to another depth. */
function overlapsUnevenly(params: CSGBinParams, M: ManifoldModule): boolean {
  const { heightUnits, unitHeight, pockets } = params
  if (!pockets.some((pocket) => pocket.raised)) return false
  const standard = computeDefaultPocketDepth(heightUnits, unitHeight)
  const onAuto = pockets
    .filter((pocket) => pocket.raised || pocket.depth === standard)
    .map((pocket) => ({ pocket, ...reachOf(pocket) }))
    .sort((a, b) => a.min[0] - b.min[0])
  const outlines = new Map<PocketSpec, CrossSection | null>()
  const outlineOfPocket = (pocket: PocketSpec): CrossSection | null => {
    const known = outlines.get(pocket)
    if (known !== undefined) return known
    const cs = cutOutline(pocket, M)
    outlines.set(pocket, cs)
    return cs
  }
  let open: typeof onAuto = []
  for (const next of onAuto) {
    open = open.filter(({ max }) => max[0] > next.min[0])
    for (const other of open) {
      if (other.pocket.depth === next.pocket.depth) continue
      if (other.max[1] <= next.min[1] || other.min[1] >= next.max[1]) continue
      const [a, b] = [outlineOfPocket(other.pocket), outlineOfPocket(next.pocket)]
      if (a && b && keep(a.intersect(b)).area() > SPECK) return true
    }
    open.push(next)
  }
  return false
}

/**
 * The most polygons in an outline that is extruded whole. Manifold ties each hole of a face to
 * the rest of it by looking through all of the face: 10,000 holes take minutes.
 */
const MAX_POLYGONS = 250

/**
 * An outline of many polygons cut into strips side by side. Two strips have the same points
 * where they meet, so their solids join with no wall between them.
 */
function stripsOf(outline: CrossSection, M: ManifoldModule): CrossSection[] {
  if (outline.numContour() <= MAX_POLYGONS) return [outline]
  const { min, max } = outline.bounds()
  if (max[0] - min[0] < 1) return [outline]
  const middle = Math.round((min[0] + max[0]) * 500) / 1000
  const [low, high] = [min[1] - 1, max[1] + 1]
  return [
    [min[0] - 1, middle],
    [middle, max[0] + 1]
  ].flatMap(([from, to]) => {
    const half = outlineOf([[[from, low], [to, low], [to, high], [from, high]]], M) // prettier-ignore
    return stripsOf(keep(outline.intersect(half)), M)
  })
}

/** What is left of `area` after every pocket but those at `own` is cut. */
function remainder(
  area: CrossSection,
  pockets: readonly PocketSpec[],
  reach: ReadonlyArray<{ min: Point2; max: Point2 }>,
  own: ReadonlySet<number>,
  M: ManifoldModule
): CrossSection {
  const { min, max } = area.bounds()
  const isNear = (i: number): boolean =>
    [0, 1].every((axis) => reach[i].min[axis] < max[axis] && reach[i].max[axis] > min[axis])
  let left = area
  for (const [i, pocket] of pockets.entries()) {
    if (own.has(i) || !isNear(i)) continue
    const cs = cutOutline(pocket, M)
    if (cs) left = keep(left.subtract(cs))
  }
  return left
}

/**
 * Whether an edge of this size around `own` would leave some of the material beside it with no
 * flat top, `others` being open too. What stays flat is where a disc as wide as two edges and
 * a land fits. Any edge takes the point off a corner, however sharp, and rounds off what
 * sticks out less than about its own width. Material with no room for the disc, a neck it
 * can't pass, or an end that sticks out further counts as lost.
 */
function losesTop(own: Outline[], others: Outline[], size: number, M: ManifoldModule): boolean {
  // A hair less, so material just wide enough passes.
  const radius = size + MIN_LAND / 2 - 0.002
  const segments = circleSegments(radius)
  const [low, high] = [Infinity, -Infinity].map((start, i) =>
    [0, 1].map((axis) =>
      [...own, ...others].reduce(
        (most, outline) =>
          outline.reduce((so, point) => (i ? Math.max : Math.min)(so, point[axis]), most),
        start
      )
    )
  )
  const margin = 4 * radius
  const [x0, y0, x1, y1] = [low[0] - margin, low[1] - margin, high[0] + margin, high[1] + margin]
  const around = outlineOf([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]], M) // prettier-ignore
  const material = keep(around.subtract(outlineOf([...own, ...others], M)))
  // With no others, all the material that could lose its top is beside `own`.
  const near = others.length > 0 ? keep(outlineOf(own, M).offset(radius, 'Round', 2, segments)) : null // prettier-ignore
  const isNear = (part: CrossSection): boolean =>
    (near ? keep(part.intersect(near)) : part).area() > SPECK
  const partsOf = (whole: CrossSection): CrossSection[] =>
    whole.decompose().map((part: CrossSection) => keep(part)).filter((part: CrossSection) => part.area() > SPECK) // prettier-ignore

  return partsOf(material).some((part) => {
    if (!isNear(part)) return false
    const middles = keep(part.offset(-radius, 'Round', 2, segments))
    if (middles.isEmpty() || middles.decompose().map(keep).length > 1) return true
    const rounded = keep(middles.offset(ROUNDED_OFF * radius, 'Round', 2, segments))
    const ends = keep(part.subtract(rounded))
    if (!isNear(ends)) return false
    // Corners rounded a little count as sharp ones.
    const sharp = keep(keep(part.offset(-radius / 2, 'Miter', 20)).offset(radius / 2, 'Miter', 20))
    const points = cornerPoints(pointsOf(keep(sharp.simplify(0.005))), radius)
    // Grown a little: beside curves the sharpened tip is not quite where the real one is.
    const lost = points.length > 0 ? keep(ends.subtract(keep(outlineOf(points, M).offset(radius / 10, 'Miter', 2)))) : ends // prettier-ignore
    return isNear(keep(lost.offset(-0.01, 'Round', 2, 16)))
  })
}

/** Less area than this is rounding, in mm². */
const SPECK = 1e-4

/** How far from a disc's middle material can be and just be rounded off, by its radius. */
const ROUNDED_OFF = 1.45

/** How far an outline turns at a point for that to be a corner and not part of a curve. */
const CORNER_TURN = Math.PI / 9

/**
 * The points of corners that an edge can take off: from the tip to where a disc fits between
 * the two sides, straight or curved. Not where that uses up more than half of either side: a
 * tooth is then more than its point.
 */
function cornerPoints(outlines: Outline[], radius: number): Outline[] {
  return outlines.flatMap((outline) => {
    const count = outline.length
    const at = (i: number): Point2 => outline[((i % count) + count) % count]
    const turns = outline.map((_, i) => {
      const [[ax, ay], [bx, by], [cx, cy]] = [at(i - 1), at(i), at(i + 1)]
      const [ux, uy, vx, vy] = [bx - ax, by - ay, cx - bx, cy - by]
      return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    })
    const isCorner = turns.map((turn) => Math.abs(turn) > CORNER_TURN)
    return turns.flatMap((turn, tip): Outline[] => {
      if (turn <= CORNER_TURN) return []
      const sides = [1, -1].map((way) => sideFrom(at, tip, way, count, isCorner))
      const half = Math.min(...sides.map(({ length }) => length)) / 2
      const step = radius / 32
      for (let along = step; along <= half; along += step) {
        const [a, b] = sides.map((side) => side.upTo(along))
        const [[ax, ay], [bx, by]] = [a[a.length - 1], b[b.length - 1]]
        const gap = Math.hypot(ax - bx, ay - by)
        // The disc touches both sides here, or has room to.
        const touching = 2 * radius * Math.sqrt(Math.max(0, 1 - (gap / (2 * along)) ** 2))
        if (gap >= touching) return [[at(tip), ...a, ...b.reverse()]]
      }
      return []
    })
  })
}

/** One side of a corner, up to the next corner that way. */
function sideFrom(
  at: (i: number) => Point2,
  tip: number,
  way: number,
  count: number,
  isCorner: readonly boolean[]
): { length: number; upTo(along: number): Outline } {
  const points = [at(tip)]
  const lengths = [0]
  for (let n = 1; n <= count; n++) {
    const [x, y] = at(tip + n * way)
    const [lastX, lastY] = points[n - 1]
    points.push([x, y])
    lengths.push(lengths[n - 1] + Math.hypot(x - lastX, y - lastY))
    if (isCorner[(((tip + n * way) % count) + count) % count]) break
  }
  return {
    length: lengths[lengths.length - 1],
    // The points after the tip, ending `along` the side from it.
    upTo: (along) => {
      const next = Math.max(
        1,
        lengths.findIndex((length) => length >= along)
      )
      const part = (along - lengths[next - 1]) / (lengths[next] - lengths[next - 1])
      const [[ax, ay], [bx, by]] = [points[next - 1], points[next]]
      return [...points.slice(1, next), [ax + (bx - ax) * part, ay + (by - ay) * part]]
    }
  }
}

/**
 * How far a pocket's cut goes on above the bin's top: up through the lip and 1 mm past it, so
 * edge pockets cleanly cut the stacking lip with no residual sliver at the rim.
 */
function lipExtension(params: CSGBinParams): number {
  return params.hasLip ? LIP_HEIGHT + 1 : 0
}

/** A solid box from one corner to the opposite one. */
function box(
  from: [number, number, number],
  to: [number, number, number],
  M: ManifoldModule
): Manifold {
  const size = to.map((value, axis) => value - from[axis])
  return keep(keep(M.Manifold.cube(size)).translate(from))
}

/** The finished pocket for a plan's copies, or null when they have to be cut one by one. */
function buildStamp(plan: StampPlan, params: CSGBinParams, M: ManifoldModule): Stamp | null {
  const { pocket, cell } = plan
  const cutter = pocketCutter({ ...pocket, posX: 0, posY: 0 }, params, M)
  if (!cutter) return null
  const bottom = pocket.zTop - pocket.depth - 1
  const block = box([cell.minX, cell.minY, bottom], [cell.maxX, cell.maxY, pocket.zTop], M)
  return stampFrom(trianglesOf(keep(M.Manifold.difference(block, cutter))), cell, pocket.zTop)
}

/** Pockets that are cut as one, and the outlines they are cut to. */
interface PocketPile {
  pockets: PocketSpec[]
  outlines: CrossSection[]
}

/**
 * Sharp pockets that lie on each other and are as deep, so they make one opening. Manifold's
 * time to join solids goes up with every two that overlap: 2,000 copies 0.01 mm apart would
 * take it hours. Joined as flat outlines first (`joined`), they take about a second.
 */
function pocketPiles(pockets: readonly PocketSpec[]): PocketPile[] {
  const byDepth = new Map<string, PocketSpec[]>()
  for (const pocket of pockets) {
    if (pocket.edge) continue
    const key = [pocket.depth, pocket.zTop].join()
    const same = byDepth.get(key)
    if (same) same.push(pocket)
    else byDepth.set(key, [pocket])
  }
  return [...byDepth.values()].flatMap((same) => {
    if (same.length < MIN_STAMPED_COPIES) return []
    const clear = standingClear(same.map(reachOf).map(boxOf))
    const piled = same.filter((_, i) => !clear[i])
    return piled.length < MIN_STAMPED_COPIES ? [] : [{ pockets: piled, outlines: [] }]
  })
}

const boxOf = ({ min, max }: { min: Point2; max: Point2 }): Box => ({
  minX: min[0],
  minY: min[1],
  maxX: max[0],
  maxY: max[1]
})

/**
 * Outlines joined into one, two at a time and from left to right: those side by side lose what
 * they share early, so none of the steps has many points.
 */
function joined(outlines: readonly CrossSection[]): CrossSection {
  let left = outlines
    .map((outline) => ({ outline, at: outline.bounds().min[0] }))
    .sort((a, b) => a.at - b.at)
    .map(({ outline }) => outline)
  while (left.length > 1) {
    const next: CrossSection[] = []
    for (let i = 0; i < left.length; i += 2) {
      next.push(i + 1 < left.length ? keep(left[i].add(left[i + 1])) : left[i])
    }
    left = next
  }
  return keep(left[0].simplify(OFFSET_CLEANUP))
}

/**
 * Cut the pockets out of the bin. A pocket that would cut nothing is left out and reported:
 * no outline, an outline enclosing no area (three points in a line), or no depth. Manifold
 * turns any of those into a solid it calls invalid, and cutting that from a bin leaves no
 * bin at all. A pocket with a stamp has its cell cut here; `stampCells` does the rest.
 */
function subtractPockets(
  bin: Manifold,
  params: CSGBinParams,
  stamps: readonly PlannedStamp[],
  edged: readonly EdgedPile[],
  M: ManifoldModule
): { bin: Manifold; skipped: number[] } {
  const { Manifold } = M
  const cutters: Manifold[] = edged.map((pile) => pileCutter(pile, params, M))
  const cutInPile = new Set(edged.flatMap(({ pockets }) => pockets))
  const skipped: number[] = []
  const planOf = new Map(stamps.flatMap(({ plan }) => plan.copies.map((index) => [index, plan])))
  const piles = pocketPiles(params.pockets.filter((_, index) => !planOf.has(index)))
  const pileOf = new Map(piles.flatMap((pile) => pile.pockets.map((pocket) => [pocket, pile])))

  params.pockets.forEach((pocket, index) => {
    if (cutInPile.has(index)) return
    const pile = pileOf.get(pocket)
    if (pile) {
      const outline = cutOutline(pocket, M)
      if (outline) pile.outlines.push(outline)
      else skipped.push(index)
      return
    }
    const plan = planOf.get(index)
    if (plan) {
      const { posX, posY, zTop, depth } = pocket
      const { minX, minY, maxX, maxY } = plan.cell
      const top = zTop + lipExtension(params)
      cutters.push(
        box([posX + minX, posY + minY, zTop - depth], [posX + maxX, posY + maxY, top], M)
      )
      return
    }
    const cutter = pocketCutter(pocket, params, M)
    if (cutter) cutters.push(cutter)
    else skipped.push(index)
  })
  for (const { pockets, outlines } of piles) {
    if (outlines.length === 0) continue
    const { zTop, depth } = pockets[0]
    for (const strip of stripsOf(joined(outlines), M)) {
      const prism = extrudeOutline(strip, depth + lipExtension(params), M)
      cutters.push(keep(prism.translate([0, 0, zTop - depth])))
    }
  }

  if (cutters.length === 0) return { bin, skipped }
  return { bin: keep(Manifold.difference(bin, keep(Manifold.union(cutters)))), skipped }
}

// ─── Crease-Angle Normal Computation ─────────────────────────────

/**
 * Crease angle in degrees: edges where face normals differ by MORE than
 * this angle get hard/split normals. Edges below this threshold are smoothed.
 *
 * 30° means: 90° corners → hard edges, gentle curves → smooth.
 */
const CREASE_ANGLE_DEG = 30

/**
 * At a corner of more faces than this, those that face the same way count as one. A flat face
 * with thousands of openings can have a corner that a hundred thousand of its triangles share,
 * and comparing each of those with all the others takes minutes.
 */
const MANY_FACES = 64

/** Faces around a corner that face the same way. */
interface FacingWay {
  way: number[]
  /** Their normals, added up. */
  sum: number[]
}

/**
 * Compute per-face-vertex normals with crease-angle splitting.
 *
 * For each vertex in each triangle, we average the face normals of all
 * adjacent triangles whose face normal is within CREASE_ANGLE of this
 * triangle's face normal. This gives smooth normals on gradual curves
 * and hard edges on sharp corners — without needing Manifold's
 * calculateNormals (which may not work in all WASM bindings).
 *
 * Output is a non-indexed mesh (3 unique vertices per triangle) since
 * a single vertex position may need different normals for different faces.
 * `solidVertices` keeps the input index of each output vertex.
 */
function computeCreaseNormals(positions: Float32Array, indices: Uint32Array): CSGMesh {
  const triCount = indices.length / 3
  const cosThreshold = Math.cos((CREASE_ANGLE_DEG * Math.PI) / 180)

  // Step 1: Compute face normals
  const faceNormals = new Float32Array(triCount * 3)
  for (let f = 0; f < triCount; f++) {
    const i0 = indices[f * 3] * 3
    const i1 = indices[f * 3 + 1] * 3
    const i2 = indices[f * 3 + 2] * 3

    const ax = positions[i1] - positions[i0]
    const ay = positions[i1 + 1] - positions[i0 + 1]
    const az = positions[i1 + 2] - positions[i0 + 2]
    const bx = positions[i2] - positions[i0]
    const by = positions[i2 + 1] - positions[i0 + 1]
    const bz = positions[i2 + 2] - positions[i0 + 2]

    let nx = ay * bz - az * by
    let ny = az * bx - ax * bz
    let nz = ax * by - ay * bx
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (len > 0) {
      nx /= len
      ny /= len
      nz /= len
    }

    faceNormals[f * 3] = nx
    faceNormals[f * 3 + 1] = ny
    faceNormals[f * 3 + 2] = nz
  }

  // Step 2: Build vertex → face adjacency. The faces around vertex v are
  // vertFaces[firstFace[v]] up to vertFaces[firstFace[v + 1]]: one list for the whole mesh,
  // since a list per vertex takes gigabytes in a bin with thousands of pockets.
  const vertCount = positions.length / 3
  const firstFace = new Uint32Array(vertCount + 1)
  for (const v of indices) firstFace[v + 1]++
  for (let v = 0; v < vertCount; v++) firstFace[v + 1] += firstFace[v]
  const vertFaces = new Uint32Array(indices.length)
  const nextPlace = firstFace.slice(0, vertCount)
  for (let i = 0; i < indices.length; i++) {
    vertFaces[nextPlace[indices[i]]++] = Math.floor(i / 3)
  }

  /** The ways the faces around a vertex face, and for each the sum of their normals. */
  const known = new Map<number, FacingWay[]>()
  const waysAt = (v: number): FacingWay[] => {
    const found = known.get(v)
    if (found) return found
    const ways = new Map<string, FacingWay>()
    for (let i = firstFace[v]; i < firstFace[v + 1]; i++) {
      const at = vertFaces[i] * 3
      const normal = [faceNormals[at], faceNormals[at + 1], faceNormals[at + 2]]
      const key = normal.map((part) => Math.round(part * 1e3)).join()
      const same = ways.get(key)
      if (same) same.sum = same.sum.map((part, axis) => part + normal[axis])
      else ways.set(key, { way: normal, sum: normal })
    }
    known.set(v, [...ways.values()])
    return known.get(v)!
  }

  // Step 3: For each vertex-in-face, average normals of compatible adjacent faces
  // Output as non-indexed mesh (3 vertices per triangle)
  const outVerts = triCount * 3
  const outPos = new Float32Array(outVerts * 3)
  const outNorm = new Float32Array(outVerts * 3)
  const outIdx = new Uint32Array(outVerts)
  const solidVertices = new Uint32Array(outVerts)

  for (let f = 0; f < triCount; f++) {
    const fnx = faceNormals[f * 3]
    const fny = faceNormals[f * 3 + 1]
    const fnz = faceNormals[f * 3 + 2]

    for (let v = 0; v < 3; v++) {
      const srcIdx = indices[f * 3 + v]
      const outI = f * 3 + v

      // Copy position
      outPos[outI * 3] = positions[srcIdx * 3]
      outPos[outI * 3 + 1] = positions[srcIdx * 3 + 1]
      outPos[outI * 3 + 2] = positions[srcIdx * 3 + 2]

      // Average normals of adjacent faces within crease angle
      let nx = 0
      let ny = 0
      let nz = 0
      const isShared = firstFace[srcIdx + 1] - firstFace[srcIdx] > MANY_FACES
      if (isShared) {
        for (const { way, sum } of waysAt(srcIdx)) {
          if (fnx * way[0] + fny * way[1] + fnz * way[2] < cosThreshold) continue
          nx += sum[0]
          ny += sum[1]
          nz += sum[2]
        }
      }
      for (let i = firstFace[srcIdx]; !isShared && i < firstFace[srcIdx + 1]; i++) {
        const adjFace = vertFaces[i]
        const afx = faceNormals[adjFace * 3]
        const afy = faceNormals[adjFace * 3 + 1]
        const afz = faceNormals[adjFace * 3 + 2]
        const dot = fnx * afx + fny * afy + fnz * afz
        if (dot >= cosThreshold) {
          nx += afx
          ny += afy
          nz += afz
        }
      }
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (len > 0) {
        nx /= len
        ny /= len
        nz /= len
      }

      outNorm[outI * 3] = nx
      outNorm[outI * 3 + 1] = ny
      outNorm[outI * 3 + 2] = nz

      outIdx[outI] = outI
      solidVertices[outI] = srcIdx
    }
  }

  return { positions: outPos, indices: outIdx, normals: outNorm, solidVertices }
}

/**
 * Corners this close on every axis are one corner, in mm. Positions are 32-bit, so at a few
 * hundred mm two values for the same point can differ by this much. It is a fiftieth of a
 * micron: nothing printable is lost.
 */
const SAME_POINT = 2e-5

/**
 * Where two parts of a solid met along a shared edge, the union can leave the corners of
 * both, in the same place, joined by triangles with no area. Join each such pair
 * into one corner and drop those triangles. Only corners already joined by an edge are
 * merged, so surfaces that merely touch stay separate.
 */
function collapseZeroLengthEdges(positions: Float32Array, indices: Uint32Array): Uint32Array {
  const standsFor = new Uint32Array(positions.length / 3).map((_, i) => i)
  const find = (v: number): number => {
    while (standsFor[v] !== v) {
      standsFor[v] = standsFor[standsFor[v]]
      v = standsFor[v]
    }
    return v
  }
  const samePlace = (a: number, b: number): boolean =>
    Math.abs(positions[a * 3] - positions[b * 3]) <= SAME_POINT &&
    Math.abs(positions[a * 3 + 1] - positions[b * 3 + 1]) <= SAME_POINT &&
    Math.abs(positions[a * 3 + 2] - positions[b * 3 + 2]) <= SAME_POINT

  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e]
      const b = indices[t + ((e + 1) % 3)]
      if (a !== b && samePlace(a, b))
        standsFor[Math.max(find(a), find(b))] = Math.min(find(a), find(b))
    }
  }

  const kept = new Uint32Array(indices.length)
  let count = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = find(indices[t])
    const b = find(indices[t + 1])
    const c = find(indices[t + 2])
    if (a === b || b === c || c === a) continue
    kept[count++] = a
    kept[count++] = b
    kept[count++] = c
  }
  return kept.slice(0, count)
}

/** A triangle lower than this over its longest side has no area, in mm. */
const FLAT_HEIGHT = 1e-6

/** At most this many rounds of flipping. Each round clears the flat triangles it finds. */
const MAX_FLIP_ROUNDS = 16

/**
 * A union can also leave a triangle whose three corners are in a line: one corner sits on
 * the opposite side, between its ends. The triangle across that side is split at that
 * corner instead, which covers the same surface without the flat triangle.
 *
 *     u ───── w ───── v          u ───── w ───── v
 *      ╲             ╱     →      ╲      │      ╱
 *        ╲         ╱                ╲    │    ╱
 *             x                          x
 */
function flipFlatTriangles(positions: Float32Array, indices: Uint32Array): Uint32Array {
  const tris = indices.slice()
  const vertCount = positions.length / 3
  const squaredDistance = (a: number, b: number): number => {
    const x = positions[a * 3] - positions[b * 3]
    const y = positions[a * 3 + 1] - positions[b * 3 + 1]
    const z = positions[a * 3 + 2] - positions[b * 3 + 2]
    return x * x + y * y + z * z
  }
  /** For a flat triangle, which corner (0 to 2) starts its longest side. Otherwise -1. */
  const longestSideIfFlat = (t: number): number => {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]]
    const ab = squaredDistance(a, b)
    const bc = squaredDistance(b, c)
    const ca = squaredDistance(c, a)
    const longest = Math.max(ab, bc, ca)
    const ux = positions[b * 3] - positions[a * 3]
    const uy = positions[b * 3 + 1] - positions[a * 3 + 1]
    const uz = positions[b * 3 + 2] - positions[a * 3 + 2]
    const vx = positions[c * 3] - positions[a * 3]
    const vy = positions[c * 3 + 1] - positions[a * 3 + 1]
    const vz = positions[c * 3 + 2] - positions[a * 3 + 2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    // Twice the area is the longest side times the height over it. Both sides are squared.
    if (nx * nx + ny * ny + nz * nz >= FLAT_HEIGHT * FLAT_HEIGHT * longest) return -1
    return longest === ab ? 0 : longest === bc ? 1 : 2
  }
  /** One number for the side running from one corner to another. */
  const sideKey = (from: number, to: number): number => from * vertCount + to
  const setTriangle = (t: number, a: number, b: number, c: number): void => {
    tris[t] = a
    tris[t + 1] = b
    tris[t + 2] = c
  }

  for (let round = 0; round < MAX_FLIP_ROUNDS; round++) {
    // Nearly every triangle has area, so only the sides across from a flat one are looked up.
    const flat: Array<{ t: number; side: number }> = []
    /** Each side wanted, to the triangle and corner it starts at. -1 until it is found. */
    const sideOf = new Map<number, number>()
    const startsWanted = new Uint8Array(vertCount)
    for (let t = 0; t < tris.length; t += 3) {
      const side = longestSideIfFlat(t)
      if (side === -1) continue
      flat.push({ t, side })
      const v = tris[t + ((side + 1) % 3)]
      sideOf.set(sideKey(v, tris[t + side]), -1)
      startsWanted[v] = 1
    }
    if (flat.length === 0) break
    for (let t = 0; t < tris.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        if (!startsWanted[tris[t + e]]) continue
        const key = sideKey(tris[t + e], tris[t + ((e + 1) % 3)])
        if (sideOf.has(key)) sideOf.set(key, t + e)
      }
    }

    const changed = new Set<number>()
    for (const { t, side } of flat) {
      if (changed.has(t)) continue
      const u = tris[t + side]
      const v = tris[t + ((side + 1) % 3)]
      const w = tris[t + ((side + 2) % 3)]
      // The triangle on the other side of the long side runs along it the other way.
      const across = sideOf.get(sideKey(v, u)) ?? -1
      if (across === -1) continue
      const n = across - (across % 3)
      if (changed.has(n) || n === t) continue
      // Several corners in one line make flat triangles side by side. Splitting one flat
      // triangle with another only moves the problem, so start from the one whose
      // neighbor has area. The rest follow in later rounds.
      if (longestSideIfFlat(n) !== -1) continue
      const x = tris[n + ((across - n + 2) % 3)]
      setTriangle(t, w, u, x)
      setTriangle(n, v, w, x)
      changed.add(t).add(n)
    }
    if (changed.size === 0) break
  }
  return tris
}

// ─── Main Entry Point ────────────────────────────────────────────

/**
 * Build a complete Gridfinity bin as a manifold-valid CSG solid.
 *
 * Returns positions/indices/normals ready for Three.js BufferGeometry, and the solid's own
 * vertex for each of them so an export can stay closed.
 * Normals use crease-angle splitting: flat surfaces get hard edges,
 * rounded corners get smooth shading.
 */
export function buildBinCSG(asSet: CSGBinParams, manifoldModule: ManifoldModule): CSGMeshResult {
  return freeingAll(() => {
    const { pockets, limits, piles } = fitEdges(asSet, pocketCuts(asSet, manifoldModule))
    const params = { ...asSet, pockets }
    const stamps = planStamps(params).flatMap((plan): PlannedStamp[] => {
      const stamp = buildStamp(plan, params, manifoldModule)
      return stamp ? [{ plan, stamp }] : []
    })
    let { bin, skippedPockets } = buildSolid(params, stamps, piles, manifoldModule)
    let mesh = stamps.length > 0 ? stampCells(trianglesOf(bin), params.pockets, stamps) : null
    if (!mesh) {
      // Cut every pocket on its own.
      if (stamps.length > 0) {
        ;({ bin, skippedPockets } = buildSolid(params, [], piles, manifoldModule))
      }
      mesh = trianglesOf(bin)
    }
    return {
      ...finishedMesh(mesh),
      skippedPockets,
      edgeLimits: limits,
      unevenOverlap: overlapsUnevenly(params, manifoldModule)
    }
  })
}

/**
 * The finished bin as one solid, and the pockets that were left out of it. Everything it
 * makes is noted with `keep`.
 */
function buildSolid(
  params: CSGBinParams,
  stamps: readonly PlannedStamp[],
  edged: readonly EdgedPile[],
  M: ManifoldModule
): { bin: Manifold; skippedPockets: number[] } {
  const { Manifold } = M

  // Step 1: Build base feet
  const feet = buildBaseFeet(params, M)

  // Step 2: Build everything above the feet, and join the two
  let bin = keep(Manifold.union([feet, buildTrunk(params, M)]))

  // Step 3: Subtract lip groove (the trunk extends through the lip; the groove carves it)
  const lipGroove = buildLipGroove(params, M)
  if (lipGroove) bin = keep(Manifold.difference(bin, lipGroove))

  // Step 4: Empty a hollow bin, leaving the walls and the floor
  const cavity = params.hollow ? buildCavity(params, M) : null
  if (cavity) bin = keep(Manifold.difference(bin, cavity))

  // Step 4b: Add a hollow bin's dividers
  const dividers = cavity ? buildDividers(params, M) : null
  if (dividers) bin = keep(Manifold.union([bin, dividers]))

  // Step 5: Subtract magnet/screw holes
  bin = subtractHoles(bin, params, M)

  // Step 6: Subtract pockets (cut down from top surface)
  const cut = subtractPockets(bin, params, stamps, edged, M)

  // A bin with nothing left, or one Manifold could not build, must not pass for a good one:
  // it would show as ready and export as an empty file.
  const status = cut.bin.status()
  if (status !== 'NoError') throw new Error(`The bin could not be built (${status}).`)
  if (cut.bin.isEmpty()) throw new Error('Nothing is left of the bin after cutting its pockets.')

  return { bin: cut.bin, skippedPockets: cut.skipped }
}

/** A solid's triangles, copied off Manifold's heap. */
export function trianglesOf(solid: Manifold): IndexedMesh {
  const mesh = solid.getMesh()
  const numProp = mesh.numProp
  const vertCount = mesh.vertProperties.length / numProp
  const positions = new Float32Array(vertCount * 3)
  for (let i = 0; i < vertCount; i++) {
    const off = i * numProp
    positions[i * 3] = mesh.vertProperties[off]
    positions[i * 3 + 1] = mesh.vertProperties[off + 1]
    positions[i * 3 + 2] = mesh.vertProperties[off + 2]
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) }
}

/** A solid's triangles ready for Three.js: none without area, and with normals for shading. */
export function finishedMesh({ positions, indices }: IndexedMesh): CSGMesh {
  const cleaned = flipFlatTriangles(positions, collapseZeroLengthEdges(positions, indices))
  return computeCreaseNormals(positions, cleaned)
}
