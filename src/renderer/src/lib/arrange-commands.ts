/**
 * Align and distribute, as the sidebar's buttons, the Arrange menu, the right-click menu and
 * the keyboard all offer them. Each command measures the shapes again when it runs, since a
 * shape can move without the component that offered the command rendering.
 */
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { LayoutEngine } from '@/layout-engine'
import {
  alignBlockMoves,
  alignMoves,
  boundsOf,
  distributeAcrossMoves,
  distributeMoves,
  fitsAcross
} from '@/layout-engine/arrange'
import type { AlignMode, DistributeAxis, ShapeMove } from '@/layout-engine/arrange'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { isCenterIn, movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import { shapeMoves } from '@/layout-engine/item-blocks'
import { isInBin } from '@/layout-engine/item-groups'
import type { ArrangeTarget } from '@/layout-engine/arrange-target'
import { commandKey } from './canvas-keys'
import type { KeyPress } from './canvas-keys'
import { COMMANDS as NAMED_COMMANDS } from '../../../shared/names'
import type { Command, CommandId } from '../../../shared/names'

export type ArrangeAction =
  { type: 'align'; mode: AlignMode } | { type: 'distribute'; axis: DistributeAxis }

export interface ArrangeCommand {
  id: string
  action: ArrangeAction
  label: string
  icon: LucideIcon
  /**
   * The key pressed with the platform's command key and Shift: an arrow key's `KeyboardEvent.key`,
   * or a lowercase letter.
   */
  key: string
  /** The key as shown in menus. */
  keyLabel: string
  /** The selection allows this kind of command, so it is shown beside the selection. */
  offered: boolean
  /**
   * What turns an offered command back on when it can't run, about this command alone. Its button
   * in the properties shows it under the command's name. The menus dim the command and don't
   * give it yet (#853, #854).
   */
  disabledReason?: string
}

interface CommandSpec {
  action: ArrangeAction
  icon: LucideIcon
  key: string
  keyLabel: string
}

const COMMANDS: CommandSpec[] = [
  {
    action: { type: 'align', mode: 'left' },
    icon: AlignStartVertical,
    key: 'ArrowLeft',
    keyLabel: '←'
  },
  {
    action: { type: 'align', mode: 'centerX' },
    icon: AlignCenterVertical,
    key: 'h',
    keyLabel: 'H'
  },
  {
    action: { type: 'align', mode: 'right' },
    icon: AlignEndVertical,
    key: 'ArrowRight',
    keyLabel: '→'
  },
  {
    action: { type: 'align', mode: 'top' },
    icon: AlignStartHorizontal,
    key: 'ArrowUp',
    keyLabel: '↑'
  },
  {
    action: { type: 'align', mode: 'centerY' },
    icon: AlignCenterHorizontal,
    key: 'v',
    keyLabel: 'V'
  },
  {
    action: { type: 'align', mode: 'bottom' },
    icon: AlignEndHorizontal,
    key: 'ArrowDown',
    keyLabel: '↓'
  },
  {
    action: { type: 'distribute', axis: 'horizontal' },
    icon: AlignHorizontalSpaceAround,
    key: 'd',
    keyLabel: 'D'
  },
  {
    action: { type: 'distribute', axis: 'vertical' },
    icon: AlignVerticalSpaceAround,
    key: 'e',
    keyLabel: 'E'
  }
]

/** A command's id, which its names in `shared/names.ts` go by: every action has an entry there. */
function commandId(action: ArrangeAction): CommandId {
  return action.type === 'align' ? `align-${action.mode}` : `distribute-${action.axis}`
}

const NAMES = new Map<CommandId, Command>(NAMED_COMMANDS.map((command) => [command.id, command]))

/**
 * What the command `id` is called: on a bin, the name that says what it does to the bin rather
 * than to the selection, where it has one.
 */
function commandLabel(id: CommandId, target: ArrangeTarget | null): string {
  const names = NAMES.get(id)!
  return (target && target.kind !== 'shapes' && names.targetNames?.[target.kind]) || names.name
}

/**
 * Why a pattern can't be centered across the bin, and along it: its own copies were measured. A
 * pattern that only runs the other way has nothing to make smaller this way, and then it is the
 * pocket that is too big, so the text names both.
 */
export const COPIES_DONT_FIT_TEXT = {
  centerX:
    'The copies don’t fit in the bin from left to right. Make the bin wider, or the pocket or its pattern smaller along X.',
  centerY:
    'The copies don’t fit in the bin from front to back. Make the bin deeper, or the pocket or its pattern smaller along Y.'
} as const

/**
 * Why a bin's pockets can't be centered in it together, across it and along it, when one of them
 * is patterned: the box around them all was measured, copies included. What is too big may be
 * one pattern on its own or the room between the pockets, and the boxes don't say which, so the
 * text names each.
 */
export const TOGETHER_DONT_FIT_TEXT = {
  centerX:
    'Together, the pockets and their copies don’t fit in the bin from left to right. Make the bin wider, or the pockets and patterns smaller or closer together along X.',
  centerY:
    'Together, the pockets and their copies don’t fit in the bin from front to back. Make the bin deeper, or the pockets and patterns smaller or closer together along Y.'
} as const

/**
 * Why a group can't be centered in the bin, across it and along it: what is cut there would
 * leave it. That may be one of the group's own pockets or copies, or another pocket that moves
 * with the group. Each names the way that was measured, as the two buttons stand side by side.
 */
export const LEAVES_BIN_TEXT = {
  centerX:
    'Centered left to right, a pocket or a copy would be outside the bin. Move the group’s pockets closer together or ungroup them.',
  centerY:
    'Centered front to back, a pocket or a copy would be outside the bin. Move the group’s pockets closer together or ungroup them.'
} as const

/**
 * Why a bin's pockets can't be spaced evenly across it, and along it. What is spaced is a pocket,
 * a pattern with its copies or a whole group, so the text holds for each.
 */
export const POCKETS_DONT_FIT_TEXT = {
  horizontal:
    'Side by side, the pockets don’t fit in the bin. Make the bin wider, or its pockets, patterns or groups smaller along X.',
  vertical:
    'One above another, the pockets don’t fit in the bin. Make the bin deeper, or its pockets, patterns or groups smaller along Y.'
} as const

/**
 * Why these can't be centered in their bin, if they can't.
 *
 * Patterned pockets can when every copy stays inside the bin's walls. Copies that don't fit would
 * reach past them wherever they are put. A pocket with no copies can always be centered, however
 * big.
 *
 * With a group among them, its members outside the bin don't have to fit. What is cut in the bin
 * has to stay in it: every pocket, and every copy of a pattern whose center is there.
 *
 * The reason names what was measured. One box is the patterned pocket's own, so its copies were.
 * Several are all of a bin's pockets, which move as one: then it was the box around them all,
 * and making the pattern smaller need not be what lets them fit.
 */
function whyNotCenter(target: ArrangeTarget, mode: AlignMode): string | undefined {
  const { boxes, cut, frame } = target
  if (!frame) return undefined
  const axis = mode === 'centerX' ? 'horizontal' : 'vertical'
  const way = mode === 'centerX' ? 'centerX' : 'centerY'
  const dontFit = COPIES_DONT_FIT_TEXT[way]
  const fits = (all: readonly ShapeAABB[]): boolean =>
    fitsAcross([{ id: '', ...boundsOf(all) }], axis, frame)
  if (!cut) {
    if (!target.patterned || fits(boxes)) return undefined
    return boxes.length === 1 ? dontFit : TOGETHER_DONT_FIT_TEXT[way]
  }

  if (cut.items.some((item) => item.isPattern && !fits(item.boxes))) return dontFit
  const moves = new Map(movesFor(target, { type: 'align', mode }).map((move) => [move.id, move]))
  const stays = cut.items.every(({ blockId, isPattern, boxes: copies }) => {
    const { dx, dy } = moves.get(blockId) ?? { dx: 0, dy: 0 }
    const after = copies.map((box) => movedBox(box, dx, dy))
    return (
      isInBin({ isPattern, boxes: () => after }, cut.bin) &&
      copies.every((box, i) => !isCenterIn(cut.bin, box) || isCenterIn(cut.bin, after[i]))
    )
  })
  return stays ? undefined : LEAVES_BIN_TEXT[way]
}

/** Every align and distribute command, and whether `target` allows each. */
export function arrangeCommands(target: ArrangeTarget | null): ArrangeCommand[] {
  return COMMANDS.map((spec) => {
    const id = commandId(spec.action)
    const command: ArrangeCommand = { ...spec, id, label: commandLabel(id, target), offered: false }
    if (!target) return command
    if (spec.action.type === 'align') {
      const offered = target.modes.includes(spec.action.mode)
      const disabledReason = offered ? whyNotCenter(target, spec.action.mode) : undefined
      return { ...command, offered, ...(disabledReason && { disabledReason }) }
    }
    if (!target.canDistribute) return command
    if (target.kind === 'binPockets' && target.frame) {
      const fits = fitsAcross(target.boxes, spec.action.axis, target.frame)
      return {
        ...command,
        offered: true,
        disabledReason: fits ? undefined : POCKETS_DONT_FIT_TEXT[spec.action.axis]
      }
    }
    return { ...command, offered: true }
  })
}

/** Whether `command` can run now. */
export function canRun(command: ArrangeCommand): boolean {
  return command.offered && !command.disabledReason
}

function movesFor(target: ArrangeTarget, action: ArrangeAction): ShapeMove[] {
  const { boxes, frame, kind } = target
  if (action.type === 'align') {
    return kind === 'binPockets' && frame
      ? alignBlockMoves(boxes, action.mode, frame)
      : alignMoves(boxes, action.mode, frame)
  }
  return kind === 'binPockets' && frame
    ? distributeAcrossMoves(boxes, action.axis, frame)
    : distributeMoves(boxes, action.axis)
}

/**
 * Run the command `id` on the current selection, as one change. `tolerance` is the project's,
 * as `arrangeTarget` takes it.
 */
export function runArrangeCommand(
  engine: LayoutEngine,
  selectedIds: string[],
  id: string,
  tolerance: number
): void {
  const target = arrangeTarget(engine, selectedIds, tolerance)
  const command = arrangeCommands(target).find((c) => c.id === id)
  if (!target || !command || !canRun(command)) return
  const moves = shapeMoves(target.boxes, movesFor(target, command.action))
  if (moves.length > 0) engine.translateShapes(moves)
}

/**
 * The command a key press asks for: the platform's command key, Shift and a command's key, as
 * the keyboard layout names it (see `layoutKey`).
 */
export function commandForKey(commands: ArrangeCommand[], e: KeyPress): ArrangeCommand | undefined {
  const key = commandKey(e, { shift: true })
  return key === null ? undefined : commands.find((c) => c.key === key)
}
