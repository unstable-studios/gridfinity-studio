/**
 * The rows of a tree that is drawn as one flat list, each with its depth (`OutlineTree`): where
 * a row is among the rows under its parent, and which row a key moves to. The keys are the tree
 * view pattern's: https://www.w3.org/WAI/ARIA/apg/patterns/treeview/
 */

export interface TreeRow {
  id: string
  /** Steps into the tree: 0 for a row with no row above it in the tree. */
  depth: number
}

/** A row among the rows under the same parent, counted from 1. */
export interface TreePlace {
  posInSet: number
  setSize: number
}

/**
 * Each row's place among the rows under its parent. A flat list has no element around those
 * rows to count them by, so each row says it (`aria-posinset`, `aria-setsize`).
 */
export function treePlaces(rows: readonly TreeRow[]): Map<string, TreePlace> {
  const places = new Map<string, TreePlace>()
  // The rows met so far under the parent still being listed, one set for each depth.
  const sets: string[][] = []
  const finish = (depth: number): void => {
    while (sets.length > depth) {
      const set = sets.pop()!
      set.forEach((id, index) => places.set(id, { posInSet: index + 1, setSize: set.length }))
    }
  }
  for (const { id, depth } of rows) {
    // A row ends the sets of everything deeper than it.
    finish(depth + 1)
    while (sets.length <= depth) sets.push([])
    sets[depth].push(id)
  }
  finish(0)
  return places
}

/**
 * The rows with rows under them: each one whose next row is deeper. A tree says of those that
 * they are open (`aria-expanded`), and of no other row, which is how a row with nothing under it
 * is told from one that has.
 */
export function rowsWithRowsUnder(rows: readonly TreeRow[]): Set<string> {
  const parents = new Set<string>()
  rows.forEach(({ id, depth }, at) => {
    const next: TreeRow | undefined = rows[at + 1]
    if (next !== undefined && next.depth > depth) parents.add(id)
  })
  return parents
}

const TREE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Whether a key moves the keyboard between the rows of a tree. */
export function isTreeKey(key: string): boolean {
  return TREE_KEYS.has(key)
}

/**
 * The row a key moves the keyboard to from the row `from`, or null when it moves nowhere. Up and
 * Down go to the row before and after, Home and End to the first and the last. Right goes to the
 * first row under this one, and Left to the row this one is under.
 *
 * In the pattern Left closes a row that is open, and only goes to the row above from one that is
 * closed or has nothing under it. No row closes yet, so Left goes up from every row.
 */
export function rowForKey(rows: readonly TreeRow[], from: string, key: string): string | null {
  const at = rows.findIndex((row) => row.id === from)
  if (at === -1) return null
  const to = ((): TreeRow | undefined => {
    switch (key) {
      case 'ArrowDown':
        return rows[at + 1]
      case 'ArrowUp':
        return rows[at - 1]
      case 'Home':
        return rows[0]
      case 'End':
        return rows[rows.length - 1]
      case 'ArrowRight': {
        const next: TreeRow | undefined = rows[at + 1]
        return next !== undefined && next.depth > rows[at].depth ? next : undefined
      }
      case 'ArrowLeft':
        for (let above = at - 1; above >= 0; above--) {
          if (rows[above].depth < rows[at].depth) return rows[above]
        }
        return undefined
      default:
        return undefined
    }
  })()
  return to && to.id !== from ? to.id : null
}

/**
 * The row that takes the place of one that is gone: the next row that is still there, or with
 * none after it the last one before it. `before` is the rows while it was there, `now` the rows
 * left. Null when no row of `before` is left.
 */
export function rowInPlaceOf(
  before: readonly string[],
  gone: string,
  now: readonly string[]
): string | null {
  const left = new Set(now)
  const at = before.indexOf(gone)
  for (let after = at + 1; after < before.length; after++) {
    if (left.has(before[after])) return before[after]
  }
  for (let above = at - 1; above >= 0; above--) {
    if (left.has(before[above])) return before[above]
  }
  return null
}
