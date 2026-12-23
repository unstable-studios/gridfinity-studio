import { Fragment, useMemo, useRef, useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { allCheckedState } from '@/lib/export-plan'
import { GridPicker } from '@/components/ui/grid-picker'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { selectionAfterClick } from '@/lib/list-selection'
import NameField from './NameField'
import EditContextMenu from './EditContextMenu'
import PlatesPanel from './PlatesPanel'
import PocketLibraryFields from './PocketLibraryFields'
import { useRenaming } from '@/hooks/useEditCommands'
import { storedName } from '@/lib/item-name'
import { patternCounts, patternLabel, patternLevelsByRoot } from '@/lib/pattern-tree'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { patternWarningText } from '@/lib/pattern-warnings'
import { shapeWallIssue, wallIssueText, type WallIssue } from '@/lib/wall-clearance'
import { usePrintBed } from '@/hooks/usePrintBed'
import { TOO_BIG_TEXT, binTooBig, tooBigBinIds } from '@/lib/print-bed'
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
import type { BinMetadata } from '@/layout-engine'
import { useExport } from '@/hooks/useExport'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../shared/types/project'
import { tooLargeToBuild } from '../../../shared/bin-limits'

export default function Sidebar(): React.JSX.Element {
  const { mode } = useAppMode()
  const { sidebarRef } = useLayoutEngineContext()

  return (
    <aside
      ref={sidebarRef}
      // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
      className="absolute top-3 left-3 bottom-3 z-30 w-64 rounded-xl border border-zinc-300/60 bg-white/90 py-4 pl-4 pr-2 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90 panel-scroll"
    >
      {mode === 'layout' ? <LayoutSidebar /> : <PreviewSidebar />}
    </aside>
  )
}

// ─── Layout Sidebar ─────────────────────────────────────────

/** A row while its name is being typed: the same size as the row it replaces. */
const RENAME_ROW_CLASS = 'px-2 py-1 text-xs'

/** "leaves a thin wall" -> "Leaves a thin wall." */
function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

/** A row's indent for its depth in the tree. */
function treeIndent(depth: number): React.CSSProperties | undefined {
  return depth === 0 ? undefined : { paddingLeft: `${0.5 + depth * 0.75}rem` }
}

/** A row in the bin or shape list. `select-none` keeps a Shift-click from selecting text. */
function listRowClass(isSelected: boolean): string {
  return `w-full select-none rounded px-2 py-1 text-left text-xs transition-colors ${
    isSelected
      ? 'bg-blue-600 text-white'
      : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
  }`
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
  // bins first, so a Shift-click can reach from a bin down into the shapes.
  const listAnchorRef = useRef<string | null>(null)
  const handleRowClick = (id: string, e: React.MouseEvent): void => {
    if (!engine) return
    const next = selectionAfterClick({
      order: [
        ...binGroups.map((g) => g.id),
        ...shapes.flatMap((sh) => [...(patternLevels.get(sh.id) ?? []).map((p) => p.id), sh.id])
      ],
      selected: selectedIds,
      clicked: id,
      anchor: listAnchorRef.current,
      shift: e.shiftKey,
      toggle: e.metaKey || e.ctrlKey
    })
    listAnchorRef.current = next.anchor
    // A shape in a selected bin comes along with the bin. Selecting both would move it twice.
    const picked = new Set(next.selected)
    const inPickedBin = new Set(
      shapes.filter((sh) => sh.groupId !== null && picked.has(sh.groupId)).map((sh) => sh.id)
    )
    engine.select(next.selected.filter((selectedId) => !inPickedBin.has(selectedId)))
  }

  // The row being renamed in place, after a double-click.
  const renamingId = useRenaming((state) => state.id)
  const setRenamingId = (id: string | null): void => useRenaming.setState({ id })
  /** A right-click acts on the row under it: select that row unless it already is. */
  const selectForMenu = (id: string): void => {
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

  const libraryOpen = usePocketLibrary((s) => s.open)

  const [addBinState, setAddBinSection] = useState(addBinSection)

  const handleAddBin = (widthUnits: number, depthUnits: number): void => {
    if (!engine) return
    const place = placeForNewBin(binGroups, widthUnits, depthUnits, baseUnit)
    addBin(engine, { ...place, widthUnits, depthUnits }, baseUnit, newBinDefaults(gridfinity))
    // Someone adding bins from the grid wants it to stay there for the next one.
    setAddBinSection(noteAddBinUsed())
  }

  return (
    <div className="space-y-4">
      <ProjectNameHeader />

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
              {binGroups.map((group) => {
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
                    data-bin-row={group.id}
                    aria-pressed={isSelected}
                    className={listRowClass(isSelected)}
                    onClick={(e) => handleRowClick(group.id, e)}
                    onDoubleClick={() => setRenamingId(group.id)}
                    onContextMenu={() => selectForMenu(group.id)}
                  >
                    <span className="font-medium">{storedName(meta) ?? 'Bin'}</span>
                    {tooBig.has(group.id) && (
                      <span
                        className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
                        title={sentence(TOO_BIG_TEXT)}
                      >
                        <span aria-hidden="true">⚠</span>
                        <span className="sr-only">, {sentence(TOO_BIG_TEXT)}</span>
                      </span>
                    )}
                    <span className="ml-2 opacity-60">
                      {meta.widthUnits}×{meta.depthUnits} ({meta.heightUnits}u
                      {meta.hollow === true && ', hollow'})
                    </span>
                  </button>
                )
              })}
            </div>
          </EditContextMenu>
        </SidebarSection>
      )}

      {/* Shape list */}
      {shapes.length > 0 && (
        <SidebarSection title={`Shapes (${shapes.length})`}>
          <EditContextMenu>
            <div className="space-y-0.5">
              {shapes.map((shape) => {
                const isSelected = selectedIds.includes(shape.id)
                const levels = patternLevels.get(shape.id) ?? []
                if (renamingId === shape.id) {
                  return (
                    <NameField
                      key={shape.id}
                      autoFocus
                      aria-label="Shape name"
                      className={RENAME_ROW_CLASS}
                      value={storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
                      onRename={(name) => renameShape(shape.id, name)}
                      onDone={() => setRenamingId(null)}
                    />
                  )
                }
                const row = (
                  <button
                    key={shape.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={listRowClass(isSelected)}
                    style={treeIndent(levels.length)}
                    onClick={(e) => handleRowClick(shape.id, e)}
                    onDoubleClick={() => setRenamingId(shape.id)}
                    onContextMenu={() => selectForMenu(shape.id)}
                  >
                    <span className="font-medium">
                      {storedName(shape.metadata) ?? shapeTypeLabel(shape.type)}
                    </span>
                    <span className="ml-2 opacity-60">{shapeTypeLabel(shape.type)}</span>
                    {wallIssues.has(shape.id) && (
                      <span
                        className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
                        title={sentence(wallIssueText(wallIssues.get(shape.id)!))}
                      >
                        <span aria-hidden="true">⚠</span>
                        <span className="sr-only">
                          , {sentence(wallIssueText(wallIssues.get(shape.id)!))}
                        </span>
                      </span>
                    )}
                  </button>
                )
                if (levels.length === 0) return row
                // A pattern's levels, outermost first, then its source.
                return (
                  <Fragment key={shape.id}>
                    {levels.map((pattern, depth) => {
                      const patternSelected = selectedIds.includes(pattern.id)
                      const issues = patternIssues.get(pattern.id)
                      const issueText = issues?.map(patternWarningText).join(' ')
                      return (
                        <button
                          key={pattern.id}
                          type="button"
                          aria-pressed={patternSelected}
                          className={listRowClass(patternSelected)}
                          style={treeIndent(depth)}
                          onClick={(e) => handleRowClick(pattern.id, e)}
                          onContextMenu={() => selectForMenu(pattern.id)}
                        >
                          <span className="font-medium">{patternLabel(pattern)}</span>
                          <span className="ml-2 opacity-60">{patternCounts(pattern)}</span>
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
                    })}
                    {row}
                  </Fragment>
                )
              })}
            </div>
          </EditContextMenu>
        </SidebarSection>
      )}
    </div>
  )
}

// ─── Preview Sidebar ────────────────────────────────────────

function PreviewSidebar(): React.JSX.Element {
  const bakeResults = useProject((s) => s.bakeResults)
  const bakeStatus = useProject((s) => s.bakeStatus)
  const { bins, chosen, setChecked, setAllChecked, view, plates } = useExport()
  const checkedIds = new Set(chosen.map((bin) => bin.id))

  const totalBins = bins.length
  const tooLarge = chosen.filter((b) => tooLargeToBuild(b.metadata))
  const anyError = chosen.some(
    (b) => bakeStatus.get(b.id) === 'error' && !tooLargeToBuild(b.metadata)
  )
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const printBed = usePrintBed()
  // The plates name the bins that don't fit themselves.
  const platesShown = view === 'plates' && plates !== null
  const warnings = useMemo(
    () =>
      chosen.flatMap((bin) => [
        ...(!platesShown && binTooBig(bin.metadata, gridfinity, printBed)
          ? [`${storedName(bin.metadata) ?? 'Bin'} is ${TOO_BIG_TEXT}.`]
          : []),
        ...(bakeResults.get(bin.id)?.warnings ?? [])
      ]),
    [bakeResults, chosen, gridfinity, platesShown, printBed]
  )

  return (
    <div className="space-y-4">
      <ProjectNameHeader />

      {totalBins > 0 && <PlatesPanel />}

      <SidebarSection title={`Bins (${totalBins})`}>
        {totalBins === 0 ? (
          <p className="text-xs text-zinc-500">No bins yet. Add one in Design.</p>
        ) : (
          <div className="space-y-1">
            {totalBins > 1 && (
              <label className="flex select-none items-center gap-2 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400">
                <Checkbox
                  checked={allCheckedState(chosen.length, totalBins)}
                  onCheckedChange={(checked) => setAllChecked(checked === true)}
                />
                All bins
              </label>
            )}
            {bins.map((bin) => {
              const status = bakeStatus.get(bin.id) ?? 'baking'
              const meta = bin.metadata as BinMetadata
              const name = storedName(meta) ?? 'Bin'
              const pip =
                status === 'ready'
                  ? { color: 'text-emerald-700 dark:text-emerald-500', label: '● Ready' }
                  : status === 'error'
                    ? {
                        color: 'text-red-700 dark:text-red-400',
                        label: tooLargeToBuild(meta) ? '⚠ Too large' : '⚠ Failed'
                      }
                    : {
                        color: 'text-amber-700 dark:text-amber-500 animate-pulse',
                        label: '◌ Building…'
                      }
              return (
                <label
                  key={bin.id}
                  className="flex w-full select-none items-center gap-2 rounded-md bg-zinc-100/60 px-2 py-1.5 text-zinc-800 transition-colors hover:bg-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {totalBins > 1 && (
                    <Checkbox
                      aria-label={`Export ${name}`}
                      checked={checkedIds.has(bin.id)}
                      onCheckedChange={(checked) => setChecked(bin.id, checked === true)}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{name}</p>
                    <p className="text-[10px] text-zinc-500">
                      {meta.widthUnits}×{meta.depthUnits} ({meta.heightUnits}u)
                    </p>
                  </div>
                  <span className={`text-[10px] ${pip.color}`}>{pip.label}</span>
                </label>
              )
            })}
          </div>
        )}
      </SidebarSection>

      {tooLarge.length > 0 && (
        <p className="text-[10px] text-red-700 dark:text-red-400">
          {tooLarge.length === 1
            ? `${storedName(tooLarge[0].metadata) ?? 'Bin'} is too large to build. Split it in Design, or make it smaller.`
            : `${tooLarge.length} bins are too large to build. Split them in Design, or make them smaller.`}
        </p>
      )}

      {anyError && (
        <p className="text-[10px] text-red-700 dark:text-red-400">
          Couldn’t build one or more bins. Edit them in Design to try again.
        </p>
      )}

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
