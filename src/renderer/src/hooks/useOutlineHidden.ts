import { create } from 'zustand'

/**
 * Whether the outline, the left panel, is hidden: folded to the project's name and one button
 * (`left-panel/LeftPanel.tsx`), in Design and in Preview alike.
 *
 * It is how the window is arranged, not a part of any project, so it is kept on this computer
 * and for the app: hidden stays hidden through New project, another project and a restart, until
 * the person shows it. Held here as well as in storage, so it holds until the app is closed even
 * when storage cannot be written.
 */

const STORAGE_KEY = 'gridfinity-studio:outline-hidden'

/**
 * What a screen reader hears when the outline is hidden or shown, whatever did it: the panel's
 * own button, Edit > Hide outline, or a command that needs the outline in view. The button's
 * name changes under the keyboard as well, from Hide outline to Show outline, but a screen
 * reader can't be counted on to say a new name on the control it is already on.
 */
export const OUTLINE_HIDDEN_TEXT = 'Outline hidden'
export const OUTLINE_SHOWN_TEXT = 'Outline shown'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/**
 * The stored choice: hidden only when storage says so in the words this writes. Nothing stored,
 * anything else stored and storage that can't be read all give the outline shown.
 */
export function readOutlineHidden(store?: Store): boolean {
  try {
    return (store ?? localStorage).getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/** Keep the choice for the next start. */
export function writeOutlineHidden(hidden: boolean, store?: Store): void {
  try {
    ;(store ?? localStorage).setItem(STORAGE_KEY, String(hidden))
  } catch {
    // Storage can be unavailable. The choice still holds until the app is closed.
  }
}

interface OutlineHiddenState {
  hidden: boolean
  /**
   * The last change as a screen reader is told it, in a status region that is always on the page
   * (`LeftPanel`). Empty until the first change: nothing is said of how the window opened.
   */
  said: string
  /** Hide or show the outline. Nothing changes, and nothing is said, when it is so already. */
  setHidden: (hidden: boolean) => void
  /**
   * Show it for a command that works in it: Rename, and Add pocket from library. Those go through
   * `showLeftTab`, which also chooses the tab they work in.
   */
  show: () => void
}

export const useOutlineHidden = create<OutlineHiddenState>((set, get) => ({
  hidden: readOutlineHidden(),
  said: '',
  setHidden: (hidden) => {
    if (get().hidden === hidden) return
    set({ hidden, said: hidden ? OUTLINE_HIDDEN_TEXT : OUTLINE_SHOWN_TEXT })
    writeOutlineHidden(hidden)
  },
  show: () => get().setHidden(false)
}))
