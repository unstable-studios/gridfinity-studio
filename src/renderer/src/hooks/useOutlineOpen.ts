import { create } from 'zustand'

interface OutlineOpenState {
  /**
   * The ids of the rows that are closed. A row is open unless its id is in here, so a new bin's
   * row is open. An id stays while its row is gone, so a bin that is deleted and brought back by
   * undo comes back closed. It stays while its row has nothing under it, too: a closed bin that
   * loses its last pocket is closed again as soon as it has one.
   */
  closed: ReadonlySet<string>
  /**
   * The rows a row is under, outermost first, or null for an id that has no row. Given by
   * whatever lists the rows (`useOutline`), and null while nothing does.
   */
  rowsOver: ((id: string) => readonly string[] | null) | null
  /** Close a row that is open, or open one that is closed. */
  toggle: (id: string) => void
  /** Open these rows. */
  open: (ids: readonly string[]) => void
  /**
   * Open the rows a row is under, so that it shows: for a command that puts the keyboard on it
   * (`focusRow`) or starts typing its name in it (`startRenaming`). Whether any of them was
   * closed.
   */
  reveal: (id: string) => boolean
  /** Every row open again, as in a project that was just put in place. */
  reset: () => void
}

/**
 * Which rows of the left panel's outline are closed, as the person left them: the panel is rebuilt
 * on every switch between Design and Preview. What is selected does not change it, and neither do
 * undo and redo, Save and Save as. It is for the project as it was put in place:
 * `useEditShortcuts` resets it for each one (new, opened, the same file opened again, an
 * example). It is not in the project file or kept between sessions.
 */
export const useOutlineOpen = create<OutlineOpenState>((set, get) => ({
  closed: new Set(),
  rowsOver: null,
  toggle: (id) =>
    set(({ closed }) => {
      const next = new Set(closed)
      if (!next.delete(id)) next.add(id)
      return { closed: next }
    }),
  open: (ids) =>
    set(({ closed }) =>
      // The same set when nothing closes: whatever reads it is not drawn again for nothing.
      ids.some((id) => closed.has(id))
        ? { closed: new Set([...closed].filter((id) => !ids.includes(id))) }
        : {}
    ),
  reveal: (id) => {
    const { closed, rowsOver, open } = get()
    const over = rowsOver?.(id)?.filter((row) => closed.has(row)) ?? []
    open(over)
    return over.length > 0
  },
  reset: () => set({ closed: new Set() })
}))
