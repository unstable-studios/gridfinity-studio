/**
 * Unlocking a pattern (spec 015, User Story 4): the separate items that take the place of its
 * copies. Worked out on plain data; the engine's `unlockPattern` puts them in the layout.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import {
  expandPattern,
  indexPatterns,
  patternLevels,
  sourceChain,
  type ExpandOptions,
  type PatternLayout
} from '../../../shared/patterns'
import { MAX_NAME_LENGTH, storedName } from './item-name'
import { patternLabel } from './pattern-tree'
import { shapeTypeLabel } from './shape-labels'

export interface UnlockedItems {
  /** One pocket for each copy but the first, which is the source itself. */
  shapes: LayoutShape[]
  /** For a pattern of a pattern, the patterns that repeat those pockets, innermost first. */
  patterns: LayoutPattern[]
  /** The source's id when it is wholly outside its bin, and so to be taken out of it. */
  sourceLoose: string | null
  /** The item in each copy's place, the source first: a pocket, or an inner pattern. */
  ids: string[]
}

/** "Socket 2": the name for the item in place `n`, cut to fit the longest name allowed. */
function numberedName(base: string, n: number): string {
  const suffix = ` ${n}`
  const kept = Array.from(base).slice(0, MAX_NAME_LENGTH - suffix.length)
  return `${kept.join('').trimEnd()}${suffix}`
}

/** The parts of a layout the items are worked out from. */
interface UnlockLayout extends PatternLayout {
  shapes: readonly LayoutShape[]
  groups: readonly LayoutGroup[]
}

/** Whether a box on the canvas, moved by an offset, lies wholly outside a bin. */
export function isOutside(box: ShapeAABB, dx: number, dy: number, bin: LayoutGroup): boolean {
  // Bin x/y is the lower-left corner, with y increasing downward.
  return (
    box.minX + dx >= bin.x + bin.width ||
    box.maxX + dx <= bin.x ||
    box.minY + dy >= bin.y ||
    box.maxY + dy <= bin.y - bin.height
  )
}

/**
 * The items an outermost pattern's copies become. The source keeps its id, name and place;
 * every other copy is a new item named after the source with its place in the pattern, counted
 * row by row from 2. Where the source is a pattern, each place gets a pattern of its own.
 *
 * They stay in the source's bin, which is where their copies were cut, except one that can't
 * cut it, wholly outside it, the source included: that becomes a loose pocket.
 * `sourceBox` is the box on the canvas around what the source can cut (`pocketReach`). Null for
 * a pattern that is not of pockets.
 */
export function unlockedItems(
  pattern: LayoutPattern,
  layout: UnlockLayout,
  options: ExpandOptions,
  sourceBox: (shapeId: string) => ShapeAABB | undefined,
  newId: () => string
): UnlockedItems | null {
  const index = indexPatterns(layout)
  const root = sourceChain(pattern, layout, index).root
  const source = layout.shapes.find((shape) => root?.kind === 'shape' && shape.id === root.id)
  // Innermost first: the last level is the pattern being unlocked, the others stay patterns.
  const levels = patternLevels(pattern, layout, options, index)
  const unlocked = levels.pop()
  if (!source || !unlocked) return null

  const inner = levels.map((level) => level.pattern)
  const repeated = inner.at(-1)
  const within = repeated ? expandPattern(repeated, layout, options, index) : [{ dx: 0, dy: 0 }]
  const bin = layout.groups.find((group) => group.id === source.groupId)
  const box = sourceBox(source.id)
  const sourceName = storedName(source.metadata) ?? shapeTypeLabel(source.type)

  const isLoose = (dx: number, dy: number): boolean =>
    bin !== undefined &&
    box !== undefined &&
    within.every((at) => isOutside(box, dx + at.dx, dy + at.dy, bin))

  const items: UnlockedItems = {
    shapes: [],
    patterns: [],
    sourceLoose: isLoose(0, 0) ? source.id : null,
    ids: [pattern.sourceId]
  }
  for (const { copy, dx, dy } of unlocked.offsets) {
    if (copy === 0) continue
    const loose = bin !== undefined && isLoose(dx, dy)
    // A pocket in a bin is stored from the bin's center, a loose one on the canvas.
    const center = loose ? { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 } : ORIGIN
    const groupId = loose ? null : source.groupId

    let id = newId()
    items.shapes.push({
      ...source,
      id,
      x: center.x + source.x + dx,
      y: center.y + source.y + dy,
      groupId,
      metadata: { ...source.metadata, name: numberedName(sourceName, copy + 1) }
    })
    for (const level of inner) {
      const sourceId = id
      id = newId()
      const name = numberedName(patternLabel(level), copy + 1)
      items.patterns.push({ ...structuredClone(level), id, sourceId, groupId, name })
    }
    items.ids.push(id)
  }
  return items
}

const ORIGIN = { x: 0, y: 0 }
