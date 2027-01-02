/**
 * Putting pockets from the library (`pocket-library.ts`) in a bin (#719): one, a grid of them,
 * or as many as fit. Several are one pocket and an ordinary pattern of it. They keep inside
 * the margin Arrange keeps (`binFrame`), and clear of the pockets already there. A plan is
 * worked out first, so the panel can show what will be added, or why nothing can be.
 *
 * The plan itself needs no engine (`planPocketsIn`, `plannedItems`), so an example project, which
 * is built with none, gets its library pockets from here too (`example-projects.ts`).
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import type { ShapeAABB } from '@/layout-engine/containment'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { binFrame, largestClearance } from '@/layout-engine/arrange-target'
import { canHoldPockets } from '@/layout-engine/bin-contents'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
import { PATTERN_LIMITS } from '../../../shared/patterns'
import type { GridfinityConfig, PatternAxis } from '../../../shared/types/project'
import { hollowFloorZ } from './hollow-room'
import { copyBoxes } from './pattern-bounds'
import { refusesNewPockets } from './pattern-edits'
import { limitText } from './pattern-settings'
import { POCKET_LIBRARY, outlineBox, outlineShape, type LibraryItem } from './pocket-library'
import { nextNumberedName } from './shape-labels'
import { SHAPE_STYLE } from './shape-style'
import { withStepName } from './step-name'
import { shapeWallIssue } from './wall-clearance'

type Bin = LayoutGroup & { metadata: BinMetadata }

/** The least wall left between two pockets, in mm: as thick as the bin's own. */
export const MIN_SPACING = WALL_THICKNESS

/** How many pockets to add. `spacing` is the wall left between them once they are cut. */
export type LibraryLayout =
  | { kind: 'one' }
  | { kind: 'grid'; columns: number; rows: number; spacing: number }
  | { kind: 'fill'; spacing: number }

export interface LibraryPlan {
  item: LibraryItem
  binId: string
  /** The pocket, on the canvas. With a pattern, the copy at the lower left. */
  shape: LayoutShape
  /** The pattern's axes. Empty for a single pocket. */
  axes: PatternAxis[]
  columns: number
  rows: number
  count: number
  /** Whether the item is turned a quarter turn. */
  turned: boolean
  depth: number
  /** What is not as the library has it, such as a depth the bin has no room for. */
  note: string | null
}

export type LibraryResult = { ok: true; plan: LibraryPlan } | { ok: false; problem: string }

/** What the library says with no bin to add to. Library on the tool rail gives the same reason. */
export const NO_LIBRARY_BIN_TEXT = 'Select a bin.'

/** The bin pockets go in: the one selected, or the one every selected pocket and pattern is in. */
export function libraryBin(engine: LayoutEngine, selectedIds: readonly string[]): Bin | null {
  const ids = new Set(
    selectedIds.map((id) =>
      engine.getGroup(id) ? id : (engine.getShape(id) ?? engine.getPattern(id))?.groupId
    )
  )
  const [id] = ids
  const bin = ids.size === 1 && id ? engine.getGroup(id) : undefined
  return bin && isBinGroup(bin) ? bin : null
}

/** The size of an item in a bin, what sits on top of it included, and its pitch to the next. */
interface Footprint {
  turned: boolean
  width: number
  height: number
  pitchX: number
  pitchY: number
}

/** The ways an item can stand: as the library has it, and a quarter turn from it. */
function footprints(item: LibraryItem, spacing: number): Footprint[] {
  return [false, true].map((turned) => {
    const cut = outlineBox(item.outline, turned)
    const above = item.above
      ? outlineBox({ type: 'rect', ...item.above }, turned)
      : { width: 0, height: 0 }
    const pitch = (outline: number, top: number): number =>
      2 * item.clearance + Math.max(outline + spacing, top)
    return {
      turned,
      width: Math.max(cut.width, above.width),
      height: Math.max(cut.height, above.height),
      pitchX: pitch(cut.width, above.width),
      pitchY: pitch(cut.height, above.height)
    }
  })
}

/**
 * The room a pocket in the bin takes. One the size of a library item with something on top,
 * such as a plug's grip, takes the room of that as well.
 */
function withAbove(box: ShapeAABB): ShapeAABB {
  const width = box.maxX - box.minX
  const height = box.maxY - box.minY
  for (const { outline, above } of POCKET_LIBRARY) {
    if (!above) continue
    for (const turned of [false, true]) {
      const cut = outlineBox(outline, turned)
      if (Math.abs(cut.width - width) > NEAR || Math.abs(cut.height - height) > NEAR) continue
      const top = outlineBox({ type: 'rect', ...above }, turned)
      const [x, y] = [(top.width - width) / 2, (top.height - height) / 2]
      return { minX: box.minX - x, maxX: box.maxX + x, minY: box.minY - y, maxY: box.maxY + y }
    }
  }
  return box
}

