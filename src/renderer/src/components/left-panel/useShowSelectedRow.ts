import { useEffect, useRef } from 'react'
import { useLeftTab } from '@/hooks/useLeftTab'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useLayoutEngineContext } from '@/layout-engine'
import { rowOf } from '@/lib/focus-row'

/** The events that are a press: of the pointer, or of a key on whatever has the keyboard. */
const PRESSES = ['pointerdown', 'click', 'contextmenu', 'keydown'] as const

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, at) => id === b[at])

/**
 * Brings the first marked row into view when the selection changes from outside the left panel:
 * a click or a drag on the canvas, or a command that selects, such as Select all, Paste and
 * Duplicate, from a menu or a shortcut. Undo and Redo select nothing, so they scroll nothing.
 * `row` is that row's id, or null with none: the first row that is selected, or closed over
 * something selected, so for an item under a closed row it is the closed row. The panel scrolls
 * no further than it takes for the row to show, and not at all when it shows already. The
 * keyboard stays where it is.
 *
 * A change the list made itself moves nothing: the row pressed is in view, and what a Shift-click
 * reached back to may be far from it. Which it was goes by what was pressed last. A press of the
 * pointer on the panel's list of sections, and Enter or Space on something in it, are the list's.
 * A press anywhere else is not: on the canvas, on a menu, and in the rest of the panel too, so
 * what Add in the Library tab adds is in view when the Outline tab is chosen again. Neither is
 * any other key, wherever the keyboard is: Cmd+A and Cmd+V are the window's commands, also from
 * a row.
 *
 * While the outline is hidden its rows are not drawn, and there is nothing to scroll. A row that
 * was to be brought into view then is brought into view when the outline shows again: the row
 * that is first then, whatever was selected meanwhile. Hidden and shown with no selection made
 * from outside in between, the panel is as it was left. The same holds while the Library tab is
 * the one chosen: the rows are brought into view when the Outline tab is chosen again.
 */
export function useShowSelectedRow(selectedIds: readonly string[], row: string | null): void {
  const { sidebarRef } = useLayoutEngineContext()

  const pressedInList = useRef(false)
  useEffect(() => {
    const onPress = (e: Event): void => {
      const list = e.target instanceof Element ? e.target.closest('[data-panel-list]') : null
      const inList = list !== null && sidebarRef.current?.contains(list) === true
      const presses = !(e instanceof KeyboardEvent) || e.key === 'Enter' || e.key === ' '
      pressedInList.current = inList && presses
    }
    // Heard first, on the way down: before the press does anything, and whatever stops it later.
    for (const press of PRESSES) window.addEventListener(press, onPress, true)
    return () => {
      for (const press of PRESSES) window.removeEventListener(press, onPress, true)
    }
  }, [sidebarRef])

  // What was selected when this last looked. The engine hands out a new list for every change to
  // the layout, so it is compared by what is in it.
  const seen = useRef(selectedIds)
  // Whether the selection changed from outside and its row is still to be brought into view:
  // at once, or, with the outline hidden, when it shows.
  const owed = useRef(false)
  const hidden = useOutlineHidden((s) => s.hidden)
  const tab = useLeftTab((s) => s.tab)
  // Whether the rows are drawn: the panel is not folded away, and shows the outline.
  const drawn = !hidden && tab === 'outline'
  useEffect(() => {
    if (!sameIds(seen.current, selectedIds)) {
      seen.current = selectedIds
      owed.current = !pressedInList.current
    }
    if (!owed.current || !drawn) return
    owed.current = false
    if (row !== null) rowOf(row)?.scrollIntoView({ block: 'nearest' })
  }, [selectedIds, row, drawn])
}
