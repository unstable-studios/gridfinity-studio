import { createContext, type RefObject } from 'react'
import type { GestureRecognizer } from './gesture-recognizer'
import type { LayoutEngine } from './interface'

export interface LayoutEngineContextValue {
  engine: LayoutEngine | null
  containerRef: RefObject<HTMLDivElement | null>
  sidebarRef: RefObject<HTMLDivElement | null>
  /** What tells a click, a drag and a pan apart on the canvas. Set while there is an engine. */
  gestureRef: RefObject<GestureRecognizer | null>
}

export const LayoutEngineCtx = createContext<LayoutEngineContextValue>({
  engine: null,
  containerRef: { current: null },
  sidebarRef: { current: null },
  gestureRef: { current: null }
})
