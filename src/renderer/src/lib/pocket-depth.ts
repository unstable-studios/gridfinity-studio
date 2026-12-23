/**
 * A pocket's depth, as it is kept on a shape.
 */
import type { BinMetadata, LayoutEngine, LayoutGroup, LayoutShape } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import { tooLargeToBuild } from '../../../shared/bin-limits'
import { PATTERN_LIMITS } from '../../../shared/patterns'
import type { GridfinityConfig } from '../../../shared/types/project'
import { DEFAULT_CLEARANCE, buildBinParams } from './bin-params'
import { hollowFloorZ } from './hollow-room'
import { NO_HOLES, STANDARD_FLOOR_Z, autoPocketDepth, holesUnder } from './pocket-holes'
import type { HolesUnder } from './pocket-holes'
import { editedValue } from './selection-fields'

/**
 * `metadata` with the pocket cut `depth` mm deep, or as deep as its bin allows for null:
 * then no depth is kept, so the pocket follows the bin if its height changes.
 */
export function withPocketDepth(
  metadata: Record<string, unknown> | undefined,
  depth: number | null
): Record<string, unknown> {
  const pocket = { ...(metadata?.pocket as { depth?: number } | undefined) }
  delete pocket.depth
  return {
    ...metadata,
    pocket: { clearance: DEFAULT_CLEARANCE, ...pocket, ...(depth === null ? {} : { depth }) }
  }
}

/** The depth kept on a shape, or null when it is on Auto: cut as deep as its bin allows. */
export function storedPocketDepth(metadata: Record<string, unknown> | undefined): number | null {
  const depth = (metadata?.pocket as { depth?: unknown } | undefined)?.depth
  return typeof depth === 'number' ? depth : null
}

/** How the holes in its bin limit a shape's pocket. */
export interface ShapeRoom {
  /** The lowest its floor can be on Auto. */
  autoFloorZ: number
  /** What is under it at the depth it has now. */
  under: HolesUnder
}

type Bin = LayoutGroup & { metadata: BinMetadata }

/** What `shapeRoom` last found for each shape, and what it went by. */
const found = new Map<string, { by: unknown[]; room: ShapeRoom | null }>()

/**
 * How the holes in its bin limit a shape's pocket, or null for a shape that is not cut. This
 * reads the whole outline, and the properties ask for it at every change on the canvas, so it is
 * worked out again only when the shape, the bin's size or the project's settings have changed.
 */
export function shapeRoom(
  bin: Bin,
  shape: LayoutShape,
  config: GridfinityConfig
): ShapeRoom | null {
  // Most bins have no hole that matters, and then the outline needn't be read.
  const { widthUnits, depthUnits, heightUnits } = bin.metadata
  const floorZ = hollowFloorZ({ ...config, heightUnits })
  if (floorZ <= STANDARD_FLOOR_Z || tooLargeToBuild(bin.metadata)) {
    return { autoFloorZ: floorZ, under: NO_HOLES }
  }
  const { baseUnit, unitHeight, magnetHoles, screwHoles } = config
  const by = [shape, widthUnits, depthUnits, heightUnits, baseUnit, unitHeight, magnetHoles, screwHoles] // prettier-ignore
  const known = found.get(shape.id)
  if (known && isSame(known.by, by)) return known.room
  if (!known && found.size >= PATTERN_LIMITS.layout) found.clear()
  const room = findRoom(bin, shape, config)
  found.set(shape.id, { by, room })
  return room
}

function findRoom(bin: Bin, shape: LayoutShape, config: GridfinityConfig): ShapeRoom | null {
  // With any depth set, so the one on Auto isn't worked out here as well.
  const metadata = withPocketDepth(shape.metadata, MIN_POCKET_DEPTH)
  const params = buildBinParams(bin, [{ ...shape, metadata }], config)
  const [pocket] = params.pockets
  if (!pocket) return null
  const standard = autoPocketDepth(params, STANDARD_FLOOR_Z)
  const autoFloorZ = holesUnder({ ...pocket, depth: standard }, params).floorZ
  const depth = storedPocketDepth(shape.metadata) ?? autoPocketDepth(params, autoFloorZ)
  return { autoFloorZ, under: holesUnder({ ...pocket, depth }, params) }
}

