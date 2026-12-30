/**
 * Cutting many copies of one pocket quickly.
 *
 * Manifold's time for a cut grows with every point of every outline, so thousands of circles
 * take minutes. Copies that stand clear of everything else are all cut the same, so each is
 * cut as a plain box instead, its cell, and one finished pocket (the stamp) then takes the
 * place of every cell's walls and floor in the mesh. The rim of a cell is four corners that
 * the bin and the stamp share, so the mesh stays closed.
 *
 *     ┌─────────┐      ┌─────────┐
 *     │  cell   │  →   │  ╭───╮  │   the top between rim and pocket, and the pocket's
 *     │         │      │  ╰───╯  │   walls and floor, come from the stamp
 *     └─────────┘      └─────────┘
 */
import type { PocketEdge } from '../../../shared/types/project'
import type { CSGBinParams, PocketSpec } from '../../../shared/types/worker'
import {
  BASE_HEIGHT,
  BASE_PROFILE_HEIGHT,
  LIP_INSET,
  OUTER_CORNER_RADIUS,
  WALL_THICKNESS
} from '../../../shared/gridfinity-dimensions'
import { cellHoles, cellsAlong } from '../../../shared/bin-cells'
import { binHoleParts, partReach } from '../../../shared/hole-parts'

/** Fewer copies than this are cut one by one: there is little time to save. */
export const MIN_STAMPED_COPIES = 32

/** How far a cell reaches past its pocket on each side, in mm. */
const CELL_MARGIN = 0.05

/** Two positions closer than this are the same corner, in mm. Well under the cell margin. */
const SAME_CORNER = 1e-3

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Identical pockets that are cut with one stamp. */
export interface StampPlan {
  /** One of the pockets. The others differ from it only in names and position. */
  pocket: PocketSpec
  /** The cell around the pocket, from the pocket's position. */
  cell: Box
  /** The pockets, by their place in the bin's `pockets`. */
  copies: number[]
}

/** Triangles that share corners by index. */
export interface IndexedMesh {
  positions: Float32Array
  indices: Uint32Array
}

/**
 * The surface that takes the place of a cell's walls and floor. Corners 0 to 3 are the cell's
 * rim, in the order of `cellCorners`; the rest are the pocket's own.
 */
export type Stamp = IndexedMesh

/** A cell's four corners, in the order a stamp's first four corners come in. */
export function cellCorners({ minX, minY, maxX, maxY }: Box): Array<[number, number]> {
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY]
  ]
}

/** The box a pocket is cut within, from its position, or null when it can't be cut. */
function cutBox(pocket: PocketSpec): Box | null {
  const { vertices } = pocket
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (let i = 0; i + 1 < vertices.length; i += 2) {
    box.minX = Math.min(box.minX, vertices[i])
    box.maxX = Math.max(box.maxX, vertices[i])
    box.minY = Math.min(box.minY, vertices[i + 1])
    box.maxY = Math.max(box.maxY, vertices[i + 1])
  }
  const grow = Math.max(0, pocket.clearance) + (pocket.edge?.size ?? 0) + CELL_MARGIN
  const grown = {
    minX: box.minX - grow,
    minY: box.minY - grow,
    maxX: box.maxX + grow,
    maxY: box.maxY + grow
  }
  const numbers = [...Object.values(grown), pocket.posX, pocket.posY, pocket.depth, pocket.zTop]
  return numbers.every(Number.isFinite) && pocket.depth > 0 ? grown : null
}

/** What can differ between two pockets that are cut the same. The edge is compared on its own. */
const NOT_CUT: ReadonlySet<string> = new Set<keyof PocketSpec>([
  'id',
  'name',
  'copyOf',
  'raised',
  'posX',
  'posY',
  'edge'
])

const sameEdge = (a: PocketEdge | undefined, b: PocketEdge | undefined): boolean =>
  a?.style === b?.style && a?.size === b?.size

