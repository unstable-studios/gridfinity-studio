import Konva from 'konva'
import {
  indexPatterns,
  outermostPatterns,
  patternLevels,
  sourceChain,
  type ExpandOptions,
  type PatternLayout
} from '../../../shared/patterns'
import type { LayoutShape } from './types'

/** What the renderer needs from the engine to draw patterns of pockets. */
export interface PatternRendererHost {
  layout(): PatternLayout & { shapes: readonly LayoutShape[] }
  shapeNode(id: string): Konva.Shape | undefined
  expandOptions(): ExpandOptions
  /** Each outermost pattern's group as it is made, for the engine to wire up dragging. */
  onCreate(group: Konva.Group, patternId: string): void
}

/** The name of a pattern level's Konva group. Its id is the pattern's id. */
export const PATTERN_NODE = 'pattern'
/** The name of a drawn copy of a pattern's root source. It is never edited on its own. */
export const PATTERN_COPY = 'patternCopy'

interface Drawn {
  /** The outermost level's group, in the root source's parent. */
  group: Konva.Group
  /** Each level's own group by pattern id: the copy at place 0 of the level around it. */
  levels: Map<string, Konva.Group>
  /** The copy at the root source's own place, drawn while the source is hidden. */
  rootCopy: Konva.Shape
  rootId: string
  /** Where the root source was when the copies were made. The group is moved from there. */
  base: { x: number; y: number }
  /** What the copies were made from, to tell when they have to be made again. */
  made: string
}

/**
 * Draws every pattern of pockets (spec 015) as copies of its root source. The copies are
 * clones of the source's node, so they look like it in every way, and sit in the source's
 * parent: a bin, or the layer for loose pockets. Patterns of bins are not drawn yet.
 *
 * Each outermost pattern is one Konva group. Inside it each level is a group of copies of the
 * level inside it: the copy at place 0 is that level's own group, the others are clones. The
 * innermost level holds copies of the root source. The source itself is hidden unless it is
 * selected on its own, and a copy stands in its place, so a click anywhere on the pattern
 * lands on the pattern.
 */
export class KonvaPatternRenderer {
  private drawn = new Map<string, Drawn>()
  /** Root sources drawn as themselves: the ones selected on their own. */
  private shown = new Set<string>()
  private draggable = true

  private host: PatternRendererHost

  constructor(host: PatternRendererHost) {
    this.host = host
  }

  /** The group drawn for a pattern at any level. */
  node(patternId: string): Konva.Group | undefined {
    for (const drawn of this.drawn.values()) {
      const level = drawn.levels.get(patternId)
      if (level) return level
    }
    return undefined
  }

  /** The groups drawn for the patterns, at every level. */
  nodes(): Konva.Group[] {
    return [...this.drawn.values()].flatMap((drawn) => [...drawn.levels.values()])
  }

  /** The outermost patterns drawn, each with its group and root source. */
  outermost(): { id: string; group: Konva.Group; rootId: string }[] {
    return [...this.drawn].map(([id, drawn]) => ({ id, group: drawn.group, rootId: drawn.rootId }))
  }

  /** Whether a shape is the root source of a drawn pattern. */
  isRoot(shapeId: string): boolean {
    for (const drawn of this.drawn.values()) if (drawn.rootId === shapeId) return true
    return false
  }

  /**
   * Bring the drawing up to date: patterns added, changed or gone, and sources changed or
   * moved. Returns whether any group was made again or taken away, so a selection on one can
   * be put on the new nodes.
   */
  sync(layout = this.host.layout()): boolean {
    const options = this.host.expandOptions()
    const shapes = new Map(layout.shapes.map((shape) => [shape.id, shape]))
    const wanted = new Set<string>()
    let remade = false
    // Looked up once: thousands of patterns would each look the layout up again.
    const index = indexPatterns(layout)

    for (const outer of outermostPatterns(layout)) {
      const chain = sourceChain(outer, layout, index)
      const root = chain.root?.kind === 'shape' ? shapes.get(chain.root.id) : undefined
      const node = root && this.host.shapeNode(root.id)
      const parent = node?.getParent()
      if (!root || !node || !parent) continue
      wanted.add(outer.id)

      // Everything the copies are worked out from, apart from where the source is: the
      // levels' own fields and the source's. The offsets follow from these, so they are only
      // worked out when something changed.
      const look: Record<string, unknown> = { ...root }
      delete look.x
      delete look.y
      const made = JSON.stringify([chain.patterns, look, parent._id, node.opacity()])
      const existing = this.drawn.get(outer.id)
      if (existing && existing.made === made) {
        this.place(existing)
        continue
      }
      if (existing) {
        existing.group.destroy()
        // A pattern given a new source lets its old one be seen again.
        if (existing.rootId !== root.id) this.host.shapeNode(existing.rootId)?.visible(true)
      }
      const levels = patternLevels(outer, layout, options, index)
      const drawn = this.draw(levels, root.id, node, parent, made)
      this.drawn.set(outer.id, drawn)
      this.host.onCreate(drawn.group, outer.id)
      remade = true
    }

    for (const [id, drawn] of this.drawn) {
      if (wanted.has(id)) continue
      drawn.group.destroy()
      this.drawn.delete(id)
      this.host.shapeNode(drawn.rootId)?.visible(true)
      remade = true
    }
    this.applyShown()
    return remade
  }

