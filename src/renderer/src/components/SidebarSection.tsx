/** How the title of a part of a panel is drawn, also where it is the panel's heading. */
export const SECTION_TITLE_CLASS =
  'text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400'

/** A titled part of a panel. With `action`, a control is at the right of its title's line. */
export function SidebarSection({
  title,
  titleId,
  action,
  children
}: {
  title: string
  /**
   * An id for the title's element, for what it names: a list under it (`OutlineTree`), and the
   * section itself, which is then a group with the title as its name, so that all of it can be
   * found by that name.
   */
  titleId?: string
  /** A control on the title's line, at its right: Add beside Bins. */
  action?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  const titleClass = SECTION_TITLE_CLASS
  const group = titleId === undefined ? {} : { role: 'group', 'aria-labelledby': titleId }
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
