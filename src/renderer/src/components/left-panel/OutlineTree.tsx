import { useCallback, useEffect, useRef, useState } from 'react'
import { focusRow } from '@/lib/focus-row'
import { isTreeKey, keyToggles, rowForKey, rowInPlaceOf, treePlaces } from '@/lib/tree-rows'
import type { TreeRow } from '@/lib/tree-rows'
import EditContextMenu from '../EditContextMenu'
import type { OutlineRowProps } from './OutlineRow'
import { OutlineTreeContext } from './outline-tree-context'

interface OutlineTreeProps {
  /** The id of the heading that names it. */
  labelledBy: string
  /** Whether several of its rows can be selected at once. */
  multiselectable?: boolean
  /** Rows only (`OutlineRow`), as one flat array keyed by id. */
  children: React.ReactElement<OutlineRowProps>[]
}

/**
 * The id of the row an element is, or is in: the field a row's name is typed in is in its row.
 * Null for anything else.
 */
function rowIdAt(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('[role="treeitem"]')?.dataset.row ?? null
}

/** The ids of the rows a tree shows now, in order, read from the page. */
function rowIdsIn(tree: HTMLElement | null): string[] {
  const rows = tree?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []
  return [...rows].flatMap((row) => row.dataset.row ?? [])
}

