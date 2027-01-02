import { useEffect, useId, useImperativeHandle, useRef } from 'react'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import {
  ROW_KIND_GIVES_WAY_CLASS,
  ROW_NAME_CLASS,
  ROW_TOGGLE_CLASS,
  listRowClass,
  rowIndent
} from '@/lib/list-row'
import { entriesOf, entryForKey, entryForTyped, entryKey, isListKey } from '@/lib/library-sections'
import type { LibraryEntry, LibrarySection } from '@/lib/library-sections'
import { cn } from '@/lib/utils'
import { SECTION_TITLE_CLASS } from '../SidebarSection'

/** How long a pause ends what was typed to find an entry by its name, in ms. */
const TYPING_PAUSE = 1000

/** The picked row of a list, which is the one row marked as selected. */
function pickedRowIn(list: HTMLElement | null): HTMLElement | null {
  return list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ?? null
}

/** What the tab asks of its list. */
export interface LibraryListHandle {
  /** Put the keyboard on the picked row. */
  focus: () => void
}

interface LibraryListProps {
  /** Its name for a screen reader. */
  label: string
  sections: readonly LibrarySection[]
  /** The key of the picked entry (`entryKey`): the one row that is marked, and where Tab stops. */
  picked: string
  onPick: (entry: LibraryEntry) => void
  ref?: React.Ref<LibraryListHandle>
  className?: string
}

/**
 * The Library tab's list: sections of entries, each row a name and a size, with one row picked.
 * It is a list box (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) whose sections are its
 * groups, each named by its title. The outline's lists are trees, since their rows nest, open and
 * close and several can be selected; here nothing nests and exactly one row is picked, which is
 * what a list box says.
 *
 * Tab stops at the picked row. Up and Down move the pick to the row before and after, Home and
 * End to the first and the last, and typing goes to the next row whose name starts with what was
 * typed. The pick follows the keyboard: there is no row to move to without picking it, and no
 * separate step to open one. A click picks too. Every other key is left alone.
 *
 * It knows nothing of what an entry is: a section of another kind is listed like any other
 * (`lib/library-sections.ts`). It is the part of the tab that scrolls, and it brings the picked
 * row into view when it is first drawn and whenever the pick changes, with its section's title
 * when the row is the first under it.
 */
export default function LibraryList({
  label,
  sections,
  picked,
  onPick,
  ref,
  className
}: LibraryListProps): React.JSX.Element {
  const listRef = useRef<HTMLDivElement>(null)
  const ids = useId()
  const entries = entriesOf(sections)
  // What was typed without a pause, to find an entry by the start of its name.
  const typed = useRef({ text: '', at: 0 })

  useImperativeHandle(ref, () => ({ focus: () => pickedRowIn(listRef.current)?.focus() }))

  // The picked row in view: as the list is first drawn, in a window too short for all of it,
  // after every pick, and when the panel shows again, since a list drawn while the outline was
  // hidden had nothing to scroll. No further than it takes, so a list that shows whole never
  // moves.
  const hidden = useOutlineHidden((s) => s.hidden)
  useEffect(() => {
    const row = pickedRowIn(listRef.current)
    if (hidden || !row) return
    const above = row.previousElementSibling
    if (above?.hasAttribute('data-section-title')) above.scrollIntoView({ block: 'nearest' })
    row.scrollIntoView({ block: 'nearest' })
  }, [picked, hidden])

  /** Pick an entry and put the keyboard on its row, which is drawn already. */
  const moveTo = (entry: LibraryEntry): void => {
    onPick(entry)
    const key = entryKey(entry)
    for (const row of listRef.current?.querySelectorAll<HTMLElement>('[data-entry]') ?? []) {
      if (row.dataset.entry === key) row.focus()
    }
  }

  return (
    <div
      ref={listRef}
      role="listbox"
      aria-label={label}
      data-library-list=""
      // `relative`, so that nothing placed out of the flow in a row stays behind when it scrolls.
      className={cn('relative panel-scroll', className)}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
        const on = e.target
        if (!(on instanceof HTMLElement) || on.getAttribute('role') !== 'option') return
        const from = on.dataset.entry
        if (from === undefined) return
        if (isListKey(e.key)) {
          if (e.shiftKey) return
          // An arrow key would scroll the list.
          e.preventDefault()
          const to = entryForKey(entries, from, e.key)
          if (to) moveTo(to)
          return
        }
        // A letter, a digit or a mark, typed: the start of a name. A space is one only inside
        // what is being typed, as in "USB-A plug"; on its own it would scroll the list.
        const now = Date.now()
        const typing = typed.current.text !== '' && now - typed.current.at < TYPING_PAUSE
        if (e.key === ' ' && !typing) {
          e.preventDefault()
          return
        }
        if (e.key.length !== 1) return
        e.preventDefault()
        typed.current = { text: (typing ? typed.current.text : '') + e.key, at: now }
        const to = entryForTyped(entries, from, typed.current.text)
        if (to && entryKey(to) !== from) moveTo(to)
      }}
    >
      {sections.map((section) => {
        const titleId = `${ids}-${section.id}`
        return (
          <div key={section.id} role="group" aria-labelledby={titleId}>
            {/* Named by its group, so it is not read out again as a line of the list. */}
            <p
              id={titleId}
              role="presentation"
              data-section-title=""
              className={`${SECTION_TITLE_CLASS} mt-1 flex h-5 items-center whitespace-nowrap`}
            >
              {section.title}
            </p>
            {section.entries.map((entry) => {
              const key = entryKey(entry)
              const isPicked = key === picked
              return (
                <div
                  key={key}
                  role="option"
                  aria-selected={isPicked}
                  data-entry={key}
                  tabIndex={isPicked ? 0 : -1}
                  className={listRowClass(isPicked ? 'selected' : 'none')}
                  style={{ paddingLeft: rowIndent(0) }}
                  onClick={() => onPick(entry)}
                >
                  {/* The cell an outline row keeps for its triangle, so the names line up. */}
                  <span className={ROW_TOGGLE_CLASS} aria-hidden="true" />
                  <span data-row-name="" className={ROW_NAME_CLASS}>
                    {entry.name}
                  </span>
                  {/* The space keeps the name and the size apart for screen readers. */}{' '}
                  <span data-row-kind="" className={ROW_KIND_GIVES_WAY_CLASS}>
                    {entry.size}
                  </span>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
