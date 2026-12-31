import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  cn
} from '@unstable-studios/ui'

type ButtonProps = React.ComponentProps<typeof Button>

/** What every such button takes: a button's own props, but for the ones this sets itself. */
interface Common extends Omit<
  ButtonProps,
  'disabled' | 'loading' | 'title' | 'aria-disabled' | 'asChild'
> {
  /**
   * Draw a plain `<button>` with the classes it is given and nothing else, for a button with a
   * look of its own, which then takes no `variant` or `size`. Otherwise it is the kit's
   * `Button`, dimmed as the kit dims a disabled one.
   */
  plain?: boolean
}

/** The reason is on the button: for one of a row of icon buttons, a toolbar or a rail. */
interface OnButton extends Common {
  /** What the button is called. It comes first where the button says something about itself. */
  name: string
  /**
   * What turns the button back on, about this button alone. While there is one the button is
   * dimmed. It shows after the name when the button is pointed at, has the keyboard or is
   * pressed, and is read as the button's description.
   */
  reason?: string | null
  /**
   * The button holds an icon and no words, so `name` is its accessible name, and shows when the
   * button is pointed at or has the keyboard, dimmed or not.
   */
  iconOnly?: boolean
  /**
   * The keys that press the button. A button with keys shows its name and then the keys when it
   * is pointed at or has the keyboard, whether or not its words are on it. A screen reader reads
   * the keys as its description, after the name where the button reads something else. Not while
   * it is dimmed: then both give its reason.
   */
  shortcut?: string
  /** The side of the button its name and reason show on. */
  side?: 'top' | 'right' | 'bottom' | 'left'
  /**
   * How far from the button they show, in pixels: for a button among others that they must not
   * cover. Otherwise the kit's distance.
   */
  sideOffset?: number
  reasonId?: undefined
  reasonIsLabel?: undefined
}

/** The reason is a help line beside the button: for a button on a row of its own. */
interface Beside extends Common {
  /** The id of the line that says what turns the button back on, or null while it can run. */
  reasonId: string | null
  reasonIsLabel?: undefined
  name?: undefined
  reason?: undefined
  iconOnly?: undefined
  shortcut?: undefined
  side?: undefined
  sideOffset?: undefined
}

/** The reason is the button's own words: for a button whose label turns into the hint. */
interface InLabel extends Common {
  /** The button can't run, and what it reads says what turns it back on. */
  reasonIsLabel: boolean
  reasonId?: undefined
  name?: undefined
  reason?: undefined
  iconOnly?: undefined
  shortcut?: undefined
  side?: undefined
  sideOffset?: undefined
}

export type ReasonedButtonProps = OnButton | Beside | InLabel

/** How the kit's `Button` is dimmed, which it only does by itself when it is `disabled`. */
const DIMMED = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50'

/**
 * Hides the one tooltip of these buttons that shows. Radix hides the others when it shows one
 * itself, and a press on a dimmed button shows one without it.
 */
let hideShown: (() => void) | null = null

const ids = (...all: Array<string | null | undefined | false>): string | undefined =>
  all.filter(Boolean).join(' ') || undefined

/**
 * A button that may be dimmed, with what turns it back on.
 *
 * Dimmed, it is `aria-disabled` and not `disabled`: it keeps its place in the tab order, and a
 * press runs nothing. The reason is always there for a screen reader, in one of three places.
 * Given as `reason`, it is on the button: a tooltip with the button's name and then the reason,
 * shown when the button is pointed at, has the keyboard or is pressed, and hidden by Esc or by
 * moving away. A pointer's focus shows nothing: a press does. A tooltip is only on the page while
 * it shows, so the reason is also in an element that is always there and never drawn, which is
 * the button's description. Given as `reasonId`,
 * it is the help line beside the button, which the caller draws, and is its description too.
 * With `reasonIsLabel`, it is what the button itself reads.
 *
 * Every word is passed in. A button that is busy with its own action is not this: that one shows
 * progress.
 */
export function ReasonedButton(props: ReasonedButtonProps): React.JSX.Element {
  if (props.reasonId !== undefined) {
    const { reasonId, ...rest } = props
    const describedBy = ids(rest['aria-describedby'], reasonId)
    return <Face {...rest} dimmed={reasonId !== null} describedBy={describedBy} />
  }
  if (props.reasonIsLabel !== undefined) {
    const { reasonIsLabel, ...rest } = props
    return <Face {...rest} dimmed={reasonIsLabel} describedBy={rest['aria-describedby']} />
  }
  return <WithTooltip {...props} />
}

/**
 * The button itself, the kit's or a plain one. What describes it is `describedBy` alone: the
 * tooltip hands its own content on as `aria-describedby` while it shows, which would say the
 * button's name a second time, so that is not taken.
 */
