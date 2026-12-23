/**
 * SVG path data (the `d` of a `<path>`, and a path shape's `pathData`): reading it, moving it,
 * and turning its curves into straight segments. Everything here is plain math on text that
 * may come from a file someone else made, so it never throws and works within `MAX_PATH_COMMANDS`.
 *
 * https://www.w3.org/TR/SVG2/paths.html
 */

export interface PathPoint {
  x: number
  y: number
}

/** Path data once read: absolute, and with every curve and arc a cubic Bezier. */
export type PathCommand =
  | { type: 'M' | 'L'; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Z' }

/** How overlapping outlines are filled, as in SVG. */
export type FillRule = 'nonzero' | 'evenodd'

/** x' = a x + c y + e, y' = b x + d y + f, as SVG writes `matrix(a b c d e f)`. */
export type Matrix = readonly [number, number, number, number, number, number]

/** The most commands a path can have: more than any path cut into segments here comes to. */
export const MAX_PATH_COMMANDS = 200_000

/** The farthest from the origin a point can be, in the path's own units. */
const MAX_COORDINATE = 1e6

// ─── Reading ────────────────────────────────────────────────────────────────

// Each is tried once at the place reached, and none can match the same text two ways, so
// reading takes time in step with the length of the text whatever is in it.
const LETTER = /[\s,]*([MLHVCSQTAZ])/iy
const NUMBER = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy
/** An arc's flags can be written with nothing after them: "a1 1 0 011 1". */
const FLAG = /[\s,]*([01])/y
const END = /[\s,]*$/y

const ARGUMENTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }

/**
 * Read path data. Null when it is not path data, reaches farther than `maxCoordinate` from the
 * origin, or has more than `MAX_PATH_COMMANDS` commands. Empty text is a path with nothing in
 * it.
 */
export function parsePath(data: string, maxCoordinate = MAX_COORDINATE): PathCommand[] | null {
  const out: PathCommand[] = []
  let at = 0
  const read = (pattern: RegExp): string | null => {
    pattern.lastIndex = at
    const match = pattern.exec(data)
    if (!match) return null
    at = pattern.lastIndex
    return match[1] ?? ''
  }

  let x = 0
  let y = 0
  let start = { x: 0, y: 0 }
  /** Whether what comes next goes on from a point: false at the start and after a Z. */
  let drawing = false
  /** The control point S or T mirrors, when the last segment was a curve of the same kind. */
  let mirrored: { of: 'cubic' | 'quadratic'; x: number; y: number } | null = null

  while (read(END) === null) {
    const letter = read(LETTER)
    if (letter === null || (out.length === 0 && letter.toUpperCase() !== 'M')) return null
    const relative = letter === letter.toLowerCase()
    let command = letter.toUpperCase()
    if (command === 'Z') {
      if (drawing) out.push({ type: 'Z' })
      ;({ x, y } = start)
      drawing = false
      mirrored = null
      continue
    }

    for (let repeat = 0; ; repeat++) {
      const values: number[] = []
      const count = ARGUMENTS[command]
      while (values.length < count) {
        const isFlag = command === 'A' && (values.length === 3 || values.length === 4)
        const text = read(isFlag ? FLAG : NUMBER)
        if (text === null) break
        values.push(Number(text))
      }
      // The arguments can come again with no letter. What is there is a full set or none.
      if (values.length === 0 && repeat > 0) break
      if (values.length < count) return null

      const fromX = relative ? x : 0
      const fromY = relative ? y : 0
      const from = { x, y }
      if (command === 'H') x = values[0] + fromX
      else if (command === 'V') y = values[0] + fromY
      else {
        x = values[count - 2] + fromX
        y = values[count - 1] + fromY
      }

      if (command === 'M') {
        start = { x, y }
        drawing = true
        mirrored = null
        out.push({ type: 'M', x, y })
        // More points after a move are lines.
        command = 'L'
      } else {
        if (!drawing) out.push({ type: 'M', ...from })
        drawing = true
        const handle = (i: number): PathPoint => ({
          x: values[i] + fromX,
          y: values[i + 1] + fromY
        })
        const mirror = (of: 'cubic' | 'quadratic'): PathPoint =>
          mirrored?.of === of
            ? { x: 2 * from.x - mirrored.x, y: 2 * from.y - mirrored.y }
            : { ...from }
        if (command === 'C' || command === 'S') {
          const first = command === 'C' ? handle(0) : mirror('cubic')
          const second = handle(command === 'C' ? 2 : 0)
          out.push({ type: 'C', x1: first.x, y1: first.y, x2: second.x, y2: second.y, x, y })
          mirrored = { of: 'cubic', ...second }
        } else if (command === 'Q' || command === 'T') {
          const middle = command === 'Q' ? handle(0) : mirror('quadratic')
          out.push({
            type: 'C',
            x1: from.x + (2 / 3) * (middle.x - from.x),
            y1: from.y + (2 / 3) * (middle.y - from.y),
            x2: x + (2 / 3) * (middle.x - x),
            y2: y + (2 / 3) * (middle.y - y),
            x,
            y
          })
          mirrored = { of: 'quadratic', ...middle }
        } else {
          if (command === 'A') {
            const [rx, ry, turn, large, sweep] = values
            out.push(...arcToCubics(from, { x, y }, rx, ry, turn, large === 1, sweep === 1))
          } else out.push({ type: 'L', x, y })
          mirrored = null
        }
      }
      // Written so that a number that is not one, or endless, fails it too.
      if (!(Math.abs(x) <= maxCoordinate && Math.abs(y) <= maxCoordinate)) return null
      if (out.length > MAX_PATH_COMMANDS) return null
    }
  }
  return out.every((command) => handlesWithin(command, maxCoordinate)) ? out : null
}

