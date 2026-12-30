import { createContext, useContext } from 'react'
import type { ModeId, ToolId } from '../../../shared/names'

export type AppMode = ModeId
/**
 * A tool of `TOOLS`. Preview has no tool. Picking `baseplate` also starts work on baseplates
 * (spec 014), which is a fact of its own: ask `useWorkingOnBaseplates` (`useBaseplateWork.ts`),
 * never this.
 */
export type ActiveTool = ToolId | null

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
