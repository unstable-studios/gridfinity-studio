import { useCallback, useEffect, useMemo } from 'react'
import { useEngineContents, useLayoutEngine } from '@/layout-engine'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { arrangeCommands, canRun, commandForKey, runArrangeCommand } from '@/lib/arrange-commands'
import type { ArrangeCommand } from '@/lib/arrange-commands'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import { useAppMode } from './useAppMode'
import { useProject } from './useProject'
import { reachesCanvas } from '@/lib/canvas-keys'

/**
 * The align and distribute commands for the current selection, as the Arrange menu lists
 * them. Use `useArrangeShortcuts` in the one place that should also listen for the keys.
 */
export function useArrangeCommands(): {
  commands: ArrangeCommand[]
  run: (id: string) => void
} {
  const engine = useLayoutEngine()
  const { selectedIds, enteredGroup, tick } = useEngineContents()
  const { mode } = useAppMode()
  const designing = mode === 'layout' && engine !== null
  const tolerance =
    useProject((s) => s.project?.gridfinity.tolerance) ?? DEFAULT_GRIDFINITY_CONFIG.tolerance

  // Measured again after every change to the canvas (`tick`), not on every pan or zoom.
  const commands = useMemo(
    () => arrangeCommands(designing ? arrangeTarget(engine, selectedIds, tolerance) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designing, engine, selectedIds, enteredGroup, tick, tolerance]
  )

  const run = useCallback(
    (id: string) => {
      if (engine) runArrangeCommand(engine, engine.getSelectedIds(), id, tolerance)
    },
    [engine, tolerance]
  )

  return { commands, run }
}

/**
 * The keyboard shortcuts for the align and distribute commands. Mount this once: two would run
 * every shortcut twice.
 */
export function useArrangeShortcuts(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const designing = mode === 'layout' && engine !== null
  const tolerance =
    useProject((s) => s.project?.gridfinity.tolerance) ?? DEFAULT_GRIDFINITY_CONFIG.tolerance

  useEffect(() => {
    if (!designing) return
    const onKey = (e: KeyboardEvent): void => {
      if (!reachesCanvas(e)) return
      const selected = engine.getSelectedIds()
      const command = commandForKey(arrangeCommands(arrangeTarget(engine, selected, tolerance)), e)
      if (!command) return
      e.preventDefault()
      if (canRun(command)) runArrangeCommand(engine, selected, command.id, tolerance)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designing, engine, tolerance])
}