/** Rounding errors, in mm, that are not a lack of room. */
const NEAR = 1e-6

const most = (length: number, size: number, pitch: number): number =>
  length + NEAR < size ? 0 : 1 + Math.floor((length - size + NEAR) / pitch)

/**
 * The pitch that spaces `count` items evenly over `length`, the ends included, or `least` when
 * that would bring them too close. In whole hundredths of a mm where it can be.
 */
function evenPitch(length: number, size: number, count: number, least: number): number {
  const even = size + (length - count * size) / (count + 1)
  return Math.max(least, Math.floor(even * 100) / 100)
}

/**
 * What a plan reads of the layout besides the bin itself. Each is asked only when the plan
 * comes to need it.
 */
export interface AroundBin {
  /** Every shape in the layout: a new pocket is numbered after the ones named as its item. */
  shapes: () => LayoutShape[]
  /** The box around each pocket in the bin and around each copy of one, on the canvas. */
  taken: () => ShapeAABB[]
  /** The largest clearance among the bin's pockets. */
  clearance: () => number
}

/**
 * A bin with nothing in it yet, in a layout that holds `shapes`. Only for an empty bin: it says
 * no room is taken, so a plan made with it for a bin that has pockets would lie on them.
 */
export function aroundEmptyBin(shapes: LayoutShape[]): AroundBin {
  return { shapes: () => shapes, taken: () => [], clearance: () => 0 }
}

/** Plan adding `item` to `bin` as the engine has it, or say why it can't be. */
export function planLibraryPockets(
  engine: LayoutEngine,
  bin: Bin,
  item: LibraryItem,
  layout: LibraryLayout,
  config: GridfinityConfig
): LibraryResult {
  return planPocketsIn(bin, item, layout, config, {
    shapes: () => engine.getAllShapes(),
    taken: () => copyBoxes(engine, bin.id),
    clearance: () => largestClearance(engine, bin.childIds)
  })
}

/**
 * Plan adding `item` to `bin`, or say why it can't be. `around` is the rest of the layout, so
 * this needs no engine.
 */
export function planPocketsIn(
  bin: Bin,
  item: LibraryItem,
  layout: LibraryLayout,
  config: GridfinityConfig,
  around: AroundBin
): LibraryResult {
  const no = (problem: string): LibraryResult => ({ ok: false, problem })
  if (!canHoldPockets(bin)) return no('This bin is hollow. Turn off Hollow to add pockets.')

  const { heightUnits } = bin.metadata
  const floor = hollowFloorZ({ ...config, heightUnits })
  // Down to a tenth of a mm, so the floor is never thinner than the standard one.
  const room = Math.floor((heightUnits * config.unitHeight - floor + NEAR) * 10) / 10
  const tallEnough = `${Math.ceil((item.depth + floor - NEAR) / config.unitHeight)} units tall`
  // Less than half as deep, a pocket no longer holds the item.
  if (room < item.depth / 2) return no(`Too shallow for ${item.name}. Make the bin ${tallEnough}.`)
  const depth = Math.min(item.depth, room)
  const note =
    depth < item.depth
      ? `Cut ${depth} mm deep, not ${item.depth} mm. A bin ${tallEnough} fits the full depth.`
      : null

  if (layout.kind === 'fill' && bin.childIds.length > 0) {
    return no('This bin has pockets. Use One or Grid.')
  }
  const [columns, rows] = layout.kind === 'grid' ? [layout.columns, layout.rows] : [1, 1]
  if (columns * rows > PATTERN_LIMITS.instances) {
    return no(
      limitText({
        limit: 'instances',
        patternId: '',
        value: columns * rows,
        max: PATTERN_LIMITS.instances
      })
    )
  }

  const spacing = layout.kind === 'one' ? MIN_SPACING : layout.spacing
  const frame = binFrame(bin, item.clearance, config.tolerance)
  const ways = footprints(item, spacing)
  const wallOk = (way: Footprint, block: Block): boolean =>
    clearOfWall(bin, item, way, block, config)
  let best: Block | null = null
  if (layout.kind === 'fill') {
    for (const way of ways) best = fullestBlock(frame, way, best, wallOk)
  } else {
    // The clearances of both pockets, and the wall between.
    const gap = item.clearance + around.clearance() + spacing
    const taken = around.taken().map(withAbove)
    for (const way of ways) best ??= freeBlock(frame, way, columns, rows, taken, gap, wallOk)
  }
  if (!best) {
    return no(
      columns * rows > 1
        ? `No room for ${columns} × ${rows}. Use fewer columns or rows.`
        : `No room for ${item.name} in this bin.`
    )
  }

  const { way } = best
  const axis = (x: number, y: number, count: number, value: number): PatternAxis => ({
    direction: { x, y },
    count,
    spacing: { mode: 'pitch', value, measure: 'center' }
  })
  return {
    ok: true,
    plan: {
      item,
      binId: bin.id,
      // The lower left: a pattern's copies go right and up, and canvas y runs down.
      shape: itemShape(item, way.turned, best.minX + way.width / 2, best.maxY - way.height / 2, {
        name: nextNumberedName(around.shapes(), item.name),
        pocket: { clearance: item.clearance, depth }
      }),
      axes: [axis(1, 0, best.columns, best.pitchX), axis(0, 1, best.rows, best.pitchY)].filter(
        ({ count }) => count > 1
      ),
      columns: best.columns,
      rows: best.rows,
      count: best.columns * best.rows,
      turned: way.turned,
      depth,
      note
    }
  }
}

