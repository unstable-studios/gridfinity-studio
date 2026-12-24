/**
 * Bins saved upside down (#779). Bins are never turned, but up to 1.34.0 a bin's handle pulled
 * past its opposite edge left the bin with a `rotation` of ±180. The canvas drew it and
 * everything in it turned about its middle, while Preview and the export built it unturned.
 */
import type { LayoutShapeData, LayoutSnapshotData } from './types/project'

/** Slack for an angle worked out from sines and cosines, in degrees. */
const NEAR = 1e-3

/** How a bin at this angle stands: upright, or upside down. Null at any other angle. */
export function binStands(rotation: number): 'upright' | 'upside-down' | null {
  const turn = Math.abs(rotation % 360)
  if (turn < NEAR || 360 - turn < NEAR) return 'upright'
  return Math.abs(turn - 180) < NEAR ? 'upside-down' : null
}

/**
 * The layout with every bin at rotation 0 and what is in it where the canvas showed it. The
 * canvas turns a bin about its middle, so the bin itself covers the same place. Its shapes are
 * placed from that middle, and turn about it with the axes of their patterns. Expects each
 * pattern's `groupId` to be its root source's bin.
 *
 * Returns the same layout when every bin is at 0.
 */
export function straightenBins(layout: LayoutSnapshotData): LayoutSnapshotData {
  const upsideDown = new Set<string>()
  let changed = false
  const groups = layout.groups.map((group) => {
    const stands = binStands(group.rotation)
    if (group.rotation === 0 || stands === null) return group
    if (stands === 'upside-down') upsideDown.add(group.id)
    changed = true
    return { ...group, rotation: 0 }
  })
  if (!changed) return layout

  const turns = ({ groupId }: { groupId: string | null }): boolean =>
    groupId !== null && upsideDown.has(groupId)
  return {
    ...layout,
    groups,
    shapes: layout.shapes.map((shape) => (turns(shape) ? halfTurned(shape) : shape)),
    patterns: layout.patterns.map((pattern) =>
      turns(pattern)
        ? {
            ...pattern,
            axes: pattern.axes.map((axis) => ({ ...axis, direction: opposite(axis.direction) }))
          }
        : pattern
    )
  }
}

/** The point on the other side of 0, 0. `0 -` keeps a zero +0. */
function opposite({ x, y }: { x: number; y: number }): { x: number; y: number } {
  return { x: 0 - x, y: 0 - y }
}

/** These look the same after half a turn, so they keep the angle they had. */
const SAME_BOTH_WAYS: ReadonlySet<LayoutShapeData['type']> = new Set(['rect', 'circle', 'divider'])

/** A shape turned half a turn about the middle of its bin. */
function halfTurned(shape: LayoutShapeData): LayoutShapeData {
  const rotation = SAME_BOTH_WAYS.has(shape.type)
    ? shape.rotation
    : (((shape.rotation + 180) % 360) + 360) % 360
  return { ...shape, ...opposite(shape), rotation }
}
