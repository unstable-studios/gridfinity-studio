import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import { Switch } from '@/components/ui/switch'
import { GridPicker } from '@/components/ui/grid-picker'
import { typedReach } from '../../../shared/file-limits'
import { NumericInput } from '@/components/ui/numeric-input'
import type { NumericChange } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import ArrangeControls from './ArrangeControls'
import NameField from './NameField'
import BaseplateProperties from './BaseplateProperties'
import { FieldNote } from './FieldNote'
import { SidebarSection } from './Sidebar'
import { SplitControls } from './SplitControls'
import { ShapeSizeFields } from './ShapeSizeFields'
import { DividerFields } from './DividerFields'
import { ReferencePointPicker } from './ReferencePointPicker'
import { PatternProperties } from './PatternFields'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { canPlaceCuts } from '@/lib/split-cuts'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { storedName } from '@/lib/item-name'
import { shapeWallIssue, wallIssueText } from '@/lib/wall-clearance'
import { looseSelectionText } from '@/lib/loose-pockets'
import {
  itemGroupCount,
  itemGroupLabel,
  looseInItsGroup,
  selectedItemGroup
} from '@/lib/item-group-commands'
import {
  FLOOR_ISSUES,
  binFloorWarnings,
  floorFix,
  floorIssue,
  floorIssueText
} from '@/lib/pocket-floor'
import { focusRow } from '@/lib/focus-row'
import { bedSizeText, binFootprint, binTooBig, tooBigText } from '@/lib/print-bed'
import { removeItems } from '@/lib/remove-items'
import { updateBin } from '@/lib/bin-update'
import { depthAdjuster, shapeAutoDepth, shapeRoom, storedPocketDepth } from '@/lib/pocket-depth'
import { EDGE_SIZE } from '@/lib/fit-edges'
import { edgeAdjuster, storedPocketEdge, type EdgeStyle } from '@/lib/pocket-edge'
import { autoPocketDepth } from '@/lib/pocket-holes'
import { positionAdjuster, shownPositions } from '@/lib/position-adjuster'
import {
  BINS_ONLY_NOTE,
  DEPTH_NOTE,
  LOOSE_PATTERNS_NOTE,
  PATTERNS_NOTE,
  SHAPES_ONLY_NOTE,
  editedValue,
  fieldReach,
  selectionTitle,
  shared
} from '@/lib/selection-fields'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { selectionBlocks, wholeBlocks } from '@/layout-engine/item-blocks'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import type { PositionFrame } from '@/layout-engine/position-frame'
import { usePositionFrame } from '@/hooks/usePositionFrame'
import { usePrintBed } from '@/hooks/usePrintBed'
import { JOIN_KEY, useJoinCommand } from '@/hooks/useJoinBins'
import { MOD_KEY } from '@/lib/platform'
import { useProject } from '@/hooks/useProject'
import { useAppMode } from '@/hooks/useAppMode'
import {
  useLayoutEngine,
  useLayoutEngineContext,
  useEngineState,
  isBinGroup
} from '@/layout-engine'
import type { BinMetadata, LayoutEngine, LayoutGroup, LayoutShape } from '@/layout-engine'
import { isDivider } from '@/layout-engine/types'
import type { LayoutBaseplate, LayoutItemGroup, LayoutPattern } from '@/layout-engine/types'
import { computeDefaultPocketDepth, DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import type { GridfinityConfig } from '../../../shared/types/project'
import {
  BIN_AREA_LIMIT_TEXT,
  BIN_HEIGHT_LIMIT_TEXT,
  BIN_LIMITS,
  limitBinUnits,
  type BinSizeKey
} from '../../../shared/bin-limits'
import { cutsHole } from '../../../shared/hole-parts'
import { hasRoomInside, hollowFloorZ } from '@/lib/hollow-room'

type Bin = LayoutGroup & { metadata: BinMetadata }

/** That one bin, or some, have no room inside, without the end of the sentence. */
function noRoomText(holes: string | null, one: boolean): string {
  if (!holes) return one ? 'The bin has no room inside' : 'Some bins have no room inside'
  return one
    ? `The bin is too low for a floor over its ${holes}`
    : `Some bins are too low for a floor over their ${holes}`
}

/**
 * Why Hollow can't be changed for the selected bins, or null when it can: some have pockets,
 * which a hollow bin can't have; some have dividers, which a solid bin can't have; or some
 * are too low to have room inside, over their `holes` if any are cut.
 */
function hollowLockReason(
  count: number,
  withPockets: Bin[],
  withDividers: Bin[],
  tooLow: Bin[],
  holes: string | null
): string | null {
  const one = count === 1
  if (withPockets.length > 0 && withDividers.length > 0) {
    return 'Remove the pockets and dividers from the bins that have them to change Hollow.'
  }
  if (withPockets.length > 0) {
    return one
      ? 'Remove the bin’s pockets to make it hollow.'
      : 'Remove the pockets from the bins that have them to make them hollow.'
  }
  if (withDividers.length > 0) {
    return one
      ? 'Remove the bin’s dividers to make it solid.'
      : 'Remove the dividers from the bins that have them to make them solid.'
  }
  if (tooLow.length > 0) {
    const why = noRoomText(holes, one)
    return one
      ? `${why}. Make it taller to make it hollow.`
      : `${why}. Make them taller to make them hollow.`
  }
  return null
}
/** Depth threshold (mm) below the bin's max safe depth at which we warn. */
const DEPTH_WARN_MARGIN = 2

/** How many warnings about pockets too deep for the selected bins are listed. */
const MAX_DEPTH_WARNINGS = 3

/** "leaves a thin wall" -> "Leaves a thin wall." */
function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
}

