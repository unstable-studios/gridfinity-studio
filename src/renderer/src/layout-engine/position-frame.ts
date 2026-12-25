import { boxCenter } from './containment'
import type { ShapeAABB } from './containment'
import type { LayoutGroup, LayoutShape } from './types'

/** What a shape's position is measured from. */
export type PositionFrame = 'canvas' | 'bin'

/** Which point of a shape's bounding box its shown position is: a corner, an edge's middle or the center. */
export type ReferencePoint =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'

/** The nine points in reading order, as the picker lays them out. */
export const REFERENCE_POINTS: readonly ReferencePoint[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right'
]

export interface Point {
  x: number
  y: number
}

type BinBox = Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>

/**
 * Positions are shown to the person with the origin at the lower left, X
 * increasing to the right and Y increasing upward: the canvas origin on the
 * canvas, the bin's lower-left corner relative to a bin.
 *
 * They are stored differently: Y increases downward, and a shape in a bin is
 * stored relative to the bin's center. This is the one place that converts.
 *
 * Both directions use the same pair of numbers:
 *   shown.x = stored.x + origin.x      shown.y = origin.y − stored.y
 *
 * A shape outside every bin is on the canvas, whatever `frame` asks for.
 */
function frameOrigin(
  shape: Pick<LayoutShape, 'groupId'>,
  bin: BinBox | undefined,
  frame: PositionFrame
): Point {
  if (!shape.groupId || !bin) return { x: 0, y: 0 }
  if (frame === 'bin') return { x: bin.width / 2, y: bin.height / 2 }
  // Group x/y is the lower-left corner in stored (Y-down) coordinates, so the
  // bin's center is at (x + width/2, y − height/2).
  return { x: bin.x + bin.width / 2, y: -(bin.y - bin.height / 2) }
}

const CENTER: Point = { x: 0, y: 0 }

/**
 * How far `point` of a shape's bounding box is from the shape's stored position, in stored
 * (Y-down) units. `bounds` is the box on the canvas, around the shape as it is turned. With
 * no bounds, or for the center of a box centered on the shape, it is no distance.
 */
export function referenceOffset(
  shape: Pick<LayoutShape, 'groupId' | 'x' | 'y'>,
  bin: BinBox | undefined,
  bounds: ShapeAABB | undefined,
  point: ReferencePoint
): Point {
  if (!bounds) return CENTER
  // Where the shape is on the canvas, Y down: the canvas frame, with Y turned back over.
  const shown = toShownPosition(shape, bin, 'canvas')
  const x = point.endsWith('left')
    ? bounds.minX
    : point.endsWith('right')
      ? bounds.maxX
      : (bounds.minX + bounds.maxX) / 2
  const y = point.startsWith('top')
    ? bounds.minY
    : point.startsWith('bottom')
      ? bounds.maxY
      : (bounds.minY + bounds.maxY) / 2
  return { x: x - shown.x, y: y + shown.y }
}

/**
 * A stored position as it is shown in `frame`. `offset`, from `referenceOffset`, shows a
 * point of the shape other than its position.
 */
export function toShownPosition(
  shape: Pick<LayoutShape, 'groupId' | 'x' | 'y'>,
  bin: BinBox | undefined,
  frame: PositionFrame,
  offset: Point = CENTER
): Point {
  const origin = frameOrigin(shape, bin, frame)
  return { x: shape.x + offset.x + origin.x, y: origin.y - (shape.y + offset.y) }
}

/**
 * The stored value for whichever of X and Y is given as shown in `frame`: where the shape
 * goes so that the point `offset` names is at the shown position.
 */
export function toStoredPosition(
  shown: Partial<Point>,
  shape: Pick<LayoutShape, 'groupId'>,
  bin: BinBox | undefined,
  frame: PositionFrame,
  offset: Point = CENTER
): Partial<Point> {
  const origin = frameOrigin(shape, bin, frame)
  return {
    ...(shown.x !== undefined && { x: shown.x - origin.x - offset.x }),
    ...(shown.y !== undefined && { y: origin.y - shown.y - offset.y })
  }
}

/** The center of a box on the canvas as a stored position: what a group is placed by. */
export function boxPosition(
  bounds: ShapeAABB,
  bin: (BinBox & Pick<LayoutGroup, 'id'>) | undefined
): Pick<LayoutShape, 'groupId' | 'x' | 'y'> {
  const at = { groupId: bin?.id ?? null, x: 0, y: 0 }
  const { x, y } = boxCenter(bounds)
  // Shown on the canvas, Y is up.
  return { ...at, ...toStoredPosition({ x, y: 0 - y }, at, bin, 'canvas') }
}

/**
 * The range a shown position can take. Relative to a bin, a shape's center
 * stays inside the bin, so the numbers always mean the same thing. On the
 * canvas there is no limit here: see `typedReach`. With `offset`, the range is that of the point it
 * names while the center stays inside.
 */
export function shownPositionLimits(
  shape: Pick<LayoutShape, 'groupId'>,
  bin: BinBox | undefined,
  frame: PositionFrame,
  offset: Point = CENTER
): { min: Point; max: Point } | null {
  if (!shape.groupId || !bin || frame !== 'bin') return null
  return {
    // 0 − offset, not −offset: a centered point gives 0, not −0.
    min: { x: offset.x, y: 0 - offset.y },
    max: { x: bin.width + offset.x, y: bin.height - offset.y }
  }
}
