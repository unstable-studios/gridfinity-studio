import { canBeCommand, isTyping, reachesCanvas } from '@/lib/canvas-keys'
import { flushPendingCommits } from '@/lib/pending-commits'
import type { LayoutEngine } from './interface'

/**
 * Call off a drag or a resize on the canvas when the person gives a command, before the
 * command reads the layout. This is the one place for all of them: while the mouse is held, a
 * command comes from a key, whether as a shortcut or in a menu or a field. Keys are heard here
 * first, on the way down from the window. So is a press on a number field, which a drag there
 * changes step by step: the mouse that holds a drag on the canvas can't make one, but a second
 * pointer can, such as another finger. A command with neither, such as an import that ends once
 * its file is read, calls `callOffDrag` itself.
 *
 * A number that is still changing is ended here too, before the command: a drag on a number
 * field that is held, or arrow-key steps the field is still waiting on. So the adjustment is an
 * undo step of its own, and the command another. The keys of a field being typed in are its
 * own, and Esc is how a held drag on a number is given up: the field hears both (see
 * `NumericInput`), and ends its drag itself when any other key is a command.
 *
 * An Esc that calls something off does only that: it is marked as handled, so it doesn't step out
 * of a pattern or leave a tool as well, however long it is held. With a menu or a dialog open it
 * closes that too.
 *
 * Other clicks are not commands here: the mouse can't click in the middle of its own drag.
 *
 * What the app does by itself, such as a new theme, presses no key and leaves the drag alone.
 * Returns the undo.
 */
export function callOffDragOnCommand(
  engine: Pick<LayoutEngine, 'callOffDrag'>,
  target: Window = window
): () => void {
  // Whether the Esc being held called something off. It repeats while it is held.
  let escDone = false
  const onKey = (e: KeyboardEvent): void => {
    if (!canBeCommand(e.key)) return
    // First, so that a number finished below is recorded with the layout as it was before the
    // drag, and not half way through it.
    const calledOff = engine.callOffDrag()
    if (e.key !== 'Escape' && !isTyping(e.target)) flushPendingCommits()
    if (e.key !== 'Escape') return
    escDone = calledOff || (e.repeat && escDone)
    if (escDone && reachesCanvas(e)) e.preventDefault()
  }
  const onPress = (e: PointerEvent): void => {
    if (e.target instanceof Element && e.target.closest('[data-numeric-drag]')) engine.callOffDrag()
  }
  target.addEventListener('keydown', onKey, true)
  target.addEventListener('pointerdown', onPress, true)
  return () => {
    target.removeEventListener('keydown', onKey, true)
    target.removeEventListener('pointerdown', onPress, true)
  }
}