const WARNING_CLASS =
  'flex items-start gap-1 text-amber-700 dark:text-amber-400 text-[10px] leading-tight'

/** The controls in `root` that Tab reaches, in order. */
function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button, input, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled')
  )
}

/**
 * The properties of what is selected, in a panel at the right of the canvas. It opens when
 * something is selected and closes when nothing is.
 *
 * It floats over the canvas, as the sidebar does on the left, so the canvas does not move or
 * change size as it opens and closes.
 *
 * It takes no keyboard focus when it opens: whatever selected the items keeps it. When a
 * control in it goes away while it has the keyboard, the one now in its place takes it; when
 * the panel closes, focus goes back to where it was before it came into the panel, or to the
 * sidebar.
 */
export default function PropertiesSidebar(): React.JSX.Element | null {
  const { mode } = useAppMode()
  const engine = useLayoutEngine()
  const { sidebarRef } = useLayoutEngineContext()
  const { selectedIds, enteredGroup, tick } = useEngineState()

  const { bins, shapes, baseplates } = useMemo(() => {
    const picked = {
      bins: [] as Bin[],
      shapes: [] as LayoutShape[],
      // Selected only in baseplate mode, where nothing else can be.
      baseplates: [] as LayoutBaseplate[]
    }
    for (const id of selectedIds) {
      const group = engine?.getGroup(id)
      if (group && isBinGroup(group)) picked.bins.push(group)
      const shape = engine?.getShape(id)
      if (shape) picked.shapes.push(shape)
      const plate = engine?.getBaseplate(id)
      if (plate) picked.baseplates.push(plate)
    }
    return picked
    // Re-read the items on any change to them (tick).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, selectedIds, tick])
  // A pattern has properties of its own when it is all that is selected.
  const pattern = selectedIds.length === 1 ? engine?.getPattern(selectedIds[0]) : undefined
  const itemGroup = useMemo(
    () => (engine ? selectedItemGroup(engine, selectedIds) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, selectedIds, tick]
  )
  const open =
    mode === 'layout' &&
    engine !== null &&
    (bins.length + shapes.length + baseplates.length > 0 || !!pattern || itemGroup !== null)

  const panelRef = useRef<HTMLElement>(null)
  const focusRef = useRef<{ inside: boolean; index: number; before: HTMLElement | null }>({
    inside: false,
    index: 0,
    before: null
  })

  useEffect(() => {
    const onFocusIn = (e: FocusEvent): void => {
      const panel = panelRef.current
      const target = e.target
      if (!(target instanceof HTMLElement)) return
      if (panel?.contains(target)) {
        focusRef.current.inside = true
        focusRef.current.index = Math.max(0, focusables(panel).indexOf(target))
      } else {
        focusRef.current.inside = false
        focusRef.current.before = target
      }
    }
    // Focus that leaves for nowhere while its control stays, as on a click on the canvas, was
    // given up, not taken away. Chromium also reports a focused control being removed as focus
    // leaving it, before the control is gone, so whether it stayed is asked once it has.
    const onFocusOut = (e: FocusEvent): void => {
      const target = e.target
      if (e.relatedTarget !== null || !(target instanceof Node)) return
      if (!panelRef.current?.contains(target)) return
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement !== target) {
          focusRef.current.inside = false
        }
      })
    }
    // A press outside the panel gives it up too, even when that ends an edit: the text field is
    // replaced then, and would otherwise count as taken away.
    const onPointerDown = (e: PointerEvent): void => {
      if (e.target instanceof Node && !panelRef.current?.contains(e.target)) {
        focusRef.current.inside = false
      }
    }
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [])

  const lostFocus = (): boolean =>
    focusRef.current.inside &&
    (document.activeElement === null || document.activeElement === document.body)

  // A control that had the keyboard went away, as when a typed value is entered or the
  // selection changes: the control now in its place takes the keyboard.
  useEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    const observer = new MutationObserver(() => {
      if (!lostFocus()) return
      const list = focusables(panel)
      list[Math.min(focusRef.current.index, list.length - 1)]?.focus()
    })
    observer.observe(panel, { childList: true, subtree: true, attributes: true })
    return () => observer.disconnect()
  }, [open])

  // The panel closed with the keyboard in it: back to where focus was before, or the sidebar.
  useLayoutEffect(() => {
    if (open || !lostFocus()) return
    focusRef.current.inside = false
    const before = focusRef.current.before
    if (before?.isConnected && !before.matches(':disabled')) {
      before.focus()
      return
    }
    const sidebar = sidebarRef.current
    if (sidebar) focusables(sidebar)[0]?.focus()
  }, [open, sidebarRef])

  if (!open || !engine) return null
  return (
    <section
      ref={panelRef}
      aria-label="Properties"
      // Clear of the History button and the undo hint in the canvas's lower right corner.
      // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
      className="absolute top-3 right-3 z-30 max-h-[calc(100%-5.5rem)] w-64 rounded-xl border border-zinc-300/60 bg-white/90 py-4 pl-4 pr-2 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90 panel-scroll"
    >
      {pattern ? (
        <PatternPanel key={pattern.id} engine={engine} pattern={pattern} />
      ) : baseplates.length > 0 ? (
        <BaseplateProperties key={selectedIds.join(' ')} engine={engine} baseplates={baseplates} />
      ) : (
        <Properties
          // Fields keep what is being typed for the items it was typed for, never others.
          key={selectedIds.join(' ')}
          engine={engine}
          selectedIds={selectedIds}
          enteredGroup={enteredGroup}
          itemGroup={itemGroup}
          bins={bins}
          shapes={shapes}
        />
      )}
    </section>
  )
}

