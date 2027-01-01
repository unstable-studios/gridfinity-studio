import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { RadioItem } from '@radix-ui/react-dropdown-menu'
import {
  BookTextIcon,
  CircleIcon,
  Columns2Icon,
  EllipsisIcon,
  Grid2x2PlusIcon,
  Grid3x3Icon,
  GroupIcon,
  LayoutGridIcon,
  MousePointerIcon,
  PentagonIcon,
  SquareIcon
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import { useAppMode } from '@/hooks/useAppMode'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { isTool, useToolRail } from '@/hooks/useToolRail'
import { pickedToolText } from '@/lib/tool-rail'
import type { RailItem, RailItemId } from '@/lib/tool-rail'
import type { MoreCommandId } from '../../../shared/names'
import { cn } from '@/lib/utils'
import { BESIDE_LEFT_PANEL, EDGE_GAP, RAIL_TOP_UNDER_CARD } from '@/lib/window-layout'
import { COMMAND_NAMES, PANEL_NAMES, RAIL_NAMES, TOOL_NAMES } from '../../../shared/names'
import ReasonedMenuItem from './ReasonedMenuItem'

/** Each button's icon. Its name is in `TOOLS`, or `RAIL_NAMES` for a command. */
const ICONS: Record<RailItemId, LucideIcon> = {
  select: MousePointerIcon,
  baseplate: Grid3x3Icon,
  bin: Grid2x2PlusIcon,
  rectangle: SquareIcon,
  circle: CircleIcon,
  polygon: PentagonIcon,
  divider: Columns2Icon,
  addPocketFromLibrary: BookTextIcon,
  pattern: LayoutGridIcon,
  group: GroupIcon
}

const nameOf = (id: RailItemId): string => (isTool(id) ? TOOL_NAMES[id] : RAIL_NAMES[id])

/**
 * The commands of More that open a dialog, or may: Join bins asks which settings to keep when
 * the bins differ, and only shows a notice when a bin is in the way. They run once the menu has
 * closed, so no dialog opens from inside the open menu, as the right-click menu has it
 * (`EditContextMenu`). The keyboard is More's meanwhile, and More's again once the dialog has
 * closed.
 */
const AFTER_CLOSE: readonly MoreCommandId[] = ['pattern', 'joinBins', 'autoArrange']

/** A button of the rail: an icon over its name. */
const BUTTON =
  'flex h-11 min-w-14 flex-none flex-col items-center justify-center gap-0.5 rounded-[7px] px-1 text-[10.5px] whitespace-nowrap text-zinc-600 outline-none select-none hover:bg-zinc-200/70 focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-zinc-400 dark:hover:bg-zinc-800'
/** The tool that is picked. */
const PRESSED = 'bg-blue-600 text-white hover:bg-blue-600 dark:text-white dark:hover:bg-blue-600'
const DIMMED =
  'aria-disabled:cursor-not-allowed aria-disabled:text-zinc-400 aria-disabled:hover:bg-transparent dark:aria-disabled:text-zinc-600 dark:aria-disabled:hover:bg-transparent'
const ICON = 'size-[17px]'
/** The icons' lines, a little finer than the library draws them, as the design has them. */
const ICON_STROKE = 1.6

/** An item of the menu More opens. */
const MENU_ITEM =
  'rounded-[7px] px-2.5 py-1.5 text-[12.5px] text-zinc-800 dark:text-zinc-200 whitespace-nowrap'

/** What a menu's item takes that `MoreTool` hands on. */
type MoreToolProps = React.ComponentProps<typeof RadioItem>

/**
 * A tool under More. They are radio items, since one tool is picked at a time, drawn as the
 * menu's other items are, and the picked one as the rail draws a picked tool.
 */
function MoreTool({ className, ...props }: MoreToolProps): React.JSX.Element {
  return (
    <RadioItem
      className={cn(
        'relative flex cursor-default items-center outline-hidden select-none focus:bg-zinc-100 dark:focus:bg-zinc-800',
        MENU_ITEM,
        'data-[state=checked]:bg-blue-600 data-[state=checked]:text-white data-[state=checked]:focus:bg-blue-700 dark:data-[state=checked]:text-white dark:data-[state=checked]:focus:bg-blue-700',
        className
      )}
      {...props}
    />
  )
}

/**
 * Where the rail stands (`lib/window-layout.ts`). Beside the left panel, with the gap the panel
 * keeps to the window. While the outline is hidden, under the card the panel folds to, at the
 * panel's left edge, with the same gap to the card. The tallest rail, a pocket's at 417px, ends
 * 483px down there, inside the smallest window.
 */
const BESIDE_PANEL = { top: EDGE_GAP, left: BESIDE_LEFT_PANEL }
const UNDER_CARD = { top: RAIL_TOP_UNDER_CARD, left: EDGE_GAP }

/**
 * The tool rail: the tools, floating over the canvas beside the left panel, or under what is
 * left of it while the outline is hidden, each a button with an icon over its name. Select is
 * first and the rest follows the selection, with More for what the rail doesn't hold
 * (`lib/tool-rail.ts` decides, `useToolRail` reads the selection and has what each button
 * does). This draws that and keeps the keyboard: the rail is one Tab stop, and a button that
 * had the keyboard and left the rail hands it to Select. Not shown in Preview, which has no
 * tools.
 */
export default function ToolRail(): React.JSX.Element | null {
  const { mode } = useAppMode()
  return mode === 'layout' ? <Rail /> : null
}

function Rail(): React.JSX.Element {
  const { rail, activeTool, pickedUnderMore, press, run } = useToolRail()
  const outlineHidden = useOutlineHidden((s) => s.hidden)
  const toolbar = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const pickedId = useId()
  // The button the keyboard was on last, which is where Tab comes back to.
  const [lastFocused, setLastFocused] = useState<string | null>(null)
  // What More's menu runs once it has closed (`AFTER_CLOSE`).
  const afterClose = useRef<(() => void) | null>(null)
  // Whether the keyboard is in the rail or in More's menu, and was not taken elsewhere since.
  const hasKeyboard = useRef(false)
  // Set once a command of `AFTER_CLOSE` has run: the dialog it opened has the keyboard, and the
  // rail takes it back when the dialog has closed.
  const lent = useRef(false)

  /** Put the keyboard on a button of the rail, or on Select when the rail doesn't hold it. */
  const focusButton = (id: string | null): void => {
    const buttons = Array.from(toolbar.current?.querySelectorAll('button') ?? [])
    ;(buttons.find((button) => button.dataset.railButton === id) ?? buttons[0])?.focus()
  }

  useEffect(() => {
    const within = (target: EventTarget | null): boolean =>
      target instanceof Node &&
      ((toolbar.current?.contains(target) ?? false) || (menu.current?.contains(target) ?? false))
    const dialogIsOpen = (): boolean =>
      document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
    const onFocusIn = (e: FocusEvent): void => {
      hasKeyboard.current = within(e.target)
      // With no dialog open, the keyboard went where it is now by itself: nothing to take back.
      if (!dialogIsOpen()) lent.current = false
    }
    // Focus that leaves for nowhere while its button stays was given up, not taken away. A
    // button that is removed reports the same, before it is gone, so whether it stayed is asked
    // once it has (`PropertiesSidebar` has the same to tell apart).
    const onFocusOut = (e: FocusEvent): void => {
      const target = e.target
      if (e.relatedTarget !== null || !(target instanceof Node) || !within(target)) return
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement !== target) hasKeyboard.current = false
      })
    }
    // A press elsewhere gives it up too, as a click on the canvas that closes More's menu does.
    const onPointerDown = (e: PointerEvent): void => {
      if (within(e.target)) return
      hasKeyboard.current = false
      if (!dialogIsOpen()) lent.current = false
    }
    // A dialog that More opened has closed, by Esc, Cancel or its own button, and left the
    // keyboard nowhere: More takes it back, or Select when the rail no longer has More. Dialogs
    // are added to the page's body and taken from it. A field that has the keyboard keeps it.
    const dialogs = new MutationObserver(() => {
      if (!lent.current || dialogIsOpen()) return
      lent.current = false
      const active = document.activeElement
      if (active === null || active === document.body) focusButton('more')
    })
    dialogs.observe(document.body, { childList: true })
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      dialogs.disconnect()
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  // The button that had the keyboard left the rail, as Library does when its bin is deleted:
  // Select takes the keyboard, which every rail has. A button that only moved keeps it.
  useLayoutEffect(() => {
    if (!hasKeyboard.current) return
    const active = document.activeElement
    if (active === null || active === document.body) focusButton(lastFocused)
  })

  const ids: string[] = rail.groups.flat().map(({ id }) => id)
  if (rail.more) ids.push('more')
  // One Tab stop, as a toolbar has: the button the keyboard was on, else the picked tool, or
  // More when that tool is under it.
  const pickedButton = pickedUnderMore ? 'more' : activeTool
  const tabStop =
    lastFocused !== null && ids.includes(lastFocused)
      ? lastFocused
      : ids.includes(pickedButton)
        ? pickedButton
        : ids[0]
  const tabIndex = (id: string): 0 | -1 => (id === tabStop ? 0 : -1)

  const onKeyDown = (e: React.KeyboardEvent): void => {
    // More opens its menu on Arrow down itself. Arrows with a modifier are shortcuts.
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const buttons = Array.from(toolbar.current?.querySelectorAll('button') ?? [])
    const from = buttons.indexOf(e.target as HTMLButtonElement)
    if (from === -1) return
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: buttons.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    buttons[to]?.focus()
  }

  const button = (item: RailItem): React.JSX.Element => {
    const { id, dimmed, reason } = item
    const Icon = ICONS[id]
    const pressed = isTool(id) ? id === activeTool : undefined
    return (
      // Dimmed, the keyboard still reaches it, and it says what turns it back on: beside the
      // rail, over the canvas, when it is pointed at, has the keyboard or is pressed.
      <ReasonedButton
        key={id}
        plain
        name={nameOf(id)}
        // Every dimmed button has a reason (`toolRail`). One without would still be dimmed.
        reason={dimmed ? (reason ?? '') : null}
        side="right"
        data-rail-button={id}
        tabIndex={tabIndex(id)}
        aria-pressed={pressed}
        onFocus={() => setLastFocused(id)}
        onClick={() => press(item)}
        className={cn(BUTTON, DIMMED, pressed && PRESSED)}
      >
        <Icon className={ICON} strokeWidth={ICON_STROKE} aria-hidden />
        <span>{nameOf(id)}</span>
      </ReasonedButton>
    )
  }

  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label={PANEL_NAMES.tools}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
      style={outlineHidden ? UNDER_CARD : BESIDE_PANEL}
      className="absolute z-30 flex flex-col items-stretch gap-0.5 rounded-xl border border-zinc-300/60 bg-white/90 p-[5px] shadow-lg backdrop-blur-xl dark:border-zinc-700/60 dark:bg-zinc-900/90"
    >
      {rail.groups.flatMap((group, at) => [
        at > 0 && <Line key={`line-${group[0].id}`} />,
        ...group.map(button)
      ])}
      {rail.more && (
        <>
          <Line />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-rail-button="more"
                tabIndex={tabIndex('more')}
                // The picked tool has no button of its own while it is under More, so More is
                // drawn as the pressed one and says which tool it stands for.
                aria-describedby={pickedUnderMore ? pickedId : undefined}
                onFocus={() => setLastFocused('more')}
                className={cn(BUTTON, pickedUnderMore && PRESSED)}
              >
                <EllipsisIcon className={ICON} strokeWidth={ICON_STROKE} aria-hidden />
                <span>{COMMAND_NAMES.more}</span>
              </button>
            </DropdownMenuTrigger>
            {pickedUnderMore && (
              <span id={pickedId} className="sr-only">
                {pickedToolText(activeTool)}
              </span>
            )}
            <DropdownMenuContent
              ref={menu}
              // Beside the rail, 6px from it, with its foot level with the rail's: the button is
              // 6px inside the rail's edge.
              side="right"
              align="end"
              sideOffset={12}
              alignOffset={-6}
              // No closing animation: while it played, the menu still took keys and clicks.
              className="min-w-0 rounded-xl border-zinc-300/60 bg-white p-[5px] shadow-lg data-[state=closed]:animate-none dark:border-zinc-700 dark:bg-zinc-900"
              onCloseAutoFocus={(e) => {
                const then = afterClose.current
                afterClose.current = null
                // After Esc, a tool, or a command that opens nothing, the keyboard goes back to
                // More, which the menu does by itself.
                if (!then) return
                // Before a command that may open a dialog, More takes it here: it stays there
                // when nothing opens, as when Join bins is refused, and comes back there when
                // the dialog has closed.
                e.preventDefault()
                focusButton('more')
                then()
                lent.current = true
              }}
            >
              <DropdownMenuRadioGroup value={activeTool}>
                {rail.more.tools.map((tool) => (
                  <ReasonedMenuItem
                    key={tool.id}
                    as={MoreTool}
                    itemProps={{ value: tool.id }}
                    label={nameOf(tool.id)}
                    disabled={tool.dimmed}
                    reason={tool.reason}
                    onSelect={() => press(tool)}
                  />
                ))}
              </DropdownMenuRadioGroup>
              {rail.more.commands.length > 0 && (
                <DropdownMenuSeparator className="mx-1.5 my-1 bg-zinc-200 dark:bg-zinc-700" />
              )}
              {rail.more.commands.map((id) => (
                <DropdownMenuItem
                  key={id}
                  className={MENU_ITEM}
                  onSelect={() => {
                    if (AFTER_CLOSE.includes(id)) afterClose.current = () => run(id)
                    else run(id)
                  }}
                >
                  {COMMAND_NAMES[id]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  )
}

/** The line between two groups of the rail. */
function Line(): React.JSX.Element {
  return (
    <div role="separator" className="mx-1.5 my-[5px] h-px flex-none bg-zinc-200 dark:bg-zinc-700" />
  )
}
