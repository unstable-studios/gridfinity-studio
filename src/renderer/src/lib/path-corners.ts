/** The corners of a path shape's outlines, for the box around it. */
import { flattenPath, parsePath, type PathPoint } from '../../../shared/svg-path'
import { CURVE_TOLERANCE } from './curve-segments'

/** Every corner of the paths asked for so far, by their data: a box is asked for on each move. */
const cornersByPath = new Map<string, readonly PathPoint[]>()

/** At most this many paths are kept. */
const MAX_PATHS_KEPT = 1000

/** Enough points for any path the app makes, whose curves are measured, not drawn, with them. */
const MAX_BOUNDS_POINTS = 100_000

/** In the path's own units, its curves cut finely enough for its box. Empty when it has none. */
export function pathCorners(data: string): readonly PathPoint[] {
  let corners = cornersByPath.get(data)
  if (corners === undefined) {
    const path = parsePath(data)
    corners = (path && flattenPath(path, CURVE_TOLERANCE, MAX_BOUNDS_POINTS))?.flat() ?? []
    if (cornersByPath.size >= MAX_PATHS_KEPT) cornersByPath.clear()
    cornersByPath.set(data, corners)
  }
  return corners
}
