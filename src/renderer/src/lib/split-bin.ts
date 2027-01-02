/**
 * Splitting a bin that is too big for the print bed into pieces that fit, cut along grid lines.
 *
 * The pieces sit where the bin was, each a bin of its own with the bin's settings. A pocket
 * inside one piece goes to that piece; a pocket that crosses a cut is cut in two (or more),
 * each part going to the piece it lies in, and so is a divider. A pattern in one piece stays a
 * pattern there, and any other is unlocked, with a notice (`split-patterns.ts`). A divider along
 * a cut, where the pieces' walls go, makes the wall thicker in each piece it shows in, and one
 * that shows in none is removed with a notice. It is one change, so one step to undo.
 */
import { boxCenter, movedBox } from '@/layout-engine/containment'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup, isDivider } from '@/layout-engine/types'
import type {
  BaseShape,
  BinMetadata,
  DividerShape,
  LayoutGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import type { GridfinityConfig } from '../../../shared/types/project'
import { MAX_NAME_LENGTH, storedName } from './item-name'
import { storedPocketDepth } from './pocket-depth'
import { pocketReach } from './pocket-reach'
import { shapeToPocketOutline } from './pocket-vertices'
import { enginePatternLayout, refusesPocketCount } from './pattern-edits'
import { largestInMiddle } from './print-plates'
import type { PrintBed } from './print-bed'
import { outermostFinder, patternLevelsByRoot } from './pattern-tree'
import {
  notifyAutoDepthsKept,
  notifyDividersRemoved,
  notifyPatternsUnlocked,
  notifyPocketLimit
} from './project-notices'
import { partsMetadata } from './split-depth'
import { splitPattern, withoutGaps } from './split-patterns'
import type { SplitPocket } from './split-patterns'
import {
  MAX_DIVIDER_THICKNESS,
  MIN_DIVIDER_LENGTH,
  MIN_DIVIDER_THICKNESS,
  clipToInside,
  dividerEnds,
  dividerFromEnds
} from '../../../shared/dividers'
import type { Inside } from '../../../shared/dividers'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
import {
  PATTERN_LIMITS,
  layoutInstanceCount,
  outermostPatterns,
  patternLevels,
  patternRoot
} from '../../../shared/patterns'
import type { PatternLayout } from '../../../shared/patterns'
import { filledArea, formatPath } from '../../../shared/svg-path'
import type { PathCommand } from '../../../shared/svg-path'

/**
 * Where a bin is cut, in grid units from its left and its bottom edge. `x` cuts run from
 * bottom to top, `y` cuts from left to right. Each list is sorted and lies strictly inside
 * the bin.
 */
export interface SplitCuts {
  x: number[]
  y: number[]
}

/** The most grid units a bin can span along a bed side `side` mm long. */
function unitsAlong(side: number, gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>) {
  return Math.floor((side + 2 * gridfinity.tolerance + 1e-6) / gridfinity.baseUnit)
}

/** The most pieces a bin is split into in one go. Each is a new bin, with its own outline. */
const MAX_PIECES = 1000

/** Cuts that divide `units` into `pieces` runs as even as can be, the longer runs first. */
function evenCuts(units: number, pieces: number): number[] {
  const cuts: number[] = []
  let at = 0
  for (let i = 0; i < pieces - 1; i++) {
    at += Math.ceil((units - at) / (pieces - i))
    cuts.push(at)
  }
  return cuts
}

/**
 * The cuts that split a bin into the fewest pieces that each fit square in the middle of `bed`,
 * where a print plate has them, with the pieces as even as can be. Pieces may lie either way
 * round on the bed, whichever needs fewer. Null when no piece would fit, as the bed is narrower
 * than one grid unit, or when it would take more than `MAX_PIECES`.
 */
export function autoCuts(
  bin: { widthUnits: number; depthUnits: number },
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>,
  bed: PrintBed
): SplitCuts | null {
  const plan = (maxX: number, maxY: number): { nx: number; ny: number; pieces: number } => {
    const nx = Math.ceil(bin.widthUnits / maxX)
    const ny = Math.ceil(bin.depthUnits / maxY)
    return { nx, ny, pieces: nx * ny }
  }
  const plans = largestInMiddle(bed).flatMap(({ width, depth }) => {
    const alongWidth = unitsAlong(width, gridfinity)
    const alongDepth = unitsAlong(depth, gridfinity)
    if (Math.min(alongWidth, alongDepth) < 1) return []
    return [plan(alongWidth, alongDepth), plan(alongDepth, alongWidth)]
  })
  if (plans.length === 0) return null
  // The first of those with the fewest pieces, so they are turned only when that saves one.
  const { nx, ny, pieces } = plans.reduce((best, p) => (p.pieces < best.pieces ? p : best))
  if (pieces > MAX_PIECES) return null
  return { x: evenCuts(bin.widthUnits, nx), y: evenCuts(bin.depthUnits, ny) }
}

/** How many pieces `cuts` give. */
export function piecesOf({ x, y }: SplitCuts): number {
  return (x.length + 1) * (y.length + 1)
}

// ─── Geometry ───────────────────────────────────────────────────────────────

interface Point {
  x: number
  y: number
}

/**
 * The part of the canvas a piece takes, in screen coordinates (y down): its rectangle, open
 * to infinity on a side that is the bin's outer edge.
 */
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Points closer than this, in mm, are taken as touching. */
const EPSILON = 1e-6

/** Keep the part of a polygon inside `box` (Sutherland–Hodgman, one edge at a time). */
export function clipToBox(points: readonly Point[], box: Box): Point[] {
  const edges: Array<{ inside: (p: Point) => boolean; cross: (a: Point, b: Point) => Point }> = [
    {
      inside: (p) => p.x >= box.left - EPSILON,
      cross: (a, b) => ({ x: box.left, y: a.y + ((box.left - a.x) * (b.y - a.y)) / (b.x - a.x) })
    },
    {
      inside: (p) => p.x <= box.right + EPSILON,
      cross: (a, b) => ({ x: box.right, y: a.y + ((box.right - a.x) * (b.y - a.y)) / (b.x - a.x) })
    },
    {
      inside: (p) => p.y >= box.top - EPSILON,
      cross: (a, b) => ({ x: a.x + ((box.top - a.y) * (b.x - a.x)) / (b.y - a.y), y: box.top })
    },
    {
      inside: (p) => p.y <= box.bottom + EPSILON,
      cross: (a, b) => ({
        x: a.x + ((box.bottom - a.y) * (b.x - a.x)) / (b.y - a.y),
        y: box.bottom
      })
    }
  ]
  let out = [...points]
  for (const edge of edges) {
    const input = out
    out = []
    for (let i = 0; i < input.length; i++) {
      const current = input[i]
      const previous = input[(i + input.length - 1) % input.length]
      if (edge.inside(current)) {
        if (!edge.inside(previous)) out.push(edge.cross(previous, current))
        out.push(current)
      } else if (edge.inside(previous)) {
        out.push(edge.cross(previous, current))
      }
    }
    if (out.length === 0) break
  }
  return out
}

function area(points: readonly Point[]): number {
  let twice = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    twice += a.x * b.y - b.x * a.y
  }
  return Math.abs(twice) / 2
}