/** The row of the item `id` anywhere in the panel, if it shows. */
function rowOnPage(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[role="treeitem"][data-row="${CSS.escape(id)}"]`)
}

/**
 * A list of rows in the left panel, as a tree view
 * (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/), inside the right-click menu its rows
 * share.
 *
 * Tab stops at one row: the one with the keyboard, or coming from outside the first selected row,
 * or the first row. Up, Down, Home and End move the keyboard between the rows that show. Right
 * opens a closed row, and on an open one goes to the first row under it. Left closes an open row,
 * and on a closed row or one with nothing under it goes to the row it is under. Moving, opening
 * and closing select nothing: Enter and Space on a row do (`OutlineRow`). Every other key is left
 * alone, so Delete, Esc and the Cmd keys go on to the window.
 *
 * The rows are side by side in one element whatever their depth, not nested: a row then keeps its
 * element, and the keyboard, when the rows around it are grouped or deleted. Each row says its
 * depth and its place itself (`aria-level`, `aria-posinset`, `aria-setsize`), and whether it is
 * open when it has rows under it (`aria-expanded`). The rows under a closed row are not given to
 * the tree at all.
 *
 * Where the keyboard is, is asked of the page when it matters and never remembered: a row that
 * goes away says so only if the keyboard is on it at that moment. The keyboard then goes with the
 * row if it is now in another list of the panel, or else to the row in its place. So a row
 * deleted from the canvas, with the keyboard elsewhere, moves it nowhere. No row closes over the
 * keyboard: a row closes by its own key, or by its triangle, and pressing that puts the keyboard
 * on the row first, as a press anywhere on a row does.
 */
export default function OutlineTree({
  labelledBy,
  multiselectable = false,
  children
}: OutlineTreeProps): React.JSX.Element {
  const treeRef = useRef<HTMLDivElement>(null)
  const rows = children.map(({ props }) => props)
  const ids = rows.map((row) => row.id)
  const shown = rows.map(({ id, depth, open }): TreeRow => ({ id, depth, open }))
  // A row whose name is being typed holds a text field for now. The keys that move between rows
  // pass it by, and the field is where Tab stops.
  const reachable = rows.filter((row) => !row.renaming)
  const typedIn = reachable.length < rows.length

  // The row the keyboard was last seen on, for the Tab stop. Null once it is seen to leave.
  const [focusedId, setFocusedId] = useState<string | null>(null)
  // A row that is gone has it no more. Otherwise one that undo brings back would be the Tab stop
  // again, in place of the first selected row.
  if (focusedId !== null && !ids.includes(focusedId)) setFocusedId(null)
  const tabStop = typedIn
    ? null
    : reachable.some((row) => row.id === focusedId)
      ? focusedId
      : ((reachable.find((row) => row.selected) ?? reachable[0])?.id ?? null)

  // The row that left in the change just drawn with the keyboard on it (`OutlineRow` says so as
  // it goes, while it still has it). The row itself keeps it where it is now listed, or the row
  // in its place takes it, unless a command has put it somewhere by then: `focusRow` waits a
  // frame, as the commands' own calls do, and theirs come first.
  const leftWithKeyboard = useRef<string | null>(null)
  const onLeaveWithKeyboard = useCallback((id: string) => {
    leftWithKeyboard.current = id
  }, [])
  const shownBefore = useRef<TreeRow[]>([])
  useEffect(() => {
    const gone = leftWithKeyboard.current
    leftWithKeyboard.current = null
    if (gone !== null && !ids.includes(gone)) {
      const next = rowOnPage(gone) ? gone : rowInPlaceOf(shownBefore.current, gone, ids)
      if (next !== null) focusRow(next, { ifLost: true })
    }
    shownBefore.current = shown
  })

  // The row the right-click menu was last opened on, and the rows there were then. The menu has
  // the keyboard while it is open and gives it back to that row when it closes. Only a
  // right-click writes this: a menu tells of its closing a moment late, so when a right-click on
  // another row closed it, that row's record is already here and must stay for its own closing.
  const menuOn = useRef<{ id: string; rows: TreeRow[] } | null>(null)
  /**
   * The menu has closed. If its row is gone from this list, the keyboard goes with it to the list
   * it is in now, as after Take out of bin, or to the row in its place, as after Delete.
   */
  const onMenuClosed = (e: Event): void => {
    const from = menuOn.current
    const now = rowIdsIn(treeRef.current)
    if (from === null || now.includes(from.id)) return
    const next = rowOnPage(from.id) ? from.id : rowInPlaceOf(from.rows, from.id, now)
    if (next === null) return
    e.preventDefault()
    focusRow(next, { ifLost: true })
  }

  return (
    <EditContextMenu onCloseAutoFocus={onMenuClosed}>
      <div
        ref={treeRef}
        role="tree"
        aria-labelledby={labelledBy}
        aria-multiselectable={multiselectable || undefined}
        // The first and last row's clear border, which is the space between two rows.
        className="-my-px"
        onContextMenu={(e) => {
          const id = rowIdAt(e.target)
          menuOn.current = id === null ? null : { id, rows: shown }
        }}
        onFocus={(e) => setFocusedId(rowIdAt(e.target))}
        onBlur={(e) => {
          // The page is asked too: a row can take the keyboard while the field in it gives it
          // up, and then it has not left.
          const tree = e.currentTarget
          if (tree.contains(e.relatedTarget) || tree.contains(document.activeElement)) return
          setFocusedId(null)
        }}
        onKeyDown={(e) => {
          if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
          // A key pressed on a row itself. One typed in a row's name field is the field's.
          const on = e.target
          if (!(on instanceof HTMLElement) || on.getAttribute('role') !== 'treeitem') return
          const from = on.dataset.row
          if (from === undefined || !isTreeKey(e.key)) return
          // An arrow key would scroll the panel.
          e.preventDefault()
          if (keyToggles(reachable, from, e.key)) {
            // A key held down opens or closes once.
            if (!e.repeat) rows.find((row) => row.id === from)?.onToggle?.()
            return
          }
          const to = rowForKey(reachable, from, e.key)
          if (to === null) return
          for (const row of e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')) {
            if (row.dataset.row === to) row.focus()
          }
        }}
      >
        <OutlineTreeContext.Provider
          value={{
            tabStop,
            places: treePlaces(rows),
            onLeaveWithKeyboard
          }}
        >
          {children}
        </OutlineTreeContext.Provider>
      </div>
    </EditContextMenu>
  )
}