/** Items in columns and rows, by the box around them on the canvas, y down. */
interface Block extends ShapeAABB {
  way: Footprint
  columns: number
  rows: number
  pitchX: number
  pitchY: number
}

function blockAt(
  way: Footprint,
  columns: number,
  rows: number,
  pitchX: number,
  pitchY: number,
  centerX: number,
  centerY: number
): Block {
  const width = way.width + (columns - 1) * pitchX
  const height = way.height + (rows - 1) * pitchY
  return {
    way,
    columns,
    rows,
    pitchX,
    pitchY,
    minX: centerX - width / 2,
    maxX: centerX + width / 2,
    minY: centerY - height / 2,
    maxY: centerY + height / 2
  }
}

/** The block with the most items that fits the frame, or `best` when none has more. */
function fullestBlock(
  frame: ShapeAABB,
  way: Footprint,
  best: Block | null,
  wallOk: (way: Footprint, block: Block) => boolean
): Block | null {
  const width = frame.maxX - frame.minX
  const height = frame.maxY - frame.minY
  const mostRows = most(height, way.height, way.pitchY)
  for (let columns = most(width, way.width, way.pitchX); columns > 0; columns--) {
    const maxRows = Math.min(mostRows, Math.floor(PATTERN_LIMITS.instances / columns))
    for (let rows = maxRows; rows > 0; rows--) {
      if (columns * rows <= (best ? best.columns * best.rows : 0)) break
      const block = blockAt(
        way,
        columns,
        rows,
        evenPitch(width, way.width, columns, way.pitchX),
        evenPitch(height, way.height, rows, way.pitchY),
        (frame.minX + frame.maxX) / 2,
        (frame.minY + frame.maxY) / 2
      )
      // Packed tight, the corner ones can reach the bin's rounded corners. Fewer sit clear.
      if (wallOk(way, block)) best = block
    }
  }
  return best
}

/** The bin's rounded corners reach past the frame's square ones by less than this, in mm. */
const CORNER_REACH = 1

/**
 * A block of this many items, `gap` clear of what is in the bin: in the middle of the bin if
 * that is free, and otherwise the lowest free place, then the leftmost.
 */
function freeBlock(
  frame: ShapeAABB,
  way: Footprint,
  columns: number,
  rows: number,
  taken: readonly ShapeAABB[],
  gap: number,
  wallOk: (way: Footprint, block: Block) => boolean
): Block | null {
  const at = (x: number, y: number): Block =>
    blockAt(way, columns, rows, way.pitchX, way.pitchY, x, y)
  const middle = { x: (frame.minX + frame.maxX) / 2, y: (frame.minY + frame.maxY) / 2 }
  const { minX, maxX, minY, maxY } = at(0, 0)
  const halfWidth = (maxX - minX) / 2
  const halfHeight = (maxY - minY) / 2
  const [left, right] = [frame.minX + halfWidth, frame.maxX - halfWidth]
  const [top, bottom] = [frame.minY + halfHeight, frame.maxY - halfHeight]
  if (left > right + NEAR || top > bottom + NEAR) return null

  /** Where the center of a block that clears `box` on the way across can't be. */
  const blocks = (box: ShapeAABB): ShapeAABB => ({
    minX: box.minX - gap - halfWidth,
    maxX: box.maxX + gap + halfWidth,
    minY: box.minY - gap - halfHeight,
    maxY: box.maxY + gap + halfHeight
  })
  const noGo = taken.map(blocks)
  const { x, y } = middle
  const middleTaken = noGo.some(
    (b) => x > b.minX + NEAR && x < b.maxX - NEAR && y > b.minY + NEAR && y < b.maxY - NEAR
  )
  const inMiddle = at(x, y)
  if (!middleTaken && wallOk(way, inMiddle)) return inMiddle

  // The lowest, leftmost place is against the frame, just clear of a rounded corner of the
  // bin, or against something in it.
  const within = (values: number[], from: number, to: number): number[] =>
    [...new Set(values)].filter((v) => v >= from - NEAR && v <= to + NEAR)
  const ys = within(
    [bottom, bottom - CORNER_REACH, top + CORNER_REACH, top, middle.y].concat(
      noGo.flatMap((b) => [b.minY, b.maxY])
    ),
    top,
    bottom
  ).sort((a, b) => b - a)
  for (const y of ys) {
    // Only what is level with the block can be in its way.
    const level = noGo
      .filter((b) => y > b.minY + NEAR && y < b.maxY - NEAR)
      .sort((a, b) => a.minX - b.minX)
    const xs = within(
      [left, left + CORNER_REACH, right - CORNER_REACH, right, middle.x].concat(
        level.map((b) => b.maxX)
      ),
      left,
      right
    ).sort((a, b) => a - b)
    // How far right the boxes that start left of x reach: x is taken when that is past it.
    let next = 0
    let reach = -Infinity
    for (const x of xs) {
      while (next < level.length && level[next].minX < x - NEAR) {
        reach = Math.max(reach, level[next++].maxX)
      }
      if (reach > x + NEAR) continue
      const block = at(x, y)
      if (wallOk(way, block)) return block
    }
  }
  return null
}