function centerOf(group: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>): Point {
  return { x: group.x + group.width / 2, y: group.y - group.height / 2 }
}

/**
 * A shape's outlines on the canvas (y down), or null when it has none to cut. Only a path can
 * have more than one.
 */
function canvasOutlines(shape: LayoutShape, binCenter: Point): Point[][] | null {
  const pocket = shapeToPocketOutline(shape)
  if (!pocket || pocket.vertices.length === 0) return null
  const { vertices, starts } = pocket
  const outlines: Point[][] = [[]]
  const starting = new Set(starts)
  // The outlines are y-up around the shape's position; the canvas is y-down.
  for (let i = 0; i < vertices.length; i += 2) {
    if (starting.has(i / 2)) outlines.push([])
    outlines[outlines.length - 1].push({
      x: binCenter.x + shape.x + vertices[i],
      y: binCenter.y + shape.y - vertices[i + 1]
    })
  }
  return outlines
}

function bounds(points: readonly Point[]): Box {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const { x, y } of points) {
    box.left = Math.min(box.left, x)
    box.right = Math.max(box.right, x)
    box.top = Math.min(box.top, y)
    box.bottom = Math.max(box.bottom, y)
  }
  return box
}

/** Path data for these outlines, measured from `origin`. */
function pathOf(outlines: readonly Point[][], origin: Point): string {
  const commands = outlines.flatMap((outline): PathCommand[] => [
    ...outline.map((p, i) => ({
      type: i === 0 ? ('M' as const) : ('L' as const),
      x: p.x - origin.x,
      y: p.y - origin.y
    })),
    { type: 'Z' }
  ])
  return formatPath(commands)
}

