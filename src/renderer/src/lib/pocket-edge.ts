/**
 * The edge around the top of a pocket, as it is kept on a shape.
 */
import type { LayoutEngine } from '@/layout-engine'
import type { NumericChange } from '@/components/ui/numeric-input'
import { DEFAULT_CLEARANCE } from './bin-params'
import { editedValue } from './selection-fields'
import type { PocketEdge } from '../../../shared/types/project'

export type EdgeStyle = 'sharp' | PocketEdge['style']

/** The sizes an edge can be given, and the one it starts with, in mm. */
export const EDGE_SIZE = { min: 0.2, max: 10, initial: 1 }

/** The edge kept on a shape, or null when it is sharp. */
export function storedPocketEdge(metadata: Record<string, unknown> | undefined): PocketEdge | null {
  return (metadata?.pocket as { edge?: PocketEdge } | undefined)?.edge ?? null
}

/** `metadata` with this edge around the pocket, or a sharp one for null. */
export function withPocketEdge(
  metadata: Record<string, unknown> | undefined,
  edge: PocketEdge | null
): Record<string, unknown> {
  const pocket = { ...(metadata?.pocket as { clearance?: number; edge?: PocketEdge } | undefined) }
  delete pocket.edge
  return {
    ...metadata,
    pocket: {
      ...pocket,
      clearance: pocket.clearance ?? DEFAULT_CLEARANCE,
      ...(edge && { edge })
    }
  }
}

export interface EdgeAdjuster {
  /** Give the shapes `ids` this style, each keeping its size. One undo step. */
  setStyle(ids: readonly string[], style: EdgeStyle): void
  /** A live step of the size of the edges of `ids`, typed or stepped as `depthAdjuster` does. */
  adjustSize(ids: readonly string[], value: number, how?: NumericChange): void
  /** The adjustment has ended: record it as one change. */
  commit(): void
}

/** Setting the edge of one pocket or several from the properties. */
export function edgeAdjuster(
  engine: Pick<LayoutEngine, 'getShape' | 'updateShape' | 'batch'>
): EdgeAdjuster {
  let open: { ids: readonly string[]; starts: Map<string, PocketEdge> } | null = null

  const commit = (): void => {
    const start = open
    open = null
    if (!start) return
    engine.batch(() => {
      for (const [id, before] of start.starts) {
        const current = engine.getShape(id)
        // Ending where it began is not a change.
        if (current && storedPocketEdge(current.metadata)?.size !== before.size) {
          engine.updateShape(id, { metadata: current.metadata })
        }
      }
    })
  }

  return {
    setStyle(ids, style) {
      commit()
      engine.batch(() => {
        for (const id of ids) {
          const shape = engine.getShape(id)
          if (!shape) continue
          const stored = storedPocketEdge(shape.metadata)
          if ((stored?.style ?? 'sharp') === style) continue
          const edge = style === 'sharp' ? null : { style, size: stored?.size ?? EDGE_SIZE.initial }
          engine.updateShape(id, { metadata: withPocketEdge(shape.metadata, edge) })
        }
      })
    },
    adjustSize(ids, value, how = 'stepped') {
      if (open && open.ids.join() !== ids.join()) commit()
      if (!open) {
        const starts = new Map<string, PocketEdge>()
        for (const id of ids) {
          const edge = storedPocketEdge(engine.getShape(id)?.metadata)
          if (edge) starts.set(id, edge)
        }
        open = { ids, starts }
      }
      const first = open.starts.get(ids[0])?.size ?? 0
      for (const [id, start] of open.starts) {
        const shape = engine.getShape(id)
        if (!shape) continue
        const wanted = editedValue(how, value, start.size, first)
        // 0.1 steps add up to values such as 0.30000000000000004.
        const size =
          Math.round(Math.min(EDGE_SIZE.max, Math.max(EDGE_SIZE.min, wanted)) * 100) / 100
        engine.updateShape(
          id,
          { metadata: withPocketEdge(shape.metadata, { ...start, size }) },
          { transient: true }
        )
      }
    },
    commit
  }
}