/** Whether two pockets are the same but for where they are and what they are called. */
function sameCut(a: PocketSpec, b: PocketSpec): boolean {
  if (!sameEdge(a.edge, b.edge)) return false
  const from = Object.entries(a).filter(([key]) => !NOT_CUT.has(key))
  const to = new Map(Object.entries(b).filter(([key]) => !NOT_CUT.has(key)))
  return from.length === to.size && from.every(([key, value]) => sameValue(value, to.get(key)))
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!isList(a) || !isList(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

const isList = (value: unknown): value is ArrayLike<unknown> =>
  Array.isArray(value) || value instanceof Float32Array

/**
 * Whether a cell opens only the bin's flat top: clear of the stacking lip and the rounded
 * corners, and with its floor above the feet and the magnet and screw holes.
 */
function opensOnlyTheTop(cell: Box, pocket: PocketSpec, params: CSGBinParams): boolean {
  const top = params.heightUnits * params.unitHeight
  if (params.hollow || pocket.zTop !== top || top < BASE_HEIGHT) return false
  const floor = pocket.zTop - pocket.depth - CELL_MARGIN
  if (floor < BASE_PROFILE_HEIGHT || opensIntoAHole(cell, pocket, floor, params)) return false

  const halfWidth = (params.widthUnits * params.baseUnit) / 2 - params.tolerance
  const halfDepth = (params.depthUnits * params.baseUnit) / 2 - params.tolerance
  const reachX = Math.max(-(pocket.posX + cell.minX), pocket.posX + cell.maxX)
  const reachY = Math.max(-(pocket.posY + cell.minY), pocket.posY + cell.maxY)
  // An edge stops at the lip, or at the wall of a bin without one.
  const stop = pocket.edge ? WALL_THICKNESS : 0
  const inset = (params.hasLip ? LIP_INSET : stop) + CELL_MARGIN
  if (reachX > halfWidth - inset || reachY > halfDepth - inset) return false
  return reachX <= halfWidth - OUTER_CORNER_RADIUS || reachY <= halfDepth - OUTER_CORNER_RADIUS
}

/** Whether a cell with its floor at height `floor` is over a magnet or screw hole that reaches it. */
function opensIntoAHole(
  cell: Box,
  pocket: PocketSpec,
  floor: number,
  params: CSGBinParams
): boolean {
  const radii = binHoleParts(params)
    .filter(({ top }) => top >= floor)
    .map(partReach)
  if (radii.length === 0) return false
  const reach = Math.max(...radii) + CELL_MARGIN
  const { baseUnit, widthUnits, depthUnits } = params
  /** Whether the span from `min` to `max` along one side of the bin comes near a hole's center. */
  const nearHole = (min: number, max: number, units: number): boolean =>
    Array.from({ length: cellsAlong(units) }, (_, i) => cellHoles(i, units, baseUnit)).some(
      (centers) => centers.some((center) => center + reach >= min && center - reach <= max)
    )
  return (
    nearHole(pocket.posX + cell.minX, pocket.posX + cell.maxX, widthUnits) &&
    nearHole(pocket.posY + cell.minY, pocket.posY + cell.maxY, depthUnits)
  )
}

/** Which of the boxes touch no other. */
export function standingClear(boxes: ReadonlyArray<Box | null>): boolean[] {
  const clear = boxes.map((box) => box !== null)
  const order = boxes.flatMap((box, index) => (box ? [{ box, index }] : []))
  order.sort((a, b) => a.box.minX - b.box.minX)
  let open: typeof order = []
  for (const next of order) {
    open = open.filter(({ box }) => box.maxX + SAME_CORNER >= next.box.minX)
    for (const { box, index } of open) {
      if (box.maxY + SAME_CORNER < next.box.minY || next.box.maxY + SAME_CORNER < box.minY) continue
      clear[index] = false
      clear[next.index] = false
    }
    open.push(next)
  }
  return clear
}

/**
 * The pockets sorted by what is cut: each kind once with its copies, and for each pocket its
 * kind's place in `kinds`, or null when the pocket can't be cut.
 */
export function kindsOfPockets(pockets: readonly PocketSpec[]): {
  kinds: StampPlan[]
  kindOf: Array<number | null>
} {
  const kinds: StampPlan[] = []
  // Kinds that could be the same, so each pocket is compared with few in a bin of many kinds.
  const alike = new Map<string, number[]>()
  const kindOf = pockets.map((pocket, index) => {
    const cell = cutBox(pocket)
    if (!cell) return null
    const key = [pocket.vertices.length, pocket.depth, ...Object.values(cell)].join()
    const others = alike.get(key) ?? []
    let kind = others.find((other) => sameCut(kinds[other].pocket, pocket))
    if (kind === undefined) {
      kind = kinds.push({ pocket, cell, copies: [] }) - 1
      alike.set(key, [...others, kind])
    }
    kinds[kind].copies.push(index)
    return kind
  })
  return { kinds, kindOf }
}

/** The pockets to cut with stamps. Every other pocket is cut on its own. */
export function planStamps(params: CSGBinParams): StampPlan[] {
  const { pockets } = params
  if (pockets.length < MIN_STAMPED_COPIES) return []
  // How far such a pocket reaches can't be told, so neither can what stands clear of it.
  if (pockets.some((pocket) => !Number.isFinite(pocket.clearance))) return []

  const { kinds, kindOf } = kindsOfPockets(pockets)
  const boxes = pockets.map((pocket, index): Box | null => {
    const cell = kinds[kindOf[index] ?? -1]?.cell
    return cell
      ? {
          minX: pocket.posX + cell.minX,
          minY: pocket.posY + cell.minY,
          maxX: pocket.posX + cell.maxX,
          maxY: pocket.posY + cell.maxY
        }
      : null
  })
  const clear = standingClear(boxes)
  return kinds
    .map((kind) => ({
      ...kind,
      copies: kind.copies.filter(
        (index) => clear[index] && opensOnlyTheTop(kind.cell, pockets[index], params)
      )
    }))
    .filter((kind) => kind.copies.length >= MIN_STAMPED_COPIES)
}

/**
 * The stamp in a block that has its pocket cut into it: the block's own sides and bottom
 * left out. `top` is the height of the block's top. Null when the block is not as expected.
 */
export function stampFrom(block: IndexedMesh, cell: Box, top: number): Stamp | null {
  const { positions, indices } = block
  const corners = cellCorners(cell)
  const isNear = (a: number, b: number): boolean => Math.abs(a - b) <= SAME_CORNER
  /** For each corner of the block, its place in the stamp: 0 to 3, or -1 at the bottom. */
  const blockCorner = new Map<number, number>()
  for (let v = 0; v < positions.length / 3; v++) {
    const [x, y, z] = positions.subarray(v * 3, v * 3 + 3)
    const corner = corners.findIndex(([cx, cy]) => isNear(x, cx) && isNear(y, cy))
    if (corner !== -1) blockCorner.set(v, isNear(z, top) ? corner : -1)
  }
  if (blockCorner.size !== 8) return null

  const points: number[] = corners.flatMap(([x, y]) => [x, y, top])
  const triangles: number[] = []
  const placeOf = new Map(blockCorner)
  for (let t = 0; t < indices.length; t += 3) {
    const triangle = [indices[t], indices[t + 1], indices[t + 2]]
    if (triangle.every((v) => blockCorner.has(v))) continue
    for (const v of triangle) {
      let place = placeOf.get(v)
      if (place === undefined) {
        place = points.length / 3
        points.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2])
        placeOf.set(v, place)
      }
      if (place === -1) return null
      triangles.push(place)
    }
  }
  const rimSides = triangles.filter((_, i) => rimSide(triangles, i) !== -1)
  if (rimSides.length !== 4) return null
  return { positions: new Float32Array(points), indices: new Uint32Array(triangles) }
}

