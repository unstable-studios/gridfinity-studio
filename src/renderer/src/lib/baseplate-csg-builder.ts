/**
 * Builds a baseplate (spec 014) as one closed solid with Manifold:
 *   plate - union(sockets) - union(the holes of each feature)
 *
 * The mesh is centered on the plate, its padding included, and stands on z = 0. All lengths
 * are in mm.
 */
import { baseplateCuts, featureModule } from '../../../shared/baseplate-features'
import type { FeatureHoles } from '../../../shared/baseplate-features'
import { BASEPLATE_LEAST_UNIT } from '../../../shared/baseplates'
import {
  BASEPLATE_CORNER_RADIUS,
  BASEPLATE_PROFILE,
  BASEPLATE_PROFILE_HEIGHT
} from '../../../shared/gridfinity-dimensions'
import type { CSGBaseplateParams } from '../../../shared/types/worker'
import {
  extrudeOutline,
  finishedMesh,
  freeingAll,
  keep,
  outlineOf,
  trianglesOf
} from './bin-csg-builder'
import type { CSGMesh, Manifold, ManifoldModule } from './bin-csg-builder'
import { circleSegments, holeSegments } from './curve-segments'

/** How far a cut goes on past the solid it opens, so that no skin is left there. */
const PAST = 1

/** How far a socket's opening is from the edge of its cell at the bottom. */
const SOCKET_INSET = BASEPLATE_PROFILE[BASEPLATE_PROFILE.length - 1][0]

