import { useEffect } from 'react'
import { hasUnsavedWork } from '@/lib/unsaved-work'
import { useProject } from './useProject'

/**
 * Keeps the main process told whether closing the window would lose work, and saves the
 * project when the person chooses Save on the way out. Mount this once.
 */
export function useCloseGuard(): void {
  // The store's copy of the layout follows every edit, so this does too.
  const unsaved = useProject(hasUnsavedWork)
  const saveProject = useProject((s) => s.saveProject)

  useEffect(() => {
    window.api?.closeGuard?.setUnsaved(unsaved)
  }, [unsaved])

  useEffect(() => window.api?.closeGuard?.onSaveRequested(() => saveProject()), [saveProject])
}

/**
 * Ask about unsaved work, if there is any, before another project takes this one's place.
 * Resolves to whether it may. Needs `useCloseGuard` mounted, which saves when asked to.
 */
export async function mayReplaceProject(): Promise<boolean> {
  const guard = window.api?.closeGuard
  if (!guard) return true
  // Told again here: an edit finished by the same key press may not have been rendered yet.
  guard.setUnsaved(hasUnsavedWork(useProject.getState()))
  return guard.mayReplaceProject()
}