function Face({
  plain,
  dimmed,
  describedBy,
  onDimmedPress,
  className,
  onClick,
  ...props
}: Common & {
  dimmed: boolean
  describedBy: string | undefined
  /** A press while it is dimmed, which runs nothing else. */
  onDimmedPress?: () => void
}): React.JSX.Element {
  const shared = {
    ...props,
    'aria-describedby': describedBy,
    'aria-disabled': dimmed ? (true as const) : undefined,
    onClick: (event: React.MouseEvent<HTMLButtonElement>): void => {
      if (!dimmed) {
        onClick?.(event)
        return
      }
      // A dimmed button runs nothing, and sends no form either. Under a tooltip `onClick` also
      // hides the tooltip, so this press leaves it be.
      event.preventDefault()
      onDimmedPress?.()
    }
  }
  if (plain) return <button type="button" {...shared} className={className} />
  return <Button {...shared} className={cn(DIMMED, className)} />
}

function WithTooltip({
  name,
  reason = null,
  iconOnly = false,
  shortcut,
  side,
  sideOffset,
  ...props
}: OnButton): React.JSX.Element {
  const [open, setOpen] = useState(false)
  // A press on a dimmed button is going on. The tooltip hides on any press, and this one is
  // there to be answered with the reason, so it stays.
  const pressing = useRef(false)
  const hintId = useId()
  const dimmed = reason !== null
  // What a screen reader is told beyond the button's name: the reason while it is dimmed, and
  // otherwise its keys, after its name where the name is not what the button reads. They are
  // its description and not `aria-keyshortcuts`, which takes key names (`Meta+J`) and not the
  // keys as they are shown (`⌘+J`).
  const named = iconOnly || props.children === name
  const keys = shortcut === undefined ? null : named ? shortcut : `${name} ${shortcut}`
  const hint = reason ?? keys
  // A button that shows its name, can run and has no keys has nothing more to say.
  const says = dimmed || iconOnly || shortcut !== undefined
  // It had something to say, was saying it, and has nothing to say any more. Dropped here, or it
  // would show unasked the next time there is something to say.
  if (open && !says) setOpen(false)
  const release = (): void => {
    pressing.current = false
  }
  const hide = useCallback(() => setOpen(false), [])
  /** Show or hide the tooltip. Shown, it is the only one of these buttons' that shows. */
  const show = (next: boolean): void => {
    if (next) {
      if (hideShown !== hide) hideShown?.()
      hideShown = hide
    } else if (hideShown === hide) hideShown = null
    setOpen(next)
  }
  useEffect(
    () => () => {
      if (hideShown === hide) hideShown = null
    },
    [hide]
  )

  return (
    // A provider of its own, so the button works wherever it is put.
    <TooltipProvider disableHoverableContent>
      <Tooltip
        open={open && says}
        // Asked to show while there is nothing to say, it stays hidden, and is not left
        // waiting to show. Asked to hide during a press on a dimmed button, it stays.
        onOpenChange={(next) => {
          if (next ? says : !pressing.current) show(next)
        }}
      >
        <TooltipTrigger
          asChild
          onPointerDown={() => {
            pressing.current = dimmed
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerLeave={release}
          // Only the keyboard's focus asks. A window that comes back to the front gives the
          // button that was pressed last its focus again, and that asks nothing.
          onFocus={(event) => {
            if (!event.currentTarget.matches(':focus-visible')) event.preventDefault()
          }}
        >
          <Face
            {...props}
            dimmed={dimmed}
            onDimmedPress={() => show(true)}
            aria-label={iconOnly ? name : props['aria-label']}
            describedBy={ids(props['aria-describedby'], hint && hintId)}
          />
        </TooltipTrigger>
        <TooltipContent
          side={side}
          sideOffset={sideOffset}
          collisionPadding={8}
          // It must not take a press meant for what is under it. Radix puts it in a wrapper of
          // its own that would still take one: `index.css` lets that through as well. And it
          // goes at once, with no fading out: while it fades it is still the top layer, and
          // would take the Esc meant for a menu opened meanwhile. The kit's own closing
          // animation comes later in the style sheet, so this one is marked important.
          className="pointer-events-none max-w-56 space-y-0.5 leading-snug data-[state=closed]:animate-none!"
        >
          <p>
            <span className="font-medium">{name}</span>
            {shortcut && !dimmed && <span className="opacity-70"> {shortcut}</span>}
          </p>
          {reason && <p>{reason}</p>}
        </TooltipContent>
      </Tooltip>
      {hint && (
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      )}
    </TooltipProvider>
  )
}
