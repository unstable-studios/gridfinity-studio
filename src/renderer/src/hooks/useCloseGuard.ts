import { useEffect } from 'react'
import { useLayoutEngine } from '@/layout-engine'
import { hasUnsavedWork } from '@/lib/unsaved-work'
import { useProject } from './useProject'

/** Tell the main process whether there is unsaved work, as of now. Returns the same. */
function reportUnsaved(): boolean {
  const unsaved = hasUnsavedWork(useProject.getState())
  window.api?.closeGuard?.setUnsaved(unsaved)
  return unsaved
}

/** Store a value still being typed. A field keeps it to itself until it loses the keyboard. */
export function finishTyping(): void {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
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

  // What is typed only counts once its field stores it. Until then the main process knows
  // someone is typing, and has it stored before it decides whether to ask.
  useEffect(() => {
    const guard = window.api?.closeGuard
    if (!guard) return
    const onInput = (): void => guard.setTyping(true)
    const onLeave = (): void => {
      // The field has stored its value by now. Said first, so there is no moment without either.
      reportUnsaved()
      guard.setTyping(false)
    }
    document.addEventListener('input', onInput)
    document.addEventListener('focusout', onLeave)
    const stopFinishing = guard.onFinishTyping(() => {
      // Asked by closing the window, so there is no key to call off a drag before the field
      // reads the layout to store its value.
      engine?.callOffDrag()
      finishTyping()
      return reportUnsaved()
    })
    return () => {
      document.removeEventListener('input', onInput)
      document.removeEventListener('focusout', onLeave)
      stopFinishing()
    }
  }, [engine])

  useEffect(
    () =>
      window.api?.closeGuard?.onSaveRequested(
        // Work added while the project was being saved is not in the file.
        async () => (await saveProject()) && !hasUnsavedWork(useProject.getState())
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
    finishTyping()
    reportUnsaved()
    if ((await window.api?.closeGuard?.mayReplaceProject()) ?? true) await replace()
  } finally {
    replacing = false
  }
}
