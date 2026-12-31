import { useEffect, useMemo, useRef } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { usePrintBed } from '@/hooks/usePrintBed'
import { useProject } from '@/hooks/useProject'
import { isBinGroup, useEngineState, useLayoutEngine } from '@/layout-engine'
import type { BinMetadata, LayoutEngine } from '@/layout-engine'
import { indexItemGroups } from '@/layout-engine/item-groups'
import type {
  LayoutBaseplate,
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import { BASEPLATE_OVERLAP_TEXT } from '@/lib/baseplates'
import { outsideItemGroupsBin } from '@/lib/item-group-commands'
import { pressModifiers, selectionAfterClick } from '@/lib/list-selection'
import type { RowPress } from '@/lib/list-selection'
import { LOOSE_POCKET_TEXT, OUTSIDE_GROUPS_BIN_TEXT, isLoosePocket } from '@/lib/loose-pockets'
import {
  buildOutline,
  closedOverSelection,
  keptForClick,
  rowsOver,
  shiftRange,
  shownOrder,
  shownRows,
  sideOfKind
} from '@/lib/outline'
import type { Outline } from '@/lib/outline'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { patternWarningText } from '@/lib/pattern-warnings'
import { binFootprint, tooBigBinIds, tooBigText } from '@/lib/print-bed'
import { sentence } from '@/lib/sentence'
import { shapeWallIssue, wallIssueText } from '@/lib/wall-clearance'
import { DRAWER_ID, overlappingBaseplates } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { useShowSelectedRow } from './useShowSelectedRow'

/** A group that is a bin. */
export type BinGroup = LayoutGroup & { metadata: BinMetadata }

/**
 * What the outline in the left panel shows of the drawer, the baseplates, the bins and what is in
 * them, and what a click on a row does. The sections that list rows all take this.
 */
export interface OutlineState {
  engine: LayoutEngine | null
  /** The row being renamed in place, after a double-click. */
  renamingId: string | null
  /** The rows of each section, in order, and the ones of them that show. */
  outline: Outline
  /** The drawer its row stands for, or null with none. */
  drawer: DrawerData | null
  /** The items the rows stand for, by id. */
  baseplates: ReadonlyMap<string, LayoutBaseplate>
  bins: ReadonlyMap<string, BinGroup>
  shapes: ReadonlyMap<string, LayoutShape>
  patterns: ReadonlyMap<string, LayoutPattern>
  itemGroups: ReadonlyMap<string, LayoutItemGroup>
  /** The members of each item group, by the group's id. */
  membersOf: ReadonlyMap<string, string[]>
  /** What a row's ⚠ says, by the row's id, for the rows that have one. */
  warnings: ReadonlyMap<string, string>
  /** Whether a row is shown as selected: a group's when all of its members are. */
  isSelected: (id: string) => boolean
  /** The closed rows over something selected that does not show. They get a lighter mark. */
  holdsSelection: ReadonlySet<string>
  /** A click on a row, or Enter or Space with the keyboard on it. */
  handleRowClick: (id: string, press: RowPress) => void
  /** A right-click acts on the row under it: select that row unless it already is. */
  selectForMenu: (id: string) => void
  /** Close a row that is open, or open one that is closed. */
  toggle: (id: string) => void
}

const byId = <Item extends { id: string }>(items: readonly Item[]): Map<string, Item> =>
  new Map(items.map((item) => [item.id, item]))

/**
 * The outline of the project for the left panel: read from the engine once, for every section
 * that lists rows. The rows of a side select as one list, in the order shown, so a Shift-click
 * reaches from a row of Bins down into Not in a bin: there is one row a Shift-click reaches back
 * to for the whole panel, held here.
 *
 * Both sides of the project are listed at all times, and one is worked on (`useBaseplateWork`).
 * Nothing here asks which: a row only selects, and the engine starts work on baseplates for a
 * baseplate or the drawer and ends it for a bin or what is in one. A selection is of one side, so
 * a click with Shift, Cmd or Ctrl on a row of the other side has nothing to add to or reach from
 * and selects that row alone, as a plain click does.
 *
 * Which rows are closed is `useOutlineOpen`'s. Nothing here changes it but a row's own triangle
 * or key. A command that puts the keyboard on a row that does not show, or types a name in it,
 * opens the rows it is under (`focusRow`, `startRenaming`), by the rows this gives the store.
 */
export function useOutline(): OutlineState {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const printBed = usePrintBed()

  // Re-read engine data on any mutation (tick). What is selected is not part of it: the outline
  // is not worked out again for a click.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => engine?.getAllGroups() ?? [], [engine, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shapes = useMemo(() => engine?.getAllShapes() ?? [], [engine, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const patterns = useMemo(() => engine?.getPatterns() ?? [], [engine, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const itemGroups = useMemo(() => engine?.getItemGroups() ?? [], [engine, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const baseplates = useMemo(() => engine?.getAllBaseplates() ?? [], [engine, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const drawer = useMemo(() => engine?.getDrawer() ?? null, [engine, tick])
  const hasDrawer = drawer !== null
  const binGroups = useMemo(() => groups.filter(isBinGroup), [groups])

  const lookups = useMemo(
    () => ({
      baseplates: byId(baseplates),
      bins: byId(binGroups),
      shapes: byId(shapes),
      patterns: byId(patterns),
      itemGroups: byId(itemGroups)
    }),
    [baseplates, binGroups, shapes, patterns, itemGroups]
  )

  const closed = useOutlineOpen((state) => state.closed)
  const toggleRow = useOutlineOpen((state) => state.toggle)
  const outline = useMemo(
    () => buildOutline({ groups, shapes, patterns, itemGroups, baseplates, hasDrawer }, closed),
    [groups, shapes, patterns, itemGroups, baseplates, hasDrawer, closed]
  )

  // For a command that puts the keyboard on a row that does not show (`focusRow`): which rows
  // it is under, by the outline as it is when the command asks.
  const outlineRef = useRef(outline)
  useEffect(() => {
    outlineRef.current = outline
  }, [outline])
  useEffect(() => {
    useOutlineOpen.setState({ rowsOver: (id) => rowsOver(outlineRef.current, id) })
    return () => useOutlineOpen.setState({ rowsOver: null })
  }, [])

  const { membersOf, outside } = useMemo(() => {
    const index = indexItemGroups({ shapes, groups, patterns })
    return {
      membersOf: new Map(itemGroups.map(({ id }) => [id, index.membersOf(id)])),
      outside: outsideItemGroupsBin(shapes, index.groupOf)
    }
  }, [shapes, groups, patterns, itemGroups])
  const { isGroupSelected, isSelected, holdsSelection } = useMemo(() => {
    const selected = new Set(selectedIds)
    const isGroupSelected = (id: string): boolean =>
      membersOf.get(id)!.every((member) => selected.has(member))
    const isSelected = (id: string): boolean =>
      membersOf.has(id) ? isGroupSelected(id) : selected.has(id)
    const holdsSelection = closedOverSelection(outline, selectedIds, isSelected)
    return { isGroupSelected, isSelected, holdsSelection }
  }, [selectedIds, membersOf, outline])
  /** These rows, with the members of a group in place of its own. */
  const itemsOf = (rows: string[]): string[] => [
    ...new Set(rows.flatMap((id) => membersOf.get(id) ?? [id]))
  ]

  // Clicking rows selects as in a file manager. A group's row stands for all of its members, and
  // a member's row for that member alone. Shift reaches along the rows that show, by the rule in
  // `shiftRange`.
  const anchorRef = useRef<string | null>(null)
  const handleRowClick = (id: string, press: RowPress): void => {
    const row = outline.byId.get(id)
    if (!engine || !row) return
    if (row.kind === 'drawer') {
      // Alone whatever keys are held: the drawer is never selected with anything else.
      anchorRef.current = id
      engine.select([DRAWER_ID])
      return
    }
    const { shift, toggle } = pressModifiers(press)
    const side = sideOfKind(row.kind)
    // What the click adds to, removes from or reaches back to: what is selected of the clicked
    // row's side (`keptForClick`). A selection of the other side is not kept, and neither is the
    // drawer.
    const selected = [...selectedIds, ...[...membersOf.keys()].filter(isGroupSelected)].filter(
      (item) => keptForClick(outline, side, item)
    )
    // The selection can change on the canvas between clicks. A row that is no longer selected is
    // not where the person last was: reach back from the last selected item with a row instead,
    // shown or under a closed row.
    const anchor =
      anchorRef.current !== null && selected.includes(anchorRef.current)
        ? anchorRef.current
        : (selected.filter((item) => outline.byId.has(item)).at(-1) ?? null)
    const next = selectionAfterClick({
      order: shownOrder(outline, side),
      selected,
      clicked: id,
      anchor,
      shift,
      toggle,
      rangeOf: (from, to) => shiftRange(outline, from, to)
    })
    anchorRef.current = next.anchor
    // Baseplates are selected as listed: nothing goes with one that is not listed itself.
    if (side === 'baseplates') {
      engine.select(next.selected)
      return
    }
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
    const selected = selectedIds.includes(id) || (binId != null && selectedIds.includes(binId))
    if (!selected) engine?.select([id])
  }

  // What is wrong with an item is a warning on its row, never a block: a baseplate that covers
  // part of another, a bin that does not fit the person's print bed, a pattern whose copies reach
  // outside their bin or overlap, a pocket that comes too close to its bin's wall, and a pocket in
  // no bin.
  const overlapping = useMemo(
    () => overlappingBaseplates(baseplates, engine?.getGridConfig().size ?? 1),
    [engine, baseplates]
  )
  const patternIssues = useMemo(
    () => (engine ? enginePatternWarnings(engine) : new Map<string, never>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, shapes, groups, patterns]
  )
  const warnings = useMemo(() => {
    const found = new Map<string, string>()
    const { bins } = lookups
    for (const id of overlapping) found.set(id, BASEPLATE_OVERLAP_TEXT)
    if (printBed) {
      for (const id of tooBigBinIds(binGroups, gridfinity, printBed)) {
        const footprint = binFootprint(bins.get(id)!.metadata, gridfinity)
        found.set(id, sentence(tooBigText(footprint, printBed)))
      }
    }
    for (const [id, issues] of patternIssues) {
      if (issues.length > 0) found.set(id, issues.map(patternWarningText).join(' '))
    }
    for (const shape of shapes) {
      if (isLoosePocket(shape)) {
        found.set(shape.id, outside.has(shape.id) ? OUTSIDE_GROUPS_BIN_TEXT : LOOSE_POCKET_TEXT)
        continue
      }
      const bin = bins.get(shape.groupId ?? '')
      const issue = bin && shapeWallIssue(bin, shape, gridfinity)
      if (issue) found.set(shape.id, sentence(wallIssueText(issue)))
    }
    return found
  }, [lookups, binGroups, shapes, outside, patternIssues, overlapping, gridfinity, printBed])

  // The first row that is marked, selected or closed over the selection, top to bottom.
  const firstMarked = useMemo(
    () => shownRows(outline).find(({ id }) => isSelected(id) || holdsSelection.has(id))?.id ?? null,
    [outline, isSelected, holdsSelection]
  )
  useShowSelectedRow(selectedIds, firstMarked)

  return {
    engine,
    renamingId,
    outline,
    drawer,
    ...lookups,
    membersOf,
    warnings,
    isSelected,
    holdsSelection,
    handleRowClick,
    selectForMenu,
    toggle: toggleRow
  }
}
