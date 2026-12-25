/**
 * The shapes a bin is cut with, pattern copies included (spec 015, delivery step 4). The
 * converter (`bin-params.ts`) and the geometry worker never see a pattern: each copy of a
 * pocket pattern, nested levels expanded, reaches them as a plain shape.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import {
  expandPattern,
  indexPatterns,
  livePatterns,
  outermostPatterns,
  sourceChain,
  type PatternLayout
} from '../../../shared/patterns'
import { storedName } from './item-name'
import { grownBox, pocketReach } from './pocket-reach'
import type { PocketOptions } from './pocket-reach'
import { shapeToPocketOutline } from './pocket-vertices'

/** A layout with the shapes and bins in full, as the bake loop reads it from the engine. */
export interface PocketLayout extends PatternLayout {
  shapes: readonly LayoutShape[]
  groups: readonly LayoutGroup[]
  patterns: readonly LayoutPattern[]
}

/** The id of the shape that a pocket is a copy of, given the copy's own. Any other id as it is. */
export function copySourceId(id: string): string {
  return id.replace(/@[\d.]+$/, '')
}

/**
 * The shapes in a bin, then a copy of each patterned one for every other place its outermost
 * pattern puts it. A copy is its source moved by the copy's offset, under an id of its own,
 * and named as a copy so a warning about it doesn't seem to be about the source. A copy that
 * reaches past the bin's wall cuts through it. One outside the bin that can't cut it, not even
 * with its clearance or its edge, is left out, the source of a pattern too: it would only take
 * room from the edges near it.
 */
export function binPocketShapes(
  binId: string,
  layout: PocketLayout,
  options: PocketOptions
): LayoutShape[] {
  const copies: LayoutShape[] = []
  const leftOut = new Set<string>()
  for (const { source, index, x, y, outside } of copiesInBin(binId, layout, options)) {
    // The copy whose index is all zeros is the source, already in the bin.
    if (index.every((place) => place === 0)) {
      if (outside) leftOut.add(source.id)
      continue
    }
    if (outside) continue
    const name = storedName(source.metadata)
    const metadata = name ? { ...source.metadata, name: `${name} copy` } : source.metadata
    copies.push({ ...source, id: `${source.id}@${index.join('.')}`, x, y, metadata })
  }
  const inBin = layout.shapes.filter((shape) => shape.groupId === binId)
  return [...inBin.filter((shape) => !leftOut.has(shape.id)), ...copies]
}

/**
 * Preview's warnings about the copies `binPocketShapes` leaves out of a bin as they are outside
 * it: one for each pattern that has any.
 */
export function uncutCopyWarnings(
  binId: string,
  layout: PocketLayout,
  options: PocketOptions
): string[] {
  const uncut = new Map<LayoutShape, number>()
  for (const { source, outside } of copiesInBin(binId, layout, options)) {
    if (outside) uncut.set(source, (uncut.get(source) ?? 0) + 1)
  }
  const bin = storedName(layout.groups.find((group) => group.id === binId)?.metadata)
  return [...uncut].map(([source, count]) => {
    const copies = `${count.toLocaleString('en-US')} ${count === 1 ? 'copy' : 'copies'}`
    const of = storedName(source.metadata) ?? 'a shape'
    const rest =
      count === 1 ? 'is outside the bin, so it isn’t' : 'are outside the bin, so they aren’t'
    return `${bin ? `${bin}: ` : ''}${copies} of ${of} ${rest} cut.`
  })
}

/** Every copy of the patterned shapes in a bin, the source's own place included. */
function* copiesInBin(
  binId: string,
  layout: PocketLayout,
  options: PocketOptions
): Generator<{ source: LayoutShape; index: number[]; x: number; y: number; outside: boolean }> {
  // Every level of a pattern is in its root source's bin.
  const patterns = layout.patterns.filter((pattern) => pattern.groupId === binId)
  const bin = layout.groups.find((group) => group.id === binId)
  if (patterns.length === 0 || !bin) return
  const inBin = layout.shapes.filter((shape) => shape.groupId === binId)
  const byId = new Map(inBin.map((shape) => [shape.id, shape]))
  const live = { ...layout, patterns: livePatterns({ ...layout, patterns }) }
  const patternIndex = indexPatterns(live)
  for (const pattern of outermostPatterns(live)) {
    const root = sourceChain(pattern, live, patternIndex).root
    const source = root?.kind === 'shape' ? byId.get(root.id) : undefined
    if (!source) continue
    // A shape in a bin is stored from the bin's center.
    const box = grownBox(boxFromPosition(source), pocketReach(source, options.tolerance))
    for (const { index, dx, dy } of expandPattern(pattern, live, options, patternIndex)) {
      const x = source.x + dx
      const y = source.y + dy
      const outside =
        x + box.minX >= bin.width / 2 ||
        x + box.maxX <= -bin.width / 2 ||
        y + box.minY >= bin.height / 2 ||
        y + box.maxY <= -bin.height / 2
      yield { source, index, x, y, outside }
    }
  }
}

/**
 * The box around what a shape cuts, from its position with y down. A turned polygon's position
 * is not the middle of it. For a shape that cuts nothing it is just the position.
 */
export function boxFromPosition(shape: LayoutShape): ShapeAABB {
  const vertices = shapeToPocketOutline(shape)?.vertices ?? []
  if (vertices.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (let i = 0; i < vertices.length; i += 2) {
    // The outline is y-up.
    const [x, y] = [vertices[i], -vertices[i + 1]]
    box.minX = Math.min(box.minX, x)
    box.maxX = Math.max(box.maxX, x)
    box.minY = Math.min(box.minY, y)
    box.maxY = Math.max(box.maxY, y)
  }
  return box
}
