import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'

/** How the title of a part of a panel is drawn, also where it is the panel's heading. */
export const SECTION_TITLE_CLASS =
  'text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400'

/**
 * A titled part of a panel. With `open` and `onOpenChange` its title is a button that
 * shows and hides what is in it. With `action`, a control is at the right of its title's line.
 */
export function SidebarSection({
  title,
  titleId,
  action,
  open,
  onOpenChange,
  children
}: {
  title: string
  /**
   * An id for the title's element, for what it names: a list under it (`OutlineTree`), and the
   * section itself, which is then a group with the title as its name, so that all of it can be
   * found by that name.
   */
  titleId?: string
  /** A control on the title's line, at its right: Add beside Bins. Not on a title that opens. */
  action?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  const titleClass = SECTION_TITLE_CLASS
  const group = titleId === undefined ? {} : { role: 'group', 'aria-labelledby': titleId }
  if (open === undefined || !onOpenChange) {
    return (
      <div {...group}>
        {action === undefined ? (
          <p id={titleId} className={`${titleClass} mb-2`}>
            {title}
          </p>
        ) : (
          // No space under a title's line with nothing under it.
          <div className="mb-2 flex items-center justify-between gap-2 last:mb-0">
            <p id={titleId} className={titleClass}>
              {title}
            </p>
            {action}
          </div>
        )}
        {children}
      </div>
    )
  }

  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <div {...group}>
      <button
        type="button"
        id={titleId}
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
