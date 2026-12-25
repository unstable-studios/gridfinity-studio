/**
 * Putting loose shapes in new bins: shapes near each other share a bin, and shapes far apart
 * get a bin each, sized to them. A bin that would land on another bin moves, with its
 * shapes, to the nearest free place.
 */
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { blockBoxes, shapeMoves, wholeBlocks } from '@/layout-engine/item-blocks'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import { addBin } from './new-bin'
import { largestClearance } from '@/layout-engine/arrange-target'
import { BIN_LIMITS } from '../../../shared/bin-limits'
import type { GridfinityConfig } from '../../../shared/types/project'
import { newBinDefaults } from '../../../shared/types/project'
import {
  LIP_INSET,
  OUTER_CORNER_RADIUS,
  WALL_THICKNESS
} from '../../../shared/gridfinity-dimensions'

/** A box in the lower-left convention of `LayoutGroup`: `y` is the bottom edge. */
export interface BinBox {
  x: number
  y: number
  width: number
  height: number
}

/** A shape or a group to put in a bin: where it is drawn, and how much bigger it is cut. */
export interface WrapItem {
  bounds: ShapeAABB
  clearance: number
}

export interface PlannedBin {
  /** Lower-left corner, on the grid. */
  x: number
  y: number
  widthUnits: number
  depthUnits: number
  /** Indexes into the items the plan was made from. */
  members: number[]
  /** How far the bin's shapes move to get into it, in mm. Zero when they stay put. */
  dx: number
  dy: number
}

export interface WrapOptions {
  /** Size of a grid unit, in mm. */
  unit: number
  /** A corner of the grid. */
  origin: { x: number; y: number }
  /** The bins' tolerance: how much smaller than its grid units a bin is printed, per side. */
  tolerance: number
  /**
   * Shapes closer than this, in mm, go in the same bin. Measured between their bounding
   * boxes, on whichever axis they are further apart.
   */
  maxGap: number
}

/** Rounding errors should not push a bin out by a whole grid unit. */
const EPSILON = 1e-6

/** How far apart two boxes are, on the axis they are further apart. 0 when they overlap. */
export function boxGap(a: ShapeAABB, b: ShapeAABB): number {
  const dx = Math.max(0, b.minX - a.maxX, a.minX - b.maxX)
  const dy = Math.max(0, b.minY - a.maxY, a.minY - b.maxY)
  return Math.max(dx, dy)
}

/**
 * Group boxes that are less than `maxGap` apart, directly or through others in the group.
 * Returns the indexes of each group's boxes, in the order the boxes were given.
 */
export function clusterBoxes(boxes: ShapeAABB[], maxGap: number): number[][] {
  const parent = boxes.map((_, i) => i)
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxGap(boxes[i], boxes[j]) < maxGap) parent[root(j)] = root(i)
    }
  }
  const clusters = new Map<number, number[]>()
  boxes.forEach((_, i) => {
    const r = root(i)
    clusters.set(r, [...(clusters.get(r) ?? []), i])
  })
  return [...clusters.values()]
}

/**
 * How far in from a bin's grid outline a pocket's box must stay, in mm, so that the pocket
 * leaves a full wall and stays clear of the stacking lip. The margin is conservative: it is
 * never less than the corner radius, so a box corner is clear of the rounded corner, though a
 * shape that does not fill its box's corners could come closer.
 */
export function wallMargin(tolerance: number, clearance: number): number {
  return tolerance + Math.max(OUTER_CORNER_RADIUS, LIP_INSET, WALL_THICKNESS + clearance)
}

/**
 * The fewest grid units that reach from `low` to `high`, and the grid line to start on,
 * nearest to centered. It stops once that is past the largest bin there is. `origin` is where a
 * grid line is.
 */
function span(
  from: number,
  to: number,
  unit: number,
  origin: number
): { units: number; start: number } {
  const [low, high] = [from - origin, to - origin]
  let units = Math.max(1, Math.ceil((high - low) / unit - EPSILON))
  for (;;) {
    const first = Math.ceil((high - units * unit) / unit - EPSILON)
    const last = Math.floor(low / unit + EPSILON)
    if (first <= last || units > Math.max(BIN_LIMITS.widthUnits, BIN_LIMITS.depthUnits)) {
      const centered = (low + high - units * unit) / 2 / unit
      const start = Math.min(last, Math.max(first, Math.round(centered))) * unit
      // Math.round gives -0 just left of zero. Positions are saved, so keep them plain.
      return { units, start: origin + (start === 0 ? 0 : start) }
    }
    units++
  }
}

/** The smallest bin on the grid that holds the shapes `members` clear of its wall. */
export function binAround(items: WrapItem[], members: number[], options: WrapOptions): BinBox {
  const { unit, origin, tolerance } = options
  const boxes = members.map((i) => items[i].bounds)
  const margin = wallMargin(tolerance, Math.max(0, ...members.map((i) => items[i].clearance)))
  const across = span(
    Math.min(...boxes.map((b) => b.minX)) - margin,
    Math.max(...boxes.map((b) => b.maxX)) + margin,
    unit,
    origin.x
  )
  // Screen y grows downward, so the span starts at the bin's top edge.
  const down = span(
    Math.min(...boxes.map((b) => b.minY)) - margin,
    Math.max(...boxes.map((b) => b.maxY)) + margin,
    unit,
    origin.y
  )
  return {
    x: across.start,
    y: down.start + down.units * unit,
    width: across.units * unit,
    height: down.units * unit
  }
}

