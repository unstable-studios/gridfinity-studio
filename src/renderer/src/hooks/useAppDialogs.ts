import { create } from 'zustand'

/**
 * The dialogs the menus and the file shortcuts open. Join bins and Pattern open from what is
 * selected, and keep that themselves (`useJoinRequest`, `usePatternDialog`).
 */
export type AppDialog = 'help' | 'autoArrange' | 'about' | 'preferences' | 'newProject'

const ALL_CLOSED: Record<AppDialog, boolean> = {
  help: false,
  autoArrange: false,
  about: false,
  preferences: false,
  newProject: false
}

/**
 * Which of them are open. Each is open or closed on its own: a shortcut can open one over
 * another. `AppHost` draws them, and the Welcome screen draws New project too (both through
 * `NewProjectHost`), so anything else only opens them (`showAppDialog`).
 */
export const useAppDialogs = create<Record<AppDialog, boolean>>(() => ALL_CLOSED)

/** Open a dialog, or close it. */
export function showAppDialog(dialog: AppDialog, open = true): void {
  useAppDialogs.setState({ [dialog]: open })
}

/** Close them all, as when there is no longer a window to show them in. */
export function closeAppDialogs(): void {
  useAppDialogs.setState(ALL_CLOSED)
}
