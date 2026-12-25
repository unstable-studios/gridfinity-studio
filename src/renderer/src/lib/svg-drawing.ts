/**
 * Reads the outlines out of an SVG file, in mm and as they are drawn: units, `viewBox`,
 * transforms and styles worked out.
 *
 * The file may come from anywhere. It is read in a worker (`workers/svg-import.worker.ts`),
 * which the window stops when it takes too long. A worker has no `DOMParser`, so the XML is
 * parsed by xmldom, which only builds a tree: nothing in it runs or is loaded. XML that is not
 * sound is refused, as a browser does. Entities are refused rather than expanded, nothing
 * outside the file is followed, and how much is read is capped. Every pattern here can match a
 * text in one way only, so matching takes time in step with its length.
 *
 * https://www.w3.org/TR/SVG2/
 */
import { DOMParser, Node, ParseError, type Document, type Element } from '@xmldom/xmldom'
import { CURVE_TOLERANCE } from './curve-segments'
import { boxAround, type Box } from './box-tree'
import type { CutOut } from './cut-out'
import { JOIN_GAP, joinLines } from './join-lines'
import {
  colorOffWhite,
  colorSeeThrough,
  nestOutlines,
  type Paint,
  type PaintedOutline
} from './nest-outlines'
import {
  filledArea,
  flattenPath,
  formatPath,
  MAX_PATH_COMMANDS,
  parsePath,
  transformPath,
  type FillRule,
  type Matrix,
  type PathCommand,
  type PathPoint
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
 * - `line`: a line that joins no others into an outline, or one that encloses nothing. Lines
 *   that meet count as one.
 * - `page`: a white background the size of the page, with the drawing on it.
 * - `far`: a shape that reaches farther than `MAX_REACH`.
 * - `hidden`: drawn with no fill and no stroke, white on white, covered, or not shown.
 * - `link`: a `<use>` of something in another file, or missing.
 * - `damaged`: a shape that can't be read, or whose transform can't.
 * - `group`: a group whose transform can't be read, with all that is in it.
 */
export type LeftOutKind =
  'text' | 'image' | 'object' | 'line' | 'page' | 'far' | 'hidden' | 'link' | 'damaged' | 'group'

/**
 * What is ignored, so that what is brought in may not look as it does in the file.
 * - `clip`: a clip or mask. What it is on is brought in whole.
 * - `style`: a style rule with a selector that is not followed.
 * - `transform`: one on the drawing as a whole.
 */
export type NotAppliedKind = 'clip' | 'style' | 'transform'

export interface SvgDrawing {
  outlines: DrawingOutline[]
  /** The box around the outlines, in mm. Zero when there are none. */
  width: number
  height: number
  /** How many outlines drawn inside another were made holes in it. */
  holes: number
  /** How many white outlines were cut into the edge of ones they are drawn over. */
  notches: number
  leftOut: Partial<Record<LeftOutKind, number>>
  notApplied: Partial<Record<NotAppliedKind, number>>
  /** How far apart the closest ends are of the lines left out, in mm. Null when not known. */
  closestEnds: number | null
  /**
   * What a unit was taken to be when the file's size doesn't say. Null when it does.
   * - `px`, `pt`: it has no size.
   * - `px-as-pt`: it has one in pixels that are points.
   */
  assumedUnit: 'px' | 'pt' | 'px-as-pt' | null
}

/**
 * - `not-svg`: not an SVG file, or not whole.
 * - `entities`: it defines entities, which are not expanded.
 * - `too-complex`: more shapes, points or elements than the limits below.
 * - `too-slow`: more work to read than its size, or stopped for the time it took.
 * - `too-large`: it is larger than `LARGE_SIZE`, and can't be brought in for that.
 * - `too-far`: it is not, but all of it is farther away than `MAX_REACH`.
 */
export type SvgProblem =
  'not-svg' | 'entities' | 'too-complex' | 'too-slow' | 'too-large' | 'too-far'

export type SvgReading = { ok: true; drawing: SvgDrawing } | { ok: false; problem: SvgProblem }

/** The most points a drawing's outlines can come to, their curves cut into segments. */
export const MAX_DRAWING_POINTS = 10_000
/** The most shapes brought in from one drawing. */
export const MAX_DRAWING_OUTLINES = 500
/** The most elements read, counting one again each time a `<use>` repeats it. */
const MAX_ELEMENTS = 50_000
/**
 * The most steps reading a drawing takes, whatever is in it. The other limits are on what a
 * drawing holds; this is on the work, which a `<use>` can repeat with nothing to show for it.
 *
 * A step is about a character gone through: of the file, of its style sheets, and of an
 * attribute each time it is read. A file of the largest size, read once, is within it.
 */
const MAX_STEPS = 40_000_000
/** Finding what a point adds to the area enclosed. */
const STEPS_PER_POINT = 200
/** Putting one style rule on one element. */
const STEPS_PER_RULE = 10
/** The deepest elements can be inside each other. */
const MAX_DEPTH = 200

/** A CSS pixel in mm: 96 to the inch. */
const PX = 25.4 / 96
/** A point in mm: 72 to the inch. */
const PT = 25.4 / 72

/**
 * The comment Illustrator writes ahead of the drawing. It works in points and writes them as
 * plain units or as pixels, so its 10 cm is 283.46 of them:
 * https://community.adobe.com/questions-652/incorrect-size-when-exporting-svg-file-772724
 *
 * Inkscape keeps the comment when it saves such a file, but gives it a size of its own.
 */
const ILLUSTRATOR = /^\s*Generator: Adobe Illustrator/

/** An outline enclosing less than this is a line, in mm². */
const MIN_AREA = 0.01
/** The most lines looked at to join. */
const MAX_LINES = 20_000
/** The farthest from the drawing's origin an outline can reach, in mm. */
const MAX_REACH = 100_000
/** A drawing larger than this, in mm, was likely not meant to be read in mm. */
const LARGE_SIZE = 5_000
/** How far a background can stop short of the edges of the page, in mm. */
const PAGE_GAP = 0.2
/** The largest coordinate read, in the file's units, before its transforms are applied. */
const MAX_FILE_COORDINATE = 1e12

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/** Ends the reading of a file. */
class Refused extends Error {
  readonly problem: SvgProblem

  constructor(problem: SvgProblem) {
    super(problem)
    this.problem = problem
  }
}

/** Counts the work of reading a file, each part before it is done, and ends it at `limit`. */
export class StepBudget {
  used = 0
  private readonly limit: number

  constructor(limit = MAX_STEPS) {
    this.limit = limit
  }

  spend(steps: number): void {
    this.used += steps
    if (this.used > this.limit) throw new Refused('too-slow')
  }

  /** Read an attribute. Finding it goes through the others the element has. */
  read(el: Element, name: string): string | null {
    this.spend(el.attributes.length)
    const value = el.getAttribute(name)
    this.spend(value?.length ?? 0)
    return value
  }
}

/** `cutOut` takes notches, and holes that overlap, out of a shape. `budget` is new for each file. */
export function readSvg(text: string, cutOut: CutOut, budget = new StepBudget()): SvgReading {
  try {
    budget.spend(text.length)
    if (text.includes('<!ENTITY')) return { ok: false, problem: 'entities' }
    // The document type is the one other part that can name something outside the file.
    const source = withoutDoctype(text.trimStart())
    const doc = parseXml(source)
    const root = doc?.documentElement
    if (!doc || root?.localName !== 'svg') return { ok: false, problem: 'not-svg' }
    const fromIllustrator =
      budget.read(root, 'inkscape:version') === null &&
      [...doc.childNodes].some(
        (node) => node.nodeType === Node.COMMENT_NODE && ILLUSTRATOR.test(node.nodeValue ?? '')
      )
    return { ok: true, drawing: readDrawing(root, fromIllustrator, cutOut, budget) }
  } catch (error) {
    if (error instanceof Refused) return { ok: false, problem: error.problem }
    throw error
  }
}

/** Null when the XML is not sound. */
function parseXml(source: string): Document | null {
  const parser = new DOMParser({
    // Told of a problem it can read past, such as a value without quotes, it would go on and
    // give what it made of the file. Even its warnings are of what browsers refuse.
    onError: (_, message) => {
      throw new Error(message)
    }
  })
  try {
    // All but one: this stands for text in an encoding that was not known, and is sound.
    const doc = parser.parseFromString(source.replaceAll('\uFFFD', '?'), 'image/svg+xml')
    return isStrict(source) ? doc : null
  } catch (error) {
    if (error instanceof ParseError) return null
    throw error
  }
}

/** Characters XML can't have: https://www.w3.org/TR/xml/#charsets */
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\0-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/

/** Comments, CDATA and processing instructions, where an `&` or a `<` is only that. */
const VERBATIM = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g

/** A reference to a character, or an `&` that begins none. */
const REFERENCE = /&(?:amp|lt|gt|quot|apos|#(\d+)|#x([\da-fA-F]+));|&/g

// The rest of the file, a piece at a time: each is tried once at the place reached.
const TEXT = /[^<]*/y
const END_TAG = /<\/[^\s"'<>/=]+[ \t\r\n]*>/y
const TAG_START = /<[^\s"'<>/=]+/y
const ATTRIBUTE = /[ \t\r\n]+[^\s"'<>/=]+[ \t\r\n]*=[ \t\r\n]*(?:"[^"<]*"|'[^'<]*')/y
const TAG_END = /[ \t\r\n]*(\/?)>/y

/**
 * Whether XML that was parsed is put together as strictly as a browser wants it. xmldom reads
 * past some damage without a word: what is left of a broken CDATA section, an end tag too many,
 * a stray `&` or `/`, and characters that are not allowed.
 */
function isStrict(source: string): boolean {
  if (NOT_XML.test(source)) return false
  // In place of each a tag that is closed at once, so what is around it stays apart.
  const markup = source.replace(VERBATIM, '<_/>')
  for (const [text, decimal, hex] of markup.matchAll(REFERENCE)) {
    if (text === '&') return false
    if (decimal === undefined && hex === undefined) continue
    const code = decimal === undefined ? parseInt(hex, 16) : Number(decimal)
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return false
    if (NOT_XML.test(String.fromCodePoint(code))) return false
  }

  let at = 0
  const read = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at
    const match = pattern.exec(markup)
    if (match) at = pattern.lastIndex
    return match
  }
  let depth = 0
  while (at < markup.length) {
    const text = read(TEXT)?.[0] ?? ''
    if (depth === 0 ? /[^ \t\r\n]/.test(text) : text.includes(']]>')) return false
    if (at === markup.length) break
    if (read(END_TAG)) depth--
    else {
      if (!read(TAG_START)) return false
      while (read(ATTRIBUTE));
      const end = read(TAG_END)
      if (!end) return false
      if (end[1] === '') depth++
    }
    if (depth < 0) return false
  }
  return true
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

const LENGTH = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(px|mm|cm|in|pt|pc|q|%)?$/i

/** A length in pixels, or none. */
const PIXELS = /^[\d\s.+\-e]*(?:px)?$/i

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
  const match = LENGTH.exec(text.trim())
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

const TRANSFORM = /[\s,]*(matrix|translate|scale|rotate|skewx|skewy)\s*\(([^()]*)\)/iy

/** A `transform`, as an attribute or a style. Null when it can't be read. */
function parseTransform(text: string): Matrix | null {
  let result = IDENTITY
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

const SIDES: Record<string, string> = { left: '0%', top: '0%', right: '100%', bottom: '100%' }

/** A `transform-origin` in the units of what it is on. Null when it can't be told. */
function parseOrigin(text: string, view: View): { x: number; y: number } | null {
  const [first, second = 'center'] = text.trim().toLowerCase().split(/\s+/)
  // Keywords can come either way round.
  const swapped = /^(?:top|bottom)$/.test(first) || /^(?:left|right)$/.test(second)
  const [across, down] = swapped ? [second, first] : [first, second]
  const at = (part: string, whole: number | null): number | null =>
    parseLength(part === 'center' ? '50%' : (SIDES[part] ?? part), whole)
  const [x, y] = [at(across, view.width), at(down, view.height)]
  return x === null || y === null ? null : { x, y }
}

/** What an element's transform does, about its origin. Null when it can't be read. */
function transformOf(own: Declarations, attribute: string | null, view: View): Matrix | null {
  const matrix = parseTransform(own.transform ?? attribute ?? '')
  if (!matrix || matrix.every((value, i) => value === IDENTITY[i])) return matrix
  // About the shape's own box, whose size is not known here.
  if ((own['transform-box'] ?? 'view-box') !== 'view-box') return null
  if (own['transform-origin'] === undefined) return matrix
  const origin = parseOrigin(own['transform-origin'], view)
  if (!origin) return null
  const { x, y } = origin
  return multiply(multiply([1, 0, 0, 1, x, y], matrix), [1, 0, 0, 1, -x, -y])
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

// ─── Viewports ──────────────────────────────────────────────────────────────

/** What a percentage is of, in pixels. Null when the file doesn't say. */
interface View {
  width: number | null
  height: number | null
}

/**
 * How an element that has its own `viewBox` fits it in `width` × `height`: the transform for
 * what is inside, the size its percentages are of, and the part of its inside that it shows,
 * when the file says.
 */
function fitViewBox(
  el: Element,
  width: number | null,
  height: number | null,
  budget: StepBudget
): { matrix: Matrix; view: View; shows: Box | null } {
  const box = (budget.read(el, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    const shows =
      width === null || height === null ? null : { minX: 0, minY: 0, maxX: width, maxY: height }
    return { matrix: IDENTITY, view: { width, height }, shows }
  }
  const [left, top, boxWidth, boxHeight] = box
  // With one side given the other keeps the proportions. With neither, a unit is a pixel.
  let scaleX = width !== null ? width / boxWidth : height !== null ? height / boxHeight : 1
  let scaleY = height !== null ? height / boxHeight : scaleX
  const [align = 'xMidYMid', fit] = (budget.read(el, 'preserveAspectRatio') ?? '')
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
    view: { width: boxWidth, height: boxHeight },
    shows: { minX: left, minY: top, maxX: left + boxWidth, maxY: top + boxHeight }
  }
}

// ─── Styles ─────────────────────────────────────────────────────────────────

/** The properties that decide what is brought in. The rest are not read. */
const PROPERTIES = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'opacity',
  'display',
  'visibility',
  'clip-path',
  'mask',
  'transform',
  'transform-origin',
  'transform-box',
  'overflow',
  'mix-blend-mode'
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

interface StyleRule {
  order: number
  declarations: Declarations
}

/** The rules for each selector, in the order they come in the file. */
type StyleRules = Map<string, StyleRule[]>

/**
 * The file's own style rules by selector. Drawing apps write one class for each look; a rule
 * with any other kind of selector is not followed but counted, and an `@import` is ignored.
 */
function readStyleRules(
  root: Element,
  budget: StepBudget
): { rules: StyleRules; notFollowed: number } {
  const rules: StyleRules = new Map()
  let order = 0
  let notFollowed = 0
  for (const style of root.getElementsByTagName('style')) {
    const text = ownText(style, budget)
    budget.spend(text.length)
    const css = text.split('/*').map((part, i) => {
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
      const list = selectors.split(',').map((part) => part.trim())
      if (!list.every((selector) => SELECTOR.test(selector))) notFollowed++
      for (const selector of list) {
        if (!SELECTOR.test(selector)) continue
        budget.spend(1)
        const rule = { order: order++, declarations }
        const earlier = rules.get(selector)
        if (earlier) earlier.push(rule)
        else rules.set(selector, [rule])
      }
    }
  }
  return { rules, notFollowed }
}

/** The text right inside a style sheet. That of one inside it is its own, and read once. */
function ownText(style: Element, budget: StepBudget): string {
  budget.spend(style.childNodes.length)
  return Array.from(style.childNodes, (node) =>
    node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE
      ? (node.nodeValue ?? '')
      : ''
  ).join('')
}

/** What is set on one element: by attributes, then the file's rules, then its own style. */
function declarationsOf(el: Element, rules: StyleRules, budget: StepBudget): Declarations {
  const out: Declarations = {}
  for (const property of PROPERTIES) {
    const value = budget.read(el, property)
    // As an attribute, `transform` is read by itself: a style's replaces it.
    if (value !== null && property !== 'transform') out[property] = value.trim()
  }
  if (rules.size > 0) {
    const names = new Set((budget.read(el, 'class') ?? '').split(/\s+/))
    const ofType = rules.get(el.localName ?? '') ?? []
    const ofClasses = [...names].map((name) => rules.get(`.${name}`) ?? [])
    const ofId = rules.get(`#${budget.read(el, 'id')}`) ?? []
    // Counted before they are put together, which is most of the work.
    const count = ofClasses.reduce((sum, list) => sum + list.length, ofType.length + ofId.length)
    budget.spend(count * STEPS_PER_RULE)
    const inOrder = ofClasses.flat().sort((p, q) => p.order - q.order)
    for (const list of [ofType, inOrder, ofId]) {
      for (const { declarations } of list) Object.assign(out, declarations)
    }
  }
  return Object.assign(out, parseDeclarations(budget.read(el, 'style') ?? ''))
}

// ─── Shapes ─────────────────────────────────────────────────────────────────

/** Only what a list of points can hold: a letter in one would read as a path command. */
const POINTS = /^[\d\s,.+\-e]*$/i

/**
 * A shape element's outline in its own units. Empty when it draws nothing, null when it can't
 * be read.
 */
function shapePath(el: Element, view: View, budget: StepBudget): PathCommand[] | null {
  const { width, height } = view
  const across =
    width === null || height === null ? null : Math.sqrt((width * width + height * height) / 2)
  let readable = true
  const length = (name: string, whole: number | null): number => {
    const text = budget.read(el, name)
    const value = text === null ? 0 : parseLength(text, whole)
    if (value === null) readable = false
    return value ?? 0
  }
  const path = (data: string): PathCommand[] | null =>
    readable ? parsePath(data, MAX_FILE_COORDINATE) : null

  switch (el.localName) {
    case 'path':
      return path(budget.read(el, 'd') ?? '')
    case 'polygon':
    case 'polyline': {
      const points = (budget.read(el, 'points') ?? '').trim()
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
      const hasRx = (budget.read(el, 'rx') ?? 'auto') !== 'auto'
      const hasRy = (budget.read(el, 'ry') ?? 'auto') !== 'auto'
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
 * The parts of a path that enclose something, each closed, and the lines that don't. A filled
 * part left open is closed with a straight line, as it is filled.
 */
function closedParts(
  path: readonly PathCommand[],
  filled: boolean,
  budget: StepBudget
): { commands: PathCommand[]; lines: PathCommand[][] } {
  const commands: PathCommand[] = []
  const lines: PathCommand[][] = []
  let part: PathCommand[] = []
  const finish = (): void => {
    const [first, last] = [part[0], part[part.length - 1]]
    if (part.length < 2 || first.type === 'Z') return
    const ends = last.type === 'Z' ? 0 : Math.hypot(last.x - first.x, last.y - first.y)
    // A short line can have its ends close together and enclose nothing.
    const closed = last.type === 'Z' || ((filled || ends <= JOIN_GAP) && enclosesArea(part, budget))
    if (!closed) lines.push(part)
    else {
      // One at a time: a long path is more than a call can be given.
      for (const command of part) commands.push(command)
      if (last.type !== 'Z') commands.push({ type: 'Z' })
    }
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

function enclosesArea(part: readonly PathCommand[], budget: StepBudget): boolean {
  // Two corners and no curve is a straight line. One too long to measure is let through: the
  // limit on points refuses it later.
  if (part.length < 3 && part[1].type === 'L') return false
  const outlines = flattenPath(part, CURVE_TOLERANCE, MAX_DRAWING_POINTS)
  if (!outlines) return true
  budget.spend(outlines[0].length * STEPS_PER_POINT)
  return filledArea(outlines, 'nonzero') >= MIN_AREA
}

/** Three, four, six or eight hexadecimal digits: the fourth or the last two are the opacity. */
const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i
/** `rgb()` and `hsl()`, with commas or spaces, and with an opacity or without. */
const COLOR_FUNCTION = /^(rgb|hsl)a?\(([^()]*)\)$/i
/** Red, green and blue from here up to 255 look white. */
const LEAST_WHITE = 250

/** How white a color is, however drawing apps write it: 255 for white, and 0 when it isn't. */
function whitenessOf(color: string): number {
  const [least, opacity] = leastChannel(color)
  return least >= LEAST_WHITE && opacity * 255 >= LEAST_WHITE ? Math.min(least, 255) : 0
}

/**
 * The least of a color's red, green and blue, up to 255, and its opacity, up to 1. That is NaN for
 * a gradient, a pattern and what can't be read, which can be see-through.
 */
function leastChannel(color: string): [least: number, opacity: number] {
  const word = color.toLowerCase()
  if (word === 'white') return [255, 1]
  if (word === 'transparent') return [0, 0]
  if (/^[a-z]+$/.test(word)) return [0, word === 'currentcolor' ? NaN : 1]
  if (HEX.test(color)) {
    const digits = color.length < 6 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1)
    const channels = digits.match(/../g)!.map((pair) => parseInt(pair, 16))
    return [Math.min(...channels.slice(0, 3)), (channels[3] ?? 255) / 255]
  }
  const [, name, list] = COLOR_FUNCTION.exec(color) ?? []
  const parts = list?.trim().split(/\s*[,/]\s*|\s+/) ?? []
  if (parts.length < 3 || parts.length > 4) return [0, NaN]
  /** A part as a share of `whole`, which 100% is. */
  const share = (part: string, whole: number): number =>
    parseFloat(part) / (part.endsWith('%') ? 100 : whole)
  const opacity = parts[3] === undefined ? 1 : share(parts[3], 1)
  if (name.toLowerCase() === 'rgb') {
    return [Math.min(...parts.slice(0, 3).map((part) => share(part, 255) * 255)), opacity]
  }
  const [saturation, lightness] = [share(parts[1], 100), share(parts[2], 100)]
  return [(lightness - saturation * Math.min(lightness, 1 - lightness)) * 255, opacity]
}

/** An opacity, up to 1, or NaN when there is none or it can't be read. */
const readOpacity = (opacity = ''): number =>
  Number(opacity.replace(/%$/, '') || NaN) / (opacity.endsWith('%') ? 100 : 1)

/** Whether an opacity lets what is under it show. One that can't be read counts for nothing. */
const isSeeThrough = (opacity: string | undefined): boolean =>
  readOpacity(opacity) * 255 < LEAST_WHITE

/** Whether a fill lets what is under it show, by its own opacity or the one set beside it. */
const isSeeThroughFill = (fill: string, opacity: string): boolean =>
  isSeeThrough(opacity) || !(leastChannel(fill)[1] * 255 >= LEAST_WHITE)

/** Whether nothing of a fill shows. */
const isClearFill = (fill: string, opacity: string): boolean =>
  readOpacity(opacity) <= 0 || leastChannel(fill)[1] <= 0

function paintOf(fill: string, stroke: string): Paint {
  if (fill === 'none') return 'none'
  if (!whitenessOf(fill)) return 'color'
  // A white line around it is only more of it.
  return stroke === 'none' || whitenessOf(stroke) ? 'white' : 'white-with-line'
}

// ─── The drawing ────────────────────────────────────────────────────────────

/** The box around the corners of a path. Its sides are NaN when one is not a number. */
const cornerBox = (path: readonly PathCommand[]): Box =>
  boxAround(path.flatMap((c) => (c.type === 'Z' ? [] : c)))

/** The farthest any side of a box is from the origin. */
const reachOf = ({ minX, minY, maxX, maxY }: Box): number =>
  Math.max(...[minX, minY, maxX, maxY].map(Math.abs))

const joined = (a: Box, b: Box): Box => ({
  minX: Math.min(a.minX, b.minX),
  minY: Math.min(a.minY, b.minY),
  maxX: Math.max(a.maxX, b.maxX),
  maxY: Math.max(a.maxY, b.maxY)
})

const NO_BOX: Box = boxAround([])

const isLarge = ({ minX, minY, maxX, maxY }: Box): boolean =>
  Math.max(maxX - minX, maxY - minY) > LARGE_SIZE

/** Straight lines through the corners of each outline, each closed. */
const pathThrough = (outlines: readonly PathPoint[][]): PathCommand[] =>
  outlines.flatMap((corners) => [
    ...corners.map(({ x, y }, i): PathCommand => ({ type: i === 0 ? 'M' : 'L', x, y })),
    { type: 'Z' as const }
  ])

/** A box after a transform that keeps it upright, as a `viewBox` does. */
function placedBox({ minX, minY, maxX, maxY }: Box, [a, , , d, e, f]: Matrix): Box {
  return { minX: a * minX + e, minY: d * minY + f, maxX: a * maxX + e, maxY: d * maxY + f }
}

/**
 * Whether the lowest shape of a drawing is only what the rest is drawn on, as drawing apps put
 * a white one behind it: a plain rectangle over the whole page, with others on it.
 */
function isBackground(lowest: PaintedOutline, page: Box, all: readonly PaintedOutline[]): boolean {
  const { box, area, paint, corners } = lowest
  const covers =
    box.minX <= page.minX + PAGE_GAP &&
    box.minY <= page.minY + PAGE_GAP &&
    box.maxX >= page.maxX - PAGE_GAP &&
    box.maxY >= page.maxY - PAGE_GAP
  const [width, height] = [box.maxX - box.minX, box.maxY - box.minY]
  const isRectangle = corners.length === 1 && width * height - area < MIN_AREA
  const isOnIt = (other: PaintedOutline): boolean =>
    other !== lowest &&
    other.box.minX < box.maxX &&
    other.box.maxX > box.minX &&
    other.box.minY < box.maxY &&
    other.box.maxY > box.minY
  return paint === 'white' && covers && isRectangle && all.some(isOnIt)
}

/** A shape to bring in, where it is in the drawing. */
interface PlacedShape {
  path: PathCommand[]
  box: Box
  fillRule: FillRule
}

/** What an element takes from the ones around it. */
interface Context {
  /** From the element's units to mm. */
  matrix: Matrix
  view: View
  fill: string
  fillOpacity: string
  stroke: string
  fillRule: FillRule
  /** Whether nothing in it shows, its opacity being 0. */
  isClear: boolean
  /** The see-through elements it is in, and those that can leave out some of it, as numbers. */
  veils: readonly number[]
  clips: readonly number[]
  visible: boolean
  /** False inside something with `display: none`, which nothing inside can undo. */
  shown: boolean
  depth: number
}

function readDrawing(
  root: Element,
  fromIllustrator: boolean,
  cutOut: CutOut,
  budget: StepBudget
): SvgDrawing {
  const all = root.getElementsByTagName('*')
  if (all.length > MAX_ELEMENTS) throw new Refused('too-complex')
  const byId = new Map<string, Element>()
  for (const el of all) {
    const id = budget.read(el, 'id')
    if (id && !byId.has(id)) byId.set(id, el)
  }
  const { rules, notFollowed } = readStyleRules(root, budget)

  const leftOut: SvgDrawing['leftOut'] = {}
  const leave = (kind: LeftOutKind, count = 1): void => {
    if (count > 0) leftOut[kind] = (leftOut[kind] ?? 0) + count
  }
  const notApplied: SvgDrawing['notApplied'] = {}
  const ignore = (kind: NotAppliedKind, count = 1): void => {
    if (count > 0) notApplied[kind] = (notApplied[kind] ?? 0) + count
  }
  ignore('style', notFollowed)
  const found: Array<PaintedOutline & { path: PathCommand[] }> = []
  /** How many of them, from the first, are under every line: they can be pages the rest is on. */
  let underLines = 0
  const loose: PathCommand[][] = []
  let points = 0
  let elements = 0
  /** The box around what is read, in mm, and the one around what is too far away to be. */
  let within = NO_BOX
  let beyond = NO_BOX

  const addShape = (el: Element, context: Context): void => {
    const filled = context.fill !== 'none'
    const drawn = filled || context.stroke !== 'none'
    if (!context.shown || !context.visible || !drawn) return leave('hidden')
    const own = shapePath(el, context.view, budget)
    if (!own) return leave('damaged')
    if (own.length === 0) return
    // Closing its parts can add a command for each, and it has to fit in a project.
    if (own.length > MAX_PATH_COMMANDS / 2) throw new Refused('too-complex')

    const placed = transformPath(own, context.matrix)
    const box = cornerBox(placed)
    const farthest = reachOf(box)
    if (!Number.isFinite(farthest)) return leave('damaged')
    if (farthest > MAX_REACH) {
      beyond = joined(beyond, box)
      return leave('far')
    }
    within = joined(within, box)
    const { commands, lines } = closedParts(placed, filled, budget)
    for (const line of lines) loose.push(line)
    if (loose.length > MAX_LINES) throw new Refused('too-complex')
    if (commands.length > 0) {
      const { fill, stroke, fillRule } = context
      const veils = isSeeThroughFill(fill, context.fillOpacity)
        ? [...context.veils, elements]
        : context.veils
      const paint = paintOf(fill, stroke)
      const lined = stroke !== 'none' && !whitenessOf(stroke)
      const { clips } = context
      const whiteness = whitenessOf(fill)
      const isClear = context.isClear || isClearFill(fill, context.fillOpacity)
      addOutline(commands, { fillRule, paint, whiteness, isClear, lined, veils, clips })
    }
    if (loose.length === 0) underLines = found.length
  }

  const addOutline = (
    path: PathCommand[],
    look: Omit<PaintedOutline, 'corners' | 'area' | 'box'>
  ): void => {
    const corners = flattenPath(path, CURVE_TOLERANCE, MAX_DRAWING_POINTS - points)
    // The larger a curve, the more points it takes to follow it.
    if (!corners) throw new Refused(isLarge(within) ? 'too-large' : 'too-complex')
    const count = corners.reduce((sum, outline) => sum + outline.length, 0)
    budget.spend(count * STEPS_PER_POINT)
    const area = filledArea(corners, look.fillRule)
    if (area < MIN_AREA) return leave('line')
    points += count
    const box = boxAround(corners.flat())
    found.push({ ...look, path, corners, area, box })
  }

  const visitChildren = (el: Element, context: Context): void => {
    // Of a switch, only the first that can be shown is. Drawing apps put their own private
    // content first, in a foreign object, and the drawing after it.
    const isSwitch = el.localName === 'switch'
    // Going through the elements passes over the comments and text between them.
    budget.spend(el.childNodes.length)
    for (const child of el.children) {
      if (isSwitch && child.localName === 'foreignObject') continue
      visit(child, context)
      if (isSwitch) return
    }
  }

  /** An element with its own viewport: a nested `<svg>`, or a `<symbol>` shown by a `<use>`. */
  const visitViewport = (el: Element, context: Context, sizedBy: Element): void => {
    const side = (name: 'width' | 'height'): number | null =>
      parseLength(budget.read(sizedBy, name) ?? budget.read(el, name) ?? '100%', context.view[name])
    const at = (name: 'x' | 'y', whole: number | null): number =>
      el.localName === 'svg' ? (parseLength(budget.read(el, name) ?? '0', whole) ?? 0) : 0
    const { matrix, view } = fitViewBox(el, side('width'), side('height'), budget)
    const move: Matrix = [1, 0, 0, 1, at('x', context.view.width), at('y', context.view.height)]
    visitChildren(el, {
      ...context,
      matrix: multiply(context.matrix, multiply(move, matrix)),
      view
    })
  }

  const visitUse = (el: Element, context: Context): void => {
    const href = budget.read(el, 'href') ?? budget.read(el, 'xlink:href') ?? ''
    const target = href.startsWith('#') ? byId.get(href.slice(1)) : undefined
    if (!target) return leave('link')
    const x = parseLength(budget.read(el, 'x') ?? '0', context.view.width)
    const y = parseLength(budget.read(el, 'y') ?? '0', context.view.height)
    if (x === null || y === null) return leave('damaged')
    const moved = { ...context, matrix: multiply(context.matrix, [1, 0, 0, 1, x, y]) }
    visit(target, moved, el)
  }

  /** `usedBy` is the `<use>` that shows the element, when one does. */
  function visit(el: Element, around: Context, usedBy?: Element): void {
    // A `<use>` can repeat what holds other `<use>`s, or itself: both limits end that.
    if (++elements > MAX_ELEMENTS || around.depth > MAX_DEPTH) throw new Refused('too-complex')
    if (el.namespaceURI !== null && el.namespaceURI !== SVG_NAMESPACE) return
    const name = el.localName ?? ''
    const kind = NOT_IMPORTED[name]
    const isViewport = name === 'svg' || (name === 'symbol' && usedBy !== undefined)
    const isShape = SHAPES.has(name)
    const isGroup = name === 'g' || name === 'a' || name === 'switch' || name === 'use'
    // Definitions, gradients, scripts, names and the like draw nothing where they are.
    if (!kind && !isViewport && !isShape && !isGroup) return

    const own = declarationsOf(el, rules, budget)
    const set = (value: string | undefined, inherited: string): string =>
      value === undefined || value === 'inherit' ? inherited : value
    const context: Context = {
      ...around,
      fill: set(own.fill, around.fill),
      fillOpacity: set(own['fill-opacity'], around.fillOpacity),
      stroke: set(own.stroke, around.stroke),
      isClear: around.isClear || readOpacity(own.opacity) <= 0,
      veils: isSeeThrough(own.opacity) ? [...around.veils, elements] : around.veils,
      fillRule: set(own['fill-rule'], around.fillRule) === 'evenodd' ? 'evenodd' : 'nonzero',
      visible: set(own.visibility, around.visible ? 'visible' : 'hidden') === 'visible',
      shown: around.shown && own.display !== 'none',
      depth: around.depth + 1
    }
    if (kind) return context.shown ? leave(kind) : undefined

    const transform = transformOf(own, budget.read(el, 'transform'), around.view)
    if (!transform) return leave(isShape ? 'damaged' : 'group')
    context.matrix = multiply(around.matrix, transform)
    const isClipped = [own['clip-path'], own.mask].some((value) => value && value !== 'none')
    if (isClipped) ignore('clip')
    // One with its own viewport is clipped to that, and blending can make any of it disappear.
    const canLeaveOut =
      isClipped ||
      (isViewport && own.overflow !== 'visible') ||
      (own['mix-blend-mode'] ?? 'normal') !== 'normal'
    if (canLeaveOut) context.clips = [...around.clips, elements]

    if (isShape) addShape(el, context)
    else if (isViewport) visitViewport(el, context, usedBy ?? el)
    else if (name === 'use') visitUse(el, context)
    else visitChildren(el, context)
  }

  const size = (name: 'width' | 'height'): number | null => {
    const length = parseLength(budget.read(root, name) ?? '', null)
    return length !== null && length > 0 ? length : null
  }
  const [width, height] = [size('width'), size('height')]
  const { matrix, view, shows } = fitViewBox(root, width, height, budget)
  const inPixels = ['width', 'height'].every((name) =>
    PIXELS.test((budget.read(root, name) ?? '').trim())
  )
  const assumedUnit = ((): SvgDrawing['assumedUnit'] => {
    if (width === null && height === null) return fromIllustrator ? 'pt' : 'px'
    return fromIllustrator && inPixels ? 'px-as-pt' : null
  })()
  const unit = assumedUnit === 'pt' || assumedUnit === 'px-as-pt' ? PT : PX
  const own = declarationsOf(root, rules, budget)
  if ((own.transform ?? budget.read(root, 'transform') ?? 'none') !== 'none') ignore('transform')
  const toMm = multiply([unit, 0, 0, unit, 0, 0], matrix)
  visitChildren(root, {
    matrix: toMm,
    view,
    fill: own.fill ?? 'black',
    fillOpacity: own['fill-opacity'] ?? '1',
    // Nothing is under the drawing as a whole, and all of it is imported however faint it is.
    isClear: false,
    veils: [],
    clips: [],
    stroke: own.stroke ?? 'none',
    fillRule: own['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
    visible: (own.visibility ?? 'visible') === 'visible',
    shown: own.display !== 'none',
    depth: 0
  })

  const { loops, open, closestEnds } = joinLines(loose)
  const line = { paint: 'none', whiteness: 0, isClear: false, lined: true } as const
  for (const loop of loops) addOutline(loop, { ...line, veils: [], clips: [], fillRule: 'nonzero' })
  leave('line', open)
  if (found.length === 0 && leftOut.far)
    throw new Refused(isLarge(beyond) ? 'too-large' : 'too-far')
  const page = shows && placedBox(shows, toMm)
  const painted = colorOffWhite(colorSeeThrough(found), cutOut)
  for (; page && underLines > 0 && isBackground(painted[0], page, painted); underLines--) {
    painted.shift()
    leave('page')
  }
  const { nested, holes, notches, unseen } = nestOutlines(painted, cutOut)
  leave('hidden', unseen)
  if (nested.length > MAX_DRAWING_OUTLINES) throw new Refused('too-complex')

  /** An outline and what is taken out of it as one path. Null when nothing is left. */
  const shapeOf = (one: (typeof nested)[number]): PlacedShape | null => {
    const { outline, needsCutting } = one
    if (!needsCutting) {
      const path = [outline, ...one.holes].flatMap((part) => part.path)
      return {
        path,
        box: outline.box,
        fillRule: one.holes.length > 0 ? 'evenodd' : outline.fillRule
      }
    }
    const left = cutOut(outline, [...one.holes, ...one.notches]).filter(
      (corners) => filledArea([corners], 'nonzero') >= MIN_AREA
    )
    const corners = left.flat()
    // Lines that cross have more corners cut out of each other than apart.
    if (corners.length > MAX_DRAWING_POINTS) throw new Refused('too-complex')
    if (corners.length === 0) {
      // The line around it can still show.
      const { path, box, fillRule, lined } = outline
      return lined ? { path, box, fillRule } : null
    }
    return { path: pathThrough(left), box: boxAround(corners), fillRule: 'nonzero' }
  }
  const shapes = nested.flatMap((one) => shapeOf(one) ?? [])
  leave('hidden', nested.length - shapes.length)
  // They have to fit in a project.
  const commands = shapes.reduce((sum, { path }) => sum + path.length, 0)
  if (commands > MAX_PATH_COMMANDS) throw new Refused('too-complex')

  const box = shapes.reduce((sum, shape) => joined(sum, shape.box), NO_BOX)
  const middle = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
  return {
    outlines: shapes.map(({ path, box: own, fillRule }) => {
      const x = (own.minX + own.maxX) / 2
      const y = (own.minY + own.maxY) / 2
      return {
        pathData: formatPath(transformPath(path, [1, 0, 0, 1, -x, -y])),
        ...(fillRule === 'evenodd' && { fillRule }),
        x: x - middle.x,
        y: y - middle.y
      }
    }),
    width: shapes.length > 0 ? box.maxX - box.minX : 0,
    height: shapes.length > 0 ? box.maxY - box.minY : 0,
    holes,
    notches,
    leftOut,
    notApplied,
    closestEnds,
    assumedUnit
  }
}