function handlesWithin(command: PathCommand, maxCoordinate: number): boolean {
  if (command.type !== 'C') return true
  const { x1, y1, x2, y2 } = command
  return [x1, y1, x2, y2].every((value) => Math.abs(value) <= maxCoordinate)
}

/** An eighth of a turn a piece: the cubic is then within 5 millionths of the radius of the arc. */
const ARC_PIECE = Math.PI / 4

/** An SVG arc as cubics: https://www.w3.org/TR/SVG2/implnote.html#ArcConversionEndpointToCenter */
function arcToCubics(
  from: PathPoint,
  to: PathPoint,
  radiusX: number,
  radiusY: number,
  degrees: number,
  large: boolean,
  sweep: boolean
): PathCommand[] {
  let rx = Math.abs(radiusX)
  let ry = Math.abs(radiusY)
  if (from.x === to.x && from.y === to.y) return []
  if (rx === 0 || ry === 0) return [{ type: 'L', ...to }]
  const cos = Math.cos((degrees * Math.PI) / 180)
  const sin = Math.sin((degrees * Math.PI) / 180)
  const dx = (from.x - to.x) / 2
  const dy = (from.y - to.y) / 2
  // Halfway between the ends, along the ellipse's own axes.
  const px = cos * dx + sin * dy
  const py = -sin * dx + cos * dy
  // Radii too small to reach are grown until they just do.
  const short = Math.hypot(px / rx, py / ry)
  if (short > 1) {
    rx *= short
    ry *= short
  }
  const reach = (px / rx) ** 2 + (py / ry) ** 2
  const away = Math.sqrt(Math.max(0, 1 / reach - 1)) * (large === sweep ? -1 : 1)
  const cx = (away * rx * py) / ry
  const cy = (-away * ry * px) / rx
  const centerX = cos * cx - sin * cy + (from.x + to.x) / 2
  const centerY = sin * cx + cos * cy + (from.y + to.y) / 2
  const begin = Math.atan2((py - cy) / ry, (px - cx) / rx)
  let angle = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - begin
  if (sweep && angle < 0) angle += 2 * Math.PI
  if (!sweep && angle > 0) angle -= 2 * Math.PI

  const pieces = Math.max(1, Math.ceil(Math.abs(angle) / ARC_PIECE))
  const step = angle / pieces
  const handle = (4 / 3) * Math.tan(step / 4)
  const onPage = (ux: number, uy: number): PathPoint => ({
    x: centerX + cos * rx * ux - sin * ry * uy,
    y: centerY + sin * rx * ux + cos * ry * uy
  })
  const out: PathCommand[] = []
  for (let i = 0; i < pieces; i++) {
    const a = begin + i * step
    const b = a + step
    const first = onPage(Math.cos(a) - handle * Math.sin(a), Math.sin(a) + handle * Math.cos(a))
    const second = onPage(Math.cos(b) + handle * Math.sin(b), Math.sin(b) - handle * Math.cos(b))
    const end = i === pieces - 1 ? to : onPage(Math.cos(b), Math.sin(b))
    out.push({
      type: 'C',
      x1: first.x,
      y1: first.y,
      x2: second.x,
      y2: second.y,
      x: end.x,
      y: end.y
    })
  }
  return out
}

