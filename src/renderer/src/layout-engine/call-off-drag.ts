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
    if (!NO_COMMAND.test(e.key)) engine.callOffDrag()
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
