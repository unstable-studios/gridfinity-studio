import type { LayoutEngine } from './interface'

/** Keys that change how a drag snaps, or nothing, while it goes on. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock'])

/**
 * Call off a drag or a resize on the canvas when the person gives a command, before the
 * command reads the layout. This is the one place for all of them: while the mouse is held, a
 * command comes from a key, whether as a shortcut or in a menu or a field. Keys are heard here
 * first, on the way down from the window. A command with no key in it, such as an import that
 * ends once its file is read, calls `callOffDrag` itself.
 *
 * Clicks are not commands here. The mouse can't click in the middle of its own drag, and a menu
 * that is fading out makes a click of its own when the drag is let go over it, ahead of the drop.
 *
 * What the app does by itself, such as a new theme, presses no key and leaves the drag alone.
 * Returns the undo.
 */
export function callOffDragOnCommand(
  engine: Pick<LayoutEngine, 'callOffDrag'>,
  target: Window = window
): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (!MODIFIERS.has(e.key)) engine.callOffDrag()
  }
  target.addEventListener('keydown', onKey, true)
  return () => target.removeEventListener('keydown', onKey, true)
}
