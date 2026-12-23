/**
 * A pocket's depth, as it is kept on a shape.
 */
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import { DEFAULT_CLEARANCE } from './bin-params'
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

/** The depth kept on a shape, or null when it is cut as deep as its bin allows. */
export function storedPocketDepth(metadata: Record<string, unknown> | undefined): number | null {
  const depth = (metadata?.pocket as { depth?: unknown } | undefined)?.depth
  return typeof depth === 'number' ? depth : null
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
  /** Cut the shapes `ids` as deep as their bins allow, or give each that depth to change. */
  setAuto(ids: readonly string[], auto: boolean): void
}

/**
 * Setting the depth of one pocket or several from the properties. Each step is shown live and
 * the adjustment is recorded once, when it ends, so it is a single undo step. `maxDepth` is
 * the deepest a shape's pocket can be cut in its bin.
 */
export function depthAdjuster(
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>,
  maxDepth: (shape: LayoutShape) => number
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
          const depth = storedPocketDepth(shape.metadata) ?? maxDepth(shape)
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
          const depth = auto ? null : maxDepth(shape)
          engine.updateShape(id, { metadata: withPocketDepth(shape.metadata, depth) })
        }
      })
    }
  }
}
