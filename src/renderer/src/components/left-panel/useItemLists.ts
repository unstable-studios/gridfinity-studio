import { useMemo, useRef } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { isBinGroup, useEngineState, useLayoutEngine } from '@/layout-engine'
import type { BinMetadata, LayoutEngine } from '@/layout-engine'
import { indexItemGroups } from '@/layout-engine/item-groups'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { listSections, outsideItemGroupsBin } from '@/lib/item-group-commands'
import type { ListSection } from '@/lib/item-group-commands'
import { pressModifiers, selectionAfterClick } from '@/lib/list-selection'
import type { RowPress } from '@/lib/list-selection'
import { patternLevelsByRoot } from '@/lib/pattern-tree'

/** A group that is a bin. */
export type BinGroup = LayoutGroup & { metadata: BinMetadata }

/** What the lists of bins and of shapes show, and what a click on a row of either does. */
export interface ItemLists {
  engine: LayoutEngine | null
  selectedIds: string[]
  /** The row being renamed in place, after a double-click. */
  renamingId: string | null
  /** Every group on the canvas. The bins are `binGroups`. */
  groups: LayoutGroup[]
  binGroups: BinGroup[]
  shapes: LayoutShape[]
  patterns: LayoutPattern[]
  /** The levels of each pattern, listed above its source. */
  patternLevels: Map<string, LayoutPattern[]>
  /** Item groups (spec 016): a group's row, and its members under it, in the list they are in. */
  binSections: ListSection<BinGroup>[]
  shapeSections: ListSection<LayoutShape>[]
  /** The members of each item group, by the group's id. */
  membersOf: Map<string, string[]>
  /** The shapes in no bin while others of their item group are in one. */
  outside: Set<string>
  isGroupSelected: (id: string) => boolean
  /** A click on a row, or Enter or Space with the keyboard on it. */
  handleRowClick: (id: string, press: RowPress) => void
  /** A right-click acts on the row under it: select that row unless it already is. */
  selectForMenu: (id: string) => void
}

/**
 * The lists of bins and of shapes count as one, bins first, so a Shift-click can reach from a
 * bin down into the shapes. Whatever shows them calls this once and gives the result to both.
 */
export function useItemLists(): ItemLists {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()

  // Re-read engine data on any mutation (tick) or selection change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => engine?.getAllGroups() ?? [], [engine, selectedIds, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shapes = useMemo(() => engine?.getAllShapes() ?? [], [engine, selectedIds, tick])
  const binGroups = useMemo(() => groups.filter(isBinGroup), [groups])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const patterns = useMemo(() => engine?.getPatterns() ?? [], [engine, tick])
  const patternLevels = useMemo(
    () => patternLevelsByRoot({ shapes, groups, patterns }),
    [shapes, groups, patterns]
  )

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const itemGroups = useMemo(() => engine?.getItemGroups() ?? [], [engine, tick])
  const { binSections, shapeSections, membersOf, outside } = useMemo(() => {
    const index = indexItemGroups({ shapes, groups, patterns })
    return {
      binSections: listSections(binGroups, itemGroups, index.groupOf),
      shapeSections: listSections(shapes, itemGroups, index.groupOf),
      membersOf: new Map(itemGroups.map(({ id }) => [id, index.membersOf(id)])),
      outside: outsideItemGroupsBin(shapes, index.groupOf)
    }
  }, [shapes, groups, binGroups, patterns, itemGroups])
  const isGroupSelected = (id: string): boolean =>
    membersOf.get(id)!.every((member) => selectedIds.includes(member))
  /** These rows, with the members of a group in place of its own. */
  const itemsOf = (rows: string[]): string[] => [
    ...new Set(rows.flatMap((id) => membersOf.get(id) ?? [id]))
  ]

  // Clicking rows in the two lists selects as in a file manager. A group's row stands for all of
  // its members, and a member's row for that member alone.
  const listAnchorRef = useRef<string | null>(null)
  const handleRowClick = (id: string, press: RowPress): void => {
    if (!engine) return
    const { shift, toggle } = pressModifiers(press)
    const next = selectionAfterClick({
      order: [...binSections, ...shapeSections].flatMap(({ itemGroup, items }) => [
        ...(itemGroup ? [itemGroup.id] : []),
        ...items.flatMap(({ id }) => [...(patternLevels.get(id) ?? []).map((p) => p.id), id])
      ]),
      selected: [...selectedIds, ...[...membersOf.keys()].filter(isGroupSelected)],
      clicked: id,
      anchor: listAnchorRef.current,
      shift,
      toggle
    })
    listAnchorRef.current = next.anchor
    // Pockets can be selected together with their bin, and only the bin is listed as selected.
    // Changing the selection keeps them, where selecting the listed ones again would not.
    if (toggle && !next.selected.includes(id)) engine.removeFromSelection(itemsOf([id]))
    else if (toggle) engine.addToSelection(itemsOf(next.selected))
    else if (membersOf.has(id) && next.selected.length === 1) engine.selectItemGroup(id)
    else engine.select(itemsOf(next.selected))
  }

  const renamingId = useRenaming((state) => state.id)
  const selectForMenu = (id: string): void => {
    if (membersOf.has(id)) {
      if (!isGroupSelected(id)) engine?.selectItemGroup(id)
      return
    }
    // A shape in a selected bin is part of that selection, though only the bin is listed.
    const binId = engine?.getShape(id)?.groupId
    const isSelected = selectedIds.includes(id) || (binId != null && selectedIds.includes(binId))
    if (!isSelected) engine?.select([id])
  }

  return {
    engine,
    selectedIds,
    renamingId,
    groups,
    binGroups,
    shapes,
    patterns,
    patternLevels,
    binSections,
    shapeSections,
    membersOf,
    outside,
    isGroupSelected,
    handleRowClick,
    selectForMenu
  }
}
