/**
 * What the canvas needs to know of item groups (spec 016): which group an item is in, what
 * Group makes of a selection, and the bin a group of pockets goes in. Worked out on plain data.
 */
import { patternRoot } from '../../../shared/patterns'
import { outermostFinder } from '../lib/pattern-tree'
import { LEAST_MEMBERS } from '../../../shared/item-groups'
import { boundsOf } from './arrange'
import { canHoldPockets } from './bin-contents'
import { binForCopies, boxCenter, findContainingBinGroup, isOverGroup } from './containment'
import type { ShapeAABB } from './containment'
import type { LayoutGroup, LayoutItemGroup, LayoutPattern, LayoutShape } from './types'

export interface GroupingLayout {
  shapes: ReadonlyArray<Pick<LayoutShape, 'id' | 'type' | 'groupId' | 'itemGroupId'>>
  groups: ReadonlyArray<Pick<LayoutGroup, 'id' | 'width' | 'height' | 'itemGroupId'>>
  patterns: LayoutPattern[]
}

export interface ItemGroupIndex {
  /** The group an item is in, or null. Every level of a pattern is in its outermost one's. */
  groupOf(id: string): string | null
  /** The members of a group: a patterned item by its outermost pattern. */
  membersOf(groupId: string): string[]
}

export const NO_ITEM_GROUPS: ItemGroupIndex = { groupOf: () => null, membersOf: () => [] }

/** Also right in the middle of a change, when a pattern has yet to take its source's place. */
export function indexItemGroups(layout: GroupingLayout): ItemGroupIndex {
  const outermost = outermostFinder(layout.patterns)
  const groupOf = new Map<string, string>()
  for (const item of [...layout.shapes, ...layout.groups, ...layout.patterns]) {
    if (item.itemGroupId) groupOf.set(outermost(item.id), item.itemGroupId)
  }
  const membersOf = new Map<string, string[]>()
  for (const [member, group] of groupOf) {
    const held = membersOf.get(group)
    if (held) held.push(member)
    else membersOf.set(group, [member])
  }
  return {
    groupOf: (id) => groupOf.get(outermost(id)) ?? null,
    membersOf: (groupId) => membersOf.get(groupId) ?? []
  }
}

/**
 * Why Group can't take a selection:
 * - `divider`: there is a divider in it, which is part of its bin;
 * - `mixed`: it has pockets and bins;
 * - `bins`: its pockets are in more than one bin;
 * - `few`: it has fewer than two items;
 * - `grouped`: it is one group already, or part of one.
 */
export type GroupingProblem = 'divider' | 'mixed' | 'bins' | 'few' | 'grouped'

export type GroupingPlan =
  | { members: string[]; kind: LayoutItemGroup['kind']; problem?: undefined }
  | { problem: GroupingProblem }

/**
 * What Group makes of these items. A level of a pattern stands for the whole pattern, and a
 * member of a group brings the rest of it along: groups don't nest.
 */
export function planGrouping(layout: GroupingLayout, ids: readonly string[]): GroupingPlan {
  const shapes = new Map(layout.shapes.map((shape) => [shape.id, shape]))
  const bins = new Set(layout.groups.map(({ id }) => id))
  const patterns = new Map(layout.patterns.map((pattern) => [pattern.id, pattern]))
  const outermost = outermostFinder(layout.patterns)
  const index = indexItemGroups(layout)

  const members = new Set<string>()
  for (const id of ids) {
    const item = outermost(id)
    if (!shapes.has(item) && !bins.has(item) && !patterns.has(item)) continue
    const group = index.groupOf(item)
    for (const member of group ? index.membersOf(group) : [item]) members.add(member)
  }

  const kinds = new Set<LayoutItemGroup['kind']>()
  const inBins = new Set<string>()
  for (const member of members) {
    const pattern = patterns.get(member)
    // By its source: in the middle of a change a pattern may not know its bin yet.
    const shape = shapes.get(pattern ? (patternRoot(pattern, layout)?.id ?? '') : member)
    if (shape?.type === 'divider') return { problem: 'divider' }
    kinds.add(shape ? 'pockets' : 'bins')
    if (shape?.groupId) inBins.add(shape.groupId)
  }
  const [kind] = kinds
  if (kinds.size > 1) return { problem: 'mixed' }
  if (inBins.size > 1) return { problem: 'bins' }
  if (members.size < LEAST_MEMBERS) return { problem: 'few' }
  const groups = new Set([...members].map((member) => index.groupOf(member)))
  if (groups.size === 1 && !groups.has(null)) return { problem: 'grouped' }
  return { members: [...members], kind }
}

