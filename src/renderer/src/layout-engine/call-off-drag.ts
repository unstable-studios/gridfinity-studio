import { reachesCanvas } from '@/lib/canvas-keys'
import type { LayoutEngine } from './interface'

/**
 * Keys that are never a command: modifiers, which change how a drag snaps, and those for the
 * computer itself, such as its volume. Named as in https://www.w3.org/TR/uievents-key/.
 */
const NO_COMMAND =
  /^(Shift|Control|Alt|AltGraph|Meta|Super|Hyper|Fn|Symbol|\w+Lock|PrintScreen|Power|PowerOff|Eject|Standby|Hibernate|WakeUp|(Audio|Media|Microphone|Brightness)\w+)$/

/**
 * Call off a drag or a resize on the canvas when the person gives a command, before the
 * command reads the layout. This is the one place for all of them: while the mouse is held, a
 * command comes from a key, whether as a shortcut or in a menu or a field. Keys are heard here
 * first, on the way down from the window. So is the wheel over a number field, which steps it. A
 * command with neither, such as an import that ends once its file is read, calls `callOffDrag`
 * itself.
 *
 * An Esc that calls something off does only that: it is marked as handled, so it doesn't step out
 * of a pattern or leave a tool as well, however long it is held. With a menu or a dialog open it
 * closes that too.
 *
 * Clicks are not commands here: the mouse can't click in the middle of its own drag.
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
    if (NO_COMMAND.test(e.key)) return
    const calledOff = engine.callOffDrag()
    if (e.key !== 'Escape') return
    escDone = calledOff || (e.repeat && escDone)
    if (escDone && reachesCanvas(e)) e.preventDefault()
  }
  const onWheel = (e: WheelEvent): void => {
    if (e.target instanceof Element && e.target.closest('[data-wheel-steps]')) engine.callOffDrag()
  }
  target.addEventListener('keydown', onKey, true)
  target.addEventListener('wheel', onWheel, { capture: true, passive: true })
  return () => {
    target.removeEventListener('keydown', onKey, true)
    target.removeEventListener('wheel', onWheel, true)
  }
}
