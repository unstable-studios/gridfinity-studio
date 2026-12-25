/**
 * Reading outlines out of SVG files: units, transforms, styles, what is left out, and files
 * made to do harm. There is no DOM here, as there is none in the worker that reads files.
 */
import { DOMParser, Element } from '@xmldom/xmldom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_DRAWING_OUTLINES,
  MAX_DRAWING_POINTS,
  StepBudget,
  type SvgDrawing,
  type SvgReading
} from '../svg-drawing'
import { flattenPath, parsePath } from '../../../../shared/svg-path'
import { readSvg } from './read-svg'

const PX = 25.4 / 96

function read(body: string, attributes = 'width="100mm" height="100mm" viewBox="0 0 100 100"') {
  return readSvg(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`)
}

function drawing(body: string, attributes?: string): SvgDrawing {
  const reading = read(body, attributes)
  if (!reading.ok) throw new Error(reading.problem)
  return reading.drawing
}

/** Width and height of the drawing, to a hundredth of a mm. */
function size(body: string, attributes?: string): [number, number] {
  const { width, height } = drawing(body, attributes)
  return [Math.round(width * 100) / 100, Math.round(height * 100) / 100]
}

const SQUARE = '<rect x="10" y="20" width="30" height="40"/>'

describe('units', () => {
  it('reads the size of the file in any unit, scaled from its viewBox', () => {
    expect(size(SQUARE)).toEqual([30, 40])
    expect(size(SQUARE, 'width="10cm" height="10cm" viewBox="0 0 100 100"')).toEqual([30, 40])
    expect(size(SQUARE, 'width="1in" height="1in" viewBox="0 0 100 100"')).toEqual([7.62, 10.16])
    expect(size(SQUARE, 'width="72pt" height="72pt" viewBox="0 0 100 100"')).toEqual([7.62, 10.16])
    expect(size(SQUARE, 'width="96" height="96px" viewBox="0 0 100 100"')).toEqual([7.62, 10.16])
  })

  it('takes a unit as a CSS pixel with no viewBox', () => {
    expect(size('<rect width="96" height="48"/>', 'width="200mm" height="200mm"')).toEqual([
      25.4, 12.7
    ])
    expect(size('<rect width="2cm" height="10mm"/>', '')).toEqual([20, 10])
  })

  it('takes a unit as a pixel, and says so, when the file has no size', () => {
    const unsized = drawing(SQUARE, 'viewBox="0 0 100 100"')
    expect(unsized.width).toBeCloseTo(30 * PX)
    expect(unsized.assumedUnit).toBe('px')
    expect(drawing(SQUARE, 'width="100%" viewBox="0 0 100 100"').assumedUnit).toBe('px')
    expect(drawing(SQUARE).assumedUnit).toBeNull()
  })

  it('takes a unit as a point when the file says it is from Illustrator and has no size', () => {
    const from = (before: string, size = ''): SvgDrawing => {
      const reading = readSvg(
        `${before}<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 300 300"><rect width="283.46" height="72"/></svg>`
      )
      if (!reading.ok) throw new Error(reading.problem)
      return reading.drawing
    }
    const generator =
      '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->\n'
    // 10 cm in Illustrator is 283.46 of its units.
    const drawn = from(generator)
    expect(drawn.width).toBeCloseTo(100, 2)
    expect(drawn.height).toBeCloseTo(25.4, 5)
    expect(drawn.assumedUnit).toBe('pt')
    // The file's own size comes first, and naming Illustrator elsewhere is not enough.
    expect(from(generator, 'width="300mm" height="300mm"')).toMatchObject({ assumedUnit: null })
    expect(from('<!-- Not from Adobe Illustrator -->')).toMatchObject({ assumedUnit: 'px' })
    // It writes points as px, too.
    for (const size of ['width="300px" height="300px"', 'width="300" height="300"']) {
      const sized = from(generator, size)
      expect(sized.width).toBeCloseTo(100, 2)
      expect(sized.assumedUnit).toBe('px-as-pt')
      expect(from('', size)).toMatchObject({ assumedUnit: null })
      expect(from('', size).width).toBeCloseTo(75, 2)
      // Saved again by Inkscape, which keeps the comment, it is as large as Inkscape shows it.
      const again = from(
        generator,
        `${size} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:version="1.3.2"`
      )
      expect(again).toMatchObject({ assumedUnit: null })
      expect(again.width).toBeCloseTo(75, 2)
    }
  })

  it('keeps proportions as the file asks', () => {
    const wide = 'width="200mm" height="100mm" viewBox="0 0 100 100"'
    expect(size(SQUARE, wide)).toEqual([30, 40])
    expect(size(SQUARE, `${wide} preserveAspectRatio="xMidYMid slice"`)).toEqual([60, 80])
    expect(size(SQUARE, `${wide} preserveAspectRatio="none"`)).toEqual([60, 40])
    // One side given: the other follows.
    expect(size(SQUARE, 'width="200mm" viewBox="0 0 100 100"')).toEqual([60, 80])
  })

  it('reads percentages of the viewBox', () => {
    expect(size('<rect width="50%" height="25%"/>')).toEqual([50, 25])
    expect(size('<circle cx="50%" cy="50%" r="10%"/>')).toEqual([20, 20])
  })
})