// ─── Splitting ──────────────────────────────────────────────────────────────

/** The " (2 of 4)" a piece's name ends in. */
const PIECE_SUFFIX = / \(\d+ of \d+\)$/

/** Letters added to a base name to tell a second set of pieces from the first: "Bin 1b". */
const VARIANTS = ['', ...'bcdefghijklmnopqrstuvwxyz']

/**
 * The names of the `total` pieces cut from a bin named `name`: "Bin 1 (1 of 2)" and so on.
 * A bin that is itself a piece is named afresh, not "Bin 1 (1 of 2) (1 of 2)". When a name is
 * already taken by another bin, as when one piece of a split is split again, the pieces are
 * "Bin 1b (1 of 2)" (or "Screws 2 (1 of 2)" for a name that does not end in a number) and so
 * on instead. A piece of "Bin 1b (1 of 2)" is "Bin 1c (1 of 2)" and so on. Every name stays
 * within the limit.
 */
export function pieceNames(name: string, total: number, taken: ReadonlySet<string>): string[] {
  // A piece's own letter goes too, so a piece of "Bin 1b (1 of 2)" is "Bin 1c (1 of 2)", never
  // "Bin 1bb". The app's own names ("Bin 1b") always lose it and take the next free letter after
  // it. Any other name loses it only while pieces of the name without it are still about:
  // "Drawer 2b" may be what the bin was called.
  const unsplit = name.replace(PIECE_SUFFIX, '')
  const lettered = PIECE_SUFFIX.test(name) ? unsplit.match(/^(.*\d)([b-z])$/) : null
  const ours = lettered !== null && /^Bin \d+$/.test(lettered[1])
  const stripped =
    lettered &&
    (ours ||
      [...taken].some((n) => PIECE_SUFFIX.test(n) && n.replace(PIECE_SUFFIX, '') === lettered[1]))
      ? lettered[1]
      : unsplit
  // After the letter it had, for one of ours: the next set of pieces is "Bin 1c", not "Bin 1".
  const after = ours && lettered ? VARIANTS.indexOf(lettered[2]) + 1 : 0
  const named = (variant: string): string[] => {
    const longest = ` (${total} of ${total})`.length + variant.length
    const base = Array.from(stripped)
      .slice(0, Math.max(0, MAX_NAME_LENGTH - longest))
      .join('')
      .trimEnd()
    return Array.from({ length: total }, (_, i) => `${base}${variant} (${i + 1} of ${total})`)
  }
  // Letters only after a number: "Bin 1b", but "Screws 2", not "Screwsb".
  for (const variant of /\d$/.test(stripped) ? VARIANTS.slice(after) : ['']) {
    const names = named(variant)
    if (names.every((n) => !taken.has(n))) return names
  }
  // Every letter taken: a number, which can always be made free.
  for (let k = 2; ; k++) {
    const names = named(` ${k}`)
    if (names.every((n) => !taken.has(n))) return names
  }
}

/** A part of a pocket smaller than this, in mm², is too small to keep. */
const MIN_PART_AREA = 0.01

/** A pattern's copy that reaches less than this over a cut, in mm, only touches it. */
const TOUCHING = 1e-4

/** How far inside the wall's face the line of a thicker wall is, in mm, clear of rounding. */
const INSIDE_FACE = 1e-6

type DividerPart = Pick<DividerShape, 'x' | 'y' | 'rotation' | 'length' | 'thickness'>

/**
 * What a piece keeps of a divider, both measured from the piece's center: the stretch of it
 * inside the piece's walls, or, when its line runs through the piece for less than a divider's
 * length, the part of its thickness that shows there, as a thicker wall (`thickerWall`). Null
 * when neither is enough to keep, with `lost` for a stretch that is too short.
 */
