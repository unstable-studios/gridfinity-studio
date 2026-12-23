/**
 * Reads the outlines out of an SVG file, in mm and as they are drawn: units, `viewBox`,
 * transforms and styles worked out.
 *
 * The file may come from anywhere. `DOMParser` makes a document that runs no script and loads
 * nothing (the page's content policy blocks its event handlers too), and it is only read, never
 * added to the page. Entities are refused rather than
 * expanded, nothing outside the file is followed, and how much is read is capped.
 *
 * https://www.w3.org/TR/SVG2/
 */
import { CURVE_TOLERANCE } from './curve-segments'
import {
  filledArea,
  flattenPath,
  formatPath,
  parsePath,
  transformPath,
  type FillRule,
  type Matrix,
  type PathCommand
} from '../../../shared/svg-path'

/** One shape of the drawing. */
export interface DrawingOutline {
  /** Path data in mm around the shape's center, every outline in it closed. */
  pathData: string
  /** Absent means `nonzero`. */
  fillRule?: 'evenodd'
  /** The shape's center from the center of the drawing, in mm, y down. */
  x: number
  y: number
}

/**
 * What an SVG can hold that is not brought in.
 * - `line`: an open line with no fill, or one that encloses nothing.
 * - `hidden`: drawn with no fill and no stroke, or not shown.
 * - `link`: a `<use>` of something in another file, or missing.
 * - `damaged`: a shape or transform that can't be read.
 * - `clip`: a clip or mask. What it is on is brought in whole.
 */
export type LeftOutKind =
  'text' | 'image' | 'object' | 'line' | 'hidden' | 'link' | 'damaged' | 'clip'

export interface SvgDrawing {
  outlines: DrawingOutline[]
  /** The box around the outlines, in mm. Zero when there are none. */
  width: number
  height: number
  leftOut: Partial<Record<LeftOutKind, number>>
  /** False when the file has no size of its own, so a unit was read as a CSS pixel. */
  hasSize: boolean
}

/**
 * - `not-svg`: not an SVG file, or not whole.
 * - `entities`: it defines entities, which are not expanded.
 * - `too-complex`: past one of the limits below.
 */
export type SvgProblem = 'not-svg' | 'entities' | 'too-complex'

export type SvgReading = { ok: true; drawing: SvgDrawing } | { ok: false; problem: SvgProblem }

/** The most points a drawing's outlines can come to, their curves cut into segments. */
export const MAX_DRAWING_POINTS = 10_000
/** The most shapes brought in from one drawing. */
export const MAX_DRAWING_OUTLINES = 500
/** The most elements read, counting one again each time a `<use>` repeats it. */
const MAX_ELEMENTS = 50_000
/** The deepest elements can be inside each other. */
const MAX_DEPTH = 200

/** A CSS pixel in mm: 96 to the inch. */
const PX = 25.4 / 96

/** An outline enclosing less than this is a line, in mm². */
const MIN_AREA = 0.01
/** A line whose ends are this close is closed, in mm. */
const CLOSED_GAP = 0.01
/** The farthest from the drawing's origin an outline can reach, in mm. */
const MAX_REACH = 100_000

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

class TooComplex extends Error {}

export function readSvg(text: string): SvgReading {
  if (text.includes('<!ENTITY')) return { ok: false, problem: 'entities' }
  // The document type is the one other part that can name something outside the file.
  const source = withoutDoctype(text.trimStart())
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (root?.localName !== 'svg' || doc.getElementsByTagName('parsererror').length > 0) {
    return { ok: false, problem: 'not-svg' }
  }
  try {
    return { ok: true, drawing: readDrawing(root) }
  } catch (error) {
    if (error instanceof TooComplex) return { ok: false, problem: 'too-complex' }
    throw error
  }
}

function withoutDoctype(text: string): string {
  const start = text.indexOf('<!DOCTYPE')
  if (start < 0) return text
  const bracket = text.indexOf('[', start)
  let end = text.indexOf('>', start)
  if (bracket >= 0 && bracket < end) end = text.indexOf('>', text.indexOf(']', bracket))
  return end < 0 ? text : text.slice(0, start) + text.slice(end + 1)
}