// ─── Moving and writing ─────────────────────────────────────────────────────

export function transformPath(commands: readonly PathCommand[], matrix: Matrix): PathCommand[] {
  const [a, b, c, d, e, f] = matrix
  const X = (x: number, y: number): number => a * x + c * y + e
  const Y = (x: number, y: number): number => b * x + d * y + f
  return commands.map((command) => {
    if (command.type === 'Z') return command
    const end = { x: X(command.x, command.y), y: Y(command.x, command.y) }
    if (command.type !== 'C') return { type: command.type, ...end }
    const { x1, y1, x2, y2 } = command
    return { type: 'C', x1: X(x1, y1), y1: Y(x1, y1), x2: X(x2, y2), y2: Y(x2, y2), ...end }
  })
}

/** One open line, a move and what follows it, drawn from its end to its start. */
export function reversePath(line: readonly PathCommand[]): PathCommand[] {
  const drawn = line.filter((command) => command.type !== 'Z')
  if (drawn.length === 0) return []
  const last = drawn[drawn.length - 1]
  const out: PathCommand[] = [{ type: 'M', x: last.x, y: last.y }]
  for (let i = drawn.length - 1; i > 0; i--) {
    const command = drawn[i]
    const { x, y } = drawn[i - 1]
    if (command.type !== 'C') out.push({ type: 'L', x, y })
    else {
      const { x1, y1, x2, y2 } = command
      out.push({ type: 'C', x1: x2, y1: y2, x2: x1, y2: y1, x, y })
    }
  }
  return out
}

/** Path data for these commands, to a ten-thousandth of a unit. */
export function formatPath(commands: readonly PathCommand[]): string {
  const n = (value: number): string => String(Number(value.toFixed(4)))
  return commands
    .map((command) => {
      if (command.type === 'Z') return 'Z'
      const end = `${n(command.x)} ${n(command.y)}`
      if (command.type !== 'C') return `${command.type}${end}`
      return `C${n(command.x1)} ${n(command.y1)} ${n(command.x2)} ${n(command.y2)} ${end}`
    })
    .join('')
}

// ─── Outlines ───────────────────────────────────────────────────────────────

/**
 * The path's outlines, each a list of corners, the last joined to the first. No point of a
 * curve is farther than `tolerance` from its outline. Null when that takes more than
 * `maxPoints` points in all.
 */
export function flattenPath(
  commands: readonly PathCommand[],
  tolerance: number,
  maxPoints: number
): PathPoint[][] | null {
  const outlines: PathPoint[][] = []
  let outline: PathPoint[] = []
  let points = 0
  const add = (x: number, y: number): void => {
    const last = outline[outline.length - 1]
    if (last && last.x === x && last.y === y) return
    outline.push({ x, y })
    points++
  }
  for (const command of commands) {
    if (command.type === 'Z') continue
    if (command.type !== 'C') {
      if (command.type === 'M') {
        outline = []
        outlines.push(outline)
      }
      add(command.x, command.y)
    } else {
      const { x: x0, y: y0 } = outline[outline.length - 1]
      const { x1, y1, x2, y2, x, y } = command
      // A cubic cut in n equal steps strays at most 3/4 of its largest second difference
      // over n squared from its chords.
      const bend = Math.max(
        Math.hypot(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2),
        Math.hypot(x1 - 2 * x2 + x, y1 - 2 * y2 + y)
      )
      const steps = Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance)))
      if (!(points + steps <= maxPoints)) return null
      for (let i = 1; i < steps; i++) {
        const t = i / steps
        const s = 1 - t
        const [k0, k1, k2, k3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
        add(k0 * x0 + k1 * x1 + k2 * x2 + k3 * x, k0 * y0 + k1 * y1 + k2 * y2 + k3 * y)
      }
      add(x, y)
    }
    if (points > maxPoints) return null
  }
  for (const corners of outlines) {
    const [first, last] = [corners[0], corners[corners.length - 1]]
    if (corners.length > 1 && first.x === last.x && first.y === last.y) corners.pop()
  }
  return outlines
}

