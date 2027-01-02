import { create } from 'zustand'
import type { SplitCuts } from '@/lib/split-bin'

interface SplitModeState {
  /** The bin whose cuts are being placed, or null when no split is being placed. */
  binId: string | null
  /** The cuts as placed so far. Nothing is changed until the split is made. */
  cuts: SplitCuts
  /** Whether they were started in Print, which is where they then end (`useEndCuts`). */
  fromPrint: boolean
  /** The bin whose cuts have just ended back in Print, until Print has given it the keyboard. */
  returnTo: string | null
  start: (binId: string, cuts: SplitCuts, fromPrint?: boolean) => void
  setCuts: (cuts: SplitCuts) => void
  stop: () => void
}

const NONE = { binId: null, cuts: { x: [], y: [] }, fromPrint: false }

/**
 * Placing a bin's split cuts by hand. The cuts are drawn over the canvas and listed in the
 * sidebar; they reach the layout, as one change, only when the split is made. Start and end them
 * with the hooks in `usePlaceCuts.ts`.
 */
export const useSplitMode = create<SplitModeState>((set) => ({
  ...NONE,
  returnTo: null,
  start: (binId, cuts, fromPrint = false) => set({ binId, cuts, fromPrint, returnTo: null }),
  setCuts: (cuts) => set({ cuts }),
  stop: () => set(NONE)
}))
