/**
 * Holding the history back for an adjustment whose every step is a change of its own. A bin's
 * size is one: the engine has no resize of a bin that is only shown, so each step of a drag on
 * its width is a real change. While the history is held nothing is recorded. Once it is let go,
 * what was done meanwhile is recorded as one undo step, or as none if the layout is back as it
 * was.
 *
 * An adjustment that can be shown without being made, as a pocket's size can (`transient`), needs
 * none of this: it records once, when it ends.
 */

let holds = 0
const watchers = new Set<() => void>()

/** Hold the history back. Returns what lets it go, which does so once however often it is called. */
export function holdHistory(): () => void {
  holds++
  let held = true
  return () => {
    if (!held) return
    held = false
    holds--
    if (holds === 0) for (const watcher of [...watchers]) watcher()
  }
}

export function isHistoryHeld(): boolean {
  return holds > 0
}

/** Call `watcher` each time the history is let go by everything that held it. Returns the undo. */
export function onHistoryLetGo(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => {
    watchers.delete(watcher)
  }
}