/** Whether two bins overlap by more than touching. */
export function binsOverlap(a: BinBox, b: BinBox): boolean {
  return (
    a.x + EPSILON < b.x + b.width &&
    b.x + EPSILON < a.x + a.width &&
    a.y - a.height + EPSILON < b.y &&
    b.y - b.height + EPSILON < a.y
  )
}

/** How far out the nearest free place is looked for, in grid units: 21 m at 42 mm. */
const MAX_RINGS = 500

/**
 * The nearest whole number of grid units to move `box` by so it lands on none of `taken`.
 * One place past all of them is always free, and is used when none is within `MAX_RINGS`.
 */
function nearestFree(box: BinBox, taken: BinBox[], unit: number): { dx: number; dy: number } {
  const free = (dx: number, dy: number): boolean =>
    taken.every((other) => !binsOverlap({ ...box, x: box.x + dx, y: box.y + dy }, other))
  if (free(0, 0)) return { dx: 0, dy: 0 }
  // Far enough to clear every taken box from wherever the box starts.
  const reach =
    Math.ceil(
      Math.max(
        ...taken.map((other) =>
          Math.max(
            Math.abs(other.x - box.x) + other.width + box.width,
            Math.abs(other.y - box.y) + other.height + box.height
          )
        )
      ) / unit
    ) + 1
  // Steps in ring r are at least r units away, so once a free step is found, rings further
  // out than it can hold nothing nearer.
  let best: [number, number] | null = null
  const distance = ([i, j]: [number, number]): number => i * i + j * j
  // Negative when `a` is the better step: nearer, or as near and further right, then down,
  // the way new bins are added.
  const compare = (a: [number, number], b: [number, number]): number =>
    distance(a) - distance(b) || b[0] - a[0] || b[1] - a[1]
  for (
    let ring = 1;
    ring <= Math.min(reach, MAX_RINGS) && (!best || ring * ring <= distance(best));
    ring++
  ) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
        if (best && compare([i, j], best) >= 0) continue
        if (free(i * unit, j * unit)) best = [i, j]
      }
    }
  }
  if (best) return { dx: best[0] * unit, dy: best[1] * unit }
  return { dx: 0, dy: reach * unit }
}

/** A shape's box as a bin-shaped box, so a moved bin can keep off it. */
function asBinBox(box: ShapeAABB): BinBox {
  return { x: box.minX, y: box.maxY, width: box.maxX - box.minX, height: box.maxY - box.minY }
}

/**
 * Plan the bins for `items`: one per cluster of shapes closer than `maxGap`, each the fewest
 * grid units that holds its shapes clear of the wall, on the grid where its shapes are.
 *
 * Clusters whose bins would land on each other share one bin. Every bin that fits where its
 * shapes are stays there. The rest, which would land on a bin in `existing`, then move with
 * their shapes to the nearest free place on the grid: off every bin, old and new, and off
 * the shapes in `others` (loose shapes that are not being put in bins).
 *
 * A cluster that would need a bin past the size limit is left out: no bin has its shapes as
 * `members`.
 */
export function planWrap(
  items: WrapItem[],
  existing: BinBox[],
  options: WrapOptions,
  others: ShapeAABB[] = []
): PlannedBin[] {
  const { unit } = options
  let clusters = clusterBoxes(
    items.map((item) => item.bounds),
    options.maxGap
  )

  // Merge clusters whose bins would overlap, until none do.
  for (;;) {
    const around = clusters.map((members) => binAround(items, members, options))
    let pair: [number, number] | null = null
    for (let i = 0; i < clusters.length && !pair; i++) {
      for (let j = i + 1; j < clusters.length && !pair; j++) {
        if (binsOverlap(around[i], around[j])) pair = [i, j]
      }
    }
    if (!pair) break
    const [i, j] = pair
    clusters = [
      ...clusters.filter((_, k) => k !== i && k !== j),
      [...clusters[i], ...clusters[j]].sort((a, b) => a - b)
    ]
  }

  // In the order the shapes were given. New bins no longer overlap each other, so a bin fits
  // where it is unless an existing bin is in the way. Those that fit are placed first, so a
  // bin that has to move cannot take the place of one that did not.
  const small = (members: number[]): boolean => {
    const { width, height } = binAround(items, members, options)
    return (
      Math.round(width / unit) <= BIN_LIMITS.widthUnits &&
      Math.round(height / unit) <= BIN_LIMITS.depthUnits
    )
  }
  // The shapes left out stay loose, so a bin that has to move keeps off them too.
  const loose = [
    ...others,
    ...clusters.filter((members) => !small(members)).flatMap((m) => m.map((i) => items[i].bounds))
  ]
  clusters = clusters.filter(small).sort((a, b) => a[0] - b[0])
  const boxes = clusters.map((members) => binAround(items, members, options))
  const fits = boxes.map((box) => existing.every((other) => !binsOverlap(box, other)))
  const taken: BinBox[] = [...existing, ...boxes.filter((_, i) => fits[i]), ...loose.map(asBinBox)]
  return clusters.map((members, i) => {
    const box = boxes[i]
    const { dx, dy } = fits[i] ? { dx: 0, dy: 0 } : nearestFree(box, taken, unit)
    const placed = { ...box, x: box.x + dx, y: box.y + dy }
    if (!fits[i]) taken.push(placed)
    return {
      x: placed.x,
      y: placed.y,
      widthUnits: Math.round(placed.width / unit),
      depthUnits: Math.round(placed.height / unit),
      members,
      dx,
      dy
    }
  })
}