/** A selected pattern's settings, with the warnings about its copies. */
function PatternPanel({
  engine,
  pattern
}: {
  engine: LayoutEngine
  pattern: LayoutPattern
}): React.JSX.Element {
  return (
    <div className="space-y-4">
      <SidebarSection title="Pattern properties">
        <PatternProperties
          pattern={pattern}
          engine={engine}
          warnings={enginePatternWarnings(engine).get(pattern.id) ?? []}
        />
      </SidebarSection>
      <Button
        variant="outline"
        className="w-full text-red-500 border-red-500/30 hover:bg-red-500/10"
        onClick={() => removeItems(engine, [pattern.id])}
      >
        Delete selected
      </Button>
    </div>
  )
}

/** The name and place of the selected item group (spec 016), and why it can't be turned if so. */
function ItemGroupFields({
  engine,
  itemGroup,
  members
}: {
  engine: LayoutEngine
  itemGroup: LayoutItemGroup
  members: string[]
}): React.JSX.Element {
  const hasPattern = members.some((id) => engine.getPattern(id))
  return (
    <SidebarSection title="Group properties">
      <div className="space-y-3 text-xs">
        <label className="flex items-center gap-2">
          <span className="text-zinc-500">Name</span>
          <NameField
            aria-label="Group name"
            className="px-2 py-1 text-xs"
            value={itemGroupLabel(itemGroup)}
            onRename={(name) => engine.renameItemGroup(itemGroup.id, name)}
          />
        </label>
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Items</span>
          <span className="text-zinc-700 dark:text-zinc-300">
            {itemGroupCount(itemGroup, members.length)}
          </span>
        </div>
        {itemGroup.kind === 'pockets' && (
          <PositionFields engine={engine} blocks={wholeBlocks(engine, members)} />
        )}
        {hasPattern && (
          <FieldNote>A pattern in it can’t be turned, so the group can’t be turned.</FieldNote>
        )}
      </div>
    </SidebarSection>
  )
}

