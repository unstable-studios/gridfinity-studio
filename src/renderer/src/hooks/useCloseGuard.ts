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
