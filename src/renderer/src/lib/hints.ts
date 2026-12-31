import type { AppMode, ActiveTool } from '@/hooks/useAppMode'
import { ALT_KEY, MOD_KEY } from './platform'

export interface Shortcut {
  /** The keys or gesture, such as "Shift+click". */
  keys: string
  /** What it does, such as "add to selection". */
  does: string
}

export interface HintEntry {
  text: string
  shortcuts?: Shortcut[]
}

const SNAP_SHORTCUT: Shortcut = { keys: MOD_KEY, does: 'snap to 1 mm' }

const DRAG_SHORTCUTS: Shortcut[] = [
  { keys: 'Shift', does: 'square or circle' },
  { keys: ALT_KEY, does: 'from center' },
  SNAP_SHORTCUT
]

const BACK_TO_BINS: Shortcut = { keys: 'Esc', does: 'back to bins' }

/** While baseplates are worked on with Select, which selects, moves and resizes them. */
const SELECT_BASEPLATES_HINT: HintEntry = {
  text: 'Click to select. Drag to move.',
  shortcuts: [{ keys: 'Shift+click', does: 'add to selection' }, BACK_TO_BINS]
}

/** With the Baseplate tool, which only draws. */
const DRAW_BASEPLATE_HINT: HintEntry = {
  text: 'Drag to draw a baseplate.',
  shortcuts: [BACK_TO_BINS]
}

const DESIGN_HINTS: Record<NonNullable<ActiveTool>, HintEntry> = {
  select: {
    text: 'Click to select. Drag to move.',
    shortcuts: [
      { keys: 'Shift+click', does: 'add to selection' },
      { keys: 'Middle-drag', does: 'pan' },
      { keys: 'Scroll', does: 'zoom' }
    ]
  },
  bin: {
    text: 'Drag to draw a bin. Click for one grid square.',
    shortcuts: [{ keys: 'Esc', does: 'cancel' }]
  },
  rectangle: {
    text: 'Drag to draw a rectangle.',
    shortcuts: DRAG_SHORTCUTS
  },
  circle: {
    text: 'Drag to draw an ellipse.',
    shortcuts: DRAG_SHORTCUTS
  },
  polygon: {
    text: 'Click to add points. Click the first point to finish.',
    shortcuts: [{ keys: 'Esc', does: 'cancel' }, { keys: 'Enter', does: 'finish' }, SNAP_SHORTCUT]
  },
  divider: {
    text: 'Drag across a hollow bin to draw a divider. Its ends snap to walls and dividers.',
    shortcuts: [
      { keys: 'Shift', does: '45° steps' },
      SNAP_SHORTCUT,
      { keys: 'Esc', does: 'cancel' }
    ]
  },
  baseplate: DRAW_BASEPLATE_HINT
}

const PREVIEW_HINT: HintEntry = {
  text: 'Drag to orbit the model.',
  shortcuts: [
    { keys: 'Scroll', does: 'zoom' },
    { keys: 'Right-drag', does: 'pan' }
  ]
}

/**
 * The hint for where the person is. `baseplates` is whether baseplates are being worked on
 * (`useWorkingOnBaseplates`): then it is the Baseplate tool's hint with that tool, and with any
 * other the one for selecting and moving baseplates, since Select is what is left. No tool in
 * Design reads as Select (`ActiveTool`).
 */
export function getHint(mode: AppMode, activeTool: ActiveTool, baseplates: boolean): HintEntry {
  if (mode === 'review') return PREVIEW_HINT
  if (baseplates && activeTool !== 'baseplate') return SELECT_BASEPLATES_HINT
  return DESIGN_HINTS[activeTool ?? 'select']
}
