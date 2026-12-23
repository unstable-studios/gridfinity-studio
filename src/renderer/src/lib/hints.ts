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
  baseplate: {
    text: 'Drag to draw a baseplate. Drag a baseplate to move it.',
    shortcuts: [
      { keys: 'Shift+drag', does: 'select' },
      { keys: 'Esc', does: 'back to bins' }
    ]
  }
}

const PREVIEW_HINT: HintEntry = {
  text: 'Drag to orbit the model.',
  shortcuts: [
    { keys: 'Scroll', does: 'zoom' },
    { keys: 'Right-drag', does: 'pan' }
  ]
}

export function getHint(mode: AppMode, activeTool: ActiveTool): HintEntry {
  if (mode === 'review') return PREVIEW_HINT
  return DESIGN_HINTS[activeTool ?? 'select']
}