/**
 * The selected shapes that are in no bin, with what a plan needs to know about each. A group
 * goes in one bin, with those of its members that aren't selected. One with a member in a bin
 * has a bin already.
 */
function looseItems(engine: LayoutEngine, ids: string[]): Array<WrapItem & { block: ItemBlock }> {
  const blocks = wholeBlocks(engine, ids).filter(({ id, shapeIds, isGroup }) => {
    // A pattern on its own is not put in a bin, only its source.
    if (!isGroup && shapeIds[0] !== id) return false
    return shapeIds.every((shapeId) => engine.getShape(shapeId)?.groupId === null)
  })
  const whole = new Map(blockBoxes(engine, blocks).map((box) => [box.id, box]))
  return blocks.flatMap((block) => {
    const { shapeIds, isGroup } = block
    const bounds = isGroup ? whole.get(block.id) : engine.getShapeBounds(shapeIds[0])
    return bounds ? [{ block, bounds, clearance: largestClearance(engine, shapeIds) }] : []
  })
}

export interface WrapSelectionPlan {
  bins: PlannedBin[]
  /**
   * The loose shapes and groups the plan is for: `members` index into this. Those in no bin's
   * `members` would need one past the size limit, and stay loose.
   */
  blocks: ItemBlock[]
}

/** How many shapes these bins of a plan hold. */
export function shapesInBins(plan: WrapSelectionPlan, bins: readonly PlannedBin[]): number {
  return bins
    .flatMap(({ members }) => members)
    .reduce((sum, member) => sum + plan.blocks[member].shapeIds.length, 0)
}

/**
 * The plan for putting the loose shapes among `ids` in new bins, or null when none of them
 * is loose. Shapes less than a grid unit apart share a bin.
 */
export function planWrapSelection(
  engine: LayoutEngine,
  ids: string[],
  config: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>
): WrapSelectionPlan | null {
  const items = looseItems(engine, ids)
  if (items.length === 0) return null
  // Loose shapes that stay loose: a bin that has to move keeps off them.
  const going = new Set(items.flatMap(({ block }) => block.shapeIds))
  const others = engine
    .getAllShapes()
    .filter((shape) => shape.groupId === null && !going.has(shape.id))
    .flatMap((shape) => {
      const bounds = engine.getShapeBounds(shape.id)
      return bounds ? [bounds] : []
    })
  const bins = planWrap(
    items,
    engine.getAllGroups(),
    {
      unit: config.baseUnit,
      origin: engine.getGridConfig().origin,
      tolerance: config.tolerance,
      maxGap: config.baseUnit
    },
    others
  )
  return { bins, blocks: items.map(({ block }) => block) }
}

/**
 * Put the loose shapes among `ids` in new bins, as planned by `planWrapSelection`, and select
 * the new bins. One undo step. Like a bin drawn with the Bin tool, a bin that stays where its
 * shapes are also takes in any other loose shape whose stored position (`x`, `y`) is in it. A
 * bin that moves lands clear of other loose shapes and takes in only its own. Returns the
 * plan, or null when no shape among `ids` is loose.
 */
export function wrapSelection(
  engine: LayoutEngine,
  ids: string[],
  config: Pick<GridfinityConfig, 'baseUnit' | 'tolerance' | 'newBin'>
): WrapSelectionPlan | null {
  const plan = planWrapSelection(engine, ids, config)
  if (!plan || plan.bins.length === 0) return plan
  const created: string[] = []
  engine.batch(() => {
    for (const bin of plan.bins) {
      const binId = addBin(engine, bin, config.baseUnit, newBinDefaults(config), {
        adoptShapes: bin.dx === 0 && bin.dy === 0
      })
      created.push(binId)
      const members = bin.members.map((member) => plan.blocks[member])
      if (bin.dx !== 0 || bin.dy !== 0) {
        // Each shape joins the bin its center lands in, which is this one.
        const moves = members.map(({ id }) => ({ id, dx: bin.dx, dy: bin.dy }))
        engine.translateShapes(shapeMoves(members, moves))
      }
      // A shape's stored position need not be its middle, so make sure each one is in.
      for (const id of members.flatMap(({ shapeIds }) => shapeIds)) {
        if (engine.getShape(id)?.groupId !== binId) engine.addToGroup(id, binId)
      }
    }
  })
  engine.select(created)
  return plan
}
