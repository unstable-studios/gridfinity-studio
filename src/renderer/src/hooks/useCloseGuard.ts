import { useEffect } from 'react'
import { useLayoutEngine } from '@/layout-engine'
import { finishFields, hasPendingCommits, watchPendingCommits } from '@/lib/pending-commits'
import { hasUnsavedWork } from '@/lib/unsaved-work'
import { useProject } from './useProject'

/** Tell the main process whether there is unsaved work, as of now. Returns the same. */
function reportUnsaved(): boolean {
  const unsaved = hasUnsavedWork(useProject.getState())
  window.api?.closeGuard?.setUnsaved(unsaved)
  return unsaved
}

/**
 * Keeps the main process told whether closing the window would lose work, and saves the
 * project when the person chooses Save on the way out. Mount this once.
 */
export function useCloseGuard(): void {
  const engine = useLayoutEngine()
  // The store's copy of the layout follows every edit, so this does too.
  const unsaved = useProject(hasUnsavedWork)
  const saveProject = useProject((s) => s.saveProject)

  useEffect(() => {
    window.api?.closeGuard?.setUnsaved(unsaved)
  }, [unsaved])

  // What is typed, scrolled or scrubbed only counts once its field stores it. Until then the
  // main process knows a field is changing, and has it stored before it decides whether to ask.
  useEffect(() => {
    const guard = window.api?.closeGuard
    if (!guard) return
    let typing = false
    const report = (): void => {
      const changing = typing || hasPendingCommits()
      // The field has stored its value by now. Said first, so there is no moment without either.
      if (!changing) reportUnsaved()
      guard.setTyping(changing)
    }
    const onInput = (): void => {
      typing = true
      report()
    }
    const onLeave = (): void => {
      typing = false
      report()
    }
    document.addEventListener('input', onInput)
    document.addEventListener('focusout', onLeave)
    const stopWatching = watchPendingCommits(report)
    const stopFinishing = guard.onFinishTyping(() => {
      // Asked by closing the window, so there is no key to call off a drag before the field
      // reads the layout to store its value.
      engine?.callOffDrag()
      finishFields()
      return reportUnsaved()
    })
    return () => {
      document.removeEventListener('input', onInput)
      document.removeEventListener('focusout', onLeave)
      stopWatching()
      stopFinishing()
    }
  }, [engine])

  useEffect(
    () =>
      window.api?.closeGuard?.onSaveRequested(
        // Work added while the project was being saved is not in the file, nor is what a field
        // was scrolled or scrubbed to meanwhile.
        async () =>
          (await saveProject()) && !hasPendingCommits() && !hasUnsavedWork(useProject.getState())
      ),
    [saveProject]
  )
}

/** While another project is on its way in, a second request for one is dropped. */
let replacing = false

/**
 * Ask about unsaved work, if there is any, then run `replace`, which puts another project in
 * this one's place. Needs `useCloseGuard` mounted, which saves when asked to.
 */
export async function replaceProject(replace: () => unknown): Promise<void> {
  if (replacing) return
  replacing = true
  try {
    finishFields()
    reportUnsaved()
    if ((await window.api?.closeGuard?.mayReplaceProject()) ?? true) await replace()
  } finally {
    replacing = false
  }
}
