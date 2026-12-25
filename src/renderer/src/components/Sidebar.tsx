import { useMemo, useRef, useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { allCheckedState } from '@/lib/export-plan'
import { GridPicker } from '@/components/ui/grid-picker'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { selectionAfterClick } from '@/lib/list-selection'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import NameField from './NameField'
import EditContextMenu from './EditContextMenu'
import BaseplateSidebar from './BaseplateSidebar'
import PlatesPanel from './PlatesPanel'
import PocketLibraryFields from './PocketLibraryFields'
import { useRenaming } from '@/hooks/useEditCommands'
import { storedName } from '@/lib/item-name'
import { buildProblems, cannotBuild } from '@/lib/build-limit'
import { itemLabel, itemNoun } from '@/lib/export-items'
import type { ExportItem } from '@/lib/export-items'
import {
  LOOSE_POCKET_TEXT,
  OUTSIDE_GROUPS_BIN_TEXT,
  isLoosePocket,
  loosePocketsText
} from '@/lib/loose-pockets'
import {
  itemGroupCount,
  itemGroupLabel,
  listSections,
  outsideItemGroupsBin
} from '@/lib/item-group-commands'
import type { ListSection } from '@/lib/item-group-commands'
import { indexItemGroups } from '@/layout-engine/item-groups'
import type { LayoutGroup, LayoutItemGroup, LayoutShape } from '@/layout-engine/types'
import { patternCounts, patternLabel, patternLevelsByRoot } from '@/lib/pattern-tree'
import { enginePatternLayout, enginePatternWarnings } from '@/lib/pattern-edits'
import { patternWarningText } from '@/lib/pattern-warnings'
import { shapeWallIssue, wallIssueText, type WallIssue } from '@/lib/wall-clearance'
import { usePrintBed } from '@/hooks/usePrintBed'
import { binFootprint, fitsBed, tooBigBinIds, tooBigText } from '@/lib/print-bed'
import { addBin, placeForNewBin } from '@/lib/new-bin'
import {
  addBinSection,
  addBinSectionOpen,
  chooseAddBinOpen,
  noteAddBinUsed
} from '@/lib/add-bin-section'
import { useProject } from '@/hooks/useProject'
import { usePocketLibrary } from '@/hooks/usePocketLibrary'
import { useProjectName } from '@/hooks/useProjectName'
import { useAppMode } from '@/hooks/useAppMode'
import {
  useLayoutEngine,
  useLayoutEngineContext,
  useEngineState,
  isBinGroup
} from '@/layout-engine'
import { loosePocketCount } from '../../../shared/patterns'
import type { BinMetadata } from '@/layout-engine'
import { useExport } from '@/hooks/useExport'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../shared/types/project'

export default function Sidebar(): React.JSX.Element {
  const { mode, activeTool } = useAppMode()
  const { sidebarRef } = useLayoutEngineContext()

  return (
    <aside
      ref={sidebarRef}
      // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
      className="absolute top-3 left-3 bottom-3 z-30 w-64 rounded-xl border border-zinc-300/60 bg-white/90 py-4 pl-4 pr-2 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90 panel-scroll"
    >
      <ProjectNameHeader />
      {mode === 'review' ? (
        <PreviewSidebar />
      ) : activeTool === 'baseplate' ? (
        <BaseplateSidebar />
      ) : (
        <LayoutSidebar />
      )}
    </aside>
  )
}

// ─── Layout Sidebar ─────────────────────────────────────────

/** "leaves a thin wall" -> "Leaves a thin wall." */
function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

/** A row's indent for its depth in the tree. */
function treeIndent(depth: number): React.CSSProperties | undefined {
  return depth === 0 ? undefined : { paddingLeft: `${0.5 + depth * 0.75}rem` }
}

function LayoutSidebar(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const project = useProject((s) => s.project)
  const baseUnit = project?.gridfinity.baseUnit ?? 42

  // Re-read engine data on any mutation (tick) or selection change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => engine?.getAllGroups() ?? [], [engine, selectedIds, tick])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shapes = useMemo(() => engine?.getAllShapes() ?? [], [engine, selectedIds, tick])
  const binGroups = useMemo(() => groups.filter(isBinGroup), [groups])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const patterns = useMemo(() => engine?.getPatterns() ?? [], [engine, tick])
  // The levels of each pattern, listed above its source.
  const patternLevels = useMemo(
    () => patternLevelsByRoot({ shapes, groups, patterns }),
    [shapes, groups, patterns]
  )
  // Patterns whose copies reach outside their bin or overlap. A warning, never a block.
  const patternIssues = useMemo(
    () => (engine ? enginePatternWarnings(engine) : new Map<string, never>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, shapes, groups, patterns]
  )

  // Item groups (spec 016): a group's row, and its members under it, in the list they are in.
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

  // Shapes that come too close to their bin's wall. A warning, never a block.
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const wallIssues = useMemo(() => {
    const found = new Map<string, WallIssue>()
    for (const shape of shapes) {
      const bin = binGroups.find((group) => group.id === shape.groupId)
      const issue = bin && shapeWallIssue(bin, shape, gridfinity)
      if (issue) found.set(shape.id, issue)
    }
    return found
  }, [shapes, binGroups, gridfinity])

  // Bins that do not fit the person's print bed. A warning, never a block.
  const printBed = usePrintBed()
  const tooBig = useMemo(
    () => new Set(tooBigBinIds(binGroups, gridfinity, printBed)),
    [binGroups, gridfinity, printBed]
  )

  // Clicking rows in the two lists selects as in a file manager. The lists count as one,
  // bins first, so a Shift-click can reach from a bin down into the shapes. A group's row
  // stands for all of its members, and a member's row for that member alone.
  const listAnchorRef = useRef<string | null>(null)
  const handleRowClick = (id: string, e: React.MouseEvent): void => {
    if (!engine) return
    const toggle = e.metaKey || e.ctrlKey
    const next = selectionAfterClick({
      order: [...binSections, ...shapeSections].flatMap(({ itemGroup, items }) => [
        ...(itemGroup ? [itemGroup.id] : []),
        ...items.flatMap(({ id }) => [...(patternLevels.get(id) ?? []).map((p) => p.id), id])
      ]),
      selected: [...selectedIds, ...[...membersOf.keys()].filter(isGroupSelected)],
      clicked: id,
      anchor: listAnchorRef.current,
      shift: e.shiftKey,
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

  // The row being renamed in place, after a double-click.
  const renamingId = useRenaming((state) => state.id)
  const setRenamingId = (id: string | null): void => useRenaming.setState({ id })
  /** A right-click acts on the row under it: select that row unless it already is. */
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
  const renameGroup = (id: string, name: string): void => {
    const group = engine?.getGroup(id)
    if (group) engine?.updateGroup(id, { metadata: { ...group.metadata, name } })
  }
  const renameShape = (id: string, name: string): void => {
    const shape = engine?.getShape(id)
    if (shape) engine?.updateShape(id, { metadata: { ...shape.metadata, name } })
  }

  /** The row of an item group, above those of its members. */
  const itemGroupRow = (itemGroup: LayoutItemGroup): React.JSX.Element => {
    const { id } = itemGroup
    if (renamingId === id) {
      return (
        <NameField
          key={id}
          autoFocus
          aria-label="Group name"
          className={RENAME_ROW_CLASS}
          value={itemGroupLabel(itemGroup)}
          onRename={(name) => engine?.renameItemGroup(id, name)}
          onDone={() => setRenamingId(null)}
        />
      )
    }
    const isSelected = isGroupSelected(id)
    return (
      <button
        key={id}
        type="button"
        data-row={id}
        aria-pressed={isSelected}
        className={listRowClass(isSelected)}
        onClick={(e) => handleRowClick(id, e)}
        onDoubleClick={() => setRenamingId(id)}
        onContextMenu={() => selectForMenu(id)}
      >
        <span className="font-medium">{itemGroupLabel(itemGroup)}</span>{' '}
        <span className="ml-1 opacity-60">
          {itemGroupCount(itemGroup, membersOf.get(id)!.length)}
        </span>
      </button>
    )
  }

  /** The row of a bin, `depth` steps into the tree. */
  const binRow = (group: LayoutGroup, depth: number): React.JSX.Element => {
    const meta = group.metadata as BinMetadata
    const isSelected = selectedIds.includes(group.id)
    if (renamingId === group.id) {
      return (
        <NameField
          key={group.id}
          autoFocus
          aria-label="Bin name"
          className={RENAME_ROW_CLASS}
          value={storedName(meta) ?? 'Bin'}
          onRename={(name) => renameGroup(group.id, name)}
          onDone={() => setRenamingId(null)}
        />
      )
    }
    return (
      <button
        key={group.id}
        type="button"
        data-row={group.id}
        data-bin-row={group.id}
        aria-pressed={isSelected}
        className={listRowClass(isSelected)}
        style={treeIndent(depth)}
        onClick={(e) => handleRowClick(group.id, e)}
        onDoubleClick={() => setRenamingId(group.id)}
        onContextMenu={() => selectForMenu(group.id)}
      >
        <span className="font-medium">{storedName(meta) ?? 'Bin'}</span>
        {tooBig.has(group.id) && printBed && (
          <span
            className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
            title={sentence(tooBigText(binFootprint(meta, gridfinity), printBed))}
          >
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">
              , {sentence(tooBigText(binFootprint(meta, gridfinity), printBed))}
            </span>
          </span>
        )}{' '}
        <span className="ml-1 opacity-60">
          {meta.widthUnits}×{meta.depthUnits} ({meta.heightUnits}u
          {meta.hollow === true && ', hollow'})
        </span>
      </button>
    )
  }

  /** The rows of a shape and of the patterns on it, `depth` steps into the tree. */
  const shapeRows = (shape: LayoutShape, depth: number): React.JSX.Element[] => {
    const isSelected = selectedIds.includes(shape.id)
    const levels = patternLevels.get(shape.id) ?? []
    const wallIssue = wallIssues.get(shape.id)
    const warning = isLoosePocket(shape)
      ? outside.has(shape.id)
        ? OUTSIDE_GROUPS_BIN_TEXT
        : LOOSE_POCKET_TEXT
      : wallIssue && sentence(wallIssueText(wallIssue))
    if (renamingId === shape.id) {
      return [
        <NameField
          key={shape.id}
          autoFocus
          aria-label="Shape name"
          className={RENAME_ROW_CLASS}
          value={storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
          onRename={(name) => renameShape(shape.id, name)}
          onDone={() => setRenamingId(null)}
        />
      ]
    }
    const row = (
      <button
        key={shape.id}
        type="button"
        data-row={shape.id}
        aria-pressed={isSelected}
        className={listRowClass(isSelected)}
        style={treeIndent(depth + levels.length)}
        onClick={(e) => handleRowClick(shape.id, e)}
        onDoubleClick={() => setRenamingId(shape.id)}
        onContextMenu={() => selectForMenu(shape.id)}
      >
        <span className="font-medium">
          {storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
        </span>{' '}
        <span className="ml-1 opacity-60">{shapeTypeLabel(shape.type)}</span>
        {warning && (
          <span
            className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
            title={warning}
          >
            <span aria-hidden="true">⚠</span>
            <span className="sr-only">, {warning}</span>
          </span>
        )}
      </button>
    )
    // A pattern's levels, outermost first, then its source.
    return [
      ...levels.map((pattern, level) => {
        const patternSelected = selectedIds.includes(pattern.id)
        const issues = patternIssues.get(pattern.id)
        const issueText = issues?.map(patternWarningText).join(' ')
        return (
          <button
            key={pattern.id}
            type="button"
            data-row={pattern.id}
            aria-pressed={patternSelected}
            className={listRowClass(patternSelected)}
            style={treeIndent(depth + level)}
            onClick={(e) => handleRowClick(pattern.id, e)}
            onContextMenu={() => selectForMenu(pattern.id)}
          >
            <span className="font-medium">{patternLabel(pattern)}</span>{' '}
            <span className="ml-1 opacity-60">{patternCounts(pattern)}</span>
            {issueText && (
              <span
                className={`float-right pl-2 ${patternSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
                title={issueText}
              >
                <span aria-hidden="true">⚠</span>
                <span className="sr-only">, {issueText}</span>
              </span>
            )}
          </button>
        )
      }),
      row
    ]
  }

  /**
   * The rows of a list, all side by side: a row in a fragment of its own would be drawn anew, and
   * lose the keyboard, when the items around it are grouped or deleted.
   */
  const listRows = <Item extends { id: string }>(
    sections: ListSection<Item>[],
    rowsOf: (item: Item, depth: number) => React.JSX.Element[]
  ): React.JSX.Element[] =>
    sections.flatMap(({ itemGroup, items }) => [
      ...(itemGroup ? [itemGroupRow(itemGroup)] : []),
      ...items.flatMap((item) => rowsOf(item, itemGroup ? 1 : 0))
    ])

  const libraryOpen = usePocketLibrary((s) => s.open)

  const [addBinState, setAddBinSection] = useState(addBinSection)

  const handleAddBin = (widthUnits: number, depthUnits: number): void => {
    if (!engine) return
    const { origin } = engine.getGridConfig()
    const place = placeForNewBin(binGroups, widthUnits, depthUnits, baseUnit, origin)
    addBin(engine, { ...place, widthUnits, depthUnits }, baseUnit, newBinDefaults(gridfinity))
    // Someone adding bins from the grid wants it to stay there for the next one.
    setAddBinSection(noteAddBinUsed())
  }

  return (
    <div className="space-y-4">
      {/* Bin creation */}
      <SidebarSection
        title="Add bin"
        open={addBinSectionOpen(addBinState, binGroups.length)}
        onOpenChange={(open) => setAddBinSection(chooseAddBinOpen(open))}
      >
        <GridPicker onChange={handleAddBin} />
      </SidebarSection>

      <SidebarSection
        title="Pocket library"
        open={libraryOpen}
        onOpenChange={(open) => usePocketLibrary.setState({ open })}
      >
        <PocketLibraryFields />
      </SidebarSection>

      {/* Bin list */}
      {binGroups.length > 0 && (
        <SidebarSection title={`Bins (${binGroups.length})`}>
          <EditContextMenu>
            <div className="space-y-0.5">
              {listRows(binSections, (group, depth) => [binRow(group, depth)])}
            </div>
          </EditContextMenu>
        </SidebarSection>
      )}

      {/* Shape list */}
      {shapes.length > 0 && (
        <SidebarSection title={`Shapes (${shapes.length})`}>
          <EditContextMenu>
            <div className="space-y-0.5">{listRows(shapeSections, shapeRows)}</div>
          </EditContextMenu>
        </SidebarSection>
      )}
    </div>
  )
}

// ─── Preview Sidebar ────────────────────────────────────────

function PreviewSidebar(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  const bakeResults = useProject((s) => s.bakeResults)
  const bakeStatus = useProject((s) => s.bakeStatus)
  const bakeReasons = useProject((s) => s.bakeReasons)
  const { items, chosen, view, plates } = useExport()
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const bins = items.filter((item) => item.kind === 'bin')
  const baseplates = items.filter((item) => item.kind === 'baseplate')

  const problems = buildProblems(chosen, baseUnit, bakeStatus, bakeReasons)
  const printBed = usePrintBed()
  // The plates name what doesn't fit themselves.
  const platesShown = view === 'plates' && plates !== null
  const loose = useMemo(
    () => loosePocketsText(engine ? loosePocketCount(enginePatternLayout(engine)) : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, tick]
  )
  const warnings = useMemo(
    () =>
      chosen.flatMap((item) => [
        ...(!platesShown && printBed && !fitsBed(item.footprint, printBed)
          ? [`${itemLabel(item)} is ${tooBigText(item.footprint, printBed)}.`]
          : []),
        ...(bakeResults.get(item.id)?.warnings ?? [])
      ]),
    [bakeResults, chosen, platesShown, printBed]
  )

  return (
    <div className="space-y-4">
      {items.length > 0 && <PlatesPanel />}

      {(bins.length > 0 || baseplates.length === 0) && (
        <SidebarSection title={`Bins (${bins.length})`}>
          {bins.length === 0 ? (
            <p className="text-xs text-zinc-500">No bins yet. Add one in Design.</p>
          ) : (
            <ExportList items={bins} />
          )}
        </SidebarSection>
      )}

      {baseplates.length > 0 && (
        <SidebarSection title={`Baseplates (${baseplates.length})`}>
          <ExportList items={baseplates} />
        </SidebarSection>
      )}

      {problems.map((problem, i) => (
        <p key={i} className="text-[10px] text-red-700 dark:text-red-400">
          {problem}
        </p>
      ))}

      {loose && <p className="text-[10px] text-amber-700 dark:text-amber-500">{loose}</p>}

      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-500">
          {warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The bins, or the baseplates: how each build is going, and a checkbox to export it. */
function ExportList({ items }: { items: ExportItem[] }): React.JSX.Element {
  const bakeStatus = useProject((s) => s.bakeStatus)
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { items: all, chosen, setChecked, setAllChecked } = useExport()
  const checkedIds = new Set(chosen.map((item) => item.id))
  const { kind } = items[0]
  const checked = items.filter((item) => checkedIds.has(item.id)).length

  return (
    <div className="space-y-1">
      {items.length > 1 && (
        <label className="flex select-none items-center gap-2 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400">
          <Checkbox
            checked={allCheckedState(checked, items.length)}
            onCheckedChange={(to) => setAllChecked(kind, to === true)}
          />
          All {itemNoun(items)}
        </label>
      )}
      {items.map((item) => {
        const status = bakeStatus.get(item.id) ?? 'baking'
        const name = itemLabel(item)
        const pip =
          status === 'ready'
            ? { color: 'text-emerald-700 dark:text-emerald-500', label: '● Ready' }
            : status === 'error'
              ? {
                  color: 'text-red-700 dark:text-red-400',
                  label:
                    cannotBuild(item.kind, item, baseUnit) === 'too-large'
                      ? '⚠ Too large'
                      : '⚠ Failed'
                }
              : {
                  color: 'text-amber-700 dark:text-amber-500 animate-pulse',
                  label: '◌ Building…'
                }
        return (
          <label
            key={item.id}
            className="flex w-full select-none items-center gap-2 rounded-md bg-zinc-100/60 px-2 py-1.5 text-zinc-800 transition-colors hover:bg-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {all.length > 1 && (
              <Checkbox
                aria-label={`Export ${name}`}
                checked={checkedIds.has(item.id)}
                onCheckedChange={(to) => setChecked(item.id, to === true)}
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{name}</p>
              <p className="text-[10px] text-zinc-500">
                {item.widthUnits}×{item.depthUnits}
                {item.heightUnits !== undefined && ` (${item.heightUnits}u)`}
              </p>
            </div>
            <span className={`text-[10px] ${pip.color}`}>{pip.label}</span>
          </label>
        )
      })}
    </div>
  )
}

// ─── Shared components ──────────────────────────────────────

function ProjectNameHeader(): React.JSX.Element {
  const name = useProjectName()

  return (
    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3 truncate">{name}</p>
  )
}

/**
 * A titled part of the sidebar. With `open` and `onOpenChange` its title is a button that
 * shows and hides what is in it.
 */
export function SidebarSection({
  title,
  open,
  onOpenChange,
  children
}: {
  title: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  const titleClass =
    'text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400'
  if (open === undefined || !onOpenChange) {
    return (
      <div>
        <p className={`${titleClass} mb-2`}>{title}</p>
        {children}
      </div>
    )
  }

  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className={`${titleClass} -my-1 flex w-full items-center justify-between rounded py-1 text-left outline-none hover:text-zinc-700 focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:text-zinc-200 ${open ? 'mb-2' : ''}`}
      >
        {title}
        <Chevron className="size-3.5" aria-hidden />
      </button>
      {open && children}
    </div>
  )
}
