import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'

/**
 * A titled part of a panel. With `open` and `onOpenChange` its title is a button that
 * shows and hides what is in it.
 */
export function SidebarSection({
  title,
  titleId,
  open,
  onOpenChange,
  children
}: {
  title: string
  /** An id for the title's element, for what it names: a list under it (`OutlineTree`). */
  titleId?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}): React.JSX.Element {
  const titleClass =
    'text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400'
  if (open === undefined || !onOpenChange) {
    return (
      <div>
        <p id={titleId} className={`${titleClass} mb-2`}>
          {title}
        </p>
        {children}
      </div>
    )
  }

  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <div>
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
