import { useEffect } from 'react'
import PreferencesModal from '@/components/settings/PreferencesModal'
import NewProjectDialog from '@/components/settings/NewProjectDialog'
import { closeAppDialogs, showAppDialog, useAppDialogs } from '@/hooks/useAppDialogs'
import type { AppDialog } from '@/hooks/useAppDialogs'
import { updateActions, useAppUpdate, useAppUpdateWatch } from '@/hooks/useAppUpdate'
import { useArrangeShortcuts } from '@/hooks/useArrangeShortcuts'
import { useCloseGuard } from '@/hooks/useCloseGuard'
import { useEditShortcuts } from '@/hooks/useEditCommands'
import { useExportChoiceReset } from '@/hooks/useExport'
import { useFileShortcuts } from '@/hooks/useFileShortcuts'
import { useGroupShortcuts } from '@/hooks/useGroupCommands'
import { useJoinShortcut } from '@/hooks/useJoinBins'
import { useProject } from '@/hooks/useProject'
import { useProjectName } from '@/hooks/useProjectName'
import AboutDialog from './AboutDialog'
import { AutoArrangeDialog } from './AutoArrangeDialog'
import HelpDialog from './HelpDialog'
import JoinBinsDialog from './JoinBinsDialog'
import PatternDialog from './PatternDialog'

function useWindowTitle(): void {
  const projectName = useProjectName()
  const isModified = useProject((s) => s.isModified)

  useEffect(() => {
    const suffix = isModified ? ' *' : ''
    document.title = `${projectName}${suffix} - Gridfinity Studio`
  }, [projectName, isModified])
}

/** Keeps the list under File > Open recent filled in. */
function useRecentProjects(): void {
  const loadRecentProjects = useProject((s) => s.loadRecentProjects)
  useEffect(() => {
    loadRecentProjects()
  }, [loadRecentProjects])
}

const setOpen =
  (dialog: AppDialog) =>
  (open: boolean): void =>
    showAppDialog(dialog, open)

/**
 * What a window with a project open has exactly one of, in Design and in Preview: the keyboard
 * shortcuts, the close guard, the update state, the recent-projects load, the export choice
 * reset, the window title, and the dialogs. `App` mounts
 * it once beside the top bar, inside the engine's provider. Every dialog is a portal, so it draws
 * nothing where it stands. The top bar and the other menus open the dialogs through their stores
 * (`useAppDialogs`, `useJoinRequest`, `usePatternDialog`) and read commands from the hooks that
 * register nothing (`useEditCommands`, `useArrangeCommands`, `useGroupCommands`,
 * `useJoinCommand`, `useAppUpdate`).
 */
export default function AppHost(): React.JSX.Element {
  // In the order the top bar ran them when it held them, so their listeners are added in it.
  useEditShortcuts()
  useArrangeShortcuts()
  useJoinShortcut()
  useGroupShortcuts()
  useCloseGuard()
  useAppUpdateWatch()
  useRecentProjects()
  useExportChoiceReset()
  useFileShortcuts()
  useWindowTitle()

  const open = useAppDialogs()
  // Closed again when there is no window to show them in, as when the bar kept them.
  useEffect(() => closeAppDialogs, [])
  const updateState = useAppUpdate()
  const createNewProject = useProject((s) => s.createNewProject)

  return (
    <>
      <HelpDialog open={open.help} onOpenChange={setOpen('help')} />
      <JoinBinsDialog />
      <AutoArrangeDialog open={open.autoArrange} onOpenChange={setOpen('autoArrange')} />
      <PatternDialog />
      <AboutDialog
        open={open.about}
        onOpenChange={setOpen('about')}
        updateState={updateState}
        updateActions={updateActions}
      />
      <PreferencesModal open={open.preferences} onOpenChange={setOpen('preferences')} />
      <NewProjectDialog
        open={open.newProject}
        onOpenChange={setOpen('newProject')}
        onCreate={(config) => createNewProject(config)}
      />
    </>
  )
}
