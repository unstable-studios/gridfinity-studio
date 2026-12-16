import { commandKey } from './canvas-keys'
import type { KeyPress } from './canvas-keys'

/** A command from the File menu, or Preferences. */
export type FileCommand = 'new' | 'open' | 'save' | 'saveAs' | 'preferences'

/** The file shortcuts, by the key the keyboard layout types with the command key alone. */
const FILE_KEYS: Record<string, FileCommand> = {
  n: 'new',
  o: 'open',
  s: 'save',
  ',': 'preferences'
}

/**
 * The file command a key press asks for: the platform's command key and N, O, S or Comma, or
 * Shift and S to save as. Matched by what the layout types (see `commandKey`).
 */
export function fileCommandForKey(e: KeyPress): FileCommand | undefined {
  const key = commandKey(e)
  if (key !== null && Object.hasOwn(FILE_KEYS, key)) return FILE_KEYS[key]
  return commandKey(e, { shift: true }) === 's' ? 'saveAs' : undefined
}
