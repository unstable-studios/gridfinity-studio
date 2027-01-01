import { create } from 'zustand'
import type { UndoHistory } from '@/layout-engine/undo-redo-stack'

interface UndoRedoStore {
  canUndo: boolean
  canRedo: boolean
  undo: () => void
  redo: () => void
  /** Drop all history and make the engine's current state the baseline. */
  reset: () => void
  /** Every step that can be reached, and which one the layout is at. */
  history: UndoHistory
  /** Go straight to a step of `history`, undoing or redoing as many as it takes. */
  goTo: (index: number) => void
  /** Whether the history panel is showing. */
  historyOpen: boolean
  /**
   * How tall the history panel is drawn, in pixels, and 0 while it is not drawn. It stands over
   * the lower right corner of the canvas, and the Properties panel ends above it.
   */
  historyPanelHeight: number
}

const noop = (): void => {}

export const useUndoRedo = create<UndoRedoStore>()(() => ({
  canUndo: false,
  canRedo: false,
  undo: noop,
  redo: noop,
  reset: noop,
  history: { labels: [], current: -1 },
  goTo: noop,
  historyOpen: false,
  historyPanelHeight: 0
}))
