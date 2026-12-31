/**
 * What an edit did, in a few words, for the undo history: worked out from the layout before
 * and after it, so every way of making a change is named the same.
 */
import { indexItemGroups } from '@/layout-engine/item-groups'
import type {
  LayoutBaseplate,
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape,
  LayoutSnapshot
} from '@/layout-engine/types'
import { patternRoot } from '../../../shared/patterns'
import { storedName } from './item-name'
import { shapeTypeLabel } from './shape-labels'

/** "Bin 2", or "bin" for one with no name. */
function binName(bin: LayoutGroup): string {
  return storedName(bin.metadata) ?? 'bin'
}

/** "Slot", or "rectangle" for one with no name. */
function shapeName(shape: LayoutShape): string {
  return storedName(shape.metadata) ?? shapeTypeLabel(shape.type).toLowerCase()
}

/** "Bin 2" for one, "3 bins" for several. */
function binsPhrase(bins: LayoutGroup[]): string {
  return bins.length === 1 ? binName(bins[0]) : `${bins.length} bins`
}

/** "Slot" for one, "3 shapes" for several, "3 dividers" when they all are. */
function shapesPhrase(shapes: LayoutShape[]): string {
  if (shapes.length === 1) return shapeName(shapes[0])
  const dividers = shapes.every((shape) => shape.type === 'divider')
  return `${shapes.length} ${dividers ? 'dividers' : 'shapes'}`
}

