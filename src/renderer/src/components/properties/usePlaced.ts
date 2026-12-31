import { useMemo } from 'react'
import type { LayoutEngine } from '@/layout-engine'
import { selectionBlocks } from '@/layout-engine/item-blocks'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import type { Selection } from './selection'

/** What X and Y are shown for among the selected shapes, and whether they move its patterns. */
export function usePlaced(
  engine: LayoutEngine,
  { ids, enteredGroup, itemGroup, bins, shapes }: Selection
): {
  /** What X and Y are for. Empty for a group, which has them in its own properties. */
  placed: ItemBlock[]
  movesPatterns: boolean
} {
  const blocks = useMemo(
    () => selectionBlocks(engine, ids),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, ids, enteredGroup, bins, shapes]
  )
  // Patterns selected on their own are left out: they have no fields among others.
  const placed = blocks.filter(({ id, shapeIds, isGroup }) =>
    isGroup ? shapeIds.every((shapeId) => engine.getShape(shapeId)) : engine.getShape(id)
  )
  return {
    placed: itemGroup ? [] : placed,
    // A whole group has an X and Y that move its patterns too.
    movesPatterns: itemGroup !== null || placed.length === blocks.length
  }
}
