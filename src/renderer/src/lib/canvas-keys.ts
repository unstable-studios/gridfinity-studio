/** Whether a key press belongs to a text field and must be left to it. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

/**
 * An open dialog, alert, popover, menu (dropdown, context or menubar, and their submenus) or
 * select list. One that is closing stays on the page while it fades out. Tooltips, tabs and
 * collapsibles say open or active too, but have none of these roles.
 */
const open = (roles: string[]): string =>
  roles.map((role) => `[role="${role}"][data-state="open"]`).join(', ')
const OPEN_MENU = open(['menu', 'listbox'])
const OPEN_LAYER = `${open(['dialog', 'alertdialog'])}, ${OPEN_MENU}`

/** Whether a menu or select list is open. It has no text of its own to select or copy. */
export function menuIsOpen(): boolean {
  return document.querySelector(OPEN_MENU) !== null
}

/**
 * Whether a key press can act on the canvas. Not one typed in a text field, which keeps its own
 * undo and Backspace, and not one pressed while a dialog, alert, popover, menu or select list is
 * open: its keys are its own. A key that closes the menu or dialog, such as Esc or Enter on a
 * select list's option, reaches window listeners after the layer has closed, so this lets it
 * through: a listener must also check `e.defaultPrevented`.
 */
export function reachesCanvas(e: KeyboardEvent): boolean {
  return !isTyping(e.target) && document.querySelector(OPEN_LAYER) === null
}

/** What the punctuation keys type on a US layout, by their place. */
const US_PUNCTUATION: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/'
}

/**
 * The key a press names, lowercased. Letters are the character the layout types, so a shortcut
 * follows the keyboard layout. Where a key types a letter outside the Latin script, the key in
 * that place on a US layout is used: on Russian, the Comma key types б, so Comma is used. A Latin
 * letter outside a–z, such as ö on Turkish, is kept, so it matches no shortcut.
 */
export function layoutKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (/^\p{L}$/u.test(key) && !/^\p{Script=Latin}$/u.test(key)) {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase()
    if (Object.hasOwn(US_PUNCTUATION, e.code)) return US_PUNCTUATION[e.code]
  }
  return key
}

/** A key press, as the shortcut checks read it. */
export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>

/**
 * The key pressed with the platform's command key, without Alt, as the layout names it (see
 * `layoutKey`). With `shift`, Shift must be held too; without it, Shift must not be. Null for
 * any other press.
 */
export function commandKey(e: KeyPress, { shift = false } = {}): string | null {
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey !== shift || e.altKey) return null
  return layoutKey(e)
}
