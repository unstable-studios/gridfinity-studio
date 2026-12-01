import { useCallback, useEffect, useMemo } from 'react'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { arrangeCommands, canRun, commandForKey, runArrangeCommand } from '@/lib/arrange-commands'
import type { ArrangeCommand } from '@/lib/arrange-commands'
import { useAppMode } from './useAppMode'
import { isTyping } from './useEditCommands'

/**
 * The align and distribute commands for the current selection, as the Arrange menu lists
 * them, plus their keyboard shortcuts. Mount this once: two would run every shortcut twice.
 */
export function useArrangeShortcuts(): {
  commands: ArrangeCommand[]
  run: (id: string) => void
} {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const { mode } = useAppMode()
  const designing = mode === 'layout' && engine !== null

  // Measured again after every change to the canvas (`tick`), not on every pan or zoom.
  const commands = useMemo(
    () => arrangeCommands(designing ? arrangeTarget(engine, selectedIds) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designing, engine, selectedIds, tick]
  )

  const run = useCallback(
    (id: string) => {
      if (engine) runArrangeCommand(engine, engine.getSelectedIds(), id)
    },
    [engine]
  )

  useEffect(() => {
    if (!designing) return
    const onKey = (e: KeyboardEvent): void => {
      if (isTyping(e.target)) return
      // With a dialog open, the canvas behind it is out of reach.
      if (document.querySelector('[role="dialog"]')) return
      const selected = engine.getSelectedIds()
      const command = commandForKey(arrangeCommands(arrangeTarget(engine, selected)), e)
      if (!command) return
      e.preventDefault()
      if (canRun(command)) runArrangeCommand(engine, selected, command.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designing, engine])

  return { commands, run }
}
