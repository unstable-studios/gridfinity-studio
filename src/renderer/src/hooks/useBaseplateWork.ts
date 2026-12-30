/**
 * Whether baseplates are being worked on (spec 014): they are what a click and a drag take, the
 * bins and shapes are dimmed on the canvas, and the menus, the hint and the edit commands are
 * theirs. The left panel lists the same either way.
 *
 * The engine owns that fact (`setBaseplateMode`, `getBaseplateMode`). What is selected decides
 * it: `engine.select` starts the work for baseplates or the drawer and ends it for bins, pockets
 * or patterns, switching before it selects, so nothing has to switch first and select second.
 * React keeps no copy. Everything that asks reads the engine through `useWorkingOnBaseplates`.
 *
 * Which tool is active is another fact (`useAppMode`). Nothing may take one for the other.
 * `useBaseplateWorkRules` is the one place that ties them, and where Esc ends the work.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useLayoutEngineContext, useLayoutEngine } from '@/layout-engine'
import { reachesCanvas } from '@/lib/canvas-keys'
import { useAppMode, type ActiveTool } from './useAppMode'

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
 * How every way of adding a baseplate ends: drawing it, picking its size, Fill drawer, Paste,
 * Paste here and Duplicate. The new baseplate is selected by then and baseplates go on being
 * worked on, and calling this picks Select, the tool that moves and resizes it. With the
 * Baseplate tool left active, a drag to put the new baseplate in its place would draw another
 * on top of it.
 */
export function useSelectToolForNewBaseplates(): () => void {
  const { setActiveTool } = useAppMode()
  return useCallback(() => setActiveTool('select'), [setActiveTool])
}

/** The tools that draw a bin or what goes in one. Picking one ends work on baseplates. */
const BIN_TOOLS: readonly ActiveTool[] = ['bin', 'rectangle', 'circle', 'polygon', 'divider']

/**
 * What starts and ends work on baseplates besides the selection (`engine.select`), and what the
 * work does to the tool. Mounted once, by the Viewport.
 *
 * - Picking the Baseplate tool starts it. Picking it while it lasts changes nothing, so the
 *   selection is kept.
 * - Picking a tool for bins or pockets ends it, and so does leaving Design. Picking Select
 *   leaves it as it is: Select is the tool that selects, moves and resizes baseplates.
 * - When it starts with a tool for bins or pockets active, or ends with the Baseplate tool
 *   active, the tool becomes Select: neither tool has anything to draw on by then.
 * - Esc ends it, after calling off a baseplate being drawn.
 */
export function useBaseplateWorkRules(): void {
  const { engine, gestureRef } = useLayoutEngineContext()
  const { mode, activeTool, setActiveTool } = useAppMode()

  // The tool follows the work. Listening before the effect below, which changes the work from
  // the tool: what it starts or ends is then heard with the tool that was just picked.
  useEffect(() => {
    if (!engine) return
    return engine.on('baseplateModeChanged', ({ on }) => {
      const stale = on ? BIN_TOOLS.includes(activeTool) : activeTool === 'baseplate'
      if (stale) setActiveTool('select')
    })
  }, [engine, activeTool, setActiveTool])

  // The work follows the tool.
  useEffect(() => {
    if (!engine) return
    if (mode !== 'layout') engine.setBaseplateMode(false)
    else if (activeTool === 'baseplate') engine.setBaseplateMode(true)
    // Select leaves it as it is, and so does no tool, which reads as Select (`ActiveTool`).
    else if (BIN_TOOLS.includes(activeTool)) engine.setBaseplateMode(false)
  }, [engine, mode, activeTool])

  useEffect(() => {
    if (!engine) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || !reachesCanvas(e)) return
      if (!engine.getBaseplateMode()) return
      e.preventDefault()
      // Held down, the key repeats. One press does one thing: the Esc that called a drawing
      // off does not end the work as well.
      if (e.repeat) return
      // A baseplate that is held but hasn't moved yet: leaving now would let it be dragged on.
      if (engine.isInteracting()) return
      const gestures = gestureRef.current
      if (gestures?.isDrawing()) gestures.cancel()
      else engine.setBaseplateMode(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [engine, gestureRef])
}
