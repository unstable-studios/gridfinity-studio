import { useEffect, useRef } from 'react'
import { useEngineContents, useLayoutEngine } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import { canHoldPockets, isHollowBin } from '@/layout-engine/bin-contents'
import { isDivider } from '@/layout-engine/types'
import { libraryBin } from '@/lib/library-pockets'
import { NOTHING_SELECTED, pickedUnderMore, toolAfterChange, toolRail } from '@/lib/tool-rail'
import type { Rail, RailItem, RailMoment, RailSelection } from '@/lib/tool-rail'
import { TOOL_NAMES } from '../../../shared/names'
import type { MoreCommandId, RailCommandId, ToolId } from '../../../shared/names'
import { useAppMode } from './useAppMode'
import { useAutoArrangeCommand } from './useAutoArrange'
import { useWorkingOnBaseplates } from './useBaseplateWork'
import { useEditCommands } from './useEditCommands'
import { useGroupCommands } from './useGroupCommands'
import { useJoinCommand } from './useJoinBins'
import { openPocketLibrary } from './usePocketLibrary'
import { usePocketRows } from './usePocketRows'

/** How many of each kind are selected. A baseplate's id or the space's is none of them. */
function readSelection(engine: LayoutEngine, ids: readonly string[]): RailSelection {
  const selection = { ...NOTHING_SELECTED }
  for (const id of ids) {
    const bin = engine.getGroup(id)
    const shape = engine.getShape(id)
    if (bin) selection[isHollowBin(bin) ? 'hollowBins' : 'solidBins'] += 1
    else if (engine.getPattern(id)) selection.pockets += 1
    else if (shape) selection[isDivider(shape) ? 'dividers' : 'pockets'] += 1
  }
  return selection
}

export const isTool = (id: string): id is ToolId => Object.hasOwn(TOOL_NAMES, id)

export interface ToolRailState {
  rail: Rail
  /** The tool that is pressed. No tool, which is Preview's, reads as Select in Design. */
  activeTool: ToolId
  /**
   * Whether the picked tool is under More, with no button of its own on the rail: More is then
   * drawn as the pressed button.
   */
  pickedUnderMore: boolean
  /** Pick a tool, or run a command that is a button on the rail. A dimmed one does nothing. */
  press: (item: RailItem) => void
  /** Run a command of More. */
  run: (id: MoreCommandId) => void
}

/**
 * The tool rail's contents for the selection as it is now, and what its buttons do. Each tool is
 * picked as it always was, and each command is the one its menu item runs, taken from the hook
 * that item reads, so a command can't do one thing on the rail and another in its menu.
 *
 * It also takes the tool back to Select when a change of the selection or of the rail leaves
 * the picked one off the rail or dimmed on it (`toolAfterChange`), so use it in Design, in one
 * place.
 */
export function useToolRail(): ToolRailState {
  const engine = useLayoutEngine()
  // Read again after every change to the layout, not only a new selection: a bin made hollow
  // changes none. Not after a pan or a zoom, which change nothing here: neither this nor the
  // command hooks below read the viewport.
  const { selectedIds } = useEngineContents()
  const { activeTool: tool, setActiveTool } = useAppMode()
  const activeTool = tool ?? 'select'
  const baseplates = useWorkingOnBaseplates()
  const edit = useEditCommands()
  const grouping = useGroupCommands()
  const pocketRows = usePocketRows()
  const joinCommand = useJoinCommand()
  const autoArrange = useAutoArrangeCommand()

  const bin = engine ? libraryBin(engine, selectedIds) : null
  const rail = toolRail({
    baseplates,
    selection: engine ? readSelection(engine, selectedIds) : NOTHING_SELECTED,
    hasHollowBin: engine?.getAllGroups().some(isHollowBin) ?? false,
    hasLibraryBin: bin !== null && canHoldPockets(bin),
    canRun: {
      pattern: edit.canPattern,
      unlockPattern: edit.unlockReason === null,
      group: grouping.canGroup,
      ungroup: grouping.canUngroup,
      arrangePocketRows: pocketRows.canArrange,
      joinBins: joinCommand.canJoin,
      autoArrange: autoArrange.canArrange
    },
    reasons: { pattern: edit.patternReason, group: grouping.groupReason }
  })

  const commands: Record<MoreCommandId | RailCommandId, () => void> = {
    addPocketFromLibrary: openPocketLibrary,
    pattern: edit.pattern,
    unlockPattern: edit.unlock,
    group: grouping.group,
    ungroup: grouping.ungroup,
    arrangePocketRows: pocketRows.arrange,
    joinBins: () => joinCommand.join(),
    autoArrange: autoArrange.open
  }

  // The tool follows the rail (`toolAfterChange`): asked after every change, with what the rail
  // and the selection were when it was last asked.
  const moment: RailMoment = { rail, selectedIds }
  const seen = useRef(moment)
  useEffect(() => {
    const next = toolAfterChange(activeTool, seen.current, moment)
    seen.current = moment
    if (next !== activeTool) setActiveTool(next)
  })

  return {
    rail,
    activeTool,
    pickedUnderMore: pickedUnderMore(activeTool, rail),
    press: ({ id, dimmed }) => {
      if (dimmed) return
      if (isTool(id)) setActiveTool(id)
      else commands[id]()
    },
    run: (id) => commands[id]()
  }
}