describe('shapes', () => {
  it('reads every kind that encloses something', () => {
    const { outlines, leftOut } = drawing(`
      <path d="M0 0h10v10z"/>
      <rect x="20" width="10" height="10" rx="2"/>
      <circle cx="45" cy="5" r="5"/>
      <ellipse cx="65" cy="5" rx="5" ry="3"/>
      <polygon points="80,0 90,0 90,10"/>
      <polyline points="80 20 90 20 90 30"/>`)
    expect(outlines).toHaveLength(6)
    expect(leftOut).toEqual({})
    for (const { pathData } of outlines) {
      expect(parsePath(pathData)).not.toBeNull()
      expect(pathData.endsWith('Z')).toBe(true)
    }
  })

  it('puts each around its own center, placed from the center of the drawing', () => {
    const { outlines, width, height } = drawing(
      '<rect width="10" height="10"/><rect x="50" y="30" width="20" height="10"/>'
    )
    expect([width, height].map(Math.round)).toEqual([70, 40])
    // In the drawing, centers at (5, 5) and (60, 35), around its middle at (35, 20).
    expect(outlines.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [-30, -15],
      [25, 15]
    ])
    expect(outlines[0].pathData).toBe('M-5 -5L5 -5L5 5L-5 5L-5 -5Z')
  })

  it('keeps a circle within a hundredth of a mm of round', () => {
    const [{ pathData }] = drawing('<circle cx="50" cy="50" r="40"/>').outlines
    const [points] = flattenPath(parsePath(pathData)!, 0.005, 10_000)!
    for (const { x, y } of points) expect(Math.abs(Math.hypot(x, y) - 40)).toBeLessThan(0.01)
  })

  it('keeps holes in one shape, with the fill rule that makes them', () => {
    const holed = 'M0 0h40v40h-40zM10 10h20v20h-20z'
    const [plain] = drawing(`<path d="${holed}"/>`).outlines
    expect(plain.fillRule).toBeUndefined()
    const [ruled] = drawing(`<g fill-rule="evenodd"><path d="${holed}"/></g>`).outlines
    expect(ruled.fillRule).toBe('evenodd')
    expect(ruled.pathData.match(/M/g)).toHaveLength(2)
  })

  it('closes an open path that is filled, and leaves out one that is only a line', () => {
    const open = 'd="M0 0h10v10"'
    expect(drawing(`<path ${open}/>`).outlines[0].pathData).toMatch(/Z$/)
    const lines = drawing(
      `<path ${open} fill="none" stroke="red"/><line x2="9" y1="50" y2="50" stroke="red"/>`
    )
    expect(lines.outlines).toEqual([])
    expect(lines.leftOut).toEqual({ line: 2 })
    // Its ends meet, so it is closed without saying so.
    const met = drawing('<path d="M0 0h10v10L0 0" fill="none" stroke="red"/>')
    expect(met.outlines).toHaveLength(1)
    expect(met.leftOut).toEqual({})
  })

  it('brings in the closed parts of a path and counts the open ones', () => {
    const { outlines, leftOut } = drawing(
      '<path d="M0 0h10v10zM20 0h10M40 0h5" fill="none" stroke="red"/>'
    )
    expect(outlines).toHaveLength(1)
    expect(outlines[0].pathData.match(/M/g)).toHaveLength(1)
    expect(leftOut).toEqual({ line: 2 })
  })

  it('keeps a shape that crosses itself', () => {
    expect(drawing('<path d="M0 0L20 20V0L0 20Z"/>').outlines).toHaveLength(1)
  })

  it('draws nothing for a shape with no size', () => {
    const none = drawing('<rect width="0" height="5"/><circle r="0"/><path/><polygon points=""/>')
    expect(none.outlines).toEqual([])
    expect(none.leftOut).toEqual({})
  })
})