function Properties({
  engine,
  selectedIds,
  enteredGroup,
  itemGroup,
  bins,
  shapes
}: {
  engine: LayoutEngine
  selectedIds: string[]
  enteredGroup: string | null
  itemGroup: LayoutItemGroup | null
  bins: Bin[]
  shapes: LayoutShape[]
}): React.JSX.Element {
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  // A pattern stands for the pocket it repeats, which isn't among `shapes` and isn't changed here.
  const patterns = selectedIds.filter((id) => engine.getPattern(id)).length
  const title =
    bins.length + shapes.length + patterns > 1
      ? `${selectionTitle(bins.length, shapes.length + patterns)} selected`
      : bins.length === 1
        ? 'Bin properties'
        : shapes.some(isDivider)
          ? 'Divider properties'
          : 'Shape properties'
  const mixedKinds = bins.length > 0 && shapes.length + patterns > 0

  // Which arrange buttons to offer. Follows the items so it is not measured again on every
  // pan and zoom.
  const arrange = useMemo(
    () => arrangeTarget(engine, selectedIds, gridfinity.tolerance),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, selectedIds, enteredGroup, bins, shapes, gridfinity.tolerance]
  )
  const joinCommand = useJoinCommand()
  const blocks = useMemo(
    () => selectionBlocks(engine, selectedIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, selectedIds, enteredGroup, bins, shapes]
  )
  // Patterns selected on their own are left out: they have no fields among others.
  const placed = blocks.filter(({ id, shapeIds, isGroup }) =>
    isGroup ? shapeIds.every((shapeId) => engine.getShape(shapeId)) : engine.getShape(id)
  )
  // A whole group has an X and Y that move its patterns too.
  const movesPatterns = itemGroup !== null || placed.length === blocks.length

  return (
    <div className="space-y-4">
      {itemGroup && <ItemGroupFields engine={engine} itemGroup={itemGroup} members={selectedIds} />}
      {/* A group of patterns only has none of these. */}
      {bins.length + shapes.length > 0 && (
        <SidebarSection title={title}>
          <div className="space-y-3 text-xs">
            {patterns === 0 && <NameRow engine={engine} bins={bins} shapes={shapes} />}
            {patterns > 0 && !mixedKinds && shapes.length > 0 && (
              <FieldNote>{movesPatterns ? PATTERNS_NOTE : LOOSE_PATTERNS_NOTE}</FieldNote>
            )}
            {bins.length > 0 && (
              <FieldGroup
                title={mixedKinds ? 'Bins' : undefined}
                note={mixedKinds ? BINS_ONLY_NOTE : undefined}
              >
                <BinFields engine={engine} bins={bins} disabled={mixedKinds} />
              </FieldGroup>
            )}
            {shapes.length > 0 && (
              <FieldGroup
                title={mixedKinds ? 'Shapes' : undefined}
                note={mixedKinds ? SHAPES_ONLY_NOTE : undefined}
              >
                <ShapeFields
                  engine={engine}
                  shapes={shapes}
                  placed={itemGroup ? [] : placed}
                  disabled={mixedKinds}
                />
              </FieldGroup>
            )}
          </div>
        </SidebarSection>
      )}

      {joinCommand.canJoin && (
        <SidebarSection title="Join">
          <Button
            size="sm"
            variant="outline"
            className="w-full text-xs"
            title={`Join bins (${MOD_KEY}+${JOIN_KEY.label})`}
            // The button goes with the selection, so the joined bin's row takes the keyboard.
            onClick={() => joinCommand.join(focusRow)}
          >
            Join bins
          </Button>
        </SidebarSection>
      )}

      {arrange && (
        <SidebarSection title="Arrange">
          <ArrangeControls
            engine={engine}
            selectedIds={selectedIds}
            target={arrange}
            tolerance={gridfinity.tolerance}
          />
        </SidebarSection>
      )}

      <Button
        variant="outline"
        className="w-full text-red-500 border-red-500/30 hover:bg-red-500/10"
        onClick={() => removeItems(engine, selectedIds)}
      >
        Delete selected
      </Button>
    </div>
  )
}

/**
 * Fields for some of the selection. With a `note` they are shown disabled, and the note says
 * why: only some of the selected items have them.
 */
function FieldGroup({
  title,
  note,
  children
}: {
  title?: string
  note?: string
  children: React.ReactNode
}): React.JSX.Element {
  const noteId = useId()
  return (
    <div className="space-y-2">
      {title && <p className="font-medium text-zinc-600 dark:text-zinc-300">{title}</p>}
      {note && <FieldNote id={noteId}>{note}</FieldNote>}
      <fieldset
        disabled={note !== undefined}
        aria-label={title}
        aria-describedby={note ? noteId : undefined}
        className="min-w-0 space-y-2 disabled:opacity-50"
      >
        {children}
      </fieldset>
    </div>
  )
}

// ─── Name ───────────────────────────────────────────────────

function NameRow({
  engine,
  bins,
  shapes
}: {
  engine: LayoutEngine
  bins: Bin[]
  shapes: LayoutShape[]
}): React.JSX.Element {
  const name = shared([
    ...bins.map((bin) => storedName(bin.metadata) ?? 'Bin'),
    ...shapes.map((shape) => storedName(shape.metadata) ?? shapeTypeLabel(shape.type))
  ])
  const label =
    bins.length + shapes.length > 1 ? 'Name' : bins.length === 1 ? 'Bin name' : 'Shape name'

  // Every selected item takes the name, as one change.
  const rename = (to: string): void => {
    engine.batch(() => {
      for (const bin of bins) {
        engine.updateGroup(bin.id, { metadata: { ...bin.metadata, name: to } })
      }
      for (const shape of shapes) {
        engine.updateShape(shape.id, { metadata: { ...shape.metadata, name: to } })
      }
    })
  }

  return (
    <label className="flex items-center gap-2">
      <span className="text-zinc-500">Name</span>
      <NameField
        aria-label={label}
        className="px-2 py-1 text-xs"
        value={name.mixed ? '' : name.value}
        placeholder={name.mixed ? 'Mixed' : undefined}
        onRename={rename}
      />
    </label>
  )
}

// ─── Bins ───────────────────────────────────────────────────