// ─── Numbers ────────────────────────────────────────────────────────────────

const LENGTH = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|mm|cm|in|pt|pc|q|%)?\s*$/i

/** CSS units in pixels: https://www.w3.org/TR/css-values-4/#absolute-lengths */
const UNITS: Record<string, number> = {
  px: 1,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
  pt: 96 / 72,
  pc: 16,
  q: 96 / 101.6
}

/** A length in pixels, a percentage being of `whole`. Null when it can't be told. */
function parseLength(text: string, whole: number | null): number | null {
  const match = LENGTH.exec(text)
  if (!match) return null
  const unit = (match[2] ?? 'px').toLowerCase()
  if (unit !== '%') return Number(match[1]) * UNITS[unit]
  return whole === null ? null : (Number(match[1]) / 100) * whole
}

/** `inner` first, then `outer`. */
function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [g, h, i, j, k, l] = inner
  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f
  ]
}

const TRANSFORM = /\s*,?\s*(matrix|translate|scale|rotate|skewx|skewy)\s*\(([^()]*)\)/iy

/** A `transform`, as an attribute or a style. Null when it can't be read. */
function parseTransform(text: string): Matrix | null {
  let result: Matrix = [1, 0, 0, 1, 0, 0]
  const value = text.trim()
  if (value === '' || value === 'none') return result
  let at = 0
  while (at < value.length) {
    TRANSFORM.lastIndex = at
    const match = TRANSFORM.exec(value)
    if (!match) return null
    at = TRANSFORM.lastIndex
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .map((arg) => Number(arg.replace(/(?:px|deg)$/i, '') || NaN))
    if (!args.every(Number.isFinite)) return null
    const step = transformStep(match[1].toLowerCase(), args)
    if (!step) return null
    result = multiply(result, step)
  }
  return result
}

function transformStep(name: string, args: number[]): Matrix | null {
  const [first, second = 0, third = 0] = args
  const angle = (first * Math.PI) / 180
  switch (name) {
    case 'matrix':
      return args.length === 6 ? (args as unknown as Matrix) : null
    case 'translate':
      return args.length <= 2 ? [1, 0, 0, 1, first, second] : null
    case 'scale':
      return args.length <= 2 ? [first, 0, 0, args[1] ?? first, 0, 0] : null
    case 'rotate': {
      if (args.length !== 1 && args.length !== 3) return null
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      return [
        cos,
        sin,
        -sin,
        cos,
        second - cos * second + sin * third,
        third - sin * second - cos * third
      ]
    }
    case 'skewx':
      return args.length === 1 ? [1, 0, Math.tan(angle), 1, 0, 0] : null
    default:
      return args.length === 1 ? [1, Math.tan(angle), 0, 1, 0, 0] : null
  }
}

// ─── Viewports ──────────────────────────────────────────────────────────────

/** What a percentage is of, in pixels. Null when the file doesn't say. */
interface View {
  width: number | null
  height: number | null
}

/**
 * How an element that has its own `viewBox` fits it in `width` × `height`: the transform for
 * what is inside, and the size its percentages are of.
 */
function fitViewBox(
  el: Element,
  width: number | null,
  height: number | null
): { matrix: Matrix; view: View } {
  const box = (el.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    return { matrix: [1, 0, 0, 1, 0, 0], view: { width, height } }
  }
  const [left, top, boxWidth, boxHeight] = box
  // With one side given the other keeps the proportions. With neither, a unit is a pixel.
  let scaleX = width !== null ? width / boxWidth : height !== null ? height / boxHeight : 1
  let scaleY = height !== null ? height / boxHeight : scaleX
  const [align = 'xMidYMid', fit] = (el.getAttribute('preserveAspectRatio') ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  let [spareX, spareY] = [0, 0]
  if (align !== 'none') {
    const scale = fit === 'slice' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)
    const share = (part: string): number =>
      align.includes(`${part}Min`) ? 0 : align.includes(`${part}Max`) ? 1 : 0.5
    spareX = share('x') * (scaleX - scale) * boxWidth
    spareY = share('Y') * (scaleY - scale) * boxHeight
    scaleX = scale
    scaleY = scale
  }
  return {
    matrix: [scaleX, 0, 0, scaleY, spareX - left * scaleX, spareY - top * scaleY],
    view: { width: boxWidth, height: boxHeight }
  }
}

