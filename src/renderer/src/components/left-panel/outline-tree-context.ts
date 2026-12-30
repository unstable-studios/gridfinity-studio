import { createContext } from 'react'
import type { TreePlace } from '@/lib/tree-rows'

/** What a tree tells its rows (`OutlineTree`, `OutlineRow`). */
export interface OutlineTreeState {
  /** The one row Tab stops at, or null while a row's name field is the stop, or with no rows. */
  tabStop: string | null
  /** Each row's place among the rows under the same row. */
  places: ReadonlyMap<string, TreePlace>
  /** The rows with rows under them. */
  parents: ReadonlySet<string>
  /** A row says that it is going away with the keyboard on it. */
  onLeaveWithKeyboard: (id: string) => void
}

export const OutlineTreeContext = createContext<OutlineTreeState>({
  tabStop: null,
  places: new Map(),
  parents: new Set(),
  onLeaveWithKeyboard: () => undefined
})