/** Whether two values hold the same. The engine gives a new copy of a shape each time. */
function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    // A plain loop: a polygon can have thousands of points.
    for (let i = 0; i < a.length; i++) if (!isSame(a[i], b[i])) return false
    return true
  }
  const [from, to] = [a as Record<string, unknown>, b as Record<string, unknown>]
  for (const key in from) if (!isSame(from[key], to[key])) return false
  for (const key in to) if (!(key in from)) return false
  return true
}

/** How deep a shape's pocket is cut in its bin on Auto, in mm. */
export function shapeAutoDepth(bin: Bin, shape: LayoutShape, config: GridfinityConfig): number {
  const { heightUnits } = bin.metadata
  const floorZ = shapeRoom(bin, shape, config)?.autoFloorZ ?? STANDARD_FLOOR_Z
  return autoPocketDepth({ ...config, heightUnits }, floorZ)
}

/** The shallowest depth a pocket can be given, in mm. */
export const MIN_POCKET_DEPTH = 0.1

export interface DepthAdjuster {
  /**
   * A live step of the depth of the shapes `ids`. A typed value is given to each of them; a
   * step moves each by as much as it moves the first. Each stays within its own bin's limit.
   */
  adjust(ids: readonly string[], value: number, how?: NumericChange): void
  /** The adjustment has ended: record it as one change. */
  commit(): void
  /** Put the shapes `ids` on Auto, or give each the depth it has on Auto to change. */
  setAuto(ids: readonly string[], auto: boolean): void
}

/**
 * Setting the depth of one pocket or several from the properties. Each step is shown live and
 * the adjustment is recorded once, when it ends, so it is a single undo step. `maxDepth` is
 * the deepest a shape's pocket can be cut in its bin, and `autoDepth` how deep it is on Auto,
 * which is less over a deep hole.
 */
export function depthAdjuster(
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>,
  maxDepth: (shape: LayoutShape) => number,
  autoDepth: (shape: LayoutShape) => number
): DepthAdjuster {
  let open: {
    ids: readonly string[]
    starts: Map<string, { before: string; depth: number }>
  } | null = null

  const commit = (): void => {
    const start = open
    open = null
    if (!start) return
    engine.batch(() => {
      for (const [id, { before }] of start.starts) {
        const current = engine.getShape(id)
        // Ending where it began is not a change.
        if (current && JSON.stringify(current.metadata) !== before) {
          engine.updateShape(id, { metadata: current.metadata })
        }
      }
    })
  }

  return {
    adjust(ids, value, how = 'stepped') {
      const sameIds =
        open !== null && open.ids.length === ids.length && open.ids.every((id, i) => id === ids[i])
      if (open && !sameIds) commit()
      if (!open) {
        const starts = new Map<string, { before: string; depth: number }>()
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (!shape) continue
          const depth = storedPocketDepth(shape.metadata) ?? autoDepth(shape)
          starts.set(id, { before: JSON.stringify(shape.metadata), depth })
        }
        open = { ids, starts }
      }
      const first = open.starts.get(ids[0])?.depth ?? 0
      for (const [id, start] of open.starts) {
        const shape = engine.getShape(id)
        if (!shape) continue
        const depth = Math.min(
          maxDepth(shape),
          Math.max(MIN_POCKET_DEPTH, editedValue(how, value, start.depth, first))
        )
        engine.updateShape(
          id,
          { metadata: withPocketDepth(shape.metadata, depth) },
          { transient: true }
        )
      }
    },
    commit,
    setAuto(ids, auto) {
      commit()
      engine.batch(() => {
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (!shape) continue
          // A pocket already on Auto, or already given a depth, is left as it is.
          if ((storedPocketDepth(shape.metadata) === null) === auto) continue
          const depth = auto ? null : autoDepth(shape)
          engine.updateShape(id, { metadata: withPocketDepth(shape.metadata, depth) })
        }
      })
    }
  }
}