// ─── Styles ─────────────────────────────────────────────────────────────────

/** The properties that decide what is brought in. Color and the rest are not read. */
const PROPERTIES = [
  'fill',
  'fill-rule',
  'stroke',
  'display',
  'visibility',
  'clip-path',
  'mask',
  'transform',
  'transform-origin'
] as const

type Declarations = Partial<Record<(typeof PROPERTIES)[number], string>>

function parseDeclarations(text: string): Declarations {
  const out: Declarations = {}
  for (const declaration of text.split(';')) {
    const colon = declaration.indexOf(':')
    const name = declaration.slice(0, colon).trim().toLowerCase()
    const property = PROPERTIES.find((known) => known === name)
    if (property)
      out[property] = declaration
        .slice(colon + 1)
        .replace('!important', '')
        .trim()
  }
  return out
}

/** A selector that is one type, class or id, as drawing apps write them. */
const SELECTOR = /^(?:[a-z][\w-]*|[.#][\w-]+)$/i

type StyleRules = Map<string, { order: number; declarations: Declarations }>

/**
 * The file's own style rules by selector. Drawing apps write one class for each look; a rule
 * with any other kind of selector is not followed, and neither is an `@import`.
 */
function readStyleRules(root: Element): StyleRules {
  const rules: StyleRules = new Map()
  let order = 0
  for (const style of root.getElementsByTagName('style')) {
    const css = (style.textContent ?? '').split('/*').map((part, i) => {
      const end = part.indexOf('*/')
      return i === 0 ? part : end < 0 ? '' : part.slice(end + 2)
    })
    for (const block of css.join('').split('}')) {
      const open = block.lastIndexOf('{')
      if (open < 0) continue
      const declarations = parseDeclarations(block.slice(open + 1))
      if (Object.keys(declarations).length === 0) continue
      const before = block.lastIndexOf('{', open - 1)
      // A rule with no block, such as an `@import`, ends in a semicolon.
      const selectors =
        open === 0
          ? ''
          : (block
              .slice(before + 1, open)
              .split(';')
              .pop() ?? '')
      for (const selector of selectors.split(',').map((part) => part.trim())) {
        if (!SELECTOR.test(selector)) continue
        const earlier = rules.get(selector)?.declarations
        rules.set(selector, { order: order++, declarations: { ...earlier, ...declarations } })
      }
    }
  }
  return rules
}

/** What is set on one element: by attributes, then the file's rules, then its own style. */
function declarationsOf(el: Element, rules: StyleRules): Declarations {
  const out: Declarations = {}
  for (const property of PROPERTIES) {
    const value = el.getAttribute(property)
    // As an attribute, `transform` is read by itself: a style's replaces it.
    if (value !== null && property !== 'transform') out[property] = value.trim()
  }
  if (rules.size > 0) {
    const classes = (el.getAttribute('class') ?? '')
      .split(/\s+/)
      .flatMap((name) => rules.get(`.${name}`) ?? [])
      .sort((a, b) => a.order - b.order)
    const found = [rules.get(el.localName), ...classes, rules.get(`#${el.getAttribute('id')}`)]
    for (const rule of found) Object.assign(out, rule?.declarations)
  }
  return Object.assign(out, parseDeclarations(el.getAttribute('style') ?? ''))
}

// ─── Shapes ─────────────────────────────────────────────────────────────────

/** Only what a list of points can hold: a letter in one would read as a path command. */
const POINTS = /^[\d\s,.+\-e]*$/i

/**
 * A shape element's outline in its own units. Empty when it draws nothing, null when it can't
 * be read.
 */
function shapePath(el: Element, view: View): PathCommand[] | null {
  const { width, height } = view
  const across =
    width === null || height === null ? null : Math.sqrt((width * width + height * height) / 2)
  let readable = true
  const length = (name: string, whole: number | null): number => {
    const text = el.getAttribute(name)
    const value = text === null ? 0 : parseLength(text, whole)
    if (value === null) readable = false
    return value ?? 0
  }
  const path = (data: string): PathCommand[] | null => (readable ? parsePath(data) : null)

  switch (el.localName) {
    case 'path':
      return path(el.getAttribute('d') ?? '')
    case 'polygon':
    case 'polyline': {
      const points = (el.getAttribute('points') ?? '').trim()
      if (points === '') return []
      if (!POINTS.test(points)) return null
      return path(`M${points}${el.localName === 'polygon' ? 'Z' : ''}`)
    }
    case 'line':
      return path(
        `M${length('x1', width)} ${length('y1', height)}L${length('x2', width)} ${length('y2', height)}`
      )
    case 'circle':
    case 'ellipse': {
      const cx = length('cx', width)
      const cy = length('cy', height)
      const isCircle = el.localName === 'circle'
      const rx = isCircle ? length('r', across) : length('rx', width)
      const ry = isCircle ? rx : length('ry', height)
      if (readable && (rx <= 0 || ry <= 0)) return []
      const half = `a${rx} ${ry} 0 0 1`
      return path(`M${cx - rx} ${cy}${half} ${2 * rx} 0${half} ${-2 * rx} 0Z`)
    }
    default: {
      const w = length('width', width)
      const h = length('height', height)
      if (readable && (w <= 0 || h <= 0)) return []
      // One radius given is both.
      const hasRx = (el.getAttribute('rx') ?? 'auto') !== 'auto'
      const hasRy = (el.getAttribute('ry') ?? 'auto') !== 'auto'
      const givenX = hasRx ? length('rx', width) : null
      const givenY = hasRy ? length('ry', height) : null
      const rx = Math.min(w / 2, Math.max(0, givenX ?? givenY ?? 0))
      const ry = Math.min(h / 2, Math.max(0, givenY ?? givenX ?? 0))
      const start = `M${length('x', width) + rx} ${length('y', height)}`
      const corner = `a${rx} ${ry} 0 0 1`
      return path(
        `${start}h${w - 2 * rx}${corner} ${rx} ${ry}v${h - 2 * ry}${corner} ${-rx} ${ry}` +
          `h${2 * rx - w}${corner} ${-rx} ${-ry}v${2 * ry - h}${corner} ${rx} ${-ry}Z`
      )
    }
  }
}

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])

