/**
 * Adjustments that have been applied but not yet recorded, such as a drag on a number field
 * that is still held, or a burst of arrow-key steps that ends once the keys go quiet. Text typed
 * in the field after a step is part of the same adjustment: it is applied when that is finished.
 * Anything that depends on the recorded history being current (undo, redo)
 * finishes them first. So does saving, and anything that asks whether there is unsaved work. The
 * baseplate and drawer commands and `removeItems` do too, or the adjustment would be part of their
 * step.
 */

const pending = new Set<() => void>()
const watchers = new Set<() => void>()

const tellWatchers = (): void => {
  for (const watcher of watchers) watcher()
}

/** Register a commit that is waiting to run. Returns a function that withdraws it. */
export function addPendingCommit(commit: () => void): () => void {
  pending.add(commit)
  tellWatchers()
  return () => {
    if (pending.delete(commit)) tellWatchers()
  }
}

export function hasPendingCommits(): boolean {
  return pending.size > 0
}

/**
 * Call `watcher` when an adjustment starts to wait, and once it has been recorded. Returns an
 * unsubscribe function.
 */
export function watchPendingCommits(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => {
    watchers.delete(watcher)
  }
}

/** Run every waiting commit now. */
export function flushPendingCommits(): void {
  if (pending.size === 0) return
  for (const commit of [...pending]) {
    pending.delete(commit)
    commit()
  }
  tellWatchers()
}

/**
 * Settle every field that is still changing. One being typed in keeps its value to itself until
 * it loses the keyboard, or until a step before it is recorded. One being dragged or stepped
 * with the arrow keys has not recorded its steps.
 *
 * What happens by itself, such as the end of an import, leaves a field in a dialog to be typed in.
 */
export function finishFields({ inDialogs = true } = {}): void {
  const focused = document.activeElement
  if (focused instanceof HTMLInputElement && (inDialogs || !focused.closest('[role="dialog"]'))) {
    focused.blur()
  }
  flushPendingCommits()
}
