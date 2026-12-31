import { useCallback, useEffect } from 'react'
import { useEngineContents, useLayoutEngine } from '@/layout-engine'
import { commandKey, reachesCanvas } from '@/lib/canvas-keys'
import type { KeyPress } from '@/lib/canvas-keys'
import { focusRow } from '@/lib/focus-row'
import { GROUPING_HINTS, groupingProblem, isAnyGrouped } from '@/lib/item-group-commands'
import { notifyNotGrouped } from '@/lib/project-notices'
import { useAppMode } from './useAppMode'
import { useWorkingOnBaseplates } from './useBaseplateWork'

/** The key for Group with the platform's command key, and for Ungroup with Shift as well. */
export const GROUP_KEY = { key: 'g', label: 'G' }

export interface GroupCommands {
  canGroup: boolean
  /** Why Group can't be used and what to do, when it can't. */
  groupReason: string | null
  /** Several items are selected that are not one group already, so Group is worth offering. */
  offersGroup: boolean
  /** Make the selected pockets or bins one group (spec 016), and select all of it. */
  group: () => void
  canUngroup: boolean
  /** Take apart every group with a selected item in it. What was in them is selected. */
  ungroup: () => void
}

/** Whether a control has the keyboard, which the lists can lose while their rows change places. */
const hasFocus = (): boolean =>
  document.activeElement !== null && document.activeElement !== document.body

/** Grouping what is selected, as the Edit menu, the right-click menu and the keyboard offer it. */
export function useGroupCommands(): GroupCommands {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineContents()
  const { mode } = useAppMode()
  const baseplates = useWorkingOnBaseplates()
  const designing = mode === 'layout' && !baseplates && engine !== null

  const group = useCallback(() => {
    if (!engine) return
    const hadFocus = hasFocus()
    const id = engine.groupItems(engine.getSelectedIds())
    if (!id) return
    engine.selectItemGroup(id)
    if (hadFocus) focusRow(id, { ifLost: true })
  }, [engine])

  const ungroup = useCallback(() => {
    if (!engine) return
    const hadFocus = hasFocus()
    const items = engine.ungroupItems(engine.getSelectedIds())
    engine.addToSelection(items)
    if (hadFocus && items.length > 0) focusRow(items[0], { ifLost: true })
  }, [engine])

  // `tick` is read so this is worked out again after every change to the canvas.
  void tick
  const problem = designing ? groupingProblem(engine, selectedIds) : null
  return {
    canGroup: designing && problem === null,
    groupReason: problem && GROUPING_HINTS[problem],
    offersGroup: designing && selectedIds.length > 1 && problem !== 'grouped',
    group,
    canUngroup: designing && isAnyGrouped(engine, selectedIds),
    ungroup
  }
}

/** What a key press asks for: Group, or Ungroup with Shift. */
export function groupCommandForKey(e: KeyPress): 'group' | 'ungroup' | null {
  if (commandKey(e) === GROUP_KEY.key) return 'group'
  return commandKey(e, { shift: true }) === GROUP_KEY.key ? 'ungroup' : null
}

/** The keyboard shortcuts for Group and Ungroup. Mount this once. */
export function useGroupShortcuts(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const baseplates = useWorkingOnBaseplates()
  const { group, ungroup } = useGroupCommands()
  const designing = mode === 'layout' && !baseplates && engine !== null

  useEffect(() => {
    if (!designing) return
    const onKey = (e: KeyboardEvent): void => {
      const command = groupCommandForKey(e)
      if (!command || !reachesCanvas(e)) return
      const ids = engine.getSelectedIds()
      if (ids.length === 0) return
      e.preventDefault()
      if (command === 'ungroup') {
        ungroup()
        return
      }
      const problem = groupingProblem(engine, ids)
      if (!problem) group()
      // Held down, the key asks again for what it has just done.
      else if (!e.repeat) notifyNotGrouped(GROUPING_HINTS[problem])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designing, engine, group, ungroup])
}
