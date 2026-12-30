/**
 * What the menus, the sidebar and the properties say and show of item groups (spec 016): why
 * Group can't be used, the group that is selected, and the rows of a list with its groups.
 */
import { groupingLayout, indexItemGroups, planGrouping } from '@/layout-engine/item-groups'
import type { GroupingProblem } from '@/layout-engine/item-groups'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutItemGroup, LayoutShape } from '@/layout-engine/types'

export const GROUPING_HINTS: Record<GroupingProblem, string> = {
  mixed: 'Group pockets or bins, not both.',
  bins: 'Group pockets of one bin at a time.',
  divider: 'Dividers can’t be grouped. Select only pockets.',
  few: 'Select two or more pockets, or two or more bins.',
  grouped: 'These are grouped already.'
}

/** Why these items can't be grouped, or null when they can. */
export function groupingProblem(
  engine: LayoutEngine,
  ids: readonly string[]
): GroupingProblem | null {
  return planGrouping(groupingLayout(engine), ids).problem ?? null
}

/** Whether one of these is in a group. */
export function isAnyGrouped(engine: LayoutEngine, ids: readonly string[]): boolean {
  if (engine.getItemGroups().length === 0) return false
  const index = indexItemGroups(groupingLayout(engine))
  return ids.some((id) => index.groupOf(id) !== null)
}

/** The group these are, when they are all of its members and nothing else. */
export function selectedItemGroup(
  engine: LayoutEngine,
  ids: readonly string[]
): LayoutItemGroup | null {
  if (ids.length < 2 || engine.getItemGroups().length === 0) return null
  const id = engine.getItemGroupOf(ids[0])
  if (id === null) return null
  const members = engine.getItemGroupMembers(id)
  const isWhole = members.length === ids.length && members.every((member) => ids.includes(member))
  return isWhole ? (engine.getItemGroups().find((group) => group.id === id) ?? null) : null
}

export const itemGroupLabel = ({ name }: LayoutItemGroup): string => name?.trim() || 'Group'

/** "3 pockets", a pattern counted as one. */
export const itemGroupCount = ({ kind }: LayoutItemGroup, members: number): string =>
  members === 1 ? `1 ${kind.slice(0, -1)}` : `${members} ${kind}`

/** Those of these shapes that are in no bin while others of their group are in one. */
export function outsideItemGroupsBin(
  shapes: readonly LayoutShape[],
  groupOf: (id: string) => string | null
): Set<string> {
  const inBins = new Set(shapes.flatMap((s) => (s.groupId === null ? [] : (groupOf(s.id) ?? []))))
  return new Set(
    shapes.flatMap((shape) => {
      const itemGroup = shape.groupId === null ? groupOf(shape.id) : null
      return itemGroup !== null && inBins.has(itemGroup) ? [shape.id] : []
    })
  )
}

/** The shapes on the canvas that are in no bin while others of their group are in one. */
export function looseInItsGroup(engine: LayoutEngine): Set<string> {
  if (engine.getItemGroups().length === 0) return new Set()
  const layout = groupingLayout(engine)
  return outsideItemGroupsBin(engine.getAllShapes(), indexItemGroups(layout).groupOf)
}

/** Part of a list: items in no group, or a group with its members, which go under its row. */
export interface ListSection<Item> {
  itemGroup: LayoutItemGroup | null
  items: Item[]
}

/**
 * A list with its groups: each is where its first member was, with the others after that.
 * `known` is the layout's item groups by id, made once for the lists of a layout.
 */
export function listSections<Item extends { id: string }>(
  items: readonly Item[],
  known: ReadonlyMap<string, LayoutItemGroup>,
  groupOf: (id: string) => string | null
): ListSection<Item>[] {
  const byGroup = new Map<string, ListSection<Item>>()
  const sections: ListSection<Item>[] = []
  for (const item of items) {
    const itemGroup = known.get(groupOf(item.id) ?? '') ?? null
    const section = itemGroup ? byGroup.get(itemGroup.id) : sections.at(-1)
    if (section && section.itemGroup === itemGroup) {
      section.items.push(item)
      continue
    }
    const added = { itemGroup, items: [item] }
    sections.push(added)
    if (itemGroup) byGroup.set(itemGroup.id, added)
  }
  return sections
}