/**
 * Which side of the rim a stamp's triangle has as its side starting at index `i`: side c runs
 * from corner c to the next one. -1 when that is not on the rim.
 */
function rimSide(indices: ArrayLike<number>, i: number): number {
  const from = indices[i]
  const to = indices[i % 3 === 2 ? i - 2 : i + 1]
  return from < 4 && to === (from + 1) % 4 ? from : -1
}

/**
 * The bin's mesh with each cell's walls and floor replaced by its stamp. The cut can leave
 * points along a side of a rim, where the bin's triangles crossed it: the stamp's triangle on
 * that side is split at them. Null when a cell did not come out of the cut as a plain box, so
 * that nothing is replaced on a guess.
 */
export function stampCells(
  mesh: IndexedMesh,
  pockets: readonly PocketSpec[],
  stamps: ReadonlyArray<{ plan: StampPlan; stamp: Stamp }>
): IndexedMesh | null {
  const { positions, indices } = mesh
  const cells = stamps.flatMap(({ plan, stamp }) =>
    plan.copies.map((index) => ({ stamp, plan, pocket: pockets[index] }))
  )

  // Find the corners of the cells among the mesh's, by position: corner c of cell n is
  // 4 * n + c. The squares are wider than the span searched around a point, so the squares at
  // the span's two ends are all it can be in.
  const square = (value: number): number => Math.floor(value / (4 * SAME_CORNER))
  const cornersIn = new Map<string, number[]>()
  const cornerX = new Float64Array(cells.length * 4)
  const cornerY = new Float64Array(cells.length * 4)
  cells.forEach(({ plan, pocket }, n) => {
    cellCorners(plan.cell).forEach(([x, y], c) => {
      const id = n * 4 + c
      cornerX[id] = pocket.posX + x
      cornerY[id] = pocket.posY + y
      const key = `${square(cornerX[id])},${square(cornerY[id])}`
      const others = cornersIn.get(key)
      if (others) others.push(id)
      else cornersIn.set(key, [id])
    })
  })
  const cornerAt = (x: number, y: number): number => {
    for (const sx of new Set([square(x - SAME_CORNER), square(x + SAME_CORNER)])) {
      for (const sy of new Set([square(y - SAME_CORNER), square(y + SAME_CORNER)])) {
        for (const id of cornersIn.get(`${sx},${sy}`) ?? []) {
          if (Math.abs(cornerX[id] - x) <= SAME_CORNER && Math.abs(cornerY[id] - y) <= SAME_CORNER)
            return id
        }
      }
    }
    return -1
  }

  const heights = new Set(
    stamps.flatMap(({ plan: { pocket } }) => [pocket.zTop, pocket.zTop - pocket.depth])
  )
  const atCellHeight = (z: number): boolean => {
    for (const height of heights) if (Math.abs(z - height) <= SAME_CORNER) return true
    return false
  }
  const vertCount = positions.length / 3
  /** The cell each vertex is a floor corner of, or -1. Only walls and floors use those. */
  const floorOf = new Int32Array(vertCount).fill(-1)
  /** The mesh's vertex at each corner of a cell's rim. */
  const rim = new Int32Array(cells.length * 4).fill(-1)
  for (let v = 0; v < vertCount; v++) {
    const z = positions[v * 3 + 2]
    if (!atCellHeight(z)) continue
    const corner = cornerAt(positions[v * 3], positions[v * 3 + 1])
    if (corner === -1) continue
    const cell = Math.floor(corner / 4)
    const { zTop, depth } = cells[cell].pocket
    if (Math.abs(z - zTop) <= SAME_CORNER) {
      if (rim[corner] !== -1) return null
      rim[corner] = v
    } else if (Math.abs(z - (zTop - depth)) <= SAME_CORNER) {
      floorOf[v] = cell
    }
  }
  if (rim.includes(-1)) return null

  // Leave the walls and floors out, noting the way around each rim that they leave open.
  const kept = new Uint32Array(indices.length)
  let keptEnd = 0
  const nextOnRim = new Int32Array(vertCount).fill(-1)
  let openSides = 0
  for (let t = 0; t < indices.length; t += 3) {
    const triangle = [indices[t], indices[t + 1], indices[t + 2]]
    if (triangle.every((v) => floorOf[v] === -1)) {
      kept.set(triangle, keptEnd)
      keptEnd += 3
      continue
    }
    for (let e = 0; e < 3; e++) {
      const [from, to] = [triangle[e], triangle[(e + 1) % 3]]
      if (floorOf[from] !== -1 || floorOf[to] !== -1) continue
      nextOnRim[from] = to
      openSides++
    }
  }
  /** The points along each side of a rim, between its corners. Most have none. */
  const between = new Map<number, number[]>()
  for (let corner = 0; corner < rim.length; corner++) {
    const end = rim[corner % 4 === 3 ? corner - 3 : corner + 1]
    let v = nextOnRim[rim[corner]]
    openSides--
    while (v !== end) {
      if (v === -1 || openSides <= 0) return null
      const points = between.get(corner)
      if (points) points.push(v)
      else between.set(corner, [v])
      v = nextOnRim[v]
      openSides--
    }
  }
  // A side that is on no rim is a hole in a wall that this does not know how to close.
  if (openSides !== 0) return null

  let newVertices = 0
  let newIndices = 0
  for (const { stamp } of cells) {
    newVertices += stamp.positions.length / 3 - 4
    newIndices += stamp.indices.length
  }
  for (const points of between.values()) newIndices += points.length * 3
  const outPositions = new Float32Array(positions.length + newVertices * 3)
  outPositions.set(positions)
  const outIndices = new Uint32Array(keptEnd + newIndices)
  outIndices.set(kept.subarray(0, keptEnd))
  let end = keptEnd
  let next = vertCount
  cells.forEach(({ stamp, pocket }, n) => {
    const first = next
    const vertexOf = (v: number): number => (v < 4 ? rim[n * 4 + v] : first + v - 4)
    for (let v = 4; v < stamp.positions.length / 3; v++, next++) {
      outPositions[next * 3] = pocket.posX + stamp.positions[v * 3]
      outPositions[next * 3 + 1] = pocket.posY + stamp.positions[v * 3 + 1]
      outPositions[next * 3 + 2] = stamp.positions[v * 3 + 2]
    }
    for (let i = 0; i < stamp.indices.length; i += 3) {
      const triangle = [0, 1, 2].map((e) => vertexOf(stamp.indices[i + e]))
      const e = [0, 1, 2].find((e) => rimSide(stamp.indices, i + e) !== -1)
      const points = e === undefined ? undefined : between.get(n * 4 + stamp.indices[i + e])
      if (e === undefined || !points) {
        outIndices.set(triangle, end)
        end += 3
        continue
      }
      // Fan out from the corner across from the rim, over each stretch between two points.
      const along = [triangle[e], ...points, triangle[(e + 1) % 3]]
      for (let p = 0; p + 1 < along.length; p++) {
        outIndices.set([along[p], along[p + 1], triangle[(e + 2) % 3]], end)
        end += 3
      }
    }
  })
  return { positions: outPositions, indices: outIndices }
}
