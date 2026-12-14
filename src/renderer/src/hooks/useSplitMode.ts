import { create } from 'zustand'
import type { SplitCuts } from '@/lib/split-bin'

interface SplitModeState {
  /** The bin whose cuts are being placed, or null when no split is being placed. */
  binId: string | null
  /** The cuts as placed so far. Nothing is changed until the split is made. */
  cuts: SplitCuts
  start: (binId: string, cuts: SplitCuts) => void
  setCuts: (cuts: SplitCuts) => void
  stop: () => void
}

/**
 * Placing a bin's split cuts by hand. The cuts are drawn over the canvas and listed in the
 * sidebar; they reach the layout, as one change, only when the split is made.
 */
export const useSplitMode = create<SplitModeState>((set) => ({
  binId: null,
  cuts: { x: [], y: [] },
  start: (binId, cuts) => set({ binId, cuts }),
  setCuts: (cuts) => set({ cuts }),
  stop: () => set({ binId: null, cuts: { x: [], y: [] } })
}))
