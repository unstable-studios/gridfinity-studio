/**
 * Selection in a list of rows, as file managers do it: a plain click picks one row,
 * Cmd or Ctrl adds or removes a row, and Shift picks everything from the last row
 * clicked to this one. A row takes the same from the keyboard (`pressModifiers`).
 */

export interface ListClick {
  /** Every row's id, in the order shown. */
  order: string[]
  /** What is selected now. */
  selected: string[]
  /** The row clicked. */
  clicked: string
  /** The row a Shift-click reaches back to: the last one clicked without Shift. */
  anchor: string | null
  shift: boolean
  /** Cmd on a Mac, Ctrl elsewhere. */
  toggle: boolean
  /**
   * For a list whose rows are under other rows: what a Shift-click reaches from the row last
   * picked to the one clicked, or null with nothing to reach between. Left out, it is every row
   * of `order` from the one to the other.
   */
  rangeOf?: (anchor: string, clicked: string) => string[] | null
}

export interface ListSelection {
  selected: string[]
  anchor: string | null
}

/** A click or a key press on a row, as far as the selection reads it. */
export interface RowPress {
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  /** The key, for a press of the keyboard. */
  key?: string
}

/**
 * What a press on a row asks of the selection. A click, or Enter, picks the row alone; with Cmd
 * or Ctrl it adds or removes the row, and with Shift it reaches from the last row picked. Space
 * adds or removes the row with no other key held, and reaches with Shift, as the tree view
 * pattern has it for a tree where several rows can be selected
 * (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/).
 */
export function pressModifiers(press: RowPress): Pick<ListClick, 'shift' | 'toggle'> {
  const space = press.key === ' '
  return {
    shift: press.shiftKey,
    toggle: press.metaKey || press.ctrlKey || (space && !press.shiftKey)
  }
}

export function selectionAfterClick(click: ListClick): ListSelection {
  const { order, selected, clicked, shift, toggle } = click

  // The selection can change on the canvas between clicks. A row that is no longer selected
  // is not where the person last was, so reach back to the last selected row instead.
  const stillSelected = click.anchor !== null && selected.includes(click.anchor)
  const anchor = stillSelected
    ? click.anchor
    : (selected.filter((id) => order.includes(id)).at(-1) ?? null)

  if (shift) {
    const between = (from: string): string[] | null => {
      const [start, end] = [order.indexOf(from), order.indexOf(clicked)]
      if (start === -1 || end === -1) return null
      return order.slice(Math.min(start, end), Math.max(start, end) + 1)
    }
    const range = anchor === null ? null : (click.rangeOf ?? between)(anchor, clicked)
    // With nothing to reach back to, a Shift-click is a plain click.
    if (range === null) return { selected: [clicked], anchor: clicked }
    // With Cmd or Ctrl as well, the range is added to what is already selected.
    const kept = toggle ? selected.filter((id) => !range.includes(id)) : []
    return { selected: [...kept, ...range], anchor }
  }

  if (toggle) {
    return {
      selected: selected.includes(clicked)
        ? selected.filter((id) => id !== clicked)
        : [...selected, clicked],
      anchor: clicked
    }
  }

  return { selected: [clicked], anchor: clicked }
}