  private draw(
    levels: ReturnType<typeof patternLevels>,
    rootId: string,
    source: Konva.Shape,
    parent: Konva.Container,
    made: string
  ): Drawn {
    const own = new Map<string, Konva.Group>()
    const rootCopy = picture(source.clone({ visible: true })) as Konva.Shape
    rootCopy.name(PATTERN_COPY)
    let inner: Konva.Node = rootCopy

    for (const level of levels) {
      const group = new Konva.Group({ id: level.pattern.id, name: PATTERN_NODE })
      for (const { copy, dx, dy } of level.offsets) {
        const child = copy === 0 ? inner : picture(inner.clone())
        child.position({ x: child.x() + dx, y: child.y() + dy })
        group.add(child as Konva.Group | Konva.Shape)
      }
      own.set(level.pattern.id, group)
      inner = group
    }

    const outer = inner as Konva.Group
    outer.draggable(this.draggable)
    parent.add(outer)
    // Just above the source, so the copies keep its place among the other pockets.
    outer.zIndex(Math.min(source.zIndex() + 1, parent.children.length - 1))
    return { group: outer, levels: own, rootCopy, rootId, base: source.position(), made }
  }

  /** Put a pattern's group where its root source is now. */
  private place(drawn: Drawn): void {
    const node = this.host.shapeNode(drawn.rootId)
    if (!node) return
    drawn.group.position({ x: node.x() - drawn.base.x, y: node.y() - drawn.base.y })
  }

  /** Where a pattern's group rests for its root source's current place. */
  restingOffset(outerId: string): { x: number; y: number } | undefined {
    const drawn = this.drawn.get(outerId)
    const node = drawn && this.host.shapeNode(drawn.rootId)
    if (!drawn || !node) return undefined
    return { x: node.x() - drawn.base.x, y: node.y() - drawn.base.y }
  }

  /** Move the copies of every pattern on this root source to where the source is now. */
  follow(rootId: string): void {
    for (const drawn of this.drawn.values()) if (drawn.rootId === rootId) this.place(drawn)
  }

  /**
   * While a pattern's group is dragged its source, if shown for editing, gives way to the copy
   * in its place, which moves with the others.
   */
  dragging(outerId: string, active: boolean): void {
    const drawn = this.drawn.get(outerId)
    if (!drawn) return
    if (active) {
      const source = this.host.shapeNode(drawn.rootId)
      source?.visible(false)
      drawn.rootCopy.opacity(source?.opacity() ?? 1).listening(true)
    } else {
      this.applyShown()
    }
  }

  /** Draw these root sources as themselves, for editing, and hide every other one. */
  showSources(ids: Iterable<string>): void {
    this.shown = new Set(ids)
    this.applyShown()
  }

  /**
   * Draw each root source as itself or as a copy again, after its node was put back as it was at
   * the start of a drag: what is selected can have changed since.
   */
  applyShown(): void {
    for (const drawn of this.drawn.values()) {
      const shown = this.shown.has(drawn.rootId)
      const source = this.host.shapeNode(drawn.rootId)
      source?.visible(shown)
      // The copy in the source's place still counts toward the pattern's box, but does not
      // take clicks meant for the source.
      drawn.rootCopy.opacity(shown ? 0 : (source?.opacity() ?? 1)).listening(!shown)
    }
  }

  setDraggable(enabled: boolean): void {
    this.draggable = enabled
    for (const drawn of this.drawn.values()) drawn.group.draggable(enabled)
  }

  destroyAll(): void {
    for (const drawn of this.drawn.values()) drawn.group.destroy()
    this.drawn.clear()
  }
}

/** Make a clone only a picture: no id to be found by, and nothing that drags on its own. */
function picture(node: Konva.Node): Konva.Node {
  const all = node instanceof Konva.Container ? [node, ...node.find('*')] : [node]
  for (const each of all) {
    each.id('')
    each.draggable(false)
    // A Konva clone keeps its original's listeners, which act on the original.
    each.off('dragstart dragmove dragend transform transformend')
  }
  return node
}
