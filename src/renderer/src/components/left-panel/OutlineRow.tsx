import { useContext, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import {
  HOLDS_SELECTION_TEXT,
  RENAME_FIELD_CLASS,
  RENAME_ROW_CLASS,
  ROW_NAME_CLASS,
  ROW_TOGGLE_CLASS,
  listRowClass,
  rowIndent,
  rowKindClass
} from '@/lib/list-row'
import NameField from '../NameField'
import { OutlineTreeContext } from './outline-tree-context'

export interface OutlineRowProps {
  /** The item's id, which is also what `focusRow` and the tests find the row by (`data-row`). */
  id: string
  /** Steps into the tree: 0 for a row with no row above it in the tree. */
  depth: number
  name: string
  /** The muted text after the name: a size, a type, a count. */
  kind: string
  selected: boolean
  /**
   * Not selected itself, but closed over a row that is and does not show: it gets a lighter mark
   * than a selected row's, and says so to a screen reader.
   */
  holdsSelection?: boolean
  /**
   * Whether the rows under it show. Left out for a row with none under it, which has no
   * triangle.
   */
  open?: boolean
  /** A click on its triangle, or the key that opens or closes it (`OutlineTree`). */
  onToggle?: () => void
  /** Said at the right as ⚠, with this text for a tooltip and for screen readers. */
  warning?: string
  /** A bin's row and a shape's are marked as one (`data-bin-row`, `data-shape-row`). */
  rowKind?: 'bin' | 'shape'
  /** Given while its name is being typed: the field is in the row, in place of its text. */
  renaming?: {
    /** The field's name for screen readers, such as "Bin name". */
    label: string
    value: string
    onRename: (name: string) => void
    /** Typing ended, with or without a new name. */
    onDone: () => void
  }
  /** A click, or Enter or Space with the keyboard on the row (see `pressModifiers`). */
  onClick: (e: React.MouseEvent | React.KeyboardEvent) => void
  /** A double-click, on a row whose name can be typed in place. */
  onRenameStart?: () => void
  /** A right-click, before the menu opens: the menu acts on what is selected. */
  onContextMenu: () => void
}

/**
 * A row of a list in the left panel, the one every list uses: a name, what kind of thing it is,
 * and a warning at the right. It is a row of a tree (`OutlineTree`), which says which row Tab
 * stops at and moves the keyboard between rows; Enter and Space on the row select as a click
 * does. One line whatever its name: a long name is cut with "…", and then shown whole in a
 * tooltip.
 *
 * A row with rows under it starts with a triangle that shows or hides them. A click on the
 * triangle does only that: it selects nothing, and a click on the rest of the row selects and
 * leaves the rows under it as they are. The triangle is not a control of its own for the keyboard
 * or a screen reader: the row says whether it is open (`aria-expanded`), and Right and Left on the
 * row open and close it.
 *
 * While its name is typed the row is still a row of the tree, with the field in it: the tree view
 * pattern (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/) has only rows in a tree and says
 * nothing of a name typed in place. Enter and Esc in the field leave the keyboard on the row.
 */
export default function OutlineRow({
  id,
  depth,
  name,
  kind,
  selected,
  holdsSelection = false,
  open,
  onToggle,
  warning,
  rowKind,
  renaming,
  onClick,
  onRenameStart,
  onContextMenu
}: OutlineRowProps): React.JSX.Element {
  const { tabStop, places, onLeaveWithKeyboard } = useContext(OutlineTreeContext)
  const rowRef = useRef<HTMLDivElement>(null)
  // Whether the name is too long for its line, asked while the pointer is over it. Not when it
  // comes over it: the name, or the panel's width, can change under a pointer that is at rest.
  const [nameCut, setNameCut] = useState(false)

  // A row that goes away with the keyboard on it says so while it still has it: once it is gone
  // the page no longer knows where the keyboard was.
  useLayoutEffect(() => {
    const row = rowRef.current
    return () => {
      if (row !== null && document.activeElement === row) onLeaveWithKeyboard(id)
    }
  }, [id, onLeaveWithKeyboard])

  const place = places.get(id)
  const treeItem = {
    role: 'treeitem',
    'aria-selected': selected,
    // The rows of a tree are side by side whatever their depth, so each one says where it is.
    'aria-level': depth + 1,
    'aria-posinset': place?.posInSet,
    'aria-setsize': place?.setSize,
    // Said only of a row with rows under it.
    'aria-expanded': open,
    'data-row': id,
    'data-bin-row': rowKind === 'bin' ? id : undefined,
    'data-shape-row': rowKind === 'shape' ? id : undefined
  } as const
  const Triangle = open ? ChevronDownIcon : ChevronRightIcon

  if (renaming) {
    return (
      // Tab stops at the field, not at the row around it.
      <div ref={rowRef} {...treeItem} tabIndex={-1} className={RENAME_ROW_CLASS}>
        <NameField
          autoFocus
          aria-label={renaming.label}
          className={RENAME_FIELD_CLASS}
          value={renaming.value}
          onRename={renaming.onRename}
          onDone={({ byKey }) => {
            renaming.onDone()
            // Enter and Esc end the name with the keyboard still here. A click elsewhere, or
            // Tab, has taken it along.
            if (byKey) rowRef.current?.focus()
          }}
        />
      </div>
    )
  }

  return (
    <div
      ref={rowRef}
      {...treeItem}
      tabIndex={tabStop === id ? 0 : -1}
      className={listRowClass(selected ? 'selected' : holdsSelection ? 'holdsSelection' : 'none')}
      style={{ paddingLeft: rowIndent(depth) }}
      onClick={onClick}
      onDoubleClick={onRenameStart}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.altKey) return
        if (e.key !== 'Enter' && e.key !== ' ') return
        // Space would scroll the panel. Enter goes on to the window, as it did from a button:
        // with the keyboard on a row, it still ends a polygon being drawn.
        if (e.key === ' ') e.preventDefault()
        // A key held down is one press.
        if (!e.repeat) onClick(e)
      }}
    >
      <span
        data-row-toggle=""
        className={`${ROW_TOGGLE_CLASS} ${open === undefined ? '' : 'opacity-60 hover:opacity-100'}`}
        // The row says what this shows (`aria-expanded`), so it is not read out a second time.
        aria-hidden="true"
        // Only on a row with rows under it. The click is the triangle's alone: the row is not
        // selected by it, and a second one does not start its name.
        onClick={
          open === undefined
            ? undefined
            : (e) => {
                e.stopPropagation()
                onToggle?.()
              }
        }
        onDoubleClick={open === undefined ? undefined : (e) => e.stopPropagation()}
      >
        {open !== undefined && <Triangle className="size-3" />}
      </span>
      <span
        data-row-name=""
        className={ROW_NAME_CLASS}
        // A tooltip only for a name that is cut: one that fits is all there to read.
        title={nameCut ? name : undefined}
        onMouseMove={(e) => setNameCut(e.currentTarget.scrollWidth > e.currentTarget.clientWidth)}
      >
        {name}
      </span>
      {/* The space keeps the name and the kind apart for screen readers. */}{' '}
      <span data-row-kind="" className={rowKindClass(depth)}>
        {kind}
      </span>
      {warning && (
        <span
          className={`ml-auto shrink-0 pl-2 ${selected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
          title={warning}
        >
          <span aria-hidden="true">⚠</span>
          <span className="sr-only">, {warning}</span>
        </span>
      )}
      {holdsSelection && !selected && <span className="sr-only">, {HOLDS_SELECTION_TEXT}</span>}
    </div>
  )
}