/** "Group 4" when the highest numbered group is "Group 3". */
export function nextItemGroupName(groups: readonly LayoutItemGroup[]): string {
  const numbers = groups.map(({ name }) => Number(name?.match(/^Group (\d+)$/)?.[1] ?? 0))
  return `Group ${numbers.reduce((highest, number) => Math.max(highest, number), 0) + 1}`
}

/** A member of a group of pockets where it is now. */
export interface PlacedMember {
  id: string
  /** The bin it was in before the change. */
  binId: string | null
  isPattern: boolean
  /** The box around each copy of it. */
  boxes: () => ShapeAABB[]
  /** Whether the change moved it. */
  moved: boolean
}

/** The bin the members of a group that stayed are in, or null when none of them is in one. */
const binOfThoseThatStayed = (members: readonly PlacedMember[]): string | null =>
  members.find(({ moved, binId }) => !moved && binId !== null)?.binId ?? null

/**
 * The bin a group keeps because a member was moved or changed inside it, on its own or with some
 * of the others: its middle is still in the bin it was in. Without this, a pocket nudged in its
 * bin would stop being cut when the rest of its group is outside. A group moved as a whole goes
 * by its own middle, so it keeps none this way.
 */
function binOfThoseStillIn(
  members: readonly PlacedMember[],
  bins: readonly LayoutGroup[]
): LayoutGroup | null {
  if (members.every(({ moved }) => moved)) return null
  for (const { moved, binId, boxes } of members) {
    const bin = moved && binId !== null && bins.find(({ id }) => id === binId)
    if (bin && binForCopies([bin], boxes())) return bin
  }
  return null
}

/** The bin under the middle of a whole group, if any. */
export function binUnderItemGroup(
  members: readonly PlacedMember[],
  bins: readonly LayoutGroup[]
): LayoutGroup | null {
  const { x, y } = boxCenter(boundsOf(members.flatMap(({ boxes }) => boxes())))
  return findContainingBinGroup([...bins], x, y)
}

/** The bin a group of pockets keeps after a change that moved some of its members, if any. */
function binKept(
  members: readonly PlacedMember[],
  bins: readonly LayoutGroup[]
): LayoutGroup | null {
  const stayed = binOfThoseThatStayed(members)
  return bins.find(({ id }) => id === stayed) ?? binOfThoseStillIn(members, bins)
}

/** Whether a member is where `bin` holds it: its center is, or a copy of its pattern reaches it. */
function isInBin({ isPattern, boxes }: PlacedMember, bin: LayoutGroup): boolean {
  return isPattern
    ? boxes().some((box) => isOverGroup(box, bin))
    : binForCopies([bin], boxes()) !== null
}

/**
 * The bin of each member of a group of pockets, or null, after a change that moved some of them.
 * The group's bin is the one the members that stayed are in, or, when none of them is in one, the
 * one a moved member is still in (`binOfThoseStillIn`). The members that stayed are then left as
 * they were, in it or in none. When it has neither, the bin is the one under the middle of the
 * whole group that can hold pockets, and every member goes by its own place.
 */
export function binsForItemGroup(
  members: readonly PlacedMember[],
  bins: readonly LayoutGroup[]
): Map<string, LayoutGroup | null> {
  const kept = binKept(members, bins)
  const bin = kept ?? binUnderItemGroup(members, bins.filter(canHoldPockets))
  const holds = (member: PlacedMember): boolean => {
    if (!bin) return false
    return kept && !member.moved ? member.binId === bin.id : isInBin(member, bin)
  }
  return new Map(members.map((member) => [member.id, holds(member) ? bin : null]))
}

/**
 * The bin that refuses a drop of some members, if any: one under the middle of the group that
 * can't hold pockets, when that is the bin it would go in. A member over such a bin refuses
 * nothing: it is only in no bin.
 */
export function refusingItemGroup(
  members: readonly PlacedMember[],
  bins: readonly LayoutGroup[]
): LayoutGroup | null {
  if (binKept(members, bins)) return null
  const under = binUnderItemGroup(members, bins)
  return under && !canHoldPockets(under) ? under : null
}
