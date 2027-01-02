import { create } from 'zustand'
import type { LeftTabId } from '../../../shared/names'
import { useOutlineHidden } from './useOutlineHidden'

interface LeftTabState {
  /** The tab of the left panel that is chosen in Design. */
  tab: LeftTabId
}

/**
 * Which tab the left panel shows in Design: the outline of the project, or the library
 * (`left-panel/LeftPanelTabs.tsx`). Preview's panel has no tabs.
 *
 * It is where the person is working in one project as it is open now, so it holds through a
 * switch to Preview and back, where the panel is rebuilt, and every project put in place starts
 * on the outline, which lists what it holds: `useEditShortcuts` resets it for each one, as it
 * does the closed rows. It is not in the project file or kept between sessions. Whether the
 * panel is folded away is another setting, kept for the app (`useOutlineHidden`).
 */
export const useLeftTab = create<LeftTabState>(() => ({ tab: 'outline' }))

/**
 * Show a tab of the left panel for a command that works in it: Rename types in a row of the
 * outline, and Add pocket from library picks from the library's list. The panel is shown first
 * if the outline is hidden.
 */
export function showLeftTab(tab: LeftTabId): void {
  useOutlineHidden.getState().show()
  useLeftTab.setState({ tab })
}
