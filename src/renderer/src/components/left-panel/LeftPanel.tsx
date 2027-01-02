import { useId, useLayoutEffect, useRef } from 'react'
import { ChevronsLeftIcon, ChevronsRightIcon } from 'lucide-react'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useProjectName } from '@/hooks/useProjectName'
import { useLayoutEngineContext } from '@/layout-engine'
import { outlineToggle } from '@/lib/outline-panel'
import { cn } from '@/lib/utils'
import { EDGE_GAP, FOLDED_CARD_HEIGHT, SIDE_PANEL_WIDTH } from '@/lib/window-layout'
import { COMMAND_NAMES } from '../../../../shared/names'

/**
 * What the panel and the card it folds to share: a floating card at the window's top left. Where
 * it stands and how large it is comes from `lib/window-layout.ts`, as it does for what stands
 * beside and under it.
 */
const CARD =
  'absolute z-30 flex flex-col rounded-xl border border-zinc-300/60 bg-white/90 shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90'
const AT = { top: EDGE_GAP, left: EDGE_GAP }
/** The panel: the window's height, with its title's line in place and the rest scrolling. */
const SHOWN = { ...AT, bottom: EDGE_GAP, width: SIDE_PANEL_WIDTH }
/**
 * Hidden: the title's line alone, in the middle of a card as wide as the name needs and no wider
 * than the panel. The tool rail stands under it (`ToolRail.tsx`).
 */
const FOLDED = { ...AT, height: FOLDED_CARD_HEIGHT, maxWidth: SIDE_PANEL_WIDTH }

/**
 * The part of the panel that lists sections, one under the other, and scrolls: all of what is
 * under the project's name in Preview, and what is under the Outline tab in Design
 * (`LeftPanelTabs`). The end-to-end helpers find it by its `data-` name.
 */
export function PanelList({
  className,
  children
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      data-panel-list=""
      // The right padding is 8px less than the left: `panel-scroll` keeps 8px for the scrollbar.
      // `relative`, so what is placed out of the flow in a row, as text for a screen reader is,
      // scrolls with its row.
      className={cn('relative min-h-0 flex-1 pb-4 pl-4 pr-2 panel-scroll', className)}
    >
      <div className="space-y-4">{children}</div>
    </div>
  )
}

/**
 * The left panel itself: the floating panel, and the project's name at its top with the button
 * that hides the panel. What is under that line is given to it, and fills the rest of its
 * height: a `PanelList`, or tabs that each lay out their own part (`LeftPanelTabs`). Only that
 * scrolls, never the panel.
 *
 * Hidden (`useOutlineHidden`), it is folded to its title's line: the name and the same button,
 * which now shows it. The button stays the same element, so the keyboard stays on it through a
 * press, and its name follows: Hide outline, then Show outline. It has no `aria-expanded`
 * beside that, which would say the same twice. What is listed stays mounted and is only not
 * drawn, so it comes back as it was left. Every change, by the button, from Edit > Hide outline
 * or by a command that needs the outline in view, is said in the status region here, which is
 * on the page before its text changes: a new name on the button that has the keyboard is not
 * something a screen reader can be counted on to say. A control in the list that had the
 * keyboard hands it to the button as the list goes.
 *
 * Its element is the one `sidebarRef` holds, in both states: mount this once and change only
 * what is in it. What reads the element asks `lib/outline-panel.ts`, which knows the folded card
 * covers none of the 3D view: the 3D camera's offset, the place an imported SVG lands and the
 * properties' focus fallback. The 2D canvas does not ask: its view starts clear of the panel's
 * place whether the outline shows or not (`LayoutEngineContext.tsx`).
 */
export default function LeftPanel({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { sidebarRef } = useLayoutEngineContext()
  const hidden = useOutlineHidden((s) => s.hidden)
  const said = useOutlineHidden((s) => s.said)
  const setHidden = useOutlineHidden((s) => s.setHidden)
  const name = useProjectName()
  const bodyId = useId()
  const body = useRef<HTMLDivElement>(null)

  // Before the browser draws the list gone, and takes the keyboard from what is in it.
  useLayoutEffect(() => {
    if (!hidden || !body.current?.contains(document.activeElement)) return
    outlineToggle()?.focus()
  }, [hidden])

  const Icon = hidden ? ChevronsRightIcon : ChevronsLeftIcon
  return (
    <aside
      ref={sidebarRef}
      // The three `data-` names here are the ones `lib/outline-panel.ts` looks for.
      data-folded={hidden ? '' : undefined}
      style={hidden ? FOLDED : SHOWN}
      className={cn(CARD, hidden ? 'justify-center' : 'pt-4')}
    >
      <p role="status" className="sr-only">
        {said}
      </p>
      <div
        className={cn(
          'flex h-[22px] flex-none items-center justify-between gap-3 pl-4',
          // The button ends where the scrollbar does: 8px from the panel's edge.
          hidden ? 'pr-[10px]' : 'mb-[10px] pr-2'
        )}
      >
        <p className="min-w-0 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {name}
        </p>
        <ReasonedButton
          plain
          iconOnly
          name={hidden ? COMMAND_NAMES.showOutline : COMMAND_NAMES.hideOutline}
          // Hidden, the rail is under the card, so the name shows over the canvas beside it.
          side={hidden ? 'right' : 'bottom'}
          aria-controls={bodyId}
          data-outline-toggle=""
          onClick={() => setHidden(!hidden)}
          className="flex size-[22px] flex-none items-center justify-center rounded-[5px] text-zinc-500 outline-none hover:bg-zinc-200/70 hover:text-zinc-900 focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <Icon className="size-3.5" aria-hidden />
        </ReasonedButton>
      </div>
      <div
        ref={body}
        id={bodyId}
        hidden={hidden}
        data-outline-body=""
        className={cn('min-h-0 flex-1 flex-col', !hidden && 'flex')}
      >
        {children}
      </div>
    </aside>
  )
}