function dividerInPiece(
  divider: DividerPart,
  inside: Inside
): { part: DividerPart | null; lost: boolean } {
  const stretch = clipToInside(...dividerEnds(divider), inside)
  const line = stretch && dividerFromEnds(...stretch)
  if (line && line.length >= MIN_DIVIDER_LENGTH) {
    return { part: { ...divider, x: line.x, y: line.y, length: line.length }, lost: false }
  }
  const part = thickerWall(divider, inside)
  // One that only touches the wall has no part there to lose.
  return { part, lost: !part && line !== null && line.length > EPSILON }
}

/**
 * The part of a divider's thickness that reaches past the inner face of a wall, as a thicker
 * wall: a divider along that face, half of it hidden in the wall. Null when it is under half the
 * thinnest divider deep, or shorter than a divider can be, and for a divider no thicker than the
 * walls, which has next to nothing to show.
 */
function thickerWall(divider: DividerPart, inside: Inside): DividerPart | null {
  if (divider.thickness <= WALL_THICKNESS) return null
  const [a, b] = dividerEnds(divider)
  // Its straight sides only: its rounded ends don't count.
  const along = { x: b.x - a.x, y: b.y - a.y }
  const half = divider.thickness / 2 / divider.length
  const side = { x: -along.y * half, y: along.x * half }
  const { halfWidth, halfDepth } = inside
  const shows = clipToBox(
    [
      { x: a.x + side.x, y: a.y + side.y },
      { x: b.x + side.x, y: b.y + side.y },
      { x: b.x - side.x, y: b.y - side.y },
      { x: a.x - side.x, y: a.y - side.y }
    ],
    { left: -halfWidth, right: halfWidth, top: -halfDepth, bottom: halfDepth }
  )
  if (shows.length < 3) return null
  const box = bounds(shows)
  const onWall = [
    { touches: box.left <= -halfWidth + EPSILON, x: -halfWidth + INSIDE_FACE, y: null },
    { touches: box.right >= halfWidth - EPSILON, x: halfWidth - INSIDE_FACE, y: null },
    { touches: box.top <= -halfDepth + EPSILON, x: null, y: -halfDepth + INSIDE_FACE },
    { touches: box.bottom >= halfDepth - EPSILON, x: null, y: halfDepth - INSIDE_FACE }
  ]
    .filter(({ touches }) => touches)
    .map(({ x, y }) =>
      dividerFromEnds(
        { x: x ?? box.left, y: y ?? box.top },
        { x: x ?? box.right, y: y ?? box.bottom }
      )
    )
  // The wall it runs along most.
  const wall = onWall.sort((one, other) => other.length - one.length).at(0)
  if (!wall || wall.length < MIN_DIVIDER_LENGTH) return null
  const doubled = (2 * area(shows)) / wall.length
  if (doubled < MIN_DIVIDER_THICKNESS - EPSILON) return null
  return { ...wall, thickness: Math.min(MAX_DIVIDER_THICKNESS, doubled) }
}

/**
 * Split bin `binId` at `cuts`, as `splitBin` does, and select its pieces. False when it was not
 * split: there was nothing to cut, or it was refused and a notice says why.
 */
export function splitAndSelect(
  engine: LayoutEngine,
  binId: string,
  cuts: SplitCuts,
  gridfinity: GridfinityConfig
): boolean {
  const ids = splitBin(engine, binId, cuts, gridfinity)
  if (ids.length === 0) return false
  engine.select(ids)
  return true
}

/**
 * Split bin `binId` at `cuts`, as one change. Returns the new bins' ids, left to right and
 * then bottom to top, or an empty list when there is nothing to split.
 */