/** The box around a path, its curves exactly as far as they reach. Null for an empty path. */
export function pathBox(
  commands: readonly PathCommand[]
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  const add = (x: number, y: number): void => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  let from = { x: 0, y: 0 }
  for (const command of commands) {
    if (command.type === 'Z') continue
    if (command.type === 'C') {
      const { x1, y1, x2, y2, x, y } = command
      for (const t of [...turns(from.x, x1, x2, x), ...turns(from.y, y1, y2, y)]) {
        const s = 1 - t
        const [k0, k1, k2, k3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
        add(k0 * from.x + k1 * x1 + k2 * x2 + k3 * x, k0 * from.y + k1 * y1 + k2 * y2 + k3 * y)
      }
    }
    add(command.x, command.y)
    from = command
  }
  return minX <= maxX ? { minX, minY, maxX, maxY } : null
}

/** Where along a cubic one of its coordinates stops growing or shrinking, between its ends. */
function turns(p0: number, p1: number, p2: number, p3: number): number[] {
  // Inside the box of its ends, neither handle can take it out.
  const [low, high] = [Math.min(p0, p3), Math.max(p0, p3)]
  if (p1 >= low && p1 <= high && p2 >= low && p2 <= high) return []
  // Its slope over 3: a t² + 2 b t + c.
  const a = p3 - p0 + 3 * (p1 - p2)
  const b = p0 - 2 * p1 + p2
  const c = p1 - p0
  const root = Math.sqrt(b * b - a * c)
  // The two roots, in the form that holds when `a` is close to 0.
  const q = b > 0 ? -b - root : -b + root
  return [q / a, c / q].filter((t) => t > 0 && t < 1)
}

/** At most this many strips are measured by `filledArea`. */
const MAX_STRIPS = 256

/**
 * About how much area the outlines enclose under the fill rule. It is 0 for a line drawn there
 * and back, and for a hole as large as what it is in, which the outlines' own areas don't
 * show. Measured across the middle of strips that meet at the corners, so it is close enough
 * to tell something from nothing, not to measure with.
 */
export function filledArea(outlines: readonly PathPoint[][], fillRule: FillRule): number {
  const levels = [...new Set(outlines.flatMap((outline) => outline.map((p) => p.y)))].sort(
    (a, b) => a - b
  )
  const gaps = levels.length - 1
  if (gaps < 1) return 0
  // Few corners leave tall strips: they are cut into more, for sides that cross in one.
  const strips = gaps > MAX_STRIPS ? MAX_STRIPS : gaps * Math.floor(MAX_STRIPS / gaps)
  const level = (at: number): number => {
    const below = Math.min(gaps - 1, Math.floor(at))
    return levels[below] + (at - below) * (levels[below + 1] - levels[below])
  }
  let area = 0
  for (let i = 0; i < strips; i++) {
    const top = level((i * gaps) / strips)
    const bottom = level(((i + 1) * gaps) / strips)
    const y = (top + bottom) / 2
    const crossings: Array<{ x: number; way: number }> = []
    for (const outline of outlines) {
      for (let k = 0; k < outline.length; k++) {
        const a = outline[k]
        const b = outline[(k + 1) % outline.length]
        if (a.y <= y === b.y <= y) continue
        const x = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)
        crossings.push({ x, way: a.y < b.y ? 1 : -1 })
      }
    }
    crossings.sort((a, b) => a.x - b.x)
    let winding = 0
    for (let k = 0; k + 1 < crossings.length; k++) {
      winding += crossings[k].way
      // Every crossing changes the winding by one, so it is odd inside an odd number of times.
      const filled = fillRule === 'evenodd' ? winding % 2 !== 0 : winding !== 0
      if (filled) area += (crossings[k + 1].x - crossings[k].x) * (bottom - top)
    }
  }
  return area
}
