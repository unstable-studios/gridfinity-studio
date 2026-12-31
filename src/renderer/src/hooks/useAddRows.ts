import { create } from 'zustand'

/**
 * What the two Add rows of the left panel remember: the row under the title of Bins and the one
 * under the title of Baseplates, each with a width, a depth and a button that adds one
 * (`left-panel/AddBySize.tsx`). Each remembers for itself.
 *
 * Whether a row is open: Bins' starts open only while the project has no bins, when adding one
 * by its size is the obvious way to begin, and Baseplates' starts closed. After that a row stays
 * out of the way unless the person opens it. Opening or closing it with Add, in the title's
 * line, is a choice, kept between sessions. Adding from it is not: it keeps the row there for
 * the next one, until the app is closed.
 *
 * What its fields start at: the last size added from it, until the app is closed, and 2 × 2
 * before that. Not in the project file.
 *
 * Held here as well as in storage: the left panel is rebuilt on every switch between Design and
 * Preview, and must come back as it was even when storage cannot be written.
 */

/** What an Add row adds. */
export type AddKind = 'bin' | 'baseplate'

/** A size in grid units. */
export interface AddSize {
  widthUnits: number
  depthUnits: number
}

export interface AddRow {
  /** What the person last chose with Add at the title, or null if they never chose. */
  chosen: boolean | null
  /** Whether one has been added from the row since the app was opened. */
  used: boolean
  /** What the row's fields start at: the last size added from it. */
  size: AddSize
}

const KINDS: Record<AddKind, { storageKey: string; openWhenEmpty: boolean }> = {
  bin: { storageKey: 'gridfinity-studio:add-bin-open', openWhenEmpty: true },
  baseplate: { storageKey: 'gridfinity-studio:add-baseplate-open', openWhenEmpty: false }
}

/** What a row's fields hold before anything was added from it. */
const FIRST_SIZE: AddSize = { widthUnits: 2, depthUnits: 2 }

function readChoice(kind: AddKind): boolean | null {
  try {
    const raw = localStorage.getItem(KINDS[kind].storageKey)
    return raw === 'true' ? true : raw === 'false' ? false : null
  } catch {
    return null
  }
}

const rowAtStart = (kind: AddKind): AddRow => ({
  chosen: readChoice(kind),
  used: false,
  size: FIRST_SIZE
})

interface AddRowsState {
  rows: Record<AddKind, AddRow>
  /** The person opened or closed a row with Add at its title. */
  choose: (kind: AddKind, open: boolean) => void
  /** One was added from a row: keep the row there for the next, starting at this size. */
  added: (kind: AddKind, size: AddSize) => void
}

export const useAddRows = create<AddRowsState>((set) => {
  const change = (kind: AddKind, to: Partial<AddRow>): void =>
    set(({ rows }) => ({ rows: { ...rows, [kind]: { ...rows[kind], ...to } } }))
  return {
    rows: { bin: rowAtStart('bin'), baseplate: rowAtStart('baseplate') },
    choose: (kind, open) => {
      change(kind, { chosen: open })
      try {
        localStorage.setItem(KINDS[kind].storageKey, String(open))
      } catch {
        // Storage can be unavailable. The choice still holds until the app is closed.
      }
    },
    added: (kind, { widthUnits, depthUnits }) =>
      change(kind, { used: true, size: { widthUnits, depthUnits } })
  }
})

/**
 * Open when the person chose so. With no choice made, open while they are adding from it, and
 * Bins' while there are no bins.
 */
export function addRowOpen(
  kind: AddKind,
  { chosen, used }: Pick<AddRow, 'chosen' | 'used'>,
  count: number
): boolean {
  return chosen ?? (used || (KINDS[kind].openWhenEmpty && count === 0))
}
