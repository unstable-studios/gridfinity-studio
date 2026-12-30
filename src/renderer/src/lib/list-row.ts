/** How a row in the left panel's lists looks (`OutlineRow`). */

/** A row while its name is being typed: the space a row keeps above and below it. */
export const RENAME_ROW_CLASS = 'my-px'

/** The field a row's name is typed in: the same size as the row it is in. */
export const RENAME_FIELD_CLASS = 'px-2 py-1 text-xs'

/**
 * A row in a list: one line, cut where the panel ends, never wrapped. `select-none` keeps a
 * Shift-click from selecting text.
 *
 * The space between two rows is each row's own clear border, not a gap between them, so a list
 * has no point that is not a row: a right-click between two rows opens the menu of one of them.
 */
export function listRowClass(isSelected: boolean): string {
  return `flex w-full cursor-default select-none items-baseline overflow-hidden whitespace-nowrap rounded border-y border-transparent bg-clip-padding px-2 py-1 text-left text-xs transition-colors ${
    isSelected
      ? 'bg-blue-600 text-white'
      : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
  }`
}

/** A row's name: what gives way when the row is too long for its line, ending in "…". */
export const ROW_NAME_CLASS = 'min-w-0 truncate font-medium'