/** Bins and shapes together, as when a bin is pasted with its pockets. */
function itemsPhrase(bins: LayoutGroup[], shapes: LayoutShape[]): string {
  if (shapes.length === 0) return binsPhrase(bins)
  if (bins.length === 0) return shapesPhrase(shapes)
  return `${bins.length + shapes.length} items`
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The fields that say how big a shape is, whatever its kind. */
function size(shape: LayoutShape): unknown {
  const s = shape as unknown as Record<string, unknown>
  return [
    s.width,
    s.height,
    s.radiusX,
    s.radiusY,
    s.points,
    s.pathData,
    s.scaleX,
    s.scaleY,
    s.length,
    s.thickness
  ]
}

function metadataWithoutName(metadata: Record<string, unknown> | undefined): unknown {
  return Object.fromEntries(Object.entries(metadata ?? {}).filter(([key]) => key !== 'name'))
}

/** Whether nothing about a shape changed but the edge around the top of its pocket. */
function onlyEdgeChanged(before: LayoutShape, after: LayoutShape): boolean {
  const withoutEdge = (shape: LayoutShape): unknown => {
    const pocket = { ...(shape.metadata?.pocket as { edge?: unknown } | undefined) }
    delete pocket.edge
    return { ...shape, metadata: { ...shape.metadata, pocket } }
  }
  return same(withoutEdge(before), withoutEdge(after))
}

/** One bin gone and two or more in its place, all within it: the bin was split. */
function isSplit(removedBins: LayoutGroup[], addedBins: LayoutGroup[]): boolean {
  if (removedBins.length !== 1 || addedBins.length < 2) return false
  const [whole] = removedBins
  const near = 1e-6
  // Bin x/y is the lower-left corner, with y increasing downward.
  return addedBins.every(
    (piece) =>
      piece.x >= whole.x - near &&
      piece.x + piece.width <= whole.x + whole.width + near &&
      piece.y <= whole.y + near &&
      piece.y - piece.height >= whole.y - whole.height - near
  )
}

/** Two or more bins gone and one in their place that covers them all: the bins were joined. */
function isJoin(removedBins: LayoutGroup[], addedBins: LayoutGroup[]): boolean {
  if (removedBins.length < 2 || addedBins.length !== 1) return false
  const [joined] = addedBins
  const near = 1e-6
  return removedBins.every(
    (bin) =>
      bin.x >= joined.x - near &&
      bin.x + bin.width <= joined.x + joined.width + near &&
      bin.y <= joined.y + near &&
      bin.y - bin.height >= joined.y - joined.height - near
  )
}

/** "Bin 1 and Bin 2" for two bins, "3 bins" for more. */
function joinedPhrase(bins: LayoutGroup[]): string {
  const named = bins.every((bin) => storedName(bin.metadata) !== undefined)
  return bins.length === 2 && named
    ? `${binName(bins[0])} and ${binName(bins[1])}`
    : binsPhrase(bins)
}

/** "3 pockets" or "2 bins": what is in an item group (spec 016), a pattern counted as one. */
function membersPhrase(layout: LayoutSnapshot, { id, kind }: LayoutItemGroup): string {
  return `${indexItemGroups(layout).membersOf(id).length} ${kind}`
}

/**
 * Whether these shapes and bins, a pattern by its root source, are exactly what is in one item
 * group.
 */
function isWholeItemGroup(layout: LayoutSnapshot, ids: ReadonlySet<string>): boolean {
  if (layout.itemGroups.length === 0 || ids.size === 0) return false
  const patterns = new Map(layout.patterns.map((pattern) => [pattern.id, pattern]))
  const index = indexItemGroups(layout)
  const [first] = ids
  const itemGroup = index.groupOf(first)
  if (itemGroup === null) return false
  const roots = index.membersOf(itemGroup).map((id) => {
    const pattern = patterns.get(id)
    return pattern ? patternRoot(pattern, layout)?.id : id
  })
  return roots.length === ids.size && roots.every((id) => id !== undefined && ids.has(id))
}

/** What was done to the item groups themselves, when nothing else was. */
function describeItemGroups(before: LayoutSnapshot, after: LayoutSnapshot): string | null {
  const earlier = new Map(before.itemGroups.map((itemGroup) => [itemGroup.id, itemGroup]))
  const ids = new Set(after.itemGroups.map(({ id }) => id))
  const added = after.itemGroups.find(({ id }) => !earlier.has(id))
  if (added) return `Group ${membersPhrase(after, added)}`
  if (before.itemGroups.some(({ id }) => !ids.has(id))) return 'Ungroup'
  const renamed = after.itemGroups.some(({ id, name }) => earlier.get(id)!.name !== name)
  return renamed ? 'Rename group' : null
}

type Kind = 'Rename' | 'Resize' | 'Rotate' | 'Move' | 'Change'

/**
 * The most telling thing that changed about a bin. `rotated` says the operation turned it,
 * since a resize can also swap its width and depth, and a square bin turns with no change
 * of size.
 */
function binChange(before: LayoutGroup, after: LayoutGroup, rotated: boolean): Kind | null {
  if (rotated) return 'Rotate'
  if (before.width !== after.width || before.height !== after.height) return 'Resize'
  if (before.x !== after.x || before.y !== after.y) return 'Move'
  if (storedName(before.metadata) !== storedName(after.metadata)) return 'Rename'
  if (!same(metadataWithoutName(before.metadata), metadataWithoutName(after.metadata))) {
    return 'Change'
  }
  return null
}

function shapeChange(before: LayoutShape, after: LayoutShape): Kind | null {
  if (!same(size(before), size(after))) return 'Resize'
  if (before.rotation !== after.rotation) return 'Rotate'
  // A shape that changes bin has moved too: its position is kept relative to its bin.
  if (before.x !== after.x || before.y !== after.y || before.groupId !== after.groupId) {
    return 'Move'
  }
  if (storedName(before.metadata) !== storedName(after.metadata)) return 'Rename'
  // Which item group it is in is no change to the shape itself.
  const ownFields = { metadata: null, itemGroupId: undefined }
  if (!same({ ...before, ...ownFields }, { ...after, ...ownFields })) return 'Change'
  if (!same(metadataWithoutName(before.metadata), metadataWithoutName(after.metadata))) {
    return 'Change'
  }
  return null
}

/** "pattern", or "3 patterns": counting only the outermost of a nested pattern. */
function patternsPhrase(patterns: LayoutPattern[]): string {
  const repeated = new Set(patterns.map((pattern) => pattern.sourceId))
  const count = patterns.filter((pattern) => !repeated.has(pattern.id)).length
  return count <= 1 ? 'pattern' : `${count} patterns`
}

function baseplateChange(before: LayoutBaseplate, after: LayoutBaseplate): Kind | null {
  if (before.widthUnits !== after.widthUnits || before.depthUnits !== after.depthUnits) {
    return 'Resize'
  }
  if (before.x !== after.x || before.y !== after.y) return 'Move'
  if (before.name !== after.name) return 'Rename'
  return same(before, after) ? null : 'Change'
}

/** "Baseplate 2" for one, "3 baseplates" for several. */
export function baseplatesPhrase(plates: LayoutBaseplate[]): string {
  return plates.length === 1 ? plates[0].name || 'baseplate' : `${plates.length} baseplates`
}

/** "Baseplate 2", or "Baseplate 2 and 3 bins" when bins went along. */
function withBins(plates: LayoutBaseplate[], bins: LayoutGroup[]): string {
  const phrase = baseplatesPhrase(plates)
  return bins.length > 0 ? `${phrase} and ${binsPhrase(bins)}` : phrase
}

/** What was done to the baseplates (spec 014), or null when they are as they were. */
function describeBaseplates(before: LayoutSnapshot, after: LayoutSnapshot): string | null {
  const earlier = new Map(before.baseplates.map((plate) => [plate.id, plate]))
  const idsAfter = new Set(after.baseplates.map((plate) => plate.id))
  const added = after.baseplates.filter((plate) => !earlier.has(plate.id))
  const removed = before.baseplates.filter((plate) => !idsAfter.has(plate.id))
  if (added.length > 0 && removed.length > 0) return 'Replace baseplates'
  const binsBefore = new Map(before.groups.map((bin) => [bin.id, bin]))
  if (added.length > 0) {
    const bins = after.groups.filter((bin) => !binsBefore.has(bin.id))
    return `Add ${withBins(added, bins)}`
  }
  if (removed.length > 0) {
    const kept = new Set(after.groups.map((bin) => bin.id))
    const bins = before.groups.filter((bin) => !kept.has(bin.id))
    return `Delete ${withBins(removed, bins)}`
  }
  const changed = after.baseplates.flatMap((plate) => {
    const kind = baseplateChange(earlier.get(plate.id)!, plate)
    return kind ? [{ plate, kind }] : []
  })
  if (changed.length === 0) return null
  const kind = commonKind(changed.map((change) => change.kind))
  const bins = after.groups.filter((bin) => {
    const earlierBin = binsBefore.get(bin.id)
    return earlierBin && (earlierBin.x !== bin.x || earlierBin.y !== bin.y)
  })
  return `${kind} ${withBins(
    changed.map((change) => change.plate),
    bins
  )}`
}

/**
 * One kind if every change is of that kind, otherwise "Change". Bins some of which were
 * rotated and the rest only moved were moved, as by auto-arrange.
 */
function commonKind(kinds: Kind[]): Kind {
  if (kinds.every((kind) => kind === kinds[0])) return kinds[0]
  if (kinds.every((kind) => kind === 'Move' || kind === 'Rotate')) return 'Move'
  return 'Change'
}

/**
 * What turned the layout `before` into `after`, such as "Move Bin 2" or "Add rectangle".
 * `rotatedBins` are the bins the operation rotated, from the engine's `groupsRotated`.
 */
export function describeChange(
  before: LayoutSnapshot,
  after: LayoutSnapshot,
  rotatedBins: ReadonlySet<string> = new Set()
): string {
  const baseplates = describeBaseplates(before, after)
  if (baseplates) return baseplates

  const binsBefore = new Map(before.groups.map((bin) => [bin.id, bin]))
  const binsAfter = new Map(after.groups.map((bin) => [bin.id, bin]))
  const shapesBefore = new Map(before.shapes.map((shape) => [shape.id, shape]))
  const shapesAfter = new Map(after.shapes.map((shape) => [shape.id, shape]))

  const addedBins = after.groups.filter((bin) => !binsBefore.has(bin.id))
  const addedShapes = after.shapes.filter((shape) => !shapesBefore.has(shape.id))
  const removedBins = before.groups.filter((bin) => !binsAfter.has(bin.id))
  const removedShapes = before.shapes.filter((shape) => !shapesAfter.has(shape.id))

  const added = addedBins.length + addedShapes.length
  const removed = removedBins.length + removedShapes.length

  // Patterns (spec 015). Deleting one takes its root source with it, and nothing else. An
  // unlocked one gives way to a pocket, or a pattern, for each of its copies.
  const patternsBefore = new Map(before.patterns.map((pattern) => [pattern.id, pattern]))
  const patternIdsAfter = new Set(after.patterns.map((pattern) => pattern.id))
  const addedPatterns = after.patterns.filter((pattern) => !patternsBefore.has(pattern.id))
  const removedPatterns = before.patterns.filter((pattern) => !patternIdsAfter.has(pattern.id))
  const removedRoots = new Set(removedPatterns.map((pattern) => patternRoot(pattern, before)?.id))
  if (added === 0 && removed > 0) {
    // What was in the bins removed went with them.
    const gone = [...removedBins, ...removedShapes.filter((s) => binsAfter.has(s.groupId ?? ''))]
    const loose = removedShapes.filter((shape) => shape.groupId === null)
    if (isWholeItemGroup(before, new Set([...gone, ...loose].map(({ id }) => id)))) {
      return 'Delete group'
    }
  }
  if (added === 0 && removedBins.length === 0 && addedPatterns.length === 0) {
    if (removedPatterns.length > 0 && removedShapes.every((shape) => removedRoots.has(shape.id))) {
      return `Delete ${patternsPhrase(removedPatterns)}`
    }
  }
  if (removedPatterns.length > 0 && removed === 0 && addedShapes.length > 0) {
    return `Unlock ${patternsPhrase(removedPatterns)}`
  }
  // Made from what was there, or pasted with the shapes it repeats and nothing else.
  if (addedBins.length === 0 && removed === 0 && removedPatterns.length === 0) {
    const addedRoots = new Set(addedPatterns.map((pattern) => patternRoot(pattern, after)?.id))
    if (addedPatterns.length > 0 && addedShapes.every((shape) => addedRoots.has(shape.id))) {
      return `Add ${patternsPhrase(addedPatterns)}`
    }
  }
  if (isSplit(removedBins, addedBins)) return `Split ${binName(removedBins[0])}`
  if (isJoin(removedBins, addedBins)) return `Join ${joinedPhrase(removedBins)}`
  if (added > 0 && removed > 0) return 'Replace items'
  if (added > 0) return `Add ${itemsPhrase(addedBins, addedShapes)}`
  if (removed > 0) return `Delete ${itemsPhrase(removedBins, removedShapes)}`

  const changedBins: Array<{ bin: LayoutGroup; kind: Kind }> = []
  for (const bin of after.groups) {
    const kind = binChange(binsBefore.get(bin.id)!, bin, rotatedBins.has(bin.id))
    if (kind) changedBins.push({ bin, kind })
  }
  const changedShapes: Array<{ shape: LayoutShape; kind: Kind }> = []
  for (const shape of after.shapes) {
    const kind = shapeChange(shapesBefore.get(shape.id)!, shape)
    if (kind) changedShapes.push({ shape, kind })
  }

  const moves = [...changedBins, ...changedShapes].every(({ kind }) => kind === 'Move')
  const moved = [...changedBins.map(({ bin }) => bin.id), ...changedShapes.map((c) => c.shape.id)]
  if (moves && isWholeItemGroup(after, new Set(moved))) return 'Move group'

  // Bins and shapes renamed together, from the properties of a mixed selection. A pocket never
  // takes a new name by riding along with its bin.
  const kinds = [...changedBins, ...changedShapes].map((change) => change.kind)
  if (changedBins.length > 0 && changedShapes.length > 0 && commonKind(kinds) === 'Rename') {
    return `Rename ${itemsPhrase(
      changedBins.map((change) => change.bin),
      changedShapes.map((change) => change.shape)
    )}`
  }

  // Pockets ride along when their bin moves, so a bin's change names the step.
  if (changedBins.length > 0) {
    const kind = commonKind(changedBins.map((change) => change.kind))
    return `${kind} ${binsPhrase(changedBins.map((change) => change.bin))}`
  }
  // A changed pattern takes its source out of a bin its copies have left: still that change.
  const axesChanged = after.patterns.filter(
    (pattern) => !same(patternsBefore.get(pattern.id)?.axes, pattern.axes)
  )
  const sources = new Set(axesChanged.map((pattern) => patternRoot(pattern, after)?.id))
  const followed = ({ shape, kind }: { shape: LayoutShape; kind: Kind }): boolean =>
    kind === 'Move' &&
    sources.has(shape.id) &&
    shapesBefore.get(shape.id)!.groupId !== shape.groupId
  if (changedShapes.length > 0 && changedShapes.every(followed)) {
    return `Change ${patternsPhrase(axesChanged)}`
  }
  if (changedShapes.length > 0) {
    const edges = changedShapes.every(({ shape }) =>
      onlyEdgeChanged(shapesBefore.get(shape.id)!, shape)
    )
    if (edges) return `Change top edge of ${shapesPhrase(changedShapes.map(({ shape }) => shape))}`
    const kind = commonKind(changedShapes.map((change) => change.kind))
    return `${kind} ${shapesPhrase(changedShapes.map((change) => change.shape))}`
  }
  const changedPatterns = after.patterns.filter(
    (pattern) =>
      !same(
        { ...patternsBefore.get(pattern.id), itemGroupId: undefined },
        { ...pattern, itemGroupId: undefined }
      )
  )
  if (changedPatterns.length > 0) return `Change ${patternsPhrase(changedPatterns)}`
  const itemGroups = describeItemGroups(before, after)
  if (itemGroups) return itemGroups
  if (!same(before.drawer, after.drawer)) {
    return !before.drawer ? 'Set space size' : after.drawer ? 'Change space' : 'Delete space'
  }
  if (!same(before.gridConfig.origin, after.gridConfig.origin)) return 'Move grid'
  return 'Change layout'
}
