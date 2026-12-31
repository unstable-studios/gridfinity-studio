import { useEffect } from 'react'
import { fileCommandForKey } from '@/lib/file-keys'
import { showAppDialog } from './useAppDialogs'
import { replaceProject } from './useCloseGuard'
import { useProject } from './useProject'

/**
 * New project, as the File menu and its key ask for it: the dialog, once unsaved work is
 * settled.
 */
export function newProject(): Promise<void> {
  return replaceProject(() => showAppDialog('newProject'))
}

/**
 * Open project: the file at `filePath`, or the one the person picks, once unsaved work is
 * settled.
 */
export function openProject(filePath?: string): Promise<void> {
  return replaceProject(() => useProject.getState().loadProject(filePath))
}

/**
 * The keyboard shortcuts for the File menu and for Preferences (undo and redo are
 * `useEngineUndoRedo`'s). Mount this once: two would run every shortcut twice.
 */
export function useFileShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const command = fileCommandForKey(e)
      if (!command) return
      e.preventDefault()
      if (command === 'preferences') showAppDialog('preferences')
      else if (command === 'new') void newProject()
      else if (command === 'open') void openProject()
      else if (command === 'save') void useProject.getState().saveProject()
      else void useProject.getState().saveProjectAs()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