function BinFields({
  engine,
  bins,
  disabled
}: {
  engine: LayoutEngine
  bins: Bin[]
  disabled: boolean
}): React.JSX.Element {
  const project = useProject((s) => s.project)
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const baseUnit = gridfinity.baseUnit
  const printBed = usePrintBed()
  const single = bins.length === 1 && !disabled ? bins[0] : null

  // A typed number of units goes to every bin; a step adds to or takes from each the same,
  // counted from where each was when the scrub or burst began, so a bin that can't grow
  // doesn't make the others grow again on every step. Each step is its own change, as a bin
  // has no step-by-step resize.
  const unitsStart = useRef<{ key: BinSizeKey; units: Map<string, number> } | null>(null)
  const editUnits = (key: BinSizeKey, value: number, how: NumericChange): void => {
    if (unitsStart.current?.key !== key) {
      unitsStart.current = { key, units: new Map(bins.map((bin) => [bin.id, bin.metadata[key]])) }
    }
    const starts = unitsStart.current.units
    const first = starts.get(bins[0].id) ?? bins[0].metadata[key]
    engine.batch(() => {
      for (const bin of bins) {
        const current = engine.getGroup(bin.id)
        if (!current || !isBinGroup(current)) continue
        const own = starts.get(bin.id) ?? current.metadata[key]
        const wanted = Math.max(1, Math.round(editedValue(how, value, own, first)))
        const units = limitBinUnits(key, wanted, current.metadata[key])
        if (units !== current.metadata[key]) updateBin(engine, bin.id, { [key]: units }, baseUnit)
      }
    })
    if (how === 'typed') unitsStart.current = null
  }
  // Said once a bin is as large as it gets, as after a larger number was typed.
  const atLimit = (key: BinSizeKey): boolean =>
    bins.some((bin) => bin.metadata[key] >= BIN_LIMITS[key])
  const limitNoteId = useId()
  const unitsField = (
    label: string,
    name: string,
    key: BinSizeKey,
    describedBy?: string
  ): React.JSX.Element => {
    const units = shared(bins.map((bin) => bin.metadata[key]))
    return (
      <NumericInput
        label={label}
        ariaLabel={name}
        value={units.value}
        mixed={units.mixed}
        disabled={disabled}
        suffix="u"
        step={1}
        min={1}
        max={Math.max(BIN_LIMITS[key], ...bins.map((bin) => bin.metadata[key]))}
        precision={0}
        describedBy={
          [describedBy, atLimit(key) && limitNoteId].filter(Boolean).join(' ') || undefined
        }
        onChange={(v, how) => editUnits(key, v, how)}
        onCommit={() => {
          unitsStart.current = null
        }}
      />
    )
  }
  const lip = shared(bins.map((bin) => bin.metadata.hasLip))
  const hollow = shared(bins.map((bin) => bin.metadata.hollow === true))
  // A hollow bin has no pockets, so a bin with pockets can't be made hollow. Its dividers
  // are part of a hollow bin, so a bin with dividers can't be made solid.
  const withPockets = bins.filter((bin) => bin.metadata.hollow !== true && bin.childIds.length > 0)
  const withDividers = bins.filter((bin) => bin.metadata.hollow === true && bin.childIds.length > 0)
  // A bin too low for its floor, and for the holes under it, has no room inside to be hollow.
  const tooLow = bins.filter(
    (bin) =>
      bin.metadata.hollow !== true &&
      !hasRoomInside({ ...gridfinity, heightUnits: bin.metadata.heightUnits })
  )
  // The deeper holes are the ones the floor is raised over.
  const { magnetHoles, screwHoles } = gridfinity
  const deeper =
    cutsHole(screwHoles) && (!cutsHole(magnetHoles) || screwHoles.depth >= magnetHoles.depth)
      ? 'screw holes'
      : 'magnet holes'
  const holes = cutsHole(magnetHoles) || cutsHole(screwHoles) ? deeper : null
  const hollowNote = hollowLockReason(bins.length, withPockets, withDividers, tooLow, holes)
  const hollowNoteId = useId()
  const tooDeepId = useId()
  // A set depth is kept when the bin is made lower.
  const tooDeep = disabled
    ? []
    : bins.flatMap((bin) => {
        const shapes = bin.childIds.flatMap((id) => engine.getShape(id) ?? [])
        return binFloorWarnings(bin, shapes, gridfinity, bins.length > 1)
      })

  return (
    <div className="space-y-2">
      {single && (
        <GridPicker
          width={single.metadata.widthUnits}
          depth={single.metadata.depthUnits}
          onChange={(w, d) =>
            updateBin(engine, single.id, { widthUnits: w, depthUnits: d }, baseUnit)
          }
        />
      )}
      <div className="grid grid-cols-3 gap-1">
        {unitsField('W', 'Width', 'widthUnits')}
        {unitsField('D', 'Depth', 'depthUnits')}
        {unitsField('H', 'Height', 'heightUnits', tooDeep.length > 0 ? tooDeepId : undefined)}
      </div>
      {(['widthUnits', 'depthUnits', 'heightUnits'] as const).some(atLimit) && (
        <FieldNote id={limitNoteId}>
          A bin can be up to {BIN_AREA_LIMIT_TEXT}, {BIN_HEIGHT_LIMIT_TEXT} high.
        </FieldNote>
      )}
      {tooDeep.length > 0 && (
        <div id={tooDeepId} className="space-y-1">
          {tooDeep.slice(0, MAX_DEPTH_WARNINGS).map((warning, index) => (
            <div key={index} className={WARNING_CLASS}>
              <span aria-hidden="true">⚠</span>
              <span>{warning}</span>
            </div>
          ))}
          {tooDeep.length > MAX_DEPTH_WARNINGS && (
            <FieldNote>{tooDeep.length - MAX_DEPTH_WARNINGS} more in Preview.</FieldNote>
          )}
        </div>
      )}
      <label className="flex items-center justify-between">
        <span className="text-zinc-400">Stacking lip</span>
        <span className="flex items-center gap-2">
          {lip.mixed && <span className="text-zinc-500">Mixed</span>}
          <Switch
            // Several bins, some with a lip: turning it on gives every one a lip.
            checked={lip.value && !lip.mixed}
            onCheckedChange={(v) =>
              engine.batch(() => {
                for (const bin of bins) {
                  if (bin.metadata.hasLip !== (v === true)) {
                    updateBin(engine, bin.id, { hasLip: v === true }, baseUnit)
                  }
                }
              })
            }
          />
        </span>
      </label>
      <label className="flex items-center justify-between">
        <span className="text-zinc-400">Hollow</span>
        <span className="flex items-center gap-2">
          {hollow.mixed && <span className="text-zinc-500">Mixed</span>}
          <Switch
            // Several bins, some hollow: turning it on makes every one hollow.
            checked={hollow.value && !hollow.mixed}
            // Kept in the tab order with its reason, which a disabled switch is not.
            aria-disabled={hollowNote ? true : undefined}
            aria-describedby={hollowNote ? hollowNoteId : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onCheckedChange={(v) => {
              if (hollowNote) return
              engine.batch(() => {
                for (const bin of bins) {
                  if ((bin.metadata.hollow === true) !== (v === true)) {
                    updateBin(engine, bin.id, { hollow: v === true }, baseUnit)
                  }
                }
              })
            }}
          />
        </span>
      </label>
      {hollowNote && <FieldNote id={hollowNoteId}>{hollowNote}</FieldNote>}
      {single &&
        single.metadata.hollow === true &&
        !hasRoomInside({ ...gridfinity, heightUnits: single.metadata.heightUnits }) && (
          <div className={WARNING_CLASS}>
            <span aria-hidden="true">⚠</span>
            <span>
              {noRoomText(holes, true)}, so it is printed solid. Make it taller to print it hollow.
            </span>
          </div>
        )}
      {single && binTooBig(single.metadata, gridfinity, printBed) && printBed && (
        <div className={WARNING_CLASS}>
          <span aria-hidden="true">⚠</span>
          <span>
            {sentence(tooBigText(binFootprint(single.metadata, gridfinity), printBed))} The bed is{' '}
            {bedSizeText(printBed)}.
          </span>
        </div>
      )}
      {single && canPlaceCuts(single.metadata) && (
        <SplitControls engine={engine} bin={single} gridfinity={gridfinity} bed={printBed} />
      )}
    </div>
  )
}

// ─── Shapes ─────────────────────────────────────────────────

/**
 * X and Y of the selected shapes and groups. They are shown on the canvas unless the person asks
 * for them relative to the bin. On the canvas the numbers keep their meaning when a shape moves
 * into or out of a bin. Shown with the origin at the lower left and Y increasing upward, of the
 * chosen point of each shape's bounding box, as it is turned, or of the box around a group.
 */
function PositionFields({
  engine,
  blocks,
  disabled = false
}: {
  engine: LayoutEngine
  blocks: ItemBlock[]
  disabled?: boolean
}): React.JSX.Element {
  const positionFrame = usePositionFrame((s) => s.frame)
  const setPositionFrame = usePositionFrame((s) => s.setFrame)
  const referencePoint = usePositionFrame((s) => s.point)
  const setReferencePoint = usePositionFrame((s) => s.setPoint)
  const view = { frame: positionFrame, point: referencePoint }
  const [positions] = useState(() => positionAdjuster(engine, () => usePositionFrame.getState()))
  const shown = shownPositions(engine, blocks, view)
  const x = shared(shown.map((position) => position.shown.x))
  const y = shared(shown.map((position) => position.shown.y))
  // One shape relative to its bin stays inside it. Several are each kept inside their own.
  const limits = shown.length === 1 ? shown[0].limits : null
  const isInBin = blocks.some(({ shapeIds }) => shapeIds.some((id) => engine.getShape(id)?.groupId))

  return (
    <>
      {isInBin && (
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Relative to</span>
          <ToggleGroup
            type="single"
            aria-label="Relative to"
            value={positionFrame}
            onValueChange={(value) => {
              if (value) setPositionFrame(value as PositionFrame)
            }}
          >
            <ToggleGroupItem value="canvas" className="px-2 py-0.5">
              Canvas
            </ToggleGroupItem>
            <ToggleGroupItem value="bin" className="px-2 py-0.5">
              Bin
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      <div className="flex items-center gap-2">
        <ReferencePointPicker value={referencePoint} onChange={setReferencePoint} />
        <div className="min-w-0 flex-1 space-y-1">
          <NumericInput
            label="X"
            ariaLabel="X"
            value={x.value}
            mixed={x.mixed}
            disabled={disabled}
            step={1}
            precision={1}
            min={limits?.min.x ?? -typedReach(x.value)}
            max={limits?.max.x ?? typedReach(x.value)}
            onChange={(v, how) => positions.adjust(blocks, 'x', v, how)}
            onCommit={() => positions.commit('x')}
          />
          <NumericInput
            label="Y"
            ariaLabel="Y"
            value={y.value}
            mixed={y.mixed}
            disabled={disabled}
            step={1}
            precision={1}
            min={limits?.min.y ?? -typedReach(y.value)}
            max={limits?.max.y ?? typedReach(y.value)}
            onChange={(v, how) => positions.adjust(blocks, 'y', v, how)}
            onCommit={() => positions.commit('y')}
          />
        </div>
      </div>
    </>
  )
}

function ShapeFields({
  engine,
  shapes,
  placed,
  disabled
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  /** What X and Y are for. Empty for a group, which has them in its own properties. */
  placed: ItemBlock[]
  disabled: boolean
}): React.JSX.Element {
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const single = shapes.length === 1 ? shapes[0] : null
  const type = shared(shapes.map((shape) => shapeTypeLabel(shape.type)))

  // Why the depth and top edge are disabled when only some of the shapes have them.
  const depthNoteId = useId()
  // A divider has a length, an angle and a thickness instead of a size and a depth.
  const dividers = shapes.filter(isDivider)
  const pockets = shapes.filter((shape) => !isDivider(shape))
  const loose = looseSelectionText(
    pockets,
    single && single.groupId === null ? looseInItsGroup(engine) : undefined
  )

  const wallIssue = useMemo(() => {
    const bin = single?.groupId ? engine.getGroup(single.groupId) : undefined
    return single && bin && isBinGroup(bin) ? shapeWallIssue(bin, single, gridfinity) : null
  }, [engine, single, gridfinity])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Type</span>
        <span className="text-zinc-700 dark:text-zinc-300">
          {type.mixed ? 'Mixed' : type.value}
        </span>
      </div>
      {placed.length > 0 && <PositionFields engine={engine} blocks={placed} disabled={disabled} />}
      {pockets.length > 0 && (
        <>
          <ShapeSizeFields shapes={pockets} engine={engine} disabled={disabled} />
          <DepthFields engine={engine} shapes={pockets} disabled={disabled} noteId={depthNoteId} />
          <EdgeFields engine={engine} shapes={pockets} disabled={disabled} noteId={depthNoteId} />
        </>
      )}
      {dividers.length > 0 && (
        <DividerFields engine={engine} dividers={dividers} disabled={disabled} />
      )}
      {(loose || wallIssue) && (
        <div className={WARNING_CLASS}>
          <span aria-hidden="true">⚠</span>
          <span>{loose ?? (wallIssue && sentence(wallIssueText(wallIssue)))}</span>
        </div>
      )}
    </div>
  )
}

/**
 * Pocket depth. Auto cuts a pocket as deep as its bin allows (the interior cavity height);
 * switching it off lets the person set a depth, capped at that maximum, with a warning when
 * within DEPTH_WARN_MARGIN of it.
 *
 * Not shown for shapes in no bin: depth has no meaning for shapes that don't get baked. With
 * some of the selected shapes in no bin, it is shown disabled.
 */
function DepthFields({
  engine,
  shapes,
  disabled,
  noteId
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  disabled: boolean
  noteId: string
}): React.JSX.Element | null {
  // Subscribed, so the fields follow a change of unit height or holes.
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const config = (): GridfinityConfig =>
    useProject.getState().project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const maxDepth = (shape: LayoutShape): number => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin && isBinGroup(bin)
      ? computeDefaultPocketDepth(bin.metadata.heightUnits, config().unitHeight)
      : 0
  }
  const autoDepth = (shape: LayoutShape): number => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin && isBinGroup(bin) ? shapeAutoDepth(bin, shape, config()) : 0
  }
  const [depths] = useState(() => depthAdjuster(engine, maxDepth, autoDepth))

  const pockets = shapes.filter((shape) => {
    const bin = shape.groupId ? engine.getGroup(shape.groupId) : undefined
    return bin !== undefined && isBinGroup(bin)
  })
  const reach = fieldReach(pockets.length, shapes.length)
  if (reach === 'none') return null
  const off = disabled || reach === 'some'
  const depthNote = !disabled && reach === 'some'

  // A set depth is kept in a bin made lower, or moved to a lower one, and over a hole.
  const cuts = pockets.map((shape) => {
    const bin = engine.getGroup(shape.groupId!) as Bin
    const height = {
      heightUnits: bin.metadata.heightUnits,
      unitHeight: gridfinity.unitHeight
    }
    const stored = storedPocketDepth(shape.metadata)
    // Which holes the pocket is over is worked out only when that can make a difference here.
    const highest = hollowFloorZ({ ...gridfinity, ...height })
    const least = autoPocketDepth(height, highest)
    const clear =
      floorIssue(height, stored ?? least, { floorZ: highest, opens: false }) === null &&
      (stored === null || stored < least - DEPTH_WARN_MARGIN)
    const room = clear ? null : shapeRoom(bin, shape, gridfinity)
    const auto = autoPocketDepth(height, room?.autoFloorZ ?? highest)
    const depth = stored ?? auto
    const issue = room && floorIssue(height, depth, room.under)
    const lowest = room?.autoFloorZ ?? highest
    return { height, lowest, stored, auto, depth, issue }
  })
  const auto = shared(cuts.map(({ stored }) => stored === null))
  const depth = shared(cuts.map((cut) => cut.depth))
  const ids = pockets.map((shape) => shape.id)
  const single = cuts.length === 1 ? cuts[0] : null
  const issue = FLOOR_ISSUES.find((each) => cuts.some((cut) => cut.issue === each))
  const nearMax = cuts.some(
    (cut) => cut.stored !== null && cut.stored >= cut.auto - DEPTH_WARN_MARGIN
  )

  return (
    <div className="space-y-1">
      {depthNote && <FieldNote id={noteId}>{DEPTH_NOTE}</FieldNote>}
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Depth</span>
        <label className="flex items-center gap-1 text-zinc-500 cursor-pointer">
          <span>Auto</span>
          {/* Some on Auto and some not: "Mixed", as a field whose items differ shows. */}
          {auto.mixed && <span className="text-zinc-400">Mixed</span>}
          <Switch
            disabled={off}
            aria-describedby={depthNote ? noteId : undefined}
            // Some on Auto: switching it on puts every one on Auto.
            checked={auto.value && !auto.mixed}
            onCheckedChange={(checked) => depths.setAuto(ids, checked === true)}
          />
        </label>
      </div>
      {!auto.value && !auto.mixed && (
        <NumericInput
          suffix="mm"
          ariaLabel="Depth"
          describedBy={depthNote ? noteId : undefined}
          value={depth.value}
          mixed={depth.mixed}
          disabled={off}
          step={0.5}
          fineStep={0.1}
          precision={1}
          min={0.1}
          max={single ? maxDepth(pockets[0]) : undefined}
          onChange={(v, how) => depths.adjust(ids, v, how)}
          onCommit={depths.commit}
        />
      )}
      {(nearMax || issue) && (
        <div className={WARNING_CLASS}>
          <span aria-hidden="true">⚠</span>
          <span>
            {issue
              ? single
                ? `${sentence(floorIssueText(issue))} ${floorFix(single.height, single.lowest)}`
                : `Some pockets ${floorIssueText(issue, 2)}. ${issue === 'no-room' ? 'Make' : 'Make them shallower or'} their bin taller.`
              : single
                ? `Leaves a thin floor. Max ${single.auto.toFixed(1)} mm.`
                : 'Leaves a thin floor in some pockets.'}
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * The edge around the top of a pocket: sharp, or a chamfer or fillet of a size. Shown for
 * pockets in a bin, like the depth, whose note says why it is disabled when some are in none.
 */
function EdgeFields({
  engine,
  shapes,
  disabled,
  noteId
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  disabled: boolean
  noteId: string
}): React.JSX.Element | null {
  const [edges] = useState(() => edgeAdjuster(engine))
  const pockets = shapes.filter((shape) => shape.groupId !== null)
  const reach = fieldReach(pockets.length, shapes.length)
  if (reach === 'none') return null
  const off = disabled || reach === 'some'
  // The note is the one above the depth.
  const describedBy = !disabled && reach === 'some' ? noteId : undefined

  const stored = pockets.map((shape) => storedPocketEdge(shape.metadata))
  const style = shared(stored.map((edge): EdgeStyle => edge?.style ?? 'sharp'))
  const size = shared(stored.map((edge) => edge?.size ?? 0))
  const ids = pockets.map((shape) => shape.id)

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Top edge</span>
        {style.mixed && <span className="text-zinc-400">Mixed</span>}
      </div>
      <ToggleGroup
        type="single"
        aria-label="Top edge"
        aria-describedby={describedBy}
        className="flex"
        disabled={off}
        value={style.mixed ? '' : style.value}
        onValueChange={(value) => {
          if (value) edges.setStyle(ids, value as EdgeStyle)
        }}
      >
        {EDGE_STYLES.map(({ value, label }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            className="flex-1 justify-center px-2 py-0.5 disabled:opacity-50"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {stored.every((edge) => edge !== null) && (
        <NumericInput
          suffix="mm"
          ariaLabel="Edge size"
          describedBy={describedBy}
          value={size.value}
          mixed={size.mixed}
          disabled={off}
          step={0.5}
          fineStep={0.1}
          precision={1}
          min={EDGE_SIZE.min}
          max={EDGE_SIZE.max}
          onChange={(v, how) => edges.adjustSize(ids, v, how)}
          onCommit={edges.commit}
        />
      )}
    </div>
  )
}

const EDGE_STYLES: ReadonlyArray<{ value: EdgeStyle; label: string }> = [
  { value: 'sharp', label: 'Sharp' },
  { value: 'chamfer', label: 'Chamfer' },
  { value: 'fillet', label: 'Fillet' }
]
