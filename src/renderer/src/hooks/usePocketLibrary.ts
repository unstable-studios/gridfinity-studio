import { create } from 'zustand'
import { MIN_SPACING, type LibraryLayout } from '@/lib/library-pockets'
import { POCKET_LIBRARY } from '@/lib/pocket-library'
import { useOutlineHidden } from './useOutlineHidden'

interface PocketLibraryState {
  /** Whether the sidebar's section is open. */
  open: boolean
  /** Set to put the keyboard in the section once it shows. */
  focus: boolean
  itemId: string
  kind: LibraryLayout['kind']
  columns: number
  rows: number
  spacing: number
}

/**
 * The sidebar's Pocket library section as it was left: the sidebar is rebuilt on every switch
 * between Design and Preview. Not kept between sessions.
 */
export const usePocketLibrary = create<PocketLibraryState>(() => ({
  open: false,
  focus: false,
  itemId: POCKET_LIBRARY[0].id,
  kind: 'one',
  columns: 2,
  rows: 2,
  spacing: MIN_SPACING
}))

/**
 * Open the section and put the keyboard on its first field. The section is in the outline, so
 * the outline is shown first if it is hidden.
 */
export function openPocketLibrary(): void {
  useOutlineHidden.getState().show()
  usePocketLibrary.setState({ open: true, focus: true })
}
