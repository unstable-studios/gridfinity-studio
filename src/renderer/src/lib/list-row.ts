/** How a row in the sidebar's lists looks. */

/** A row while its name is being typed: the same size as the row it replaces. */
export const RENAME_ROW_CLASS = 'px-2 py-1 text-xs'

/** A row in a list. `select-none` keeps a Shift-click from selecting text. */
export function listRowClass(isSelected: boolean): string {
  return `w-full select-none rounded px-2 py-1 text-left text-xs transition-colors ${
    isSelected
      ? 'bg-blue-600 text-white'
      : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
  }`
}
