/**
 * What moves as one when pockets are lined up, spaced, arranged or put in a bin: a whole group
 * (spec 016), or one pocket on its own.
 */
import { boundsOf } from './arrange'
import type { ArrangeBox, ShapeMove } from './arrange'
import type { ShapeAABB } from './containment'
import type { LayoutEngine } from './interface'
import { groupingLayout, indexItemGroups } from './item-groups'
import { indexPatterns, sourceChain } from '../../../shared/patterns'
import { wholeShapeBounds } from '../lib/pattern-bounds'

export interface ItemBlock {
  /** The group's id, or the item's own. */
  id: string
  /** The shapes to move: a pattern's source, which its copies follow. */
  shapeIds: string[]
  isGroup: boolean
}

/**
 * The blocks these items are, in their order. `isOne` says whether a group's members, the ids
 * of `members`, go as one when some of them are among these; otherwise each goes on its own.
 */
function blocksOf(
  engine: LayoutEngine,
  ids: readonly string[],
  isOne: (members: readonly string[]) => boolean
): ItemBlock[] {
  const layout = groupingLayout(engine)
  const patterns = indexPatterns(layout)
  const rootOf = (id: string): string => {
    const pattern = patterns.patterns.get(id)
    return (pattern && sourceChain(pattern, layout, patterns).root?.id) ?? id
  }
  const index = indexItemGroups(layout)
  // The block of each group met so far, or null for one whose members go on their own.
  const blockOf = new Map<string, ItemBlock | null>()
  const blocks: ItemBlock[] = []
  for (const id of ids) {
    const itemGroup = index.groupOf(id)
    if (itemGroup !== null && !blockOf.has(itemGroup)) {
      const members = index.membersOf(itemGroup)
      const block = isOne(members)
        ? { id: itemGroup, shapeIds: members.map(rootOf), isGroup: true }
        : null
      blockOf.set(itemGroup, block)
      if (block) blocks.push(block)
    }
    if (itemGroup !== null && blockOf.get(itemGroup)) continue
    blocks.push({ id, shapeIds: [rootOf(id)], isGroup: false })
  }
  return blocks
}

/**
 * The blocks of a selection. A group is one when all of it is selected, unless it is entered:
 * then, and when only some of it is selected, each member is on its own.
 */
export function selectionBlocks(engine: LayoutEngine, ids: readonly string[]): ItemBlock[] {
  const selected = new Set(ids)
  // Nothing outside an entered group is selected, so only one that is all there is can be entered.
  const isEntered = (members: readonly string[]): boolean =>
    members.length === selected.size && engine.selectionFor(members[0]).length === 1
  return blocksOf(
    engine,
    ids,
    (members) => members.every((id) => selected.has(id)) && !isEntered(members)
  )
}

/** These items with every other member of their groups, each group as one block. */
export function wholeBlocks(engine: LayoutEngine, ids: readonly string[]): ItemBlock[] {
  return blocksOf(engine, ids, () => true)
}

/** A block and the box around it, all copies of its patterns included. */
export type BlockBox = ArrangeBox & ItemBlock

/** The boxes around blocks. One with something in it that isn't a shape is left out. */
export function blockBoxes(engine: LayoutEngine, blocks: readonly ItemBlock[]): BlockBox[] {
  if (blocks.length === 0) return []
  const bounds = wholeShapeBounds(
    engine,
    blocks.flatMap(({ shapeIds }) => shapeIds)
  )
  return blocks.flatMap((block) => {
    const boxes = block.shapeIds.map((id) => bounds.get(id))
    if (boxes.some((box) => box === undefined)) return []
    return [{ ...block, ...boundsOf(boxes as ShapeAABB[]) }]
  })
}

/** Moves of blocks as moves of the shapes in them. */
export function shapeMoves(blocks: readonly ItemBlock[], moves: readonly ShapeMove[]): ShapeMove[] {
  const shapeIds = new Map(blocks.map((block) => [block.id, block.shapeIds]))
  return moves.flatMap(({ id, dx, dy }) =>
    (shapeIds.get(id) ?? []).map((shapeId) => ({ id: shapeId, dx, dy }))
  )
}
