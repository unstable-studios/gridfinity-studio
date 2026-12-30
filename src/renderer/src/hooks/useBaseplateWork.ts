/**
 * Whether baseplates are being worked on (spec 014): they are what a click and a drag take, the
 * bins and shapes are dimmed, and the left panel, the menus and the edit commands are theirs.
 *
 * The engine owns that fact (`setBaseplateMode`, `getBaseplateMode`), because changing it clears
 * the selection and what starts or ends it has to select something right after, in the same
 * call: an SVG import ends it and selects the outlines (`lib/import-svg.ts`). React keeps no
 * copy. Everything that asks reads the engine through `useWorkingOnBaseplates`, and whatever
 * starts or ends the work calls `engine.setBaseplateMode`, which asks for no tool.
 *
 * Which tool is active is another fact (`useAppMode`). Nothing may take one for the other, except
 * `useBaseplateWorkFollowsTool`.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useLayoutEngine } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { useAppMode } from './useAppMode'

const NOTHING = (): void => {}

/** Whether baseplates are being worked on. The one way React asks. */
export function useWorkingOnBaseplates(): boolean {
  const engine = useLayoutEngine()
  const subscribe = useCallback(
    (onChange: () => void) => engine?.on('baseplateModeChanged', onChange) ?? NOTHING,
    [engine]
  )
  const working = (): boolean => engine?.getBaseplateMode() ?? false
  return useSyncExternalStore(subscribe, working, working)
}

/**
 * Starts work on baseplates when the Baseplate tool is picked and ends it when any other tool
 * is, or Design is left. Mounted once, by the Viewport.
 *
 * This is the one place that ties the work to the tool, and it is what #894 changes: there a
 * selected baseplate or drawer starts the work too, with the Select tool active.
 */
export function useBaseplateWorkFollowsTool(engine: LayoutEngine | null): void {
  const { mode, activeTool } = useAppMode()
  const working = mode === 'layout' && activeTool === 'baseplate'
  useEffect(() => engine?.setBaseplateMode(working), [engine, working])
}
