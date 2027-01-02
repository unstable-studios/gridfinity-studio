import { create } from 'zustand'
import { MIN_SPACING, type LibraryLayout } from '@/lib/library-pockets'
import { stockKey } from '@/lib/library-sections'
import { POCKET_LIBRARY } from '@/lib/pocket-library'
import { showLeftTab } from './useLeftTab'

interface PocketLibraryState {
  /** Set to put the keyboard in the list, on the picked row, once the Library tab shows. */
  focus: boolean
  /**
   * The row of the list that is picked, by its key (`entryKey` in `lib/library-sections.ts`).
   * One always is: the first item until another is picked.
   */
  picked: string
  kind: LibraryLayout['kind']
  columns: number
  rows: number
  spacing: number
}

/**
 * The left panel's Library tab as it was left: what is picked in its list, and how many to add.
 * The tab is drawn only while it is the one chosen, and the panel is rebuilt on every switch
 * between Design and Preview. Not kept between sessions. Which tab is chosen is `useLeftTab`.
 */
export const usePocketLibrary = create<PocketLibraryState>(() => ({
  focus: false,
  picked: stockKey(POCKET_LIBRARY[0].id),
  kind: 'one',
  columns: 2,
  rows: 2,
  spacing: MIN_SPACING
}))

/**
 * Show the Library tab and put the keyboard in its list, on the picked row: what the rail's
 * Library tool and Add pocket from library… in a bin's right-click menu do. The tab is in the
 * left panel, so the panel is shown first if the outline is hidden.
 */
export function openPocketLibrary(): void {
  showLeftTab('library')
  usePocketLibrary.setState({ focus: true })
}
