/** Finds which of many boxes or points are near a place, without going through them all. */
import type { PathPoint } from '../../../shared/svg-path'

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function boxAround(points: readonly PathPoint[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const { x, y } of points) {
    box.minX = Math.min(box.minX, x)
    box.minY = Math.min(box.minY, y)
    box.maxX = Math.max(box.maxX, x)
    box.maxY = Math.max(box.maxY, y)
  }
  return box
}

/** The box around some of a list, from `first` up to `end`. */
interface Node extends Box {
  first: number
  end: number
  halves: [Node, Node] | null
}

/**
 * Boxes in a tree, each half of the list in a box of its own, and so on down to one. It is
 * quick when those next to each other in the list are near each other, as the sides of an
 * outline are.
 */
export class BoxTree {
  private readonly root: Node | null

  constructor(boxes: readonly Box[]) {
    const build = (first: number, end: number): Node => {
      if (end - first === 1) return { ...boxes[first], first, end, halves: null }
      const middle = (first + end) >> 1
      const [a, b] = [build(first, middle), build(middle, end)]
      return {
        minX: Math.min(a.minX, b.minX),
        minY: Math.min(a.minY, b.minY),
        maxX: Math.max(a.maxX, b.maxX),
        maxY: Math.max(a.maxY, b.maxY),
        first,
        end,
        halves: [a, b]
      }
    }
    this.root = boxes.length > 0 ? build(0, boxes.length) : null
  }

  /**
   * Call `enter` with the box around the whole list, from `first` up to `end`, and then with
   * each half's while it answers true. One box alone has `end` one past `first`.
   */
  visit(enter: (box: Box, first: number, end: number) => boolean): void {
    const go = (node: Node): void => {
      if (!enter(node, node.first, node.end) || !node.halves) return
      go(node.halves[0])
      go(node.halves[1])
    }
    if (this.root) go(this.root)
  }
}

/** Points, to find the nearest one to each. However many are close together, few are measured. */
export class NearPoints {
  private readonly points: readonly PathPoint[]
  /** Which points are looked for, those near each other next to each other. */
  private readonly order: number[]
  /** Where each is in that order. */
  private readonly places: Map<number, number>
  private readonly tree: BoxTree

  /** Of `points`, only those at `indexes` are found. */
  constructor(points: readonly PathPoint[], indexes: readonly number[]) {
    this.points = points
    this.order = [...indexes]
    this.sort(0, this.order.length)
    this.places = new Map(this.order.map((index, place) => [index, place]))
    this.tree = new BoxTree(this.order.map((index) => boxAround([points[index]])))
  }

  /** The nearest to point `index` within `reach`, other than itself and any that `skip` names. */
  nearest(
    index: number,
    reach: number,
    skip: (other: number) => boolean = () => false
  ): { index: number; distance: number } | null {
    const from = this.points[index]
    let best: { index: number; distance: number } | null = null
    const tryAt = (place: number): void => {
      const other = this.order[place]
      if (other === undefined || other === index) return
      const distance = Math.hypot(this.points[other].x - from.x, this.points[other].y - from.y)
      // Of two as near, the lower: then each of a pair can be the other's nearest.
      const closer = best
        ? distance < best.distance || (distance === best.distance && other < best.index)
        : distance <= reach
      if (closer && !skip(other)) best = { index: other, distance }
    }
    // Its neighbors in the order are near it: with one of them found, little else has to be.
    const place = this.places.get(index)
    if (place !== undefined) {
      tryAt(place - 1)
      tryAt(place + 1)
    }
    this.tree.visit((box, first, end) => {
      const dx = Math.max(box.minX - from.x, 0, from.x - box.maxX)
      const dy = Math.max(box.minY - from.y, 0, from.y - box.maxY)
      if (Math.hypot(dx, dy) > (best?.distance ?? reach)) return false
      if (end - first === 1) tryAt(first)
      return true
    })
    return best
  }

  /** Split the points across the longer side of the box around them, and each half the same way. */
  private sort(first: number, end: number): void {
    if (end - first < 2) return
    const part = this.order.slice(first, end)
    const box = boxAround(part.map((index) => this.points[index]))
    const axis = box.maxX - box.minX > box.maxY - box.minY ? 'x' : 'y'
    part.sort((a, b) => this.points[a][axis] - this.points[b][axis])
    for (const [i, index] of part.entries()) this.order[first + i] = index
    const middle = (first + end) >> 1
    this.sort(first, middle)
    this.sort(middle, end)
  }
}
