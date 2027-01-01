import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import ArrangeControls from './ArrangeControls'
import { SidebarSection } from './SidebarSection'
import BaseplateProperties from './properties/BaseplateProperties'
import BinProperties from './properties/BinProperties'
import { DeleteSelected } from './properties/DeleteSelected'
import DrawerProperties from './properties/DrawerProperties'
import { HeadingPlace } from './properties/heading-place'
import ItemGroupProperties from './properties/ItemGroupProperties'
import MixedProperties from './properties/MixedProperties'
import PatternProperties from './properties/PatternProperties'
import ShapeProperties from './properties/ShapeProperties'
import { itemsKind, readSelection } from './properties/selection'
import type { Selection } from './properties/selection'
import { focusRow } from '@/lib/focus-row'
import { focusLeftPanel, focusables } from '@/lib/outline-panel'
import { MOD_KEY } from '@/lib/platform'
import { EDGE_GAP, SIDE_PANEL_WIDTH, propertiesMaxHeight } from '@/lib/window-layout'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { useAppMode } from '@/hooks/useAppMode'
import { useHintHeight } from '@/hooks/useHintHeight'
import { JOIN_KEY, useJoinCommand } from '@/hooks/useJoinBins'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { useLayoutEngine, useLayoutEngineContext, useEngineState } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import { COMMAND_NAMES, MENU_NAMES, PANEL_NAMES, SECTION_NAMES } from '../../../shared/names'

/** Where the keyboard is in the panel, and where it was before it came in. */
interface KeptFocus {
  inside: boolean
  index: number
  before: HTMLElement | null
  /** Focus has left one control for another and has not arrived yet. */
  moving: boolean
}

/** The keyboard was in the panel, is on nothing now, and is not on its way to a control. */
function lostFocus(kept: KeptFocus): boolean {
  return (
    kept.inside &&
    !kept.moving &&
    (document.activeElement === null || document.activeElement === document.body)
  )
}

/**
 * A control that had the keyboard went away, as when a typed value is entered or the selection
 * changes: the control now in its place takes the keyboard.
 */
