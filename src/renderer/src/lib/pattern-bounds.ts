/**
 * The room patterned pockets take on the canvas, copies included, for arranging (#682) and for
 * moving to a bin and out of it: a pocket goes as a whole with its copies, which follow it.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import { movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import {
  expandPattern,
  indexPatterns,
  outermostPatterns,
  patternLevels,
  sourceChain
} from '../../../shared/patterns'
import type { PatternIndex, PatternLayout } from '../../../shared/patterns'
import type { LayoutPatternData } from '../../../shared/types/project'
import { engineExpandOptions, enginePatternLayout } from './pattern-edits'

interface RootedPattern {
  /** The outermost pattern that repeats the shape. */
  pattern: LayoutPatternData
  /** Every level of it, outermost first. */
  levels: LayoutPatternData[]
}

/** The layout, and the patterns that repeat a shape by the id of that shape, at any depth. */
function rootedPatterns(engine: LayoutEngine): {
  layout: PatternLayout
  index: PatternIndex
  byRoot: Map<string, RootedPattern>
} {
  const layout = enginePatternLayout(engine)
  const index = indexPatterns(layout)
  const byRoot = new Map<string, RootedPattern>()
  for (const pattern of outermostPatterns(layout)) {
    const { root, patterns } = sourceChain(pattern, layout, index)
    if (root?.kind === 'shape') byRoot.set(root.id, { pattern, levels: patterns })
  }
  return { layout, index, byRoot }
}

/** The patterns that repeat the shape `shapeId`, at every level. Empty when none does. */
export function patternsOfShape(engine: LayoutEngine, shapeId: string): LayoutPatternData[] {
  if (engine.getPatterns().length === 0) return []
  return rootedPatterns(engine).byRoot.get(shapeId)?.levels ?? []
}

/** Those of these shapes that a pattern repeats. */
export function patternedShapes(engine: LayoutEngine, shapeIds: readonly string[]): string[] {
  if (engine.getPatterns().length === 0) return []
  const { byRoot } = rootedPatterns(engine)
  return shapeIds.filter((id) => byRoot.has(id))
}

/**
 * The box around each of these shapes on the canvas, all its copies included when it is
 * patterned, by its id. An id that names no shape is left out.
 */
export function wholeShapeBounds(
  engine: LayoutEngine,
  shapeIds: readonly string[]
): Map<string, ShapeAABB> {
  const rooted = engine.getPatterns().length > 0 ? rootedPatterns(engine) : null
  const options = rooted && engineExpandOptions(engine)
  const boxes = new Map<string, ShapeAABB>()
  for (const id of shapeIds) {
    const bounds = engine.getShapeBounds(id)
    if (!bounds) continue
    const box = { ...bounds }
    const pattern = rooted?.byRoot.get(id)?.pattern
    if (rooted && options && pattern) {
      // Each level spreads the box by its own offsets, so the copies need not be listed.
      for (const { offsets } of patternLevels(pattern, rooted.layout, options, rooted.index)) {
        const dxs = offsets.map(({ dx }) => dx)
        const dys = offsets.map(({ dy }) => dy)
        box.minX += Math.min(...dxs)
        box.maxX += Math.max(...dxs)
        box.minY += Math.min(...dys)
        box.maxY += Math.max(...dys)
      }
    }
    boxes.set(id, box)
  }
  return boxes
}

/** The box around every shape in no bin, and around every copy of one. */
export function looseBoxes(engine: LayoutEngine): ShapeAABB[] {
  return copyBoxes(engine, null)
}

/** The box around every shape in the bin `binId`, or in none for null, and every copy of one. */
export function copyBoxes(engine: LayoutEngine, binId: string | null): ShapeAABB[] {
  const shapes = engine.getAllShapes().filter((shape) => shape.groupId === binId)
  return shapeCopies(
    engine,
    shapes.map(({ id }) => id)
  ).flatMap(({ boxes }) => boxes)
}

/** A shape by every copy of it. */
export interface ShapeCopies {
  id: string
  isPattern: boolean
  /** The box around each copy, the shape's own among them. */
  boxes: ShapeAABB[]
}

/** The copies of each of these shapes. An id that names no shape is left out. */
export function shapeCopies(engine: LayoutEngine, shapeIds: readonly string[]): ShapeCopies[] {
  const rooted = engine.getPatterns().length > 0 ? rootedPatterns(engine) : null
  const options = rooted && engineExpandOptions(engine)
  return shapeIds.flatMap((id): ShapeCopies[] => {
    const box = engine.getShapeBounds(id)
    if (!box) return []
    const pattern = rooted?.byRoot.get(id)?.pattern
    if (!rooted || !options || !pattern) return [{ id, isPattern: false, boxes: [box] }]
    const offsets = expandPattern(pattern, rooted.layout, options, rooted.index)
    return [{ id, isPattern: true, boxes: offsets.map(({ dx, dy }) => movedBox(box, dx, dy)) }]
  })
}