describe('transforms', () => {
  /** The box around the one shape, for a 10 × 4 rectangle under these transforms. */
  const turned = (transform: string): [number, number] =>
    size(`<rect width="10" height="4" transform="${transform}"/>`)

  it('applies each kind', () => {
    expect(turned('scale(2)')).toEqual([20, 8])
    expect(turned('scale(2 3)')).toEqual([20, 12])
    expect(turned('rotate(90)')).toEqual([4, 10])
    expect(turned('rotate(90, 5, 5)')).toEqual([4, 10])
    expect(turned('matrix(0 1 -1 0 7 7)')).toEqual([4, 10])
    expect(turned('skewX(45)')).toEqual([14, 4])
    expect(turned('skewY(45)')).toEqual([10, 14])
    expect(turned('translate(5) , scale(-1,1)')).toEqual([10, 4])
  })

  it('applies them outside in, groups first', () => {
    const { outlines } = drawing(`
      <rect width="2" height="2"/>
      <g transform="translate(20 0)"><g transform="scale(10)">
        <rect x="1" width="1" height="1"/>
      </g></g>`)
    // The second spans x 30 to 40, so its center is 34 from the first's at 1.
    expect(outlines[1].x - outlines[0].x).toBeCloseTo(34)
  })

  it('reads one given as a style, and leaves out what it can’t read', () => {
    expect(size('<rect width="10" height="4" style="transform: rotate(90deg)"/>')).toEqual([4, 10])
    const { outlines, leftOut } = drawing(`
      <rect width="9" height="9" transform="rotate(1"/>
      <rect width="9" height="9" style="transform: translateX(2em)"/>
      <path d="M0 0 what"/><rect width="2em" height="9"/>
      <polygon points="0 0 L 5 5 9 0"/>`)
    expect(outlines).toEqual([])
    expect(leftOut).toEqual({ damaged: 5 })
  })

  it('places what a use repeats, symbols and nested drawings included', () => {
    const { outlines } = drawing(`
      <defs><rect id="r" width="4" height="4"/></defs>
      <symbol id="s" viewBox="0 0 2 2"><rect width="2" height="2"/></symbol>
      <use href="#r"/>
      <use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#r" x="10" transform="scale(2)"/>
      <use href="#s" x="40" width="20" height="20"/>
      <svg x="70" width="10" height="10" viewBox="0 0 5 5"><rect width="5" height="5"/></svg>`)
    const lefts = outlines.map(({ x, pathData }) => {
      const start = parsePath(pathData)![0]
      return Math.round(x + (start.type === 'M' ? start.x : NaN))
    })
    expect(lefts.map((left) => left - lefts[0])).toEqual([0, 20, 40, 70])
  })
})

