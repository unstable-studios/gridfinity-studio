import { useEffect } from 'react'
import NewProjectDialog from '@/components/settings/NewProjectDialog'
import { showAppDialog, useAppDialogs } from '@/hooks/useAppDialogs'
import { useAppMode } from '@/hooks/useAppMode'
import { useProject } from '@/hooks/useProject'

/**
 * The New project dialog with what opens it and what Create does. A window shows a project or
 * the Welcome screen, and each of the two mounts this (`AppHost`, `WelcomeScreen`), so there is
 * one at a time. Anything else only opens it: `showAppDialog('newProject')`.
 */
export default function NewProjectHost({
  onCloseAutoFocus
}: {
  /** As `NewProjectDialog`'s: for a window where the keyboard has a place to go back to. */
  onCloseAutoFocus?: (event: Event) => void
}): React.JSX.Element {
  const open = useAppDialogs((dialogs) => dialogs.newProject)
  const createNewProject = useProject((s) => s.createNewProject)
  const { mode, setActiveTool } = useAppMode()

  // Closed when what mounts it goes, so it is not open over whatever the window shows next.
  useEffect(() => () => showAppDialog('newProject', false), [])

  return (
    <NewProjectDialog
      open={open}
      onOpenChange={(to) => showAppDialog('newProject', to)}
      onCreate={(config) => {
        createNewProject(config)
        // A project that starts with its space starts at Select, whatever tool the project
        // before it was left with. Preview has no tool, and gets Select when Design is chosen.
        if (config.space && mode === 'layout') setActiveTool('select')
      }}
      onCloseAutoFocus={onCloseAutoFocus}
    />
  )
}
