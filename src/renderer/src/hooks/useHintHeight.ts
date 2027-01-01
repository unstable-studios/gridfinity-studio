import { create } from 'zustand'

interface HintHeightStore {
  /**
   * How tall the hint at the foot of the canvas is drawn, in pixels, and 0 while it is not drawn.
   * Its lines wrap by the font and by the room it has, so what is over it goes by what is drawn:
   * the Properties panel, whose foot is over the hint's right end in a narrow window, ends above
   * it (`lib/window-layout.ts`).
   */
  height: number
}

export const useHintHeight = create<HintHeightStore>()(() => ({ height: 0 }))
