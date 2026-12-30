import { createContext, useContext } from 'react'

export type AppMode = 'layout' | 'review'
export type ActiveTool =
  | 'select'
  | 'bin'
  | 'circle'
  | 'rectangle'
  | 'polygon'
  | 'divider'
  /**
   * Draws baseplates (spec 014). Picking it also starts work on baseplates, which is a fact of
   * its own: ask `useWorkingOnBaseplates` (`useBaseplateWork.ts`), never this.
   */
  | 'baseplate'
  | null

export interface AppModeContext {
  mode: AppMode
  setMode: (mode: AppMode) => void
  activeTool: ActiveTool
  setActiveTool: (tool: ActiveTool) => void
}

export const AppModeCtx = createContext<AppModeContext>({
  mode: 'layout',
  setMode: () => {},
  activeTool: 'select',
  setActiveTool: () => {}
})

export function useAppMode(): AppModeContext {
  return useContext(AppModeCtx)
}
