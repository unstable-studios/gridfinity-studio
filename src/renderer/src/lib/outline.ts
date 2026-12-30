/**
 * The outline of a project, as the left panel lists it in Design: the drawer, the baseplates,
 * each bin with its pockets, dividers, patterns and groups under it, then what is in no bin.
 * Worked out on plain data: the rows of each section in order, each with its depth and the row
 * it is under, and which of them show when some rows are closed.
 *
 * A section is one tree (`OutlineTree`), and a row is listed once, in one section.
 *
 * A project has two sides, and one is worked on at a time (`hooks/useBaseplateWork.ts`): the
 * drawer and the baseplates, or the bins and what is in them. The outline lists both at all
 * times. What is selected is of one side only, so a row says which side it is of (`sideOfKind`)
 * and a Shift-click reaches along the rows of its own side (`shownOrder`).
 */
import { indexItemGroups } from '@/layout-engine/item-groups'
import { isBinGroup } from '@/layout-engine/types'
import type {
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import { DRAWER_ID } from '../../../shared/baseplates'
import { listSections } from './item-group-commands'
import { patternLevelsByRoot } from './pattern-tree'
import { rowsWithRowsUnder } from './tree-rows'

/** What the outline is worked out from. */
export interface OutlineLayout {
  /** Every group on the canvas. The bins are picked out of them. */
  groups: LayoutGroup[]
  shapes: LayoutShape[]
  patterns: LayoutPattern[]
  itemGroups: LayoutItemGroup[]
  /** The baseplates, in the order they are listed. Only their ids are read. */
  baseplates: readonly { id: string }[]
  /** Whether the project has a drawer. */
  hasDrawer: boolean
}

/** What a row stands for. A shape is a pocket or a divider. */
export type OutlineRowKind = 'drawer' | 'baseplate' | 'bin' | 'shape' | 'pattern' | 'itemGroup'

/** A side of a project: the drawer and the baseplates, or the bins and what is in them. */
export type OutlineSide = 'baseplates' | 'bins'

/** The side a kind of row is of. */
export function sideOfKind(kind: OutlineRowKind): OutlineSide {
  return kind === 'drawer' || kind === 'baseplate' ? 'baseplates' : 'bins'
}

export interface OutlineRow {
  /** The id of the item it stands for. */
  id: string
  kind: OutlineRowKind
  /** Steps into its section's tree: 0 for a row under no other. */
  depth: number
  /** The row it is under, or null. */
  parentId: string | null
  /** Whether the rows under it show. Left out for a row with none under it. */
  open?: boolean
}

export interface OutlineSection {
  /** Every row in order, the ones under a closed row too. */
  rows: OutlineRow[]
  /** The rows that show: the ones under no closed row. */
  shown: OutlineRow[]
  /** The number its heading carries. */
  count: number
}

/** The sections that list rows, in the panel's order. */
export interface Outline {
  /**
   * Space: the drawer's row (`DRAWER_ID`), or no row with no drawer. Its heading carries no
   * number; its count is the number of drawers, 0 or 1.
   */
  space: OutlineSection
  /** Baseplates (n): a row for each baseplate. n is the number of baseplates. */
  baseplates: OutlineSection
  /**
   * Bins (n): a group of bins above its bins, and under each bin what is in it. n is the number
   * of bins.
   */
  bins: OutlineSection
  /**
   * Not in a bin (n): the pockets in no bin, and every group of pockets with a pocket in none,
   * whole. n is the number of pockets in no bin.
   */
  notInBin: OutlineSection
  /** Every row of every section, by its id. */
  byId: ReadonlyMap<string, OutlineRow>
}

/** The sections of an outline, in the panel's order. */
const sectionsOf = (outline: Omit<Outline, 'byId'>): OutlineSection[] => [
  outline.space,
  outline.baseplates,
  outline.bins,
  outline.notInBin
]

/** A section's rows, given whether they are open, and the ones of them that show. */
function section(
  rows: readonly Omit<OutlineRow, 'open'>[],
  closed: ReadonlySet<string>,
  count: number
): OutlineSection {
  const parents = rowsWithRowsUnder(rows)
  const all = rows.map((row): OutlineRow =>
    parents.has(row.id) ? { ...row, open: !closed.has(row.id) } : row
  )
  const shown: OutlineRow[] = []
  // The depth of the closed row whose rows are being passed over.
  let closedAt = Infinity
  for (const row of all) {
    if (row.depth > closedAt) continue
    closedAt = row.open === false ? row.depth : Infinity
    shown.push(row)
  }
  return { rows: all, shown, count }
}

/**
 * The outline of a layout. `closed` has the ids of the rows that are closed: a row is open unless
 * it is in there, and an id in there with no row, or with a row that has none under it, changes
 * nothing.
 */
export function buildOutline(layout: OutlineLayout, closed: ReadonlySet<string>): Outline {
  const { shapes, patterns, itemGroups } = layout
  const bins = layout.groups.filter(isBinGroup)
  const binIds = new Set(bins.map(({ id }) => id))
  const { groupOf } = indexItemGroups({ shapes, groups: layout.groups, patterns })
  const levels = patternLevelsByRoot({ shapes, groups: layout.groups, patterns })
  const known = new Map(itemGroups.map((itemGroup) => [itemGroup.id, itemGroup]))
  /** The group of pockets a shape is in, or null. */
  const pocketGroupOf = (shape: LayoutShape): string | null => {
    const id = groupOf(shape.id)
    return id !== null && known.has(id) ? id : null
  }
  const binOf = (shape: LayoutShape): string | null =>
    shape.groupId !== null && binIds.has(shape.groupId) ? shape.groupId : null

  // The one bin all of a group's pockets are in. A group's pockets are in one bin at most, and
  // the others in none (`settleItemGroups`, after every change and when a file is opened). One
  // with a pocket in no bin has none here: it is listed whole under Not in a bin, so that it is
  // listed once.
  const binOfGroup = new Map<string, string | null>()
  for (const shape of shapes) {
    const group = pocketGroupOf(shape)
    if (group === null) continue
    const bin = binOf(shape)
    binOfGroup.set(group, binOfGroup.has(group) && binOfGroup.get(group) !== bin ? null : bin)
  }
  // The shapes listed under each bin, and with null under Not in a bin, in the layout's order.
  const listed = new Map<string | null, LayoutShape[]>()
  for (const shape of shapes) {
    const group = pocketGroupOf(shape)
    const bin = group === null ? binOf(shape) : (binOfGroup.get(group) ?? null)
    const held = listed.get(bin)
    if (held) held.push(shape)
    else listed.set(bin, [shape])
  }
  const listedIn = (bin: string | null): LayoutShape[] => listed.get(bin) ?? []

  type Row = Omit<OutlineRow, 'open'>
  /** The rows of some shapes: a group's row above its pockets, a pattern's above its source. */
  const shapeRows = (of: LayoutShape[], depth: number, parentId: string | null): Row[] =>
    listSections(of, known, groupOf).flatMap(({ itemGroup, items }) => {
      const under = itemGroup ? itemGroup.id : parentId
      const at = itemGroup ? depth + 1 : depth
      return [
        ...(itemGroup ? [{ id: itemGroup.id, kind: 'itemGroup' as const, depth, parentId }] : []),
        ...items.flatMap((shape) => {
          // A pattern's levels, outermost first, each under the one before, then its source.
          const around = (levels.get(shape.id) ?? []).map(({ id }) => id)
          return [...around, shape.id].map((id, level): Row => ({
            id,
            kind: level < around.length ? 'pattern' : 'shape',
            depth: at + level,
            parentId: level === 0 ? under : around[level - 1]
          }))
        })
      ]
    })

  const binRows = listSections(bins, known, groupOf).flatMap(({ itemGroup, items }) => {
    const depth = itemGroup ? 1 : 0
    return [
      ...(itemGroup
        ? [{ id: itemGroup.id, kind: 'itemGroup' as const, depth: 0, parentId: null }]
        : []),
      ...items.flatMap((bin): Row[] => [
        { id: bin.id, kind: 'bin', depth, parentId: itemGroup?.id ?? null },
        ...shapeRows(listedIn(bin.id), depth + 1, bin.id)
      ])
    ]
  })

  const top = (id: string, kind: OutlineRowKind): Row => ({ id, kind, depth: 0, parentId: null })
  const sections = {
    space: section(
      layout.hasDrawer ? [top(DRAWER_ID, 'drawer')] : [],
      closed,
      layout.hasDrawer ? 1 : 0
    ),
    baseplates: section(
      layout.baseplates.map(({ id }) => top(id, 'baseplate')),
      closed,
      layout.baseplates.length
    ),
    bins: section(binRows, closed, bins.length),
    notInBin: section(
      shapeRows(listedIn(null), 0, null),
      closed,
      shapes.filter((shape) => binOf(shape) === null).length
    )
  }
  const byId = new Map<string, OutlineRow>()
  for (const { rows } of sectionsOf(sections)) for (const row of rows) byId.set(row.id, row)
  return { ...sections, byId }
}

/**
 * The rows a row is under, outermost first: the ones to open for it to show. Empty for a row
 * under none, and null for an id the outline has no row for.
 */
export function rowsOver(outline: Outline, id: string): string[] | null {
  const row = outline.byId.get(id)
  if (!row) return null
  const over: string[] = []
  for (let at = row.parentId; at !== null; at = outline.byId.get(at)?.parentId ?? null) {
    over.unshift(at)
  }
  return over
}

/**
 * The row that shows in place of one that does not: the closed row it is hidden under, which is
 * the outermost closed row over it. Null for a row that shows, and for an id with no row.
 */
export function shownRowOver(outline: Outline, id: string): string | null {
  let closed: string | null = null
  for (let at = outline.byId.get(id)?.parentId ?? null; at !== null;) {
    const row = outline.byId.get(at)
    if (row?.open === false) closed = at
    at = row?.parentId ?? null
  }
  return closed
}

/** Every row that shows, in the panel's order from Space down to Not in a bin. */
export function shownRows(outline: Outline): OutlineRow[] {
  return sectionsOf(outline).flatMap(({ shown }) => shown)
}

/**
 * Whether a selected item stays in what a click on a row of this side adds to, removes from or
 * reaches back from. One of the other side does not, and neither does the drawer, which is never
 * selected with anything else. Of the baseplates' side, only an item with a row there stays:
 * baseplates are selected as listed, and an id with no row would make a mix that the engine
 * turns down whole. Of the bins' side, an item with no row stays, as it always has.
 */
export function keptForClick(outline: Outline, side: OutlineSide, id: string): boolean {
  const kind = outline.byId.get(id)?.kind
  if (kind === undefined) return side === 'bins'
  return kind !== 'drawer' && sideOfKind(kind) === side
}

/**
 * The rows a Shift-click on a row of this side reaches along, as one list. Of the bins' side,
 * the rows that show, Bins first and then Not in a bin: a row under a closed row is not among
 * them. Of the baseplates' side, the baseplates. The drawer's row is in neither: the drawer is
 * selected alone, and never by reaching.
 */
export function shownOrder(outline: Outline, side: OutlineSide): string[] {
  const sections = side === 'bins' ? [outline.bins, outline.notInBin] : [outline.baseplates]
  return sections.flatMap(({ shown }) => shown.map(({ id }) => id))
}

/**
 * What a Shift-click on a row selects: every row that shows from the row last picked (`anchor`)
 * to the one clicked, in the order shown, except a row that either of the two is under. So two
 * pockets in two open bins take the pockets between them and not the second one's bin, whose
 * other pockets would come with it and leave the clicked row unmarked. A bin lying whole between
 * them is taken as a bin, open or closed.
 *
 * An anchor that does not show, under a closed row, is stood for by that row. The clicked row is
 * always among them: when it is over the anchor it is taken, and the anchor goes with it.
 *
 * It reaches along the rows of the clicked row's side only (`shownOrder`). Null when there is no
 * row to reach back to or to reach: an anchor of the other side, or the drawer's row as either,
 * is none.
 */
export function shiftRange(outline: Outline, anchor: string, clicked: string): string[] | null {
  const to = outline.byId.get(clicked)
  if (!to || !outline.byId.has(anchor)) return null
  const from = shownRowOver(outline, anchor) ?? anchor
  const order = shownOrder(outline, sideOfKind(to.kind))
  const [start, end] = [order.indexOf(from), order.indexOf(clicked)]
  if (start === -1 || end === -1) return null
  const over = new Set([...rowsOver(outline, from)!, ...rowsOver(outline, clicked)!])
  over.delete(clicked)
  return order.slice(Math.min(start, end), Math.max(start, end) + 1).filter((id) => !over.has(id))
}

/**
 * The closed rows that show and have something selected under them, where that does not show.
 * A row that is selected itself is not among them. `selected` is the ids selected, a pocket
 * that goes with its selected bin left out, as the engine gives them.
 */
export function closedOverSelection(
  outline: Outline,
  selected: Iterable<string>,
  isSelected: (id: string) => boolean
): Set<string> {
  const holding = new Set<string>()
  for (const id of selected) {
    const closed = shownRowOver(outline, id)
    if (closed !== null && !holding.has(closed) && !isSelected(closed)) holding.add(closed)
  }
  return holding
}