const NOT_IMPORTED: Partial<Record<string, LeftOutKind>> = {
  text: 'text',
  image: 'image',
  foreignObject: 'object'
}

/**
 * The parts of a path that enclose something, each closed, and how many lines are left over.
 * A filled part left open is closed with a straight line, as it is filled.
 */
function closedParts(
  path: readonly PathCommand[],
  filled: boolean
): { commands: PathCommand[]; lines: number } {
  const commands: PathCommand[] = []
  let lines = 0
  let part: PathCommand[] = []
  const finish = (): void => {
    const [first, last] = [part[0], part[part.length - 1]]
    if (part.length < 2 || first.type === 'Z') return
    const closed = last.type === 'Z' || Math.hypot(last.x - first.x, last.y - first.y) <= CLOSED_GAP
    if (!closed && !filled) lines++
    else commands.push(...part, ...(last.type === 'Z' ? [] : [{ type: 'Z' as const }]))
  }
  for (const command of path) {
    if (command.type === 'M') {
      finish()
      part = []
    }
    part.push(command)
  }
  finish()
  return { commands, lines }
}

// ─── The drawing ────────────────────────────────────────────────────────────

/** What an element takes from the ones around it. */
interface Context {
  /** From the element's units to mm. */
  matrix: Matrix
  view: View
  fill: string
  stroke: string
  fillRule: FillRule
  visible: boolean
  /** False inside something with `display: none`, which nothing inside can undo. */
  shown: boolean
  depth: number
}