/**
 * Whether the items at a block's four corners, and so all of them, leave the bin's wall and lip
 * whole. The frame does so along the sides, but the bin's corners are rounded.
 */
function clearOfWall(
  bin: Bin,
  item: LibraryItem,
  way: Footprint,
  block: Block,
  config: GridfinityConfig
): boolean {
  // What sits on top of the bin has to fit inside the lip as well.
  const outline = item.above ? { type: 'rect' as const, ...item.above } : item.outline
  const center = centerOf(bin)
  return [block.minX + way.width / 2, block.maxX - way.width / 2].every((x) =>
    [block.minY + way.height / 2, block.maxY - way.height / 2].every((y) => {
      const shape = itemShape({ ...item, outline }, way.turned, x - center.x, y - center.y, {
        pocket: { clearance: item.clearance, depth: item.depth }
      })
      return shapeWallIssue(bin, shape, config) === null
    })
  )
}

/** The bin's center on the canvas: a shape in a bin is stored from it. */
const centerOf = (bin: Bin): { x: number; y: number } => ({
  x: bin.x + bin.width / 2,
  y: bin.y - bin.height / 2
})

function itemShape(
  item: LibraryItem,
  turned: boolean,
  x: number,
  y: number,
  metadata: Record<string, unknown>
): LayoutShape {
  return {
    ...SHAPE_STYLE,
    ...outlineShape(item.outline, turned),
    id: crypto.randomUUID(),
    x,
    y,
    groupId: null,
    metadata
  }
}

/** The pattern of a plan's pocket, under this id, or null for a plan of one pocket. */
function patternOf({ shape, axes, binId }: LibraryPlan, id: string): LayoutPattern | null {
  return axes.length > 0 ? { id, sourceId: shape.id, groupId: binId, axes } : null
}

/**
 * What a plan adds, as a layout holds it: the pocket in `bin`, which the plan was made for,
 * measured from the bin's center, and the pattern of it when there is more than one. Under
 * these ids. `addLibraryPockets` has the engine put the pocket in the bin; this is for a layout
 * made with none.
 */
export function plannedItems(
  plan: LibraryPlan,
  bin: Bin,
  ids: { shape: string; pattern: string }
): { shape: LayoutShape; pattern: LayoutPattern | null } {
  // The pattern goes in the plan's bin, so the pocket must too.
  if (plan.binId !== bin.id) throw new Error('The plan was made for another bin.')
  const center = centerOf(bin)
  const shape = {
    ...plan.shape,
    id: ids.shape,
    x: plan.shape.x - center.x,
    y: plan.shape.y - center.y,
    groupId: bin.id
  }
  return { shape, pattern: patternOf({ ...plan, shape }, ids.pattern) }
}

/**
 * Add what was planned as one undo step, and select it. False, with a notice and nothing
 * added, when the layout has no room for more pockets.
 */
export function addLibraryPockets(engine: LayoutEngine, plan: LibraryPlan): boolean {
  const { shape, binId, count, item } = plan
  // An id is made only for a pattern there is.
  const pattern = plan.axes.length > 0 ? patternOf(plan, crypto.randomUUID()) : null
  const added = [{ id: shape.id, groupId: binId }]
  if (refusesNewPockets(engine, added, [], pattern ? [pattern] : [])) return false
  const add = (): void =>
    engine.batch(() => {
      engine.addShape(shape)
      engine.addToGroup(shape.id, binId)
      if (pattern) engine.addPattern(pattern)
    })
  if (pattern) withStepName(`Add ${count} × ${item.name}`, add)
  else add()
  engine.select([pattern?.id ?? shape.id])
  return true
}