function takePlace(panel: HTMLElement | null, kept: KeptFocus): void {
  if (!panel || !lostFocus(kept)) return
  const list = focusables(panel)
  list[Math.min(kept.index, list.length - 1)]?.focus()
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
 * left panel: the first control of what it lists, or the button that shows the outline while it
 * is hidden (`focusLeftPanel`).
 *
 * It is never taller than the room over the History button, or over the History panel while
 * that is open. When the fields are taller than that, the heading stays at the top, Delete
 * selected at the bottom, and only the fields between them scroll. The heading is the title of
 * the first fields, which their component draws into the place this gives it (`HeadedFields`).
 * The browser brings a field that takes the keyboard into view, and nothing is over the part
 * that scrolls to hide it.
 *
 * This is the panel only. The fields of each kind of selection are a component in `properties/`,
 * picked in `kindFields`.
 */
export default function PropertiesSidebar(): React.JSX.Element | null {
  const { mode } = useAppMode()
  const engine = useLayoutEngine()
  const { sidebarRef } = useLayoutEngineContext()
  const { selectedIds, enteredGroup, tick } = useEngineState()

  const selection = useMemo(
    () => (engine ? readSelection(engine, selectedIds, enteredGroup) : null),
    // Re-read the items on any change to them (tick).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, selectedIds, enteredGroup, tick]
  )
  const open = mode === 'layout' && selection !== null

  const panelRef = useRef<HTMLElement>(null)
  // The element the heading is drawn in. In state, so the fields are drawn again once it is
  // there.
  const [headingPlace, setHeadingPlace] = useState<HTMLElement | null>(null)
  const historyPanelHeight = useUndoRedo((s) => s.historyPanelHeight)
  const hintHeight = useHintHeight((s) => s.height)
  const focusRef = useRef<KeptFocus>({ inside: false, index: 0, before: null, moving: false })

  useEffect(() => {
    const onFocusIn = (e: FocusEvent): void => {
      focusRef.current.moving = false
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
    // Focus on its way to another control is nowhere until it arrives, and was not lost. What
    // the control it leaves changes as it goes, such as hiding its tooltip, comes in between.
    // Heard before any handler of that control. Dropped a moment later, for focus that never
    // arrives: the control it was going to went on the way, as when the field it left changed
    // what the panel shows. Nothing changes after that to ask again, so it is asked here.
    const onFocusMoving = (e: FocusEvent): void => {
      if (e.relatedTarget === null) return
      focusRef.current.moving = true
      setTimeout(() => {
        focusRef.current.moving = false
        takePlace(panelRef.current, focusRef.current)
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
    document.addEventListener('focusout', onFocusMoving, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('focusout', onFocusMoving, true)
    }
  }, [])

  useEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    const observer = new MutationObserver(() => takePlace(panel, focusRef.current))
    observer.observe(panel, { childList: true, subtree: true, attributes: true })
    return () => observer.disconnect()
  }, [open])

  // The panel closed with the keyboard in it: back to where focus was before, or the sidebar.
  useLayoutEffect(() => {
    if (open || !lostFocus(focusRef.current)) return
    focusRef.current.inside = false
    const before = focusRef.current.before
    if (before?.isConnected && !before.matches(':disabled')) {
      before.focus()
      // A row of the outline is still on the page while the outline is hidden, and takes no
      // keyboard then.
      if (document.activeElement === before) return
    }
    focusLeftPanel(sidebarRef.current)
  }, [open, sidebarRef])

  if (!open || !engine) return null
  return (
    <section
      ref={panelRef}
      aria-label={PANEL_NAMES.properties}
      // Where it stands is in `lib/window-layout.ts`. It ends clear of the History button in the
      // lower right corner and of the hint, whose right end is under it in a narrow window,
      // however many lines the hint takes. While the History panel is open, clear of that.
      style={{
        top: EDGE_GAP,
        right: EDGE_GAP,
        width: SIDE_PANEL_WIDTH,
        maxHeight: propertiesMaxHeight(historyPanelHeight, hintHeight)
      }}
      className="absolute z-30 flex flex-col rounded-xl border border-zinc-300/60 bg-white/90 pt-4 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90"
    >
      {/* The heading, which stays in place. `HeadedFields` draws the title into it. */}
      <div ref={setHeadingPlace} data-properties-heading="" className="mb-2 flex-none px-4" />
      <div
        // New for each selection, and for one pattern this is its id. Fields keep what is being
        // typed for the items it was typed for, never others, and the fields of a new selection
        // start at their top: the element that scrolls is the one that is new, since one that
        // stayed would keep how far the last selection's fields were scrolled.
        key={selectedIds.join(' ')}
        data-properties-fields=""
        // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
        // `relative`, so what is placed out of the flow in a field, as text for a screen reader
        // is, scrolls with its field and adds nothing to the panel's own height.
        className="relative min-h-0 shrink pb-2.5 pl-4 pr-2 panel-scroll"
      >
        <div className="space-y-4">
          <HeadingPlace.Provider value={headingPlace}>
            {kindFields(engine, selection)}
          </HeadingPlace.Provider>
          <SharedParts engine={engine} selection={selection} />
        </div>
      </div>
      {/* Delete selected, which stays in place under the fields, with a line between them. */}
      <div className="flex-none px-4 pb-4">
        <div className="border-t border-zinc-300/60 pt-2.5 dark:border-zinc-700/60">
          <DeleteSelected engine={engine} ids={selection.ids} />
        </div>
      </div>
    </section>
  )
}

/**
 * The fields of what is selected. Each line is a kind of selection and the component that shows
 * it, so a new kind is a component in `properties/` and a line here. A selection is one kind,
 * except that a whole group has its own properties above its members'. The first of them gives
 * the panel its heading (`HeadedFields`).
 */
function kindFields(engine: LayoutEngine, selection: Selection): React.JSX.Element {
  const { ids, pattern, drawer, baseplates, itemGroup, bins } = selection
  const items = itemsKind(selection)
  const members = (
    <>
      {items === 'bins' && <BinProperties engine={engine} bins={bins} />}
      {items === 'shapes' && <ShapeProperties engine={engine} selection={selection} />}
      {items === 'mixed' && <MixedProperties engine={engine} selection={selection} />}
    </>
  )
  return (
    <>
      {pattern && <PatternProperties engine={engine} pattern={pattern} />}
      {drawer && <DrawerProperties engine={engine} drawer={drawer} />}
      {baseplates.length > 0 && <BaseplateProperties engine={engine} baseplates={baseplates} />}
      {itemGroup && <ItemGroupProperties engine={engine} itemGroup={itemGroup} members={ids} />}
      {/* Under a whole group's properties, its members' title is a title among the fields. */}
      {itemGroup ? <HeadingPlace.Provider value={null}>{members}</HeadingPlace.Provider> : members}
    </>
  )
}

/**
 * What comes under the fields of the kinds that are items: Join and Arrange. They scroll with
 * the fields. Delete selected, which every kind has, is under them in the panel's foot.
 */
function SharedParts({
  engine,
  selection
}: {
  engine: LayoutEngine
  selection: Selection
}): React.JSX.Element {
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { ids, enteredGroup, bins, shapes } = selection
  // One pattern on its own, the drawer and baseplates are not joined or arranged.
  const isItems = !selection.pattern && !selection.drawer && selection.baseplates.length === 0

  // Which arrange buttons to offer. Follows the items so it is not measured again on every
  // pan and zoom.
  const arrange = useMemo(
    () => (isItems ? arrangeTarget(engine, ids, gridfinity.tolerance) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, isItems, ids, enteredGroup, bins, shapes, gridfinity.tolerance]
  )
  const joinCommand = useJoinCommand()

  return (
    <>
      {isItems && joinCommand.canJoin && (
        <SidebarSection title={SECTION_NAMES.join}>
          <ReasonedButton
            size="sm"
            variant="outline"
            className="w-full text-xs"
            name={COMMAND_NAMES.joinBins}
            shortcut={`${MOD_KEY}+${JOIN_KEY.label}`}
            // The button goes with the selection, so the joined bin's row takes the keyboard.
            onClick={() => joinCommand.join(focusRow)}
          >
            {COMMAND_NAMES.joinBins}
          </ReasonedButton>
        </SidebarSection>
      )}

      {arrange && (
        <SidebarSection title={MENU_NAMES.arrange}>
          <ArrangeControls
            engine={engine}
            selectedIds={ids}
            target={arrange}
            tolerance={gridfinity.tolerance}
          />
        </SidebarSection>
      )}
    </>
  )
}