export function splitBin(
  engine: LayoutEngine,
  binId: string,
  cuts: SplitCuts,
  gridfinity: GridfinityConfig,
  newId: () => string = () => crypto.randomUUID()
): string[] {
  engine.callOffDrag()
  const bin = engine.getGroup(binId)
  if (!bin || !isBinGroup(bin)) return []
  const { baseUnit } = gridfinity
  const { widthUnits, depthUnits } = bin.metadata
  const xs = [0, ...cuts.x.filter((c) => c > 0 && c < widthUnits), widthUnits]
  const ys = [0, ...cuts.y.filter((c) => c > 0 && c < depthUnits), depthUnits]
  if (xs.length === 2 && ys.length === 2) return []

  const binCenter = centerOf(bin)
  const name = storedName(bin.metadata) ?? 'Bin'
  const total = (xs.length - 1) * (ys.length - 1)
  const others = engine.getAllGroups().filter((group) => group.id !== binId)
  const names = pieceNames(
    name,
    total,
    new Set(others.map((group) => storedName(group.metadata)).filter((n) => n !== undefined))
  )

  const pieces: Array<{ group: LayoutGroup & { metadata: BinMetadata }; box: Box }> = []
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const width = (xs[i + 1] - xs[i]) * baseUnit
      const height = (ys[j + 1] - ys[j]) * baseUnit
      const x = bin.x + xs[i] * baseUnit
      const y = bin.y - ys[j] * baseUnit
      const metadata: BinMetadata = {
        ...bin.metadata,
        widthUnits: xs[i + 1] - xs[i],
        depthUnits: ys[j + 1] - ys[j],
        name: names[pieces.length]
      }
      // A pocket is cut along the cuts only. Past the bin's outer edge, the outermost
      // pieces take whatever hangs over it, as the bin did.
      pieces.push({
        group: { ...bin, id: newId(), x, y, width, height, childIds: [], metadata },
        box: {
          left: i === 0 ? -Infinity : x,
          right: i === xs.length - 2 ? Infinity : x + width,
          top: j === ys.length - 2 ? -Infinity : y - height,
          bottom: j === 0 ? Infinity : y
        }
      })
    }
  }

  // The cuts make a grid, so the pieces a box reaches are found by column and by row.
  const columns = pieces.slice(0, xs.length - 1).map(({ box }) => box)
  const rows = pieces.filter((_, i) => i % columns.length === 0).map(({ box }) => box)
  /** The pieces a box reaches or touches, in the order of `pieces`. */
  const piecesAt = (box: Box): number[] => {
    const across = columns.flatMap(({ left, right }, i) =>
      box.left <= right + TOUCHING && box.right >= left - TOUCHING ? [i] : []
    )
    return rows.flatMap(({ top, bottom }, j) =>
      box.top <= bottom + TOUCHING && box.bottom >= top - TOUCHING
        ? across.map((i) => j * columns.length + i)
        : []
    )
  }

  const shapes = engine.getAllShapes().filter((s) => s.groupId === binId)
  // Placed on the canvas (not relative to a bin), then put in their piece: none for a loose one.
  const placed: Array<{ shape: LayoutShape; pieceId: string | null }> = []
  /** The patterns kept, or left of those unlocked, each after the one it repeats. */
  const patterns: LayoutPattern[] = []
  /** The patterns unlocked, each with the name of its pocket. */
  const unlocked: Array<{ name?: string; pocket?: string }> = []
  let onlyPockets = true
  /** The names of the dividers left in no piece. */
  const removed: Array<string | undefined> = []
  /** The names of the dividers that lost a part too short to keep, and are in another piece. */
  const shortened: Array<string | undefined> = []
  /** The names of the pockets on Auto whose parts were set to the depth they had. */
  const offAuto: Array<string | undefined> = []
  const layout = enginePatternLayout(engine)
  const levelsByRoot = patternLevelsByRoot(layout)
  // A pattern of the bin repeats each piece at the same places, so its copies are split too.
  const binLevels = patternLevelsOf(binId, layout, baseUnit)
  const replaced = new Set([
    ...shapes.flatMap((shape) => (levelsByRoot.get(shape.id) ?? []).map(({ id }) => id)),
    ...binLevels.map(({ id }) => id)
  ])
  const unchanged = {
    shapes: layout.shapes.filter((s) => s.groupId !== binId),
    groups: others,
    patterns: layout.patterns.filter(({ id }) => !replaced.has(id))
  }
  const tolerance = engine.getTolerance()
  const pockets = shapes.flatMap((shape): Array<SplitPocket & { box?: ShapeAABB }> => {
    const box = engine.getShapeBounds(shape.id)
    const levels = levelsByRoot.get(shape.id)
    // The group is kept on the pocket itself until its patterns are settled. At the end the
    // engine hands it to what is around the pocket.
    const grouped = withItemGroup(shape, engine.getItemGroupOf(shape.id))
    if (!levels || !box) return [{ shape: grouped, patterns: [], piece: null, box }]
    const outlines = canvasOutlines(shape, binCenter)
    const whole = outlines && bounds(outlines.flat())
    const pieceAt = (dx: number, dy: number): number | null => {
      const middle = boxCenter(box)
      const at = { x: middle.x + dx, y: middle.y + dy }
      const moved = whole ? movedBy(whole, dx, dy) : bounds([at])
      const piece = piecesAt(moved).find((i) =>
        whole ? isWithin(moved, pieces[i].box, TOUCHING) : inside(at, pieces[i].box)
      )
      return piece ?? null
    }
    const result = splitPattern({
      source: grouped,
      patterns: levels.map((level) => withItemGroup(level, null)).reverse(),
      box,
      reach: pocketReach(shape, tolerance),
      bin,
      baseUnit,
      pieceAt,
      newId
    })
    for (const { name } of result.unlocked) {
      unlocked.push({ name, pocket: storedName(shape.metadata) })
    }
    if (result.unlocked.length > 0 && result.pockets.some((p) => p.patterns.length > 0)) {
      onlyPockets = false
    }
    return result.pockets.map((pocket) => ({
      ...pocket,
      box: movedBox(box, pocket.shape.x - shape.x, pocket.shape.y - shape.y)
    }))
  })
  // How far in from a bin's edge the inside of its walls is, where a divider is cut.
  const walls = engine.dividerTargets(binId)?.inside
  const wallInset = walls ? bin.width / 2 - walls.halfWidth : 0
  // A pocket crossing a cut becomes a pocket in each piece it reaches, so a split can raise the
  // count past the limit. It stops as soon as the pockets placed so far do, each counted once
  // for every copy of the bin: cutting up the rest can take minutes.
  const most = Math.max(PATTERN_LIMITS.layout, layoutInstanceCount(layout))
  const binCopies = layoutInstanceCount({
    shapes: [{ id: 'pocket', type: 'rect', groupId: binId }],
    groups: [bin],
    patterns: binLevels
  })
  let count = layoutInstanceCount(unchanged)
  let counted = 0
  for (const { shape, patterns: repeating, piece: inPiece, box: drawn } of pockets) {
    for (; counted < placed.length; counted++) {
      const { shape: pocket, pieceId } = placed[counted]
      if (!isDivider(pocket)) count += pieceId === null ? 1 : binCopies
    }
    if (count > most) {
      notifyPocketLimit(PATTERN_LIMITS.layout, 'split')
      return []
    }
    patterns.push(...repeating)
    if (shape.groupId === null) {
      // A pattern's copy that was wholly outside the bin.
      placed.push({ shape, pieceId: null })
      continue
    }
    if (isDivider(shape)) {
      // Its line, cut at the cuts: a part in each piece it reaches, the same divider when it
      // reaches only one.
      let lostPart = false
      const parts = pieces.flatMap((piece) => {
        const c = centerOf(piece.group)
        const inside = {
          halfWidth: Math.max(0, piece.group.width / 2 - wallInset),
          halfDepth: Math.max(0, piece.group.height / 2 - wallInset)
        }
        const { rotation, length, thickness } = shape
        const x = binCenter.x + shape.x - c.x
        const y = binCenter.y + shape.y - c.y
        const { part, lost } = dividerInPiece({ x, y, rotation, length, thickness }, inside)
        if (lost) lostPart = true
        return part ? [{ ...part, x: c.x + part.x, y: c.y + part.y, pieceId: piece.group.id }] : []
      })
      // One along a cut, too thin to reach past the pieces' walls, shows in neither.
      if (parts.length === 0) removed.push(storedName(shape.metadata))
      else if (lostPart) shortened.push(storedName(shape.metadata))
      for (const { pieceId, ...part } of parts) {
        const id = parts.length === 1 ? shape.id : newId()
        placed.push({ shape: { ...shape, ...part, id, groupId: null }, pieceId })
      }
      continue
    }
    const outlines = canvasOutlines(shape, binCenter)
    const whole = outlines ? bounds(outlines.flat()) : null
    const reached = whole ? piecesAt(whole).map((i) => pieces[i]) : []
    const center = { x: binCenter.x + shape.x, y: binCenter.y + shape.y }
    // A whole shape with no outline to test (an imported mesh, or a path that can't be read)
    // goes to the piece the center of the box around it is in, as a drop decides. A path's
    // stored position is its origin, which can lie outside what it draws.
    const middle = drawn ? boxCenter(drawn) : center
    const holder =
      inPiece !== null
        ? pieces[inPiece]
        : (reached.find((p) => whole && isWithin(whole, p.box, EPSILON)) ??
          (outlines ? undefined : pieces.find((p) => inside(middle, p.box))))

    if (holder || !outlines || repeating.length > 0) {
      // Entirely in one piece, or nothing to cut (an imported mesh, or a pattern that cuts
      // nothing in the bin): it goes whole to the piece its center is in.
      const piece = holder ?? pieces.find((p) => inside(middle, p.box)) ?? pieces[0]
      placed.push({ shape: { ...shape, ...center, groupId: null }, pieceId: piece.group.id })
      continue
    }

    // It crosses a cut: one part in each piece it reaches.
    const first = placed.length
    const partsIn: typeof pieces = []
    for (const piece of reached) {
      const parts = outlines
        .map((outline) => clipToBox(outline, piece.box))
        .filter((outline) => outline.length >= 3)
      // A piece can lie wholly in a path's hole, where the outlines leave nothing to cut.
      const covered =
        shape.type === 'svgPath'
          ? filledArea(parts, shape.fillRule ?? 'nonzero')
          : parts.reduce((sum, outline) => sum + area(outline), 0)
      if (covered < MIN_PART_AREA) continue
      partsIn.push(piece)
      const box = bounds(parts.flat())
      const partCenter = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
      const base = {
        ...common(shape),
        id: newId(),
        ...partCenter,
        rotation: 0,
        groupId: null
      }
      // A rect part stays a rect only with square corners: a rect's corners are all alike,
      // and the seam is square. Otherwise the part is the pocket's outline as Print cuts it
      // (`shapeToPocketOutline`), clipped straight at the seam, so the canvas and Print
      // agree on every corner.
      if (shape.type === 'rect' && !shape.rotation && !shape.cornerRadius) {
        const rect = {
          ...base,
          type: 'rect' as const,
          width: box.right - box.left,
          height: box.bottom - box.top
        }
        placed.push({ shape: rect, pieceId: piece.group.id })
      } else if (shape.type === 'svgPath') {
        const pathData = pathOf(parts, partCenter)
        const { fillRule } = shape
        placed.push({
          shape: { ...base, type: 'svgPath', pathData, ...(fillRule && { fillRule }) },
          pieceId: piece.group.id
        })
      } else {
        const points = parts[0].map((p) => ({ x: p.x - partCenter.x, y: p.y - partCenter.y }))
        placed.push({ shape: { ...base, type: 'polygon', points }, pieceId: piece.group.id })
      }
    }
    const parts = placed.slice(first).map(({ shape: part }, i) => {
      const { x, y } = centerOf(partsIn[i].group)
      return { shape: { ...part, x: part.x - x, y: part.y - y }, bin: partsIn[i].group }
    })
    const metadata = partsMetadata({ shape, bin }, parts, gridfinity)
    if (storedPocketDepth(shape.metadata) === null && storedPocketDepth(metadata) !== null) {
      offAuto.push(storedName(shape.metadata))
    }
    for (const part of placed.slice(first)) part.shape.metadata = metadata
  }

  pieces.forEach(({ group }, i) => {
    let sourceId = group.id
    for (const pattern of binLevels) {
      const id = i === 0 ? pattern.id : newId()
      patterns.push({ ...structuredClone(pattern), id, sourceId })
      sourceId = id
    }
  })

  const after = {
    shapes: [
      ...unchanged.shapes,
      ...placed.map(({ shape, pieceId }) => ({ id: shape.id, type: shape.type, groupId: pieceId }))
    ],
    groups: [...others, ...pieces.map((p) => p.group)],
    patterns: [...unchanged.patterns, ...patterns]
  }
  if (refusesPocketCount(engine, after, 'split')) return []

  const childIds = new Map(pieces.map((p) => [p.group.id, [] as string[]]))
  const centers = new Map(pieces.map((p) => [p.group.id, centerOf(p.group)]))
  for (const { shape, pieceId } of placed) if (pieceId) childIds.get(pieceId)?.push(shape.id)

  // Each piece keeps its members of a group of pockets as a group of its own (spec 016).
  const itemGroups = engine.getItemGroups()
  const newGroups = splitItemGroups(placed, outermostFinder(patterns))

  engine.clearSelection()
  engine.batch(
    () => {
      for (const id of replaced) engine.removePattern(id)
      for (const shape of shapes) engine.removeShape(shape.id)
      engine.removeGroup(binId)
      // Each piece takes its pockets in one go: unlocked patterns can leave thousands.
      for (const { group } of pieces) {
        engine.createGroup({ ...group, childIds: childIds.get(group.id) ?? [] })
      }
      for (const { shape, pieceId } of placed) {
        const { x, y } = (pieceId && centers.get(pieceId)) || { x: 0, y: 0 }
        engine.addShape({ ...shape, x: shape.x - x, y: shape.y - y, groupId: pieceId })
      }
      engine.addPatterns(patterns)
      for (const { from, members } of newGroups) {
        engine.groupItems(members, itemGroups.find(({ id }) => id === from)?.name)
      }
    },
    { binsSettled: true }
  )
  if (removed.length + shortened.length > 0) notifyDividersRemoved(removed, shortened)
  if (unlocked.length > 0) notifyPatternsUnlocked(unlocked, onlyPockets)
  if (offAuto.length > 0) notifyAutoDepthsKept(offAuto)
  return pieces.map((p) => p.group.id)
}