interface Rect {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Steps a quarter of a corner is cut into. Every outline has as many, to join one to the next. */
const CORNER_STEPS = circleSegments(BASEPLATE_CORNER_RADIUS) / 4

/**
 * A rectangle with round corners, counterclockwise. Every point is worked out from the
 * rectangle's own sides, and in 32 bits, as Manifold takes a mesh, so a cell and the one beside
 * it, or the plate around them, have exactly the same points where they meet.
 */
function roundedRect({ minX, minY, maxX, maxY }: Rect, radius: number): Array<[number, number]> {
  const r = Math.min(radius, (maxX - minX) / 2, (maxY - minY) / 2)
  const steps = CORNER_STEPS
  const corners = [
    { x: maxX, y: maxY, dx: 1, dy: 1 },
    { x: minX, y: maxY, dx: -1, dy: 1 },
    { x: minX, y: minY, dx: -1, dy: -1 },
    { x: maxX, y: minY, dx: 1, dy: -1 }
  ]
  return corners.flatMap(({ x, y, dx, dy }) => {
    const arc = Array.from({ length: steps + 1 }, (_, i): [number, number] => {
      // The ends are on the sides exactly, with no sin or cos of a rounded angle.
      const [cos, sin] =
        i === 0
          ? [1, 0]
          : i === steps
            ? [0, 1]
            : [Math.cos((i / steps) * (Math.PI / 2)), Math.sin((i / steps) * (Math.PI / 2))]
      return [Math.fround(x - dx * (r - r * cos)), Math.fround(y - dy * (r - r * sin))]
    })
    // The arc runs from the side to the top; every other corner goes the other way around.
    return dx === dy ? arc : arc.reverse()
  })
}

/** Build a baseplate, its triangles ready for Three.js. */
export function buildBaseplateCSG(plate: CSGBaseplateParams, M: ManifoldModule): CSGMesh {
  return freeingAll(() => finishedMesh(trianglesOf(buildSolid(plate, M))))
}

function buildSolid(plate: CSGBaseplateParams, M: ManifoldModule): Manifold {
  const { widthUnits, depthUnits, baseUnit, padding, features } = plate
  if (baseUnit < BASEPLATE_LEAST_UNIT) {
    throw new Error(`A socket has no room in a cell of ${baseUnit} mm.`)
  }
  const { Manifold } = M
  // In 32 bits, as the sockets are.
  const cutouts = baseplateCuts(features, baseUnit)
  const base = Math.fround(cutouts.base)
  const top = Math.fround(base + BASEPLATE_PROFILE_HEIGHT)

  // The lines between cells. The front left corner of the first cell is off the middle by half
  // of what one side's padding has over the other's.
  const left = (padding.left - padding.right - widthUnits * baseUnit) / 2
  const front = (padding.front - padding.back - depthUnits * baseUnit) / 2
  const lineX = (column: number): number => left + column * baseUnit
  const lineY = (row: number): number => front + row * baseUnit
  const outside = {
    minX: lineX(0) - padding.left,
    minY: lineY(0) - padding.front,
    maxX: lineX(widthUnits) + padding.right,
    maxY: lineY(depthUnits) + padding.back
  }
  // As round as a socket at its top, which on a small base unit is less than the standard.
  const radius = Math.min(BASEPLATE_CORNER_RADIUS, baseUnit / 2)
  const block = extrudeOutline(outlineOf([roundedRect(outside, radius)], M), top, M)

  // Everything the features cut in one cell, made once for each mix of features and then copied.
  const madeCuts = new Map<string, Manifold | null>()
  const cellCut = (column: number, row: number): Manifold | null => {
    const here = cutouts.built.filter(
      ({ feature }) => featureModule(feature.type).isIn?.(feature, column, row) ?? true
    )
    const key = here.map(({ feature }) => feature.type).join()
    let cut = madeCuts.get(key)
    if (cut === undefined) {
      const holes = here.flatMap(({ holes }) => holesOf(holes, cutouts.base, M))
      cut = holes.length > 0 ? keep(Manifold.union(holes)) : null
      madeCuts.set(key, cut)
    }
    return cut
  }

  const sockets: Manifold[] = []
  const cuts: Manifold[] = []
  for (let column = 0; column < widthUnits; column++) {
    for (let row = 0; row < depthUnits; row++) {
      const cell = {
        minX: lineX(column),
        minY: lineY(row),
        maxX: lineX(column + 1),
        maxY: lineY(row + 1)
      }
      sockets.push(socket(cell, radius, base, M))
      const middle = [(cell.minX + cell.maxX) / 2, (cell.minY + cell.maxY) / 2, 0]
      const cut = cellCut(column, row)
      if (cut) cuts.push(keep(cut.translate(middle)))
    }
  }
  let solid = keep(Manifold.difference(block, keep(Manifold.union(sockets))))
  if (cuts.length > 0) solid = keep(Manifold.difference(solid, keep(Manifold.union(cuts))))

  const status = solid.status()
  if (status !== 'NoError') throw new Error(`The baseplate could not be built (${status}).`)
  if (solid.isEmpty()) throw new Error('Nothing is left of the baseplate after cutting its holes.')
  return solid
}

/**
 * The space a foot stands in: the outline of the opening at each step of the profile, joined
 * to the next. `base` is the height it starts at. With no solid under it, it goes right through.
 */
function socket(cell: Rect, radius: number, base: number, M: ManifoldModule): Manifold {
  const steps = BASEPLATE_PROFILE.map(([opened, z]) => ({ opened, z: base + z }))
  if (base === 0) steps.unshift({ opened: 0, z: -PAST })
  const points: number[] = []
  for (const { opened, z } of steps) {
    const inset = SOCKET_INSET - opened
    const opening = {
      minX: cell.minX + inset,
      minY: cell.minY + inset,
      maxX: cell.maxX - inset,
      maxY: cell.maxY - inset
    }
    for (const [x, y] of roundedRect(opening, radius - inset)) points.push(x, y, z)
  }

  const around = points.length / 3 / steps.length
  const last = (steps.length - 1) * around
  const triangles: number[] = []
  for (let i = 0; i < around; i++) {
    const next = (i + 1) % around
    for (let from = 0; from < last; from += around) {
      const [a, b, c, d] = [from + i, from + next, from + next + around, from + i + around]
      triangles.push(a, b, c, a, c, d)
    }
    if (i > 0 && next > 0) triangles.push(0, next, i, last, last + i, last + next)
  }
  const mesh = new M.Mesh({
    numProp: 3,
    vertProperties: new Float32Array(points),
    triVerts: new Uint32Array(triangles)
  })
  return keep(new M.Manifold(mesh))
}

/**
 * The holes a feature cuts in a cell around 0, 0. One open at the bottom of the plate goes on
 * below it, and one open to the socket goes on into it, so that no skin is left at either end.
 */
function holesOf({ at, parts }: FeatureHoles, base: number, M: ManifoldModule): Manifold[] {
  const { Manifold } = M
  /** Taller than any part, so the ends of a part are its own. */
  const across = ({ x, y }: { x: number; y: number }): Manifold => {
    const height = 2 * (base + BASEPLATE_PROFILE_HEIGHT + PAST)
    return keep(Manifold.cube([2 * x, 2 * y, height], true))
  }
  const cylinders = parts.flatMap(({ bottom, top, from, to, within }): Manifold[] => {
    const segments = holeSegments(Math.max(from, to))
    const part = (z: number, height: number, low: number, high: number): Manifold => {
      const round = keep(Manifold.cylinder(height, low, high, segments))
      return keep((within ? keep(round.intersect(across(within))) : round).translate([0, 0, z]))
    }
    return [
      ...(bottom > 0 ? [] : [part(-PAST, PAST, from, from)]),
      part(bottom, top - bottom, from, to),
      ...(top < base ? [] : [part(top, PAST, to, to)])
    ]
  })
  const hole = keep(Manifold.union(cylinders))
  return at.map(({ x, y }) => keep(hole.translate([x, y, 0])))
}
