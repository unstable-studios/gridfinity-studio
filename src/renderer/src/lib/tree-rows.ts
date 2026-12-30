/**
 * The rows of a tree that is drawn as one flat list, each with its depth (`OutlineTree`): where
 * a row is among the rows under its parent, and which row a key moves to. The keys are the tree
 * view pattern's: https://www.w3.org/WAI/ARIA/apg/patterns/treeview/
 */

export interface TreeRow {
  id: string
  /** Steps into the tree: 0 for a row with no row above it in the tree. */
  depth: number
  /**
   * Whether the rows under it show. Left out for a row with none under it. The rows under a closed
   * row are not in the list.
   */
  open?: boolean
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
 * The rows with rows under them: each one whose next row is deeper, in a list that has every row,
 * the ones under a closed row too. A tree says of those that they are open or closed
 * (`aria-expanded`), and of no other row, which is how a row with nothing under it is told from
 * one that has.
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
 * Whether a key opens or closes the row `from` and moves the keyboard nowhere: Right opens a
 * closed row, and Left closes an open one.
 */
export function keyToggles(rows: readonly TreeRow[], from: string, key: string): boolean {
  const open = rows.find((row) => row.id === from)?.open
  return (key === 'ArrowRight' && open === false) || (key === 'ArrowLeft' && open === true)
}

/**
 * The row a key moves the keyboard to from the row `from`, or null when it moves nowhere. `rows`
 * is the rows that show. Up and Down go to the row before and after, Home and End to the first
 * and the last. Right goes to the first row under an open row. Left goes to the row this one is
 * under, from a row that is closed or has nothing under it: on an open row it closes the row
 * (`keyToggles`).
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
        if (rows[at].open === true) return undefined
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
 * The row that takes the place of one that is gone. `before` is the rows while it was there,
 * `now` the ids of the rows left. In order: the first row that was under it and is still there,
 * as a group's first item after Ungroup; the next row beside it, under the same row; the last
 * one before it there; the row they were under, or with that gone too, the row in its place. So
 * after a bin is deleted with its pockets the keyboard is on a bin, never on a pocket of the
 * bin before it, and after a bin's last pocket it stays in that bin. Null when none of those is
 * left.
 */
export function rowInPlaceOf(
  before: readonly TreeRow[],
  gone: string,
  now: readonly string[]
): string | null {
  const left = new Set(now)
  const at = before.findIndex((row) => row.id === gone)
  if (at < 0) return null
  const { depth } = before[at]
  let after = at + 1
  for (; after < before.length && before[after].depth > depth; after++) {
    if (left.has(before[after].id)) return before[after].id
  }
  for (; after < before.length && before[after].depth >= depth; after++) {
    if (before[after].depth === depth && left.has(before[after].id)) return before[after].id
  }
  for (let above = at - 1; above >= 0; above--) {
    const row = before[above]
    if (row.depth < depth) return left.has(row.id) ? row.id : rowInPlaceOf(before, row.id, now)
    if (row.depth === depth && left.has(row.id)) return row.id
  }
  return null
}