/** An item in this group, or in none. */
function withItemGroup<Item extends { itemGroupId?: string | null }>(
  item: Item,
  itemGroupId: string | null
): Item {
  const copy = { ...item }
  if (itemGroupId === null) delete copy.itemGroupId
  else copy.itemGroupId = itemGroupId
  return copy
}

/**
 * Take each group of pockets apart by piece. The piece with the most of its members keeps the
 * group, with those in no bin. In the others they leave it, and are returned to be made groups
 * of their own: a pocket, or the outermost pattern around it. One on its own makes no group.
 */
function splitItemGroups(
  placed: ReadonlyArray<{ shape: LayoutShape; pieceId: string | null }>,
  outermost: (id: string) => string
): Array<{ from: string; members: string[] }> {
  const byGroup = new Map<string, Map<string, LayoutShape[]>>()
  for (const { shape, pieceId } of placed) {
    if (!shape.itemGroupId || pieceId === null) continue
    const byPiece = byGroup.get(shape.itemGroupId) ?? new Map<string, LayoutShape[]>()
    byGroup.set(shape.itemGroupId, byPiece)
    byPiece.set(pieceId, [...(byPiece.get(pieceId) ?? []), shape])
  }
  return [...byGroup].flatMap(([from, byPiece]) => {
    const [, ...others] = [...byPiece.values()].sort((a, b) => b.length - a.length)
    return others.flatMap((shapes) => {
      for (const shape of shapes) delete shape.itemGroupId
      return [{ from, members: shapes.map(({ id }) => outermost(id)) }]
    })
  })
}

