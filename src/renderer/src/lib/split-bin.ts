/**
 * Splitting a bin that is too big for the print bed into pieces that fit, cut along grid lines.
 *
 * The pieces sit where the bin was, each a bin of its own with the bin's settings. A pocket
 * inside one piece goes to that piece; a pocket that crosses a cut is cut in two (or more),
 * each part going to the piece it lies in, and so is a divider. A divider along a cut, where the
 * pieces' walls go, is removed with a notice, and so is a part too short to be a divider. It is
 * one change, so one step to undo.
 */
import { boxCenter } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup, isDivider } from '@/layout-engine/types'
import type { BaseShape, BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import type { GridfinityConfig } from '../../../shared/types/project'
import { MAX_NAME_LENGTH, storedName } from './item-name'
import { shapeToPocketOutline } from './pocket-vertices'
import { refusesPocketCount } from './pattern-edits'
import type { PrintBed } from './print-bed'
import { notifyDividersRemoved } from './project-notices'
import {
  MIN_DIVIDER_LENGTH,
  clipToInside,
  dividerEnds,
  dividerFromEnds
} from '../../../shared/dividers'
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
 * The cuts that split a bin into the fewest pieces that each fit square on `bed`, with the
 * pieces as even as can be. Pieces may lie either way round on the bed, whichever needs fewer.
 * Null when no piece would fit, as the bed is narrower than one grid unit, or when it would
 * take more than `MAX_PIECES`.
 */
export function autoCuts(
  bin: { widthUnits: number; depthUnits: number },
  gridfinity: Pick<GridfinityConfig, 'baseUnit' | 'tolerance'>,
  bed: PrintBed
): SplitCuts | null {
  const alongWidth = unitsAlong(bed.width, gridfinity)
  const alongDepth = unitsAlong(bed.depth, gridfinity)
  if (Math.min(alongWidth, alongDepth) < 1) return null

  const plan = (maxX: number, maxY: number): { nx: number; ny: number; pieces: number } => {
    const nx = Math.ceil(bin.widthUnits / maxX)
    const ny = Math.ceil(bin.depthUnits / maxY)
    return { nx, ny, pieces: nx * ny }
  }
  const square = plan(alongWidth, alongDepth)
  const turned = plan(alongDepth, alongWidth)
  const { nx, ny, pieces } = turned.pieces < square.pieces ? turned : square
  if (pieces > MAX_PIECES) return null
  return { x: evenCuts(bin.widthUnits, nx), y: evenCuts(bin.depthUnits, ny) }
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

/**
 * Split bin `binId` at `cuts`, as one change. Returns the new bins' ids, left to right and
 * then bottom to top, or an empty list when there is nothing to split.
 */
export function splitBin(
  engine: LayoutEngine,
  binId: string,
  cuts: SplitCuts,
  baseUnit: number,
  newId: () => string = () => crypto.randomUUID()
): string[] {
  const bin = engine.getGroup(binId)
  if (!bin || !isBinGroup(bin)) return []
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

  const pieces: Array<{ group: LayoutGroup; box: Box }> = []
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

  const shapes = engine.getAllShapes().filter((s) => s.groupId === binId)
  // Added on the canvas (not relative to a bin), then put in their piece.
  const placed: Array<{ shape: LayoutShape; pieceId: string }> = []
  /** The names of the dividers left in no piece. */
  const removed: Array<string | undefined> = []
  /** The names of the dividers that lost a part too short to keep, and are in another piece. */
  const shortened: Array<string | undefined> = []
  // How far in from a bin's edge the inside of its walls is, where a divider is cut.
  const walls = engine.dividerTargets(binId)?.inside
  const wallInset = walls ? bin.width / 2 - walls.halfWidth : 0
  for (const shape of shapes) {
    if (isDivider(shape)) {
      // Its line, cut at the cuts: a part in each piece it reaches, the same divider when it
      // reaches only one.
      const [a, b] = dividerEnds({ ...shape, x: binCenter.x + shape.x, y: binCenter.y + shape.y })
      let lostPart = false
      const parts = pieces.flatMap((piece) => {
        const c = centerOf(piece.group)
        const from = (p: Point): Point => ({ x: p.x - c.x, y: p.y - c.y })
        const inside = {
          halfWidth: Math.max(0, piece.group.width / 2 - wallInset),
          halfDepth: Math.max(0, piece.group.height / 2 - wallInset)
        }
        const part = clipToInside(from(a), from(b), inside)
        const line = part && dividerFromEnds(...part)
        if (!line) return []
        if (line.length < MIN_DIVIDER_LENGTH) {
          // One that only touches the wall has no part there to lose.
          if (line.length > EPSILON) lostPart = true
          return []
        }
        return [{ line: { ...line, x: c.x + line.x, y: c.y + line.y }, pieceId: piece.group.id }]
      })
      // One along a cut, or closer to it than the pieces' walls reach, has no room in either.
      if (parts.length === 0) removed.push(storedName(shape.metadata))
      else if (lostPart) shortened.push(storedName(shape.metadata))
      for (const { line, pieceId } of parts) {
        const id = parts.length === 1 ? shape.id : newId()
        const part = { ...shape, id, x: line.x, y: line.y, length: line.length, groupId: null }
        placed.push({ shape: part, pieceId })
      }
      continue
    }
    const outlines = canvasOutlines(shape, binCenter)
    const whole = outlines ? bounds(outlines.flat()) : null
    const center = { x: binCenter.x + shape.x, y: binCenter.y + shape.y }
    // A whole shape with no outline to test (an imported mesh, or a path that can't be read)
    // goes to the piece the center of the box around it is in, as a drop decides. A path's
    // stored position is its origin, which can lie outside what it draws.
    const drawn = engine.getShapeBounds(shape.id)
    const middle = drawn ? boxCenter(drawn) : center
    const holder =
      pieces.find(
        (p) =>
          whole &&
          whole.left >= p.box.left - EPSILON &&
          whole.right <= p.box.right + EPSILON &&
          whole.top >= p.box.top - EPSILON &&
          whole.bottom <= p.box.bottom + EPSILON
      ) ?? (outlines ? undefined : pieces.find((p) => inside(middle, p.box)))

    if (holder || !outlines) {
      // Entirely in one piece, or nothing to cut (an imported mesh): it goes whole to the
      // piece its center is in.
      const piece = holder ?? pieces.find((p) => inside(middle, p.box)) ?? pieces[0]
      placed.push({ shape: { ...shape, ...center, groupId: null }, pieceId: piece.group.id })
      continue
    }

    // It crosses a cut: one part in each piece it reaches.
    for (const piece of pieces) {
      const parts = outlines
        .map((outline) => clipToBox(outline, piece.box))
        .filter((outline) => outline.length >= 3)
      // A piece can lie wholly in a path's hole, where the outlines leave nothing to cut.
      const covered =
        shape.type === 'svgPath'
          ? filledArea(parts, shape.fillRule ?? 'nonzero')
          : parts.reduce((sum, outline) => sum + area(outline), 0)
      if (covered < MIN_PART_AREA) continue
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
      // and the seam is square. Otherwise the part is the pocket's outline as Preview cuts it
      // (`shapeToPocketOutline`), clipped straight at the seam, so the canvas and Preview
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
  }

  // A pocket crossing a cut becomes a pocket in each piece it reaches, so a split can raise
  // the count past the limit. Pieces are new bins, so no pattern of bins repeats them.
  const after = {
    shapes: [
      ...engine.getAllShapes().filter((s) => s.groupId !== binId),
      ...placed.map(({ shape, pieceId }) => ({ id: shape.id, type: shape.type, groupId: pieceId }))
    ],
    groups: [...others, ...pieces.map((p) => p.group)],
    patterns: engine.getPatterns()
  }
  if (refusesPocketCount(engine, after, 'split')) return []

  engine.clearSelection()
  engine.batch(() => {
    for (const shape of shapes) engine.removeShape(shape.id)
    engine.removeGroup(binId)
    for (const piece of pieces) engine.createGroup(piece.group)
    for (const { shape, pieceId } of placed) {
      engine.addShape(shape)
      engine.addToGroup(shape.id, pieceId)
    }
  })
  if (removed.length + shortened.length > 0) notifyDividersRemoved(removed, shortened)
  return pieces.map((p) => p.group.id)
}

function inside(p: Point, box: Box): boolean {
  return p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom
}

/** The fields every shape has, without those of its type or its scale. */
function common(shape: LayoutShape): BaseShape {
  const { id, x, y, rotation, fill, stroke, strokeWidth, groupId, metadata } = shape
  return { id, x, y, rotation, fill, stroke, strokeWidth, groupId, metadata }
}