function readDrawing(root: Element): SvgDrawing {
  const all = root.getElementsByTagName('*')
  if (all.length > MAX_ELEMENTS) throw new TooComplex()
  const byId = new Map<string, Element>()
  for (const el of all) {
    const id = el.getAttribute('id')
    if (id && !byId.has(id)) byId.set(id, el)
  }
  const rules = readStyleRules(root)

  const leftOut: SvgDrawing['leftOut'] = {}
  const leave = (kind: LeftOutKind, count = 1): void => {
    if (count > 0) leftOut[kind] = (leftOut[kind] ?? 0) + count
  }
  const found: Array<{
    path: PathCommand[]
    fillRule: FillRule
    box: { minX: number; minY: number; maxX: number; maxY: number }
  }> = []
  let points = 0
  let elements = 0

  const addShape = (el: Element, context: Context): void => {
    const own = shapePath(el, context.view)
    if (!own) return leave('damaged')
    if (own.length === 0) return
    const filled = context.fill !== 'none'
    const drawn = filled || context.stroke !== 'none'
    if (!context.shown || !context.visible || !drawn) return leave('hidden')

    const { commands, lines } = closedParts(transformPath(own, context.matrix), filled)
    leave('line', lines)
    if (commands.length === 0) return
    const reach = (value: number): boolean => Math.abs(value) <= MAX_REACH
    const within = commands.every((c) => c.type === 'Z' || (reach(c.x) && reach(c.y)))
    if (!within) return leave('damaged')

    const outlines = flattenPath(commands, CURVE_TOLERANCE, MAX_DRAWING_POINTS - points)
    if (!outlines) throw new TooComplex()
    if (filledArea(outlines, context.fillRule) < MIN_AREA) return leave('line')
    points += outlines.reduce((sum, outline) => sum + outline.length, 0)
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    for (const { x, y } of outlines.flat()) {
      box.minX = Math.min(box.minX, x)
      box.minY = Math.min(box.minY, y)
      box.maxX = Math.max(box.maxX, x)
      box.maxY = Math.max(box.maxY, y)
    }
    found.push({ path: commands, fillRule: context.fillRule, box })
    if (found.length > MAX_DRAWING_OUTLINES) throw new TooComplex()
  }

  const visitChildren = (el: Element, context: Context): void => {
    // Of a switch, only the first that can be shown is. Drawing apps put their own private
    // content first, in a foreign object, and the drawing after it.
    if (el.localName === 'switch') {
      const first = [...el.children].find((child) => child.localName !== 'foreignObject')
      if (first) visit(first, context)
      return
    }
    for (const child of el.children) visit(child, context)
  }

  /** An element with its own viewport: a nested `<svg>`, or a `<symbol>` shown by a `<use>`. */
  const visitViewport = (el: Element, context: Context, sizedBy: Element): void => {
    const side = (name: 'width' | 'height'): number | null =>
      parseLength(sizedBy.getAttribute(name) ?? el.getAttribute(name) ?? '100%', context.view[name])
    const at = (name: 'x' | 'y', whole: number | null): number =>
      el.localName === 'svg' ? (parseLength(el.getAttribute(name) ?? '0', whole) ?? 0) : 0
    const { matrix, view } = fitViewBox(el, side('width'), side('height'))
    const move: Matrix = [1, 0, 0, 1, at('x', context.view.width), at('y', context.view.height)]
    visitChildren(el, {
      ...context,
      matrix: multiply(context.matrix, multiply(move, matrix)),
      view
    })
  }

  const visitUse = (el: Element, context: Context): void => {
    const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? ''
    const target = href.startsWith('#') ? byId.get(href.slice(1)) : undefined
    if (!target) return leave('link')
    const x = parseLength(el.getAttribute('x') ?? '0', context.view.width)
    const y = parseLength(el.getAttribute('y') ?? '0', context.view.height)
    if (x === null || y === null) return leave('damaged')
    const moved = { ...context, matrix: multiply(context.matrix, [1, 0, 0, 1, x, y]) }
    visit(target, moved, el)
  }

  /** `usedBy` is the `<use>` that shows the element, when one does. */
  function visit(el: Element, around: Context, usedBy?: Element): void {
    // A `<use>` can repeat what holds other `<use>`s, or itself: both limits end that.
    if (++elements > MAX_ELEMENTS || around.depth > MAX_DEPTH) throw new TooComplex()
    if (el.namespaceURI !== null && el.namespaceURI !== SVG_NAMESPACE) return
    const name = el.localName
    const kind = NOT_IMPORTED[name]
    const isViewport = name === 'svg' || (name === 'symbol' && usedBy !== undefined)
    const isShape = SHAPES.has(name)
    const isGroup = name === 'g' || name === 'a' || name === 'switch' || name === 'use'
    // Definitions, gradients, scripts, names and the like draw nothing where they are.
    if (!kind && !isViewport && !isShape && !isGroup) return

    const own = declarationsOf(el, rules)
    const set = (value: string | undefined, inherited: string): string =>
      value === undefined || value === 'inherit' ? inherited : value
    const context: Context = {
      ...around,
      fill: set(own.fill, around.fill),
      stroke: set(own.stroke, around.stroke),
      fillRule: set(own['fill-rule'], around.fillRule) === 'evenodd' ? 'evenodd' : 'nonzero',
      visible: set(own.visibility, around.visible ? 'visible' : 'hidden') === 'visible',
      shown: around.shown && own.display !== 'none',
      depth: around.depth + 1
    }
    if (kind) return context.shown ? leave(kind) : undefined

    const transform = parseTransform(own.transform ?? el.getAttribute('transform') ?? '')
    if (!transform || own['transform-origin'] !== undefined) return leave('damaged')
    context.matrix = multiply(around.matrix, transform)
    if ([own['clip-path'], own.mask].some((value) => value && value !== 'none')) leave('clip')

    if (isShape) addShape(el, context)
    else if (isViewport) visitViewport(el, context, usedBy ?? el)
    else if (name === 'use') visitUse(el, context)
    else visitChildren(el, context)
  }

  const size = (name: 'width' | 'height'): number | null => {
    const length = parseLength(root.getAttribute(name) ?? '', null)
    return length !== null && length > 0 ? length : null
  }
  const [width, height] = [size('width'), size('height')]
  const { matrix, view } = fitViewBox(root, width, height)
  const own = declarationsOf(root, rules)
  visitChildren(root, {
    matrix: multiply([PX, 0, 0, PX, 0, 0], matrix),
    view,
    fill: own.fill ?? 'black',
    stroke: own.stroke ?? 'none',
    fillRule: own['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
    visible: (own.visibility ?? 'visible') === 'visible',
    shown: own.display !== 'none',
    depth: 0
  })

  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const shape of found) {
    box.minX = Math.min(box.minX, shape.box.minX)
    box.minY = Math.min(box.minY, shape.box.minY)
    box.maxX = Math.max(box.maxX, shape.box.maxX)
    box.maxY = Math.max(box.maxY, shape.box.maxY)
  }
  const middle = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
  return {
    outlines: found.map((shape) => {
      const x = (shape.box.minX + shape.box.maxX) / 2
      const y = (shape.box.minY + shape.box.maxY) / 2
      return {
        pathData: formatPath(transformPath(shape.path, [1, 0, 0, 1, -x, -y])),
        ...(shape.fillRule === 'evenodd' && { fillRule: shape.fillRule }),
        x: x - middle.x,
        y: y - middle.y
      }
    }),
    width: found.length > 0 ? box.maxX - box.minX : 0,
    height: found.length > 0 ? box.maxY - box.minY : 0,
    leftOut,
    hasSize: width !== null || height !== null
  }
}
