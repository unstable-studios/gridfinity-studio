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

/**
 * Keys that are never a command: modifiers, which change how a drag snaps and how far a step of
 * a number goes, and those for the computer itself, such as its volume. Named as in
 * https://www.w3.org/TR/uievents-key/.
 */
const NO_COMMAND =
  /^(Shift|Control|Alt|AltGraph|Meta|Super|Hyper|Fn|Symbol|\w+Lock|PrintScreen|Power|PowerOff|Eject|Standby|Hibernate|WakeUp|(Audio|Media|Microphone|Brightness)\w+)$/

/** Whether a key can give a command: any key but a modifier or one for the computer itself. */
export function canBeCommand(key: string): boolean {
  return !NO_COMMAND.test(key)
}

/**
 * Whether the focus is on a closed select list, a row of a list that one thing is picked from
 * (the Library tab's, which took the place of a select list) or a number field that isn't being
 * edited. They keep the focus after a value is picked or entered. Delete and Backspace there are
 * meant for the value, not for what is selected on the canvas. Other controls, such as a row of
 * the left panel's outline or a tool, leave those keys to the canvas.
 */
export function onValueField(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.matches('[role="combobox"], [role="option"], [data-numeric-field]')
  )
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
 * The keyboard layout last read: each key's code and what it types with no modifier, as the
 * Keyboard Map API gives it. Null until it is known, or where the API isn't there.
 */
let layout: ReadonlyMap<string, string> | null = null
/** The characters `layout` types, lowercased. */
let typed: ReadonlySet<string> = new Set()
/** Reads the layout again without waiting for it, while `watchKeyboardLayout` is watching. */
let reread: (() => void) | null = null

/**
 * Set the keyboard layout `layoutKey` reads: each key's code and what it types with no
 * modifier. Null, or a map with no keys, when it isn't known. `watchKeyboardLayout` keeps it
 * current; tests set it.
 */
export function setKeyboardLayout(next: ReadonlyMap<string, string> | null): void {
  layout = next !== null && next.size > 0 ? next : null
  typed = new Set(layout ? [...layout.values()].map((value) => value.toLowerCase()) : [])
}

/** The part of the Keyboard Map API this reads, which TypeScript's DOM types don't have. */
export interface KeyboardLayoutSource {
  getLayoutMap(): Promise<ReadonlyMap<string, string>>
}

/**
 * Keep the keyboard layout current from the Keyboard Map API: now, each time the window gets
 * the keyboard back, and when a press shows the layout read isn't the one in use (see
 * `layoutKey`). Chromium fires no event when the layout changes. Key handlers read the last
 * layout read and never wait for one. Without the API, or until it answers, the layout stays
 * unknown. Returns a function that stops watching.
 */
export function watchKeyboardLayout(
  source: Partial<KeyboardLayoutSource> = (
    navigator as Navigator & { keyboard?: Partial<KeyboardLayoutSource> }
  ).keyboard ?? {}
): () => void {
  if (typeof source.getLayoutMap !== 'function') return () => {}
  const keyboard = source as KeyboardLayoutSource
  let watching = true
  let reading = false
  const read = (): void => {
    if (reading) return
    reading = true
    // Started in a promise, so a read that throws is refused like one that rejects.
    Promise.resolve()
      .then(() => keyboard.getLayoutMap())
      .then(
        (next) => {
          if (watching) setKeyboardLayout(next)
        },
        // Refused, as when the window isn't in front: the last layout read still stands.
        () => {}
      )
      .finally(() => {
        reading = false
      })
  }
  read()
  window.addEventListener('focus', read)
  reread = read
  return () => {
    watching = false
    window.removeEventListener('focus', read)
    if (reread === read) reread = null
  }
}

/** The US key in a key's place, for a letter key or a punctuation key. */
function usKeyAt(code: string): string | undefined {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  return Object.hasOwn(US_PUNCTUATION, code) ? US_PUNCTUATION[code] : undefined
}

/**
 * The key a press names, lowercased. Letters are the character the layout types, so a shortcut
 * follows the keyboard layout. Where a key types a letter or mark outside the Latin script, the
 * key in that place on a US layout is used: on Russian, the Comma key types б, so Comma is used.
 *
 * A Latin letter outside a–z, such as ö, is kept, so it matches no shortcut, when the layout
 * types the US key's character on a key of its own: on Turkish F, ö is where US has X, and x is
 * on another key. When the layout types it on no key without a modifier, the US key is used, so
 * the shortcut can still be pressed: on Turkmen, ü is where US has X, and x needs AltGr.
 *
 * The letter is also kept with the layout unknown (see `watchKeyboardLayout`), and when the
 * layout read doesn't type that letter on that key. Then the layout read isn't the one in use,
 * as after a switch the browser didn't report, so it is read again for the next press: a
 * shortcut missed once is better than the wrong command.
 */
export function layoutKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (!/^[\p{L}\p{M}]$/u.test(key) || /^[a-z]$/.test(key)) return key
  const us = usKeyAt(e.code)
  if (us === undefined) return key
  if (!/^\p{Script=Latin}$/u.test(key)) return us
  if (layout === null) return key
  if (layout.get(e.code)?.toLowerCase() !== key) {
    reread?.()
    return key
  }
  return typed.has(us) ? key : us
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