describe('styles', () => {
  it('follows attributes, classes and a shape’s own style, the last of them first', () => {
    const { outlines, leftOut } = drawing(`
      <style>
        /* .line { fill: red } */
        @import url(https://example.invalid/a.css);
        .line, .other { fill: none; stroke: #000 }
        .rule { fill-rule: evenodd }
        #gone { display: none }
      </style>
      <path class="line" fill="red" d="M0 0h10v10"/>
      <path class="line" style="fill: red" d="M0 0h10v10"/>
      <path class="rule" d="M20 0h10v10z"/>
      <path id="gone" d="M0 0h10v10z"/>`)
    expect(outlines.map((outline) => outline.fillRule)).toEqual([undefined, 'evenodd'])
    expect(leftOut).toEqual({ line: 1, hidden: 1 })
  })

  it('leaves out what does not show, and says so', () => {
    const { outlines, leftOut } = drawing(`
      <g display="none"><rect width="9" height="9"/><text>x</text></g>
      <g visibility="hidden"><rect width="9" height="9"/>
        <rect width="9" height="9" visibility="visible"/></g>
      <rect width="100" height="100" fill="none"/>`)
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({ hidden: 3 })
  })
})

describe('what is not brought in', () => {
  it('counts each kind', () => {
    const { outlines, leftOut, notApplied } = drawing(`
      <title>A tool</title><desc>Words</desc><script>throw 1</script>
      <linearGradient id="g"><stop/></linearGradient>
      <clipPath id="c"><rect width="1" height="1"/></clipPath>
      <text>One <tspan>two</tspan></text><text>Three</text>
      <image href="https://example.invalid/a.png" width="9" height="9"/>
      <foreignObject><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject>
      <use href="other.svg#a"/><use href="#missing"/>
      <rect width="10" height="10" clip-path="url(#c)"/>`)
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({ text: 2, image: 1, object: 1, link: 2 })
    expect(notApplied).toEqual({ clip: 1 })
  })

  it('reads past the private data drawing apps put in a switch', () => {
    const { outlines, leftOut } = drawing(
      `<switch><foreignObject/><g>${SQUARE}</g><g>${SQUARE}</g></switch>`
    )
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({})
  })
})

