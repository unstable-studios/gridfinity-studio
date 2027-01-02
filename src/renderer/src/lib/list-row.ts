/** How a row of the left panel's outline looks (`OutlineRow`). */

/** A row while its name is being typed: the space a row keeps above and below it. */
export const RENAME_ROW_CLASS = 'my-px'

/** The field a row's name is typed in: the same size as the row it is in. */
export const RENAME_FIELD_CLASS = 'px-2 py-1 text-xs'

/** How a row is marked: selected, closed over something selected that does not show, or neither. */
export type RowMark = 'selected' | 'holdsSelection' | 'none'

const MARK_CLASS: Record<RowMark, string> = {
  selected: 'bg-blue-600 text-white',
  // The selected row's blue at low strength, under text one step stronger than a plain row's.
  holdsSelection:
    'bg-blue-600/15 text-zinc-700 hover:bg-blue-600/25 hover:text-zinc-900 dark:bg-blue-600/30 dark:text-zinc-300 dark:hover:bg-blue-600/40 dark:hover:text-zinc-100',
  none: 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
}

/**
 * What a row with the `holdsSelection` mark says after its name and kind, to a screen reader: the
 * mark itself is only a color.
 */
export const HOLDS_SELECTION_TEXT = 'selection inside'

/**
 * A row in a list: one line, cut where the panel ends, never wrapped. `select-none` keeps a
 * Shift-click from selecting text.
 *
 * The space between two rows is each row's own clear border, not a gap between them, so a list
 * has no point that is not a row: a right-click between two rows opens the menu of one of them.
 */
export function listRowClass(mark: RowMark): string {
  return `flex w-full cursor-default select-none items-baseline overflow-hidden whitespace-nowrap rounded border-y border-transparent bg-clip-padding py-1 pr-2 text-left text-xs transition-colors ${MARK_CLASS[mark]}`
}

/** A row's indent for its depth in the tree: 8 px, and 14 px for each step in. */
export function rowIndent(depth: number): string {
  return `${0.5 + depth * 0.875}rem`
}

/**
 * The cell at the start of a row that holds its triangle, as wide as one step of the indent. A
 * row with nothing under it keeps it empty, so that names line up.
 */
export const ROW_TOGGLE_CLASS = 'flex h-4 w-3.5 shrink-0 items-center justify-center self-center'

/** A row's name: what gives way when the row is too long for its line, ending in "…". */
export const ROW_NAME_CLASS = 'min-w-0 truncate font-medium'

/**
 * The depth from which a row is short of room: its indent and triangle take 78 px or more of a
 * panel 224 px wide, and at the deepest the app allows (a pattern of patterns in a group in a
 * bin) about half of it.
 */
export const DEEP_ROW_DEPTH = 4

/**
 * A row's size or type, after its name. It is whole on a row with room, where the name gives
 * way. On a deep row it gives way first, down to nothing and ending in "…", so that the name
 * keeps all the room there is: a row is told from the others by its name.
 */
export function rowKindClass(depth: number): string {
  return depth < DEEP_ROW_DEPTH ? 'ml-2 shrink-0 opacity-60' : ROW_KIND_GIVES_WAY_CLASS
}

/**
 * A size or type that gives way before the row's name does, whatever the row's depth. A Library
 * row's size is this: the row is picked by its name, and the fields under the list give the
 * size in full.
 */
export const ROW_KIND_GIVES_WAY_CLASS = 'ml-2 min-w-0 shrink-[1000] truncate opacity-60'
