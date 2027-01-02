import { useLeftTab } from '@/hooks/useLeftTab'
import { useOutlineHidden } from '@/hooks/useOutlineHidden'
import { useOutlineOpen } from '@/hooks/useOutlineOpen'
import { chosenLeftTab, outlineToggle } from './outline-panel'

/** The row of the item `id` in the left panel, if it shows. */
export function rowOf(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
}

/**
 * Put the keyboard on an item's row in the left panel, once it is drawn: for a command that takes
 * away the control it was started from. With `ifLost`, only when the keyboard is nowhere, as when
 * it was on a row that is gone.
 *
 * A row under a closed row does not show. The rows it is under are opened first
 * (`useOutlineOpen`), and it takes the keyboard a frame later, once it is drawn. Nothing is
 * opened when the keyboard is left where it is.
 *
 * While the outline is hidden no row shows, and the outline stays hidden: the button that shows
 * it takes the keyboard in the row's place, as all of the outline there is then. While the
 * Library tab is the one chosen no row shows either, and the tab stays chosen: it takes the
 * keyboard in the row's place, since a tab that takes the keyboard is chosen by that, and a
 * command that selects never changes what the panel shows.
 */
export function focusRow(id: string, { ifLost = false } = {}): void {
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (ifLost && active && active !== document.body && active.isConnected) return
    if (useOutlineHidden.getState().hidden) {
      outlineToggle()?.focus()
      return
    }
    if (useLeftTab.getState().tab !== 'outline') {
      chosenLeftTab()?.focus()
      return
    }
    const row = rowOf(id)
    if (row) {
      row.focus()
      return
    }
    if (useOutlineOpen.getState().reveal(id)) requestAnimationFrame(() => rowOf(id)?.focus())
  })
}