describe('files that are not sound', () => {
  it('refuses what is not an SVG', () => {
    for (const text of ['', 'hello', '<html/>', '<svg', '<svg><g></svg>', '{"a":1}', '\0\0']) {
      expect(readSvg(text), JSON.stringify(text)).toEqual({ ok: false, problem: 'not-svg' })
    }
  })

  // xmldom reads past most of these with a warning or without a word.
  it.each([
    ['a value without quotes', `<svg><g id=a/>${SQUARE}</svg>`],
    ['an attribute without a value', `<svg><g hidden/>${SQUARE}</svg>`],
    ['no space between attributes', `<svg><g id="a"class="b"/>${SQUARE}</svg>`],
    ['a quote left open', `<svg><g id="a/>${SQUARE}</svg>`],
    ['more after the name in an end tag', `<svg><g></g x>${SQUARE}</svg>`],
    ['an end tag missing', `<svg><g>${SQUARE}</svg>`],
    ['the end of the file missing', `<svg>${SQUARE}<g>`],
    ['a prefix that is not declared', `<svg><x:g/>${SQUARE}</svg>`],
    ['an attribute prefix that is not declared', `<svg><g x:y="z"/>${SQUARE}</svg>`],
    ['an attribute given twice', `<svg><g id="a" id="b"/>${SQUARE}</svg>`],
    ['an entity that is not defined', `<svg><text>&nbsp;</text>${SQUARE}</svg>`],
    ['a bare ampersand', `<svg><text>a & b</text>${SQUARE}</svg>`],
    ['a control character', `<svg><text>a\u0001</text>${SQUARE}</svg>`],
    ['a null character', `<svg><g id="\0"/>${SQUARE}</svg>`],
    ['a control character by its number', `<svg><text>&#1;</text>${SQUARE}</svg>`],
    ['a character past the last', `<svg><text>&#x110000;</text>${SQUARE}</svg>`],
    ['half a character', `<svg><text>&#xD800;</text>${SQUARE}</svg>`],
    ['a bare less-than sign in a value', `<svg><g id="<"/>${SQUARE}</svg>`],
    ['a second root', `<svg>${SQUARE}</svg><svg/>`],
    ['text after the root', `<svg>${SQUARE}</svg>text`],
    ['an end tag too many', `<svg>${SQUARE}</svg></svg>`],
    ['a slash apart from the end of its tag', `<svg><g / >${SQUARE}</svg>`],
    ['two slashes', `<svg><g //>${SQUARE}</svg>`],
    ['a space that is not one in XML', `<svg><g\u00A0id="a"/>${SQUARE}</svg>`],
    ['a broken start of CDATA', `<svg><style>[CDATA[.a{fill:none}]]></style>${SQUARE}</svg>`],
    ['a comment left open', `<svg>${SQUARE}<!-- </svg>`],
    ['CDATA left open', `<svg>${SQUARE}<style><![CDATA[.a{}</style></svg>`]
  ])('refuses one with %s, though its shapes could be read', (_, text) => {
    expect(readSvg(text)).toEqual({ ok: false, problem: 'not-svg' })
  })

  it('reads one with an ampersand where it is only that, and characters by their number', () => {
    const reading = readSvg(
      `<?p a & b?><svg><!-- a & b --><style><![CDATA[/* a & b */ .a{fill:none;stroke:red}]]></style><text>&amp;&#38;&#x1F600;&#10;</text>${SQUARE}<path class="a" d="M0 0h9"/></svg>`
    )
    expect(reading).toMatchObject({ ok: true, drawing: { leftOut: { text: 1, line: 1 } } })
  })

  it('goes by namespaces, whatever their prefixes', () => {
    const reading = readSvg(`
      <s:svg xmlns:s="http://www.w3.org/2000/svg" xmlns:link="http://www.w3.org/1999/xlink">
        <s:rect id="a" width="9" height="9"/><s:use xlink:href="#a" xmlns:xlink="http://www.w3.org/1999/xlink" x="20"/>
        <rect xmlns="urn:other" width="9" height="9"/><o:g xmlns:o="urn:other"><s:rect width="9" height="9"/></o:g>
      </s:svg>`)
    expect(reading.ok && reading.drawing.outlines).toHaveLength(2)
  })

  it('reads style rules in CDATA, and around it', () => {
    const { outlines, leftOut } = drawing(`
      <style>.a{fill:none}<![CDATA[.b > .c{fill:none} .d{fill:none}]]>.e{fill:none}</style>
      ${['a', 'b', 'd', 'e'].map((name, i) => `<path class="${name}" stroke="red" d="M${i * 20} 0h9v9"/>`).join('')}`)
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({ line: 3 })
  })

  it('reads one in an encoding that was not known', () => {
    const reading = readSvg(`<svg><text>Schl\uFFFDssel</text>${SQUARE}</svg>`)
    expect(reading).toMatchObject({ ok: true, drawing: { leftOut: { text: 1 } } })
  })

  it('reads one with a document type, a byte order mark or no namespace', () => {
    const doctype =
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
    for (const before of [`<?xml version="1.0"?>\n${doctype}\n`, '\uFEFF<?xml version="1.0"?>']) {
      const reading = readSvg(`${before}<svg xmlns="http://www.w3.org/2000/svg">${SQUARE}</svg>`)
      expect(reading.ok && reading.drawing.outlines).toHaveLength(1)
    }
    const bare = readSvg(`<svg>${SQUARE}</svg>`)
    expect(bare.ok && bare.drawing.outlines).toHaveLength(1)
  })

  it('does not expand entities', () => {
    const laughs = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa">
      <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY x SYSTEM "file:///etc/passwd">]>
      <svg xmlns="http://www.w3.org/2000/svg"><text>&b;&x;</text></svg>`
    expect(readSvg(laughs)).toEqual({ ok: false, problem: 'entities' })
  })

  it('stops at a limit instead of running on', () => {
    const complex = { ok: false, problem: 'too-complex' }
    // Each use repeats the one before ten times over, and one shows itself.
    const levels = Array.from(
      { length: 12 },
      (_, i) => `<g id="l${i + 1}">${`<use href="#l${i}"/>`.repeat(10)}</g>`
    ).join('')
    expect(read(`<defs><g id="l0">${SQUARE}</g>${levels}</defs><use href="#l12"/>`)).toEqual(
      complex
    )
    expect(read('<g id="a"><use href="#a"/></g>')).toEqual(complex)
    const row = (count: number): string =>
      Array.from({ length: count }, (_, i) => `<rect x="${i * 2}" width="1" height="1"/>`).join('')
    expect(read(row(MAX_DRAWING_OUTLINES + 1))).toEqual(complex)
    expect(read(row(MAX_DRAWING_OUTLINES))).toMatchObject({ ok: true })
    const zigzag = (count: number): string =>
      `<path d="M0 0${Array.from({ length: count - 1 }, (_, i) => `L${(i + 1) / 1000} ${i % 2}`).join('')}"/>`
    expect(read(zigzag(MAX_DRAWING_POINTS + 1))).toEqual(complex)
    expect(read(zigzag(MAX_DRAWING_POINTS))).toMatchObject({ ok: true })
  })

  it('says so when a drawing with no units comes out too large', () => {
    const large = { ok: false, problem: 'too-large' }
    // 900,000 units are 238 m: too far for any shape.
    expect(read('<path d="M0 0C0 9e5 9e5 9e5 9e5 0"/>')).toEqual(large)
    // 24 m is not, but its curves take too many points.
    const circles = (size: number): string =>
      Array.from({ length: 40 }, (_, i) => `<circle cx="${size}" cy="${i}" r="${size}"/>`).join('')
    expect(read(circles(45_000))).toEqual(large)
    expect(read(circles(45))).toMatchObject({ ok: true })
    // 90 m long, and all of it far away.
    expect(read('<rect x="9e5" width="90000" height="9"/>')).toEqual(large)
    // One stray shape does not keep the rest out.
    expect(drawing(SQUARE + '<rect x="9e5" width="9" height="9"/>')).toMatchObject({
      outlines: [{}],
      leftOut: { far: 1 }
    })
  })

  it('says so when a small drawing is only far away', () => {
    expect(read('<rect x="9e5" width="9" height="9"/>')).toEqual({ ok: false, problem: 'too-far' })
    // 90 m from the origin, with too many shapes to read: that is not its size.
    const row = Array.from(
      { length: MAX_DRAWING_POINTS },
      (_, i) => `<rect x="${90_000 + (i % 100) * 2}" width="1" height="1"/>`
    )
    expect(read(row.join(''))).toEqual({ ok: false, problem: 'too-complex' })
  })

  it('leaves out numbers past any size', () => {
    const { outlines, leftOut } = drawing(`${SQUARE}
      <rect width="1e300" height="1e300"/><rect width="9" height="9" transform="scale(1e200)"/>
      <path d="M0 0L1e999 0L5 5z"/>`)
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({ damaged: 2, far: 1 })
  })
})

describe('files made to take long', () => {
  afterEach(() => vi.restoreAllMocks())

  /** How many times each attribute is read from the file. */
  function countReads(): (name: string) => number {
    const read = vi.spyOn(Element.prototype, 'getAttribute')
    return (name) => read.mock.calls.filter(([asked]) => asked === name).length
  }

  /** Reads a drawing within `limit` steps: how many it took, and what came of it. */
  function readWithin(limit: number, body: string): { steps: number; reading: SvgReading } {
    const budget = new StepBudget(limit)
    const text = `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`
    return { reading: readSvg(text, budget), steps: budget.used }
  }
  const stepsFor = (body: string): number => {
    const { steps, reading } = readWithin(Infinity, body)
    expect(reading.ok).toBe(true)
    return steps
  }
  const TOO_COMPLEX = { ok: false, problem: 'too-complex' }
  const TOO_SLOW = { ok: false, problem: 'too-slow' }

  // Tried again from every space, two million of them would not end.
  it.each([
    ['a length', (gap: string) => `<rect width="1${gap}x" height="9"/>`],
    ['a long number', () => `<rect width="${'1'.repeat(2_000_000)}x" height="9"/>`],
    ['a transform', (gap: string) => `<rect width="9" height="9" transform="${gap}x"/>`],
    [
      'what a transform takes',
      (gap: string) => `<rect width="9" height="9" transform="scale(1${gap}"/>`
    ],
    ['path data', (gap: string) => `<path d="M0 0${gap}x"/>`],
    ['points', (gap: string) => `<polygon points="0 0${gap}x"/>`]
  ])('goes through %s once', (_, body) => {
    expect(drawing(body(' '.repeat(2_000_000)))).toMatchObject({
      outlines: [],
      leftOut: { damaged: 1 }
    })
  })

  const used = (what: string, times: number): string =>
    `<defs>${what}</defs>${'<use href="#a"/>'.repeat(times)}`

  it('does not read a hidden shape, however often it is used', () => {
    const reads = countReads()
    const path = `<path id="a" display="none" d="M0 0${'L1 1L2 0'.repeat(1_000)}"/>`
    const { reading } = readWithin(Infinity, used(path, 200))
    expect(reading).toMatchObject({ drawing: { leftOut: { hidden: 200 } } })
    expect(reads('d')).toBe(0)
  })

  it.each([
    ['can’t be read', `M0 0${'L1 1L2 0'.repeat(125)}x`, 1_000],
    ['encloses nothing', `M0 0${'L9 9L0 0'.repeat(125)}`, 250 * 200]
  ])('counts a shape each time it is used when it %s', (_, d, each) => {
    const path = `<path id="a" d="${d}"/>`
    const more = stepsFor(used(path, 30)) - stepsFor(used(path, 10))
    expect(more).toBeGreaterThanOrEqual(20 * each)

    const reads = countReads()
    expect(readWithin(20 * each, used(path, 100)).reading).toEqual(TOO_SLOW)
    expect(reads('d')).toBeLessThanOrEqual(20)
  })

  it('counts the whole file before it is parsed', () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    expect(readWithin(999, `<!--${'x'.repeat(1_000)}-->`).reading).toEqual(TOO_SLOW)
    expect(parse).not.toHaveBeenCalled()
  })

  it('counts a large style sheet: its text, and a step for each rule kept', () => {
    const count = 5_000
    const sheet = Array.from({ length: count }, (_, i) => `.a${i}{fill:red}`).join('')
    // Once as part of the file and once as a style sheet.
    const expected = 2 * sheet.length + count
    const steps = stepsFor(`<style>${sheet}</style>`)
    expect(steps).toBeGreaterThan(expected)
    expect(steps).toBeLessThan(expected + 200)
    // Stopped before the sheet is taken apart.
    const split = vi.spyOn(String.prototype, 'split')
    expect(readWithin(sheet.length + 500, `<style>${sheet}</style>`).reading).toEqual(TOO_SLOW)
    expect(split).not.toHaveBeenCalledWith('/*')
  })

  it('reads the text of style sheets inside each other once', () => {
    const depth = 50
    const body = `<style>.a{fill:red}${' '.repeat(1_000)}`.repeat(depth) + '</style>'.repeat(depth)
    expect(stepsFor(body)).toBeLessThan(2 * body.length + 1_000)
  })

  it('counts each rule for each element it is on', () => {
    const steps = (rules: number, shapes: number): number =>
      stepsFor(
        `<style>${'.a{fill:red}'.repeat(rules)}</style>${'<rect class="a"/>'.repeat(shapes)}`
      )
    const matches = steps(200, 100) - steps(200, 0) - (steps(0, 100) - steps(0, 0))
    expect(matches).toBeGreaterThanOrEqual(200 * 100 * 10)
  })

  it.each([
    ['attributes', `<g id="a" ${Array.from({ length: 300 }, (_, i) => `a${i}=""`).join(' ')}/>`],
    ['comments', `<g id="a">${'<!---->'.repeat(300)}</g>`],
    [
      'parts of a switch it passes over',
      `<switch id="a">${'<foreignObject/>'.repeat(300)}</switch>`
    ]
  ])('counts the %s of an element each time it is used', (_, element) => {
    const more = stepsFor(used(element, 30)) - stepsFor(used(element, 10))
    expect(more).toBeGreaterThanOrEqual(20 * 300)
  })

  it('refuses a path too long to save or to take in at once', () => {
    const points = Array.from({ length: 130_000 }, (_, i) => `L${i / 1000} ${i % 2}`).join('')
    expect(read(`<path d="M0 0${points}"/>`)).toEqual(TOO_COMPLEX)
    // Few points, since most repeat the one before, but as many commands as can be saved.
    const part = `M0 0L9 0L9 9${'L9 9'.repeat(99_997)}`
    expect(read(`<path d="${part}${part}"/>`)).toEqual(TOO_COMPLEX)
  })
})

describe('what is not applied', () => {
  it('names clipping, style rules it can’t follow and a transform of the whole drawing', () => {
    const { outlines, leftOut, notApplied } = drawing(
      `<style>g .k{fill:none} .a:hover{cursor:pointer} .a{fill:red}</style>${SQUARE.replace('/', ' clip-path="url(#c)"/')}`,
      'width="100mm" height="100mm" viewBox="0 0 100 100" transform="scale(2)"'
    )
    expect(outlines).toHaveLength(1)
    expect(leftOut).toEqual({})
    expect(notApplied).toEqual({ clip: 1, style: 1, transform: 1 })
  })

  it('takes a later rule over an earlier one, declaration by declaration', () => {
    const { outlines } = drawing(`
      <style>.a{fill:none;stroke:red} .b{fill:red} .a{stroke:blue}</style>
      <path class="a b" d="M0 0h10v10"/>`)
    expect(outlines).toHaveLength(1)
  })

  it('turns a group about its transform origin', () => {
    const at = (origin: string): [number, number] => {
      const { outlines } = drawing(
        `<rect width="2" height="2"/><g transform="rotate(180)" transform-origin="${origin}"><rect width="2" height="2"/></g>`
      )
      const [still, turned] = outlines
      return [Math.round(turned.x - still.x), Math.round(turned.y - still.y)]
    }
    expect(at('10 20')).toEqual([18, 38])
    expect(at('50% 10mm')).toEqual([98, 74])
    expect(at('right')).toEqual([198, 98])
    expect(at('top left')).toEqual([-2, -2])
    const lost = drawing(
      '<g transform="rotate(9)" transform-origin="what"><rect width="2" height="2"/></g>'
    )
    expect(lost).toMatchObject({ outlines: [], leftOut: { group: 1 } })
  })

  it('reads a drawing far from its origin', () => {
    const far = 'width="200mm" height="200mm" viewBox="5000000 5000000 200 200"'
    expect(size('<rect x="5000010" y="5000010" width="30" height="40"/>', far)).toEqual([30, 40])
  })
})
