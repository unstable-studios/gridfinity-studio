/**
 * Where the view goes to show a part of the canvas whole (`LayoutEngine.fitView`). The math is
 * here, with nothing of the library that draws in it, so an adapter only applies the result.
 */
import type { ViewArea, ViewFit, ViewportState } from './types'

/** A stretch of the canvas along one axis, in screen pixels. */
interface Room {
  from: number
  to: number
}

/** The zoom a fitted view stays within. */
export interface ZoomLimits {
  /** The furthest out the view goes. */
  min: number
  /** The closest a fitted view gets: what is small is not blown up to fill the canvas. */
  max: number
}

/** What `length` of the canvas has left between what covers its two ends, less the margins. */
function roomBetween(length: number, before: number, after: number, margin: number): Room {
  return { from: before + margin, to: length - after - margin }
}

/** The zoom at which `length` of the canvas's mm takes up all of `room`. */
function zoomToFill(room: Room, length: number): number {
  // A room with nothing left still gets a pixel, so the zoom is a number and not a negative one.
  return length > 0 ? Math.max(1, room.to - room.from) / length : Infinity
}

/**
 * Where something `size` long starts: centered in `clear`, and moved no further from there than
 * keeps it in `room`. In a room too short for it, it is centered in that.
 */
function startIn(room: Room, clear: Room, size: number): number {
  const centered = ({ from, to }: Room): number => from + (to - from - size) / 2
  if (size > room.to - room.from) return centered(room)
  return Math.min(Math.max(centered(clear), room.from), room.to - size)
}

/**
 * The view that shows all of `area` on a canvas of this size: as large as fits between
 * `fit.insets` with `fit.margin` around it, within `limits`, centered in the room that is also
 * clear of `fit.clearOf` where it fits there. A point of the canvas is drawn at its mm times
 * `zoom`, less the pan.
 */
export function viewToFit(
  area: ViewArea,
  canvas: { width: number; height: number },
  fit: ViewFit,
  limits: ZoomLimits
): ViewportState {
  const { insets = {}, clearOf = {}, margin = 0 } = fit
  const width = area.maxX - area.minX
  const height = area.maxY - area.minY
  const across = roomBetween(canvas.width, insets.left ?? 0, insets.right ?? 0, margin)
  const down = roomBetween(canvas.height, insets.top ?? 0, insets.bottom ?? 0, margin)
  const whole = Math.min(zoomToFill(across, width), zoomToFill(down, height))
  // The closest first: where the two limits cross, the view is no closer than `max`.
  const zoom = Math.min(Math.max(whole, limits.min), limits.max)

  const larger = (a = 0, b = 0): number => Math.max(a, b)
  const clearAcross = roomBetween(
    canvas.width,
    larger(insets.left, clearOf.left),
    larger(insets.right, clearOf.right),
    margin
  )
  const clearDown = roomBetween(
    canvas.height,
    larger(insets.top, clearOf.top),
    larger(insets.bottom, clearOf.bottom),
    margin
  )
  const left = startIn(across, clearAcross, width * zoom)
  const top = startIn(down, clearDown, height * zoom)
  return { zoom, panX: area.minX * zoom - left, panY: area.minY * zoom - top }
}
