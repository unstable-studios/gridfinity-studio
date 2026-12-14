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
  distributeAcrossMoves,
  distributeMoves,
  fitsAcross
} from '@/layout-engine/arrange'
import type { AlignMode, DistributeAxis, ShapeMove } from '@/layout-engine/arrange'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import type { ArrangeTarget } from '@/layout-engine/arrange-target'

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
  /** Why an offered command can't run. */
  disabledReason?: string
}

interface CommandSpec {
  action: ArrangeAction
  label: string
  icon: LucideIcon
  key: string
  keyLabel: string
}

const COMMANDS: CommandSpec[] = [
  {
    action: { type: 'align', mode: 'left' },
    label: 'Align left',
    icon: AlignStartVertical,
    key: 'ArrowLeft',
    keyLabel: '←'
  },
  {
    action: { type: 'align', mode: 'centerX' },
    label: 'Align horizontal centers',
    icon: AlignCenterVertical,
    key: 'h',
    keyLabel: 'H'
  },
  {
    action: { type: 'align', mode: 'right' },
    label: 'Align right',
    icon: AlignEndVertical,
    key: 'ArrowRight',
    keyLabel: '→'
  },
  {
    action: { type: 'align', mode: 'top' },
    label: 'Align top',
    icon: AlignStartHorizontal,
    key: 'ArrowUp',
    keyLabel: '↑'
  },
  {
    action: { type: 'align', mode: 'centerY' },
    label: 'Align vertical centers',
    icon: AlignCenterHorizontal,
    key: 'v',
    keyLabel: 'V'
  },
  {
    action: { type: 'align', mode: 'bottom' },
    label: 'Align bottom',
    icon: AlignEndHorizontal,
    key: 'ArrowDown',
    keyLabel: '↓'
  },
  {
    action: { type: 'distribute', axis: 'horizontal' },
    label: 'Distribute horizontally',
    icon: AlignHorizontalSpaceAround,
    key: 'd',
    keyLabel: 'D'
  },
  {
    action: { type: 'distribute', axis: 'vertical' },
    label: 'Distribute vertically',
    icon: AlignVerticalSpaceAround,
    key: 'e',
    keyLabel: 'E'
  }
]

/** Labels that say what a command does when it works on a bin rather than on the selection. */
const LABELS: Record<'shapeInBin' | 'binPockets', Record<string, string>> = {
  shapeInBin: {
    centerX: 'Center horizontally in bin',
    centerY: 'Center vertically in bin'
  },
  binPockets: {
    centerX: 'Center pockets horizontally',
    centerY: 'Center pockets vertically',
    horizontal: 'Distribute pockets horizontally',
    vertical: 'Distribute pockets vertically'
  }
}

function actionKey(action: ArrangeAction): string {
  return action.type === 'align' ? action.mode : action.axis
}

/** Every align and distribute command, and whether `target` allows each. */
export function arrangeCommands(target: ArrangeTarget | null): ArrangeCommand[] {
  return COMMANDS.map((spec) => {
    const id = `${spec.action.type}-${actionKey(spec.action)}`
    const label =
      (target && target.kind !== 'shapes' && LABELS[target.kind][actionKey(spec.action)]) ||
      spec.label
    const command: ArrangeCommand = { ...spec, id, label, offered: false }
    if (!target) return command
    if (spec.action.type === 'align') {
      return { ...command, offered: target.modes.includes(spec.action.mode) }
    }
    if (!target.canDistribute) return command
    if (target.kind === 'binPockets' && target.frame) {
      const fits = fitsAcross(target.boxes, spec.action.axis, target.frame)
      return {
        ...command,
        offered: true,
        disabledReason: fits
          ? undefined
          : spec.action.axis === 'horizontal'
            ? 'The pockets don’t fit side by side inside the bin’s walls. Make the bin bigger or the pockets smaller.'
            : 'The pockets don’t fit one above another inside the bin’s walls. Make the bin bigger or the pockets smaller.'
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
  const moves = movesFor(target, command.action)
  if (moves.length > 0) engine.translateShapes(moves)
}

/**
 * The command a key press asks for: the platform's command key, Shift and a command's key.
 * Letters are matched by the character the layout types, so they follow the keyboard layout.
 * On a layout without Latin letters, the key in that place on a US layout is used.
 */
export function commandForKey(
  commands: ArrangeCommand[],
  e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>
): ArrangeCommand | undefined {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return undefined
  let key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (/^\p{L}$/u.test(key) && !/^[a-z]$/.test(key) && /^Key[A-Z]$/.test(e.code)) {
    key = e.code.slice(3).toLowerCase()
  }
  return commands.find((c) => c.key === key)
}
