/** Whether a key press belongs to a text field and must be left to it. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

/** An open dialog, alert or popover. One that is closing stays on the page while it fades out. */
const OPEN_DIALOG = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'

/**
 * Whether a key press can act on the canvas. Not one typed in a text field, which keeps its own
 * undo and Backspace, and not one pressed while a dialog, alert or popover is open.
 */
export function reachesCanvas(e: KeyboardEvent): boolean {
  return !isTyping(e.target) && document.querySelector(OPEN_DIALOG) === null
}