/**
 * The patterns that repeat a bin, innermost first. Their gaps are given as distances in grid
 * units, since a gap is measured from the size of the bin and its pieces are smaller.
 */
function patternLevelsOf(binId: string, layout: PatternLayout, baseUnit: number): LayoutPattern[] {
  const outer = outermostPatterns(layout).find((p) => patternRoot(p, layout)?.id === binId)
  if (!outer) return []
  const options = { baseUnit, shapeExtent: () => ({ width: 0, height: 0 }) }
  return patternLevels(outer, layout, options).map((level) => withoutGaps(level, baseUnit))
}

/** Whether `inner` is in `box`, or no more than `slack` mm past it. */
function isWithin(inner: Box, box: Box, slack: number): boolean {
  return (
    inner.left >= box.left - slack &&
    inner.right <= box.right + slack &&
    inner.top >= box.top - slack &&
    inner.bottom <= box.bottom + slack
  )
}

function movedBy({ left, right, top, bottom }: Box, dx: number, dy: number): Box {
  return { left: left + dx, right: right + dx, top: top + dy, bottom: bottom + dy }
}

function inside(p: Point, box: Box): boolean {
  return p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom
}

/** The fields every shape has, without those of its type or its scale. */
function common(shape: LayoutShape): BaseShape {
  const { id, x, y, rotation, fill, stroke, strokeWidth, groupId, metadata, itemGroupId } = shape
  const base: BaseShape = { id, x, y, rotation, fill, stroke, strokeWidth, groupId, metadata }
  return withItemGroup(base, itemGroupId ?? null)
}
