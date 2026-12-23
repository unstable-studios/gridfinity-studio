import type { LayoutShape, SvgPathShape } from '@/layout-engine/types'
import { polygonBboxCenter } from '@/layout-engine/polygon-center'
import { flattenPath, parsePath, transformPath } from '../../../shared/svg-path'
import type { PocketSpec } from '../../../shared/types/worker'
import { roundedRectPolygon } from './bin-csg-builder'
import { CURVE_TOLERANCE, circleSegments } from './curve-segments'

/** What a pocket is cut to: its points, and how they make up its outlines. */
export type PocketOutline = Pick<PocketSpec, 'vertices' | 'starts' | 'fillRule'>

/**
 * A shape's outline as it is cut, around the shape's position and y-up, as
 * `shapeToPocketVertices` gives it. A path can have several, for holes and separate parts.
 * Null when the shape is not one that is cut.
 */
export function shapeToPocketOutline(shape: LayoutShape): PocketOutline | null {
  if (shape.type === 'svgPath') return pathOutline(shape)
  const vertices = shapeToPocketVertices(shape)
  return vertices && { vertices }
}

/**
 * The most points a path is cut with. A path the app brings in has far fewer; one scaled up
 * needs more to stay as smooth.
 */
const MAX_CUT_POINTS = 100_000

/** The last path read. A pattern asks for the same one once for each of its copies. */
let lastPath: { read: unknown[]; outline: PocketOutline } | null = null

/**
 * A path's outlines, its curves cut into segments after it is scaled, so a path made larger is
 * as smooth as a small one. One that can't be read has no points: the bake then says it could
 * not be cut.
 */
function pathOutline(shape: SvgPathShape): PocketOutline {
  const { pathData, fillRule, scaleX = 1, scaleY = 1, rotation } = shape
  const read = [pathData, fillRule, scaleX, scaleY]
  if (!lastPath || lastPath.read.some((value, i) => value !== read[i])) {
    const path = parsePath(pathData)
    // Y turned over, from the canvas's y-down.
    const outlines =
      path &&
      flattenPath(
        transformPath(path, [scaleX, 0, 0, -scaleY, 0, 0]),
        CURVE_TOLERANCE,
        MAX_CUT_POINTS
      )
    const vertices: number[] = []
    const starts: number[] = []
    for (const outline of outlines ?? []) {
      if (vertices.length > 0) starts.push(vertices.length / 2)
      for (const { x, y } of outline) vertices.push(x, y)
    }
    const outline = {
      vertices: new Float32Array(vertices),
      ...(starts.length > 0 && { starts }),
      ...(fillRule && { fillRule })
    }
    lastPath = { read, outline }
  }
  const { outline } = lastPath
  // A copy: the points are moved to the geometry worker, which would leave none here.
  return { ...outline, vertices: rotated(outline.vertices.slice(), rotation) }
}

/**
 * Convert a 2D LayoutShape into pocket-local vertex array (Float32Array of
 * [x0,y0,x1,y1,...]). Coordinates are centered at the shape's origin (the
 * pocket's posX/posY positions the shape on the bin).
 *
 * Output is in math y-up convention (Manifold/CrossSection convention).
 * Editor y is screen-y-down; for shapes built from editor input (polygon),
 * flip y on the way out. The outline is turned by the shape's rotation.
 */
export function shapeToPocketVertices(shape: LayoutShape): Float32Array | null {
  const vertices = unrotatedVertices(shape)
  return vertices && rotated(vertices, shape.rotation)
}

/**
 * Turn the outline the way the shape is turned on the canvas. `degrees` is clockwise as seen
 * on screen, which in y-up coordinates is a turn the other way.
 */
function rotated(vertices: Float32Array, degrees: number): Float32Array {
  if (!degrees) return vertices
  const angle = (-degrees * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const out = new Float32Array(vertices.length)
  for (let i = 0; i < vertices.length; i += 2) {
    out[i] = vertices[i] * cos - vertices[i + 1] * sin
    out[i + 1] = vertices[i] * sin + vertices[i + 1] * cos
  }
  return out
}

function unrotatedVertices(shape: LayoutShape): Float32Array | null {
  switch (shape.type) {
    case 'rect': {
      const hw = shape.width / 2
      const hh = shape.height / 2
      // Rect is symmetric, so the editor-y-flip we do for posY doesn't apply
      // to its vertices, rounded or not.
      if (shape.cornerRadius && shape.cornerRadius > 0) {
        // CCW in math y-up, each corner a quarter arc, clamped to fit.
        return new Float32Array(roundedRectPolygon(hw, hh, shape.cornerRadius).flat())
      }
      // CCW in math y-up: bottom-left → bottom-right → top-right → top-left.
      return new Float32Array([-hw, -hh, hw, -hh, hw, hh, -hw, hh])
    }
    case 'circle': {
      // CCW in math y-up by construction (sin goes positive for small
      // positive angles). Symmetric around origin so no editor-y flip.
      const segments = circleSegments(Math.max(shape.radiusX, shape.radiusY))
      const verts = new Float32Array(segments * 2)
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2
        verts[i * 2] = shape.radiusX * Math.cos(angle)
        verts[i * 2 + 1] = shape.radiusY * Math.sin(angle)
      }
      return verts
    }
    case 'polygon': {
      const pts = shape.points
      if (pts.length < 3) return null
      // Polygon vertices come from the editor (screen-y-down) — flip y on
      // the way out so the polygon ends up in math y-up convention,
      // matching the rect/circle output. Mirroring across X reverses
      // winding, so reuse the post-flip vertices for the area test.
      // The shape's position is the center of the box around its points, as the canvas
      // draws it, wherever the points themselves are centered.
      const center = polygonBboxCenter(pts)
      const flipped = pts.map((p) => ({ x: p.x - center.x, y: -(p.y - center.y) }))
      let area2 = 0
      for (let i = 0; i < flipped.length; i++) {
        const a = flipped[i]
        const b = flipped[(i + 1) % flipped.length]
        area2 += a.x * b.y - b.x * a.y
      }
      // Manifold's CrossSection treats CW polygons as inverted ("everything
      // outside"); subtracting that from the bin would wipe all visible
      // geometry. Reverse iteration when the polygon comes out CW so the
      // cutter is always a valid filled region.
      const reverse = area2 < 0
      const verts = new Float32Array(flipped.length * 2)
      for (let i = 0; i < flipped.length; i++) {
        const src = reverse ? flipped[flipped.length - 1 - i] : flipped[i]
        verts[i * 2] = src.x
        verts[i * 2 + 1] = src.y
      }
      return verts
    }
    case 'svgPath':
      // It can have several outlines: `shapeToPocketOutline` gives them.
      return null
    case 'meshImport':
      // Out of scope for MVP — would need mesh import.
      return null
    case 'divider':
      // Not a pocket: it is added to the bin, not cut out of it.
      return null
  }
}
