/**
 * Item groups (spec 016): pockets, or whole bins, that are selected and moved as one. In the
 * code a `group` is a bin; these are always called item groups.
 *
 * Which group an item is in is stored on the item, as `itemGroupId`. A patterned item is in
 * one through its outermost pattern, never by itself, so moving the group moves it once. The
 * bin a group of pockets is in isn't stored: it is the one its pockets in a bin share. Its
 * other pockets, left outside that bin, are in none.
 */
import { outermostPatterns, settledChains } from './patterns'
import type {
  ItemGroupData,
  LayoutGroupData,
  LayoutPatternData,
  LayoutShapeData
} from './types/project'

/** What settling needs of a layout. The engine's shapes and bins fit it too. */
export interface ItemGroupLayout {
  shapes: ReadonlyArray<Pick<LayoutShapeData, 'id' | 'type' | 'groupId' | 'itemGroupId'>>
  groups: ReadonlyArray<Pick<LayoutGroupData, 'id' | 'width' | 'height' | 'itemGroupId'>>
  patterns: LayoutPatternData[]
  itemGroups: readonly ItemGroupData[]
}

/** The groups that stay, and the members whose group is not what the layout says. */
export interface SettledItemGroups {
  itemGroups: ItemGroupData[]
  /** By the id of a shape, bin or pattern: the group it is in, or null when it leaves one. */
  changed: Map<string, string | null>
}

/** The fewest items a group holds. One left with fewer is removed. */
export const LEAST_MEMBERS = 2

/**
 * What puts a layout's item groups back in step with its items, in this order:
 * 1. A group in another one is on its own: groups don't nest yet.
 * 2. The source of a pattern is in no group. Its outermost pattern takes its place, unless
 *    that is in one already.
 * 3. An item leaves a group that isn't in the layout, or that holds the other kind. A divider
 *    is in no group.
 * 4. A group of pockets is in one bin. Of members in several, those in the bin that holds the
 *    most stay, on a tie the first member's, and those in other bins leave the group: the
 *    pockets stay where they are cut. Members in no bin stay.
 * 5. A group left with fewer than two members is removed, and the last member is in none.
 *
 * `changed` is empty, and `itemGroups` the same list, when nothing was out of step. Expects
 * patterns and shapes' `groupId` to be repaired already.
 */
export function settleItemGroups(layout: ItemGroupLayout): SettledItemGroups {
  const given = new Map<string, string>()
  for (const item of [...layout.shapes, ...layout.groups, ...layout.patterns]) {
    if (typeof item.itemGroupId === 'string') given.set(item.id, item.itemGroupId)
  }
  // Most layouts have none.
  if (given.size === 0 && layout.itemGroups.length === 0) {
    return { itemGroups: layout.itemGroups as ItemGroupData[], changed: new Map() }
  }

  // Step 1.
  const byId = new Map(
    layout.itemGroups.map((group) => [
      group.id,
      group.parentId === null ? group : { ...group, parentId: null }
    ])
  )

  // Step 2.
  const now = new Map(given)
  const chains = settledChains(layout)
  const patterns = new Map(layout.patterns.map((pattern) => [pattern.id, pattern]))
  for (const outer of outermostPatterns(layout)) {
    if (!chains.get(outer.id)?.root) continue
    // From the outermost in, so the nearest group to it is the one it takes.
    for (let id = outer.sourceId; ;) {
      const theirs = now.get(id)
      if (theirs !== undefined) {
        if (!now.has(outer.id)) now.set(outer.id, theirs)
        now.delete(id)
      }
      const inner = patterns.get(id)
      if (!inner) break
      id = inner.sourceId
    }
  }

  // Step 3. The items in the order they are listed, pockets and bins before patterns.
  const items: Array<{ id: string; kind: ItemGroupData['kind']; bin: string | null }> = [
    ...layout.shapes.flatMap((shape) =>
      shape.type === 'divider'
        ? []
        : [{ id: shape.id, kind: 'pockets' as const, bin: shape.groupId }]
    ),
    ...layout.groups.map(({ id }) => ({ id, kind: 'bins' as const, bin: null })),
    ...layout.patterns.map(({ id, groupId }) => ({
      id,
      kind: chains.get(id)?.root?.kind === 'bin' ? ('bins' as const) : ('pockets' as const),
      bin: groupId
    }))
  ]
  const members = new Map<string, typeof items>()
  for (const item of items) {
    const group = byId.get(now.get(item.id) ?? '')
    if (group?.kind !== item.kind) continue
    const held = members.get(group.id)
    if (held) held.push(item)
    else members.set(group.id, [item])
  }

  // Steps 4 and 5.
  const settled = new Map<string, string>()
  const itemGroups = [...byId.values()].filter(({ id }) => {
    const all = members.get(id) ?? []
    const bin = mostHeld(all.map((member) => member.bin))
    const kept = all.filter((member) => member.bin === null || member.bin === bin)
    if (kept.length < LEAST_MEMBERS) return false
    for (const member of kept) settled.set(member.id, id)
    return true
  })

  const changed = new Map<string, string | null>()
  for (const id of new Set([...given.keys(), ...settled.keys()])) {
    const to = settled.get(id) ?? null
    if (to !== (given.get(id) ?? null)) changed.set(id, to)
  }
  const same =
    itemGroups.length === layout.itemGroups.length &&
    itemGroups.every((group, i) => group === layout.itemGroups[i])
  return { itemGroups: same ? (layout.itemGroups as ItemGroupData[]) : itemGroups, changed }
}

/** The bin named most often, the first named on a tie, or null when none is. */
function mostHeld(bins: ReadonlyArray<string | null>): string | null {
  const held = new Map<string, number>()
  for (const bin of bins) if (bin !== null) held.set(bin, (held.get(bin) ?? 0) + 1)
  let best: string | null = null
  for (const [bin, count] of held) if (best === null || count > held.get(best)!) best = bin
  return best
}
