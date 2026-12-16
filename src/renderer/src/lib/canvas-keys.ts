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

/**
 * The key a press names, lowercased. Letters are the character the layout types, so a shortcut
 * follows the keyboard layout. On a layout without Latin letters, the key in that place on a US
 * layout is used.
 */
export function layoutKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (/^\p{L}$/u.test(key) && !/^[a-z]$/.test(key) && /^Key[A-Z]$/.test(e.code)) {
    return e.code.slice(3).toLowerCase()
  }
  return key
}

/** A key press, as the shortcut checks read it. */
export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

/**
 * The key pressed with the platform's command key alone, without Shift or Alt, as the layout
 * names it (see `layoutKey`). Null for any other press.
 */
export function commandKey(e: KeyPress): string | null {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return null
  return layoutKey(e)
}
