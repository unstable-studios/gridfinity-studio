/**
 * Put the keyboard on an item's row in the left panel's lists, once it is drawn: for a command that
 * takes away the control it was started from. With `ifLost`, only when the keyboard is nowhere, as
 * when it was on a row that is gone.
 */
export function focusRow(id: string, { ifLost = false } = {}): void {
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (ifLost && active && active !== document.body && active.isConnected) return
    document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus()
  })
}
