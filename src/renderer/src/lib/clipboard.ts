/**
 * What copy and paste do to bins, shapes and patterns, worked out on plain data. The hook
 * `useEditCommands` applies the result to the layout engine.
 */
import { checkGroupCollision } from '@/layout-engine/collision'
import { offGrid } from '@/layout-engine/input-math'
import type {
  GridConfig,
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import { LEAST_MEMBERS } from '../../../shared/item-groups'
import {
  indexPatterns,
  patternLevels,
  sourceChain,
  type ExpandOptions
} from '../../../shared/patterns'

/** How far a pasted shape lands from the one it was copied from, in mm. */
export const PASTE_OFFSET = 10

export interface ClipboardContent {
  /** Copied bins, at the positions they were copied from. */
  groups: LayoutGroup[]
  /**
   * Copied shapes, with x and y on the canvas (not relative to a bin). `groupId` names a
   * copied bin the shape belongs to, or is null for a shape copied on its own.
   */
  shapes: LayoutShape[]
  /**
   * For each shape copied on its own that keeps its place around a copied bin, shape id to that
   * bin's id: it lies over the bin, or its item group is in it.
   */
  liesOn: Record<string, string>
  /**
   * For each shape in an item group that was copied without its bin: shape id to the id of the bin
   * it was in. The group goes back in that bin when it can.
   */
  wasIn: Record<string, string>
  /** Copied patterns, each after the shape or pattern it repeats. Their sources are copied too. */
  patterns: LayoutPattern[]
  /**
   * For each shape whose pattern was copied on its own: how far the middle of all the copies
   * is from the shape. A pattern is placed by that middle, as a shape is by its center.
   */
  middles: Record<string, Point>
  /** The item groups copied (spec 016). The items above name no other. */
  itemGroups: LayoutItemGroup[]
}

interface Point {
  x: number
  y: number
}

const AT_CENTER: Point = { x: 0, y: 0 }

/** Center of a group on the canvas. Its x and y are the lower-left corner. */
function centerOf(group: LayoutGroup): Point {
  return { x: group.x + group.width / 2, y: group.y - group.height / 2 }
}

/** The patterns in the layout, and what working out their copies needs. */
export interface CopiedFrom {
  patterns: LayoutPattern[]
  itemGroups: LayoutItemGroup[]
  options: ExpandOptions
}

/**
 * What a copy of the selection holds: each selected bin with everything in it, its patterns
 * included, each selected shape that is not already inside one of those bins, and each
 * selected pattern with the patterns it repeats and the shape at the end. A shape selected on
 * its own is copied without the pattern of it. Null when that is nothing.
 *
 * An item group is copied when all of its members are, or the bin it is in is: then with the
 * members in the bin, and any other that is selected. Copied members of any other group are in
 * none.
 *
 * `shapes` are as the engine reports them: a shape in a bin has x and y relative to the
 * center of its bin. `binUnder` gives the bin under a point, given from a shape's center.
 */
export function copySelection(
  groups: LayoutGroup[],
  shapes: LayoutShape[],
  selectedIds: string[],
  binUnder: (shapeId: string, fromCenter: Point) => string | null,
  from?: CopiedFrom
): ClipboardContent | null {
  const selected = new Set(selectedIds)
  const groupById = new Map(groups.map((g) => [g.id, g]))
  const copiedGroups = groups.filter((g) => selected.has(g.id))
  const copiedGroupIds = new Set(copiedGroups.map((g) => g.id))

  const shapeById = new Map(shapes.map((s) => [s.id, s]))
  const patterns = new Map<string, LayoutPattern>()
  const middles: Record<string, Point> = {}
  if (from) {
    const layout = { shapes, groups, patterns: from.patterns }
    const index = indexPatterns(layout)
    // Levels copied on their own, by the shape at the end of each chain.
    const depths = new Map<string, number>()
    for (const pattern of from.patterns) {
      const chain = sourceChain(pattern, layout, index)
      const source = shapeById.get(chain.root?.id ?? '')
      if (!source) continue
      const inCopiedGroup = source.groupId !== null && copiedGroupIds.has(source.groupId)
      if (!inCopiedGroup && !selected.has(pattern.id)) continue
      for (const level of chain.patterns.reverse()) patterns.set(level.id, level)
      // With two levels of one pattern selected, the outer one holds the inner.
      if (inCopiedGroup || (depths.get(source.id) ?? 0) >= chain.patterns.length) continue
      depths.set(source.id, chain.patterns.length)
      middles[source.id] = { ...AT_CENTER }
      for (const { offsets } of patternLevels(pattern, layout, from.options, index)) {
        middles[source.id].x += middleOf(offsets.map(({ dx }) => dx))
        middles[source.id].y += middleOf(offsets.map(({ dy }) => dy))
      }
    }
  }

  const copiedShapes: LayoutShape[] = []
  const liesOn: Record<string, string> = {}
  const wasIn: Record<string, string> = {}
  // The copied bin each item group is in. A pattern of a pocket holds the group, not the pocket.
  const binOfItemGroup = new Map<string, string>()
  const itemGroupOf = new Map<string, string>()
  for (const pattern of patterns.values()) {
    if (!pattern.itemGroupId) continue
    for (let at: LayoutPattern | undefined = pattern; at; at = patterns.get(at.sourceId)) {
      itemGroupOf.set(at.sourceId, pattern.itemGroupId)
    }
  }
  for (const shape of shapes) {
    if (shape.itemGroupId) itemGroupOf.set(shape.id, shape.itemGroupId)
    const itemGroup = itemGroupOf.get(shape.id)
    if (itemGroup && shape.groupId !== null && copiedGroupIds.has(shape.groupId)) {
      binOfItemGroup.set(itemGroup, shape.groupId)
    }
  }
  for (const shape of shapes) {
    const inCopiedGroup = shape.groupId !== null && copiedGroupIds.has(shape.groupId)
    const middle = middles[shape.id]
    if (!inCopiedGroup && !middle && !selected.has(shape.id)) continue
    const under =
      inCopiedGroup || shape.groupId !== null ? null : binUnder(shape.id, middle ?? AT_CENTER)
    const groupsBin = binOfItemGroup.get(itemGroupOf.get(shape.id) ?? '')
    if (under !== null && copiedGroupIds.has(under)) liesOn[shape.id] = under
    else if (!inCopiedGroup && groupsBin) liesOn[shape.id] = groupsBin
    if (!inCopiedGroup && shape.groupId !== null && itemGroupOf.has(shape.id)) {
      wasIn[shape.id] = shape.groupId
    }
    const parent = shape.groupId === null ? undefined : groupById.get(shape.groupId)
    const origin = parent ? centerOf(parent) : { x: 0, y: 0 }
    copiedShapes.push({
      ...structuredClone(shape),
      x: shape.x + origin.x,
      y: shape.y + origin.y,
      groupId: inCopiedGroup ? shape.groupId : null
    })
  }

  if (copiedGroups.length === 0 && copiedShapes.length === 0) return null
  const content = {
    groups: copiedGroups.map((g) => structuredClone(g)),
    shapes: copiedShapes,
    patterns: [...patterns.values()].map((p) => structuredClone(p))
  }
  const membersIn = (items: ReadonlyArray<{ itemGroupId?: string | null }>, id: string): number =>
    items.filter(({ itemGroupId }) => itemGroupId === id).length
  const itemGroups = (from?.itemGroups ?? []).filter(({ id }) => {
    const copied = membersIn([...content.groups, ...content.shapes, ...content.patterns], id)
    const all = membersIn([...groups, ...shapes, ...from!.patterns], id)
    return copied >= LEAST_MEMBERS && (copied === all || binOfItemGroup.has(id))
  })
  const kept = new Set(itemGroups.map(({ id }) => id))
  for (const item of [...content.groups, ...content.shapes, ...content.patterns]) {
    if (item.itemGroupId && !kept.has(item.itemGroupId)) delete item.itemGroupId
  }
  return { ...content, liesOn, wasIn, middles, itemGroups: structuredClone(itemGroups) }
}

function middleOf(values: number[]): number {
  return (Math.min(...values) + Math.max(...values)) / 2
}

export interface PastePlan {
  /** New bins, with new ids and no children yet. */
  groups: LayoutGroup[]
  /** New shapes, with new ids and x and y on the canvas. */
  shapes: LayoutShape[]
  /** For each new shape that belongs in a new bin: shape id to bin id. */
  shapeGroup: Map<string, string>
  /** For each new shape copied lying loose over a copied bin: shape id to that bin's copy. */
  liesOn: Map<string, string>
  /** For each new shape in an item group copied without its bin: shape id to that bin's id. */
  wasIn: Map<string, string>
  /** Whether the shapes copied on their own go back exactly where they were cut. */
  inPlace: boolean
  /** New patterns of the new shapes, with new ids, each after what it repeats. */
  patterns: LayoutPattern[]
  /** What to group once it is there, and the name of each group. The items name none. */
  itemGroups: Array<{ name: string | undefined; members: string[] }>
}

/** A copy of `metadata` under the name a paste gives it. No metadata stays no metadata. */
function renamed(
  metadata: Record<string, unknown> | undefined,
  name: string | undefined
): Record<string, unknown> | undefined {
  if (!metadata) return undefined
  const copy = structuredClone(metadata)
  if (name === undefined) delete copy.name
  else copy.name = name
  return copy
}

/** "Bin 1" becomes "Bin 1 copy". A name that already says so is left alone. */
export function copyName(name: unknown): string | undefined {
  if (typeof name !== 'string' || name === '') return undefined
  return / copy$/.test(name) ? name : `${name} copy`
}

/**
 * Where a paste puts things.
 *
 * Bins keep their arrangement. They go back where they were copied from when that space is
 * free, as after a cut. Otherwise they go to the right of every bin on the canvas, at least one
 * grid unit clear, so a pasted bin never lands on another. Either way the first one goes on
 * `grid`, which can have moved since, as when bins are dragged together. Shapes copied on
 * their own land a little down and to the right of where they were, further with each paste of
 * the same copy, unless they were lying over a copied bin: those keep their place on its copy.
 * A pattern goes with its shape.
 *
 * `pasteCount` is how many paste offsets to apply: 0 for the first paste after a cut, which
 * lands in place, and 1 or more for copies.
 */
export function planPaste(
  content: ClipboardContent,
  existingGroups: LayoutGroup[],
  grid: PasteGrid,
  pasteCount: number,
  newId: () => string
): PastePlan {
  // The first paste after a cut puts back the things themselves, under their own names.
  // Every other paste makes a copy, named so it can be told from the original.
  const nameFor = (name: unknown): string | undefined =>
    pasteCount === 0 ? (typeof name === 'string' ? name : undefined) : copyName(name)

  const binShift = shiftOntoGrid(content.groups, { x: 0, y: 0 }, grid)
  if (landOnBins(content.groups, binShift, existingGroups)) {
    const rightEdge = Math.max(...existingGroups.map((g) => g.x + g.width))
    const leftEdge = Math.min(...content.groups.map((g) => g.x)) + binShift.x
    // Slightly fewer, so a place that is a unit clear but for rounding is far enough.
    const cells = Math.ceil((rightEdge - leftEdge) / grid.size + 1 - 1e-6)
    binShift.x += cells * grid.size
  }
  const looseShift = PASTE_OFFSET * pasteCount

  const plan = place(content, binShift, { x: looseShift, y: looseShift }, nameFor, newId)
  return { ...plan, inPlace: pasteCount === 0 }
}

/** The canvas grid, for pasted bins to go on. */
type PasteGrid = Pick<GridConfig, 'size' | 'origin'>

/** The move nearest `shift` that puts the first of `groups` on the grid. */
function shiftOntoGrid(groups: LayoutGroup[], shift: Point, grid: PasteGrid): Point {
  if (groups.length === 0) return shift
  const { dx, dy } = offGrid({ x: groups[0].x + shift.x, y: groups[0].y + shift.y }, grid)
  return { x: shift.x + dx, y: shift.y + dy }
}

/** Whether one of `groups`, moved by `shift`, would lie on a bin that is there. */
function landOnBins(groups: LayoutGroup[], shift: Point, existing: LayoutGroup[]): boolean {
  return groups.some((group) => {
    const there = { ...group, x: group.x + shift.x, y: group.y + shift.y }
    // A copied bin can still be on the canvas, and counts there like any other.
    return checkGroupCollision(there, '', existing) !== null
  })
}

/**
 * A paste of `content` moved by `shift`, everything in its arrangement. `asCopy` is false for
 * the first paste after a cut, which keeps the names.
 */
export function planPasteBy(
  content: ClipboardContent,
  shift: Point,
  asCopy: boolean,
  newId: () => string
): PastePlan {
  const nameFor = (name: unknown): string | undefined =>
    asCopy ? copyName(name) : typeof name === 'string' ? name : undefined
  return place(content, shift, shift, nameFor, newId)
}

/** New bins, shapes and patterns from `content`, moved by the given amounts. */
function place(
  content: ClipboardContent,
  binShift: Point,
  looseShift: Point,
  nameFor: (name: unknown) => string | undefined,
  newId: () => string
): PastePlan {
  const newGroupId = new Map<string, string>()
  const membersOf = new Map<string, string[]>(content.itemGroups.map(({ id }) => [id, []]))
  /** A copy of an item in no item group, its new id noted for the group it goes in. */
  const ungrouped = <Item extends { itemGroupId?: string | null }>(
    item: Item,
    id: string
  ): Item => {
    const copy = structuredClone(item)
    if (item.itemGroupId) membersOf.get(item.itemGroupId)?.push(id)
    delete copy.itemGroupId
    return copy
  }
  const groups = content.groups.map((group) => {
    const id = newId()
    newGroupId.set(group.id, id)
    const metadata = renamed(group.metadata, nameFor(group.metadata?.name))
    return {
      ...ungrouped(group, id),
      id,
      x: group.x + binShift.x,
      y: group.y + binShift.y,
      childIds: [],
      metadata
    }
  })

  const shapeGroup = new Map<string, string>()
  const liesOn = new Map<string, string>()
  const wasIn = new Map<string, string>()
  // The new id of each copied shape and pattern, and whether it was copied with a bin.
  const placed = new Map<string, { id: string; withBin: boolean }>()
  const shapes = content.shapes.map((shape) => {
    const id = newId()
    const groupId = shape.groupId === null ? undefined : newGroupId.get(shape.groupId)
    if (groupId) shapeGroup.set(id, groupId)
    const under = newGroupId.get(content.liesOn[shape.id] ?? '')
    if (under) liesOn.set(id, under)
    if (content.wasIn[shape.id]) wasIn.set(id, content.wasIn[shape.id])
    // A shape pasted along with its bin, in it or lying loose on it, keeps its name and its
    // place on the bin. One pasted beside the original gets a name that tells them apart.
    const withBin = groupId !== undefined || under !== undefined
    placed.set(shape.id, { id, withBin })
    const keptName = typeof shape.metadata?.name === 'string' ? shape.metadata.name : undefined
    const metadata = renamed(shape.metadata, withBin ? keptName : nameFor(keptName))
    const shift = withBin ? binShift : looseShift
    return {
      ...ungrouped(shape, id),
      id,
      x: shape.x + shift.x,
      y: shape.y + shift.y,
      groupId: null,
      metadata
    }
  })

  // A pattern is named as its shape is. It follows its source, so that has its new id by now.
  const patterns = content.patterns.map((pattern) => {
    const source = placed.get(pattern.sourceId)!
    const id = newId()
    placed.set(pattern.id, { id, withBin: source.withBin })
    return {
      ...ungrouped(pattern, id),
      id,
      sourceId: source.id,
      groupId: null,
      name: source.withBin ? pattern.name : nameFor(pattern.name)
    }
  })

  // A group in a copied bin keeps its name, as what is in it does.
  const withBins = new Set([...placed.values()].flatMap(({ id, withBin }) => (withBin ? [id] : [])))
  const itemGroups = content.itemGroups.map(({ id, name }) => {
    const members = membersOf.get(id)!
    return { name: members.some((member) => withBins.has(member)) ? name : nameFor(name), members }
  })
  return { groups, shapes, shapeGroup, liesOn, wasIn, inPlace: false, patterns, itemGroups }
}

/**
 * Where "Paste here" puts things: the middle of what was copied goes to `point`, and
 * everything keeps its arrangement. With bins it goes as near as puts the first one on the
 * grid. Null when a pasted bin would land on a bin that is already there.
 *
 * `asCopy` is false for the first paste after a cut, which keeps the names.
 */
export function planPasteAt(
  content: ClipboardContent,
  existingGroups: LayoutGroup[],
  grid: PasteGrid,
  point: Point,
  asCopy: boolean,
  newId: () => string
): PastePlan | null {
  // The box around the copied bins, and around the middles of the copied shapes and patterns.
  const xs = [
    ...content.groups.flatMap((g) => [g.x, g.x + g.width]),
    ...content.shapes.map((s) => s.x + (content.middles[s.id]?.x ?? 0))
  ]
  const ys = [
    ...content.groups.flatMap((g) => [g.y - g.height, g.y]),
    ...content.shapes.map((s) => s.y + (content.middles[s.id]?.y ?? 0))
  ]
  if (xs.length === 0) return null
  const middle = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2
  }
  const wanted = { x: point.x - middle.x, y: point.y - middle.y }
  const shift = shiftOntoGrid(content.groups, wanted, grid)
  if (landOnBins(content.groups, shift, existingGroups)) return null
  return planPasteBy(content, shift, asCopy, newId)
}
