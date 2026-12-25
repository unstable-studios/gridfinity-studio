/**
 * @vitest-environment jsdom
 *
 * Drawings whose outlines are not one path each: lines joined where they meet, and holes that
 * are outlines of their own.
 */
import { describe, expect, it } from 'vitest'
import { joinLines } from '../join-lines'
import { MAX_DRAWING_OUTLINES, type DrawingOutline, type SvgDrawing } from '../svg-drawing'
import { filledArea, flattenPath, parsePath } from '../../../../shared/svg-path'
import * as cad from './cad-svg-files'
import { readSvg } from './read-svg'

/**
 * The time limit, in ms, for the tests that join thousands of lines and count each read of them.
 * They take up to a second when nothing else runs, and ran past the usual 5 s in a busy full run.
 * Only a safety net: what they check is counts, never time.
 */
const SLOW = 60_000

function read(text: string): SvgDrawing {
  const reading = readSvg(text)
  if (!reading.ok) throw new Error(reading.problem)
  return reading.drawing
}

/** A drawing 200 mm wide of bare lines, a unit a mm. */
const lines = (body: string, attributes = 'fill="none" stroke="black"'): SvgDrawing =>
  read(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="200mm" viewBox="0 0 200 200"><g ${attributes}>${body}</g></svg>`
  )

const areaOf = ({ pathData, fillRule }: DrawingOutline): number =>
  filledArea(flattenPath(parsePath(pathData)!, 0.005, 100_000)!, fillRule ?? 'nonzero')

const areas = (drawing: SvgDrawing): number[] => drawing.outlines.map((o) => Math.round(areaOf(o)))

/** Each side of a polygon as a line of its own. */
const sides = (...corners: Array<[number, number]>): string[] =>
  corners.map(([x, y], i) => {
    const [toX, toY] = corners[(i + 1) % corners.length]
    return `<path d="M${x} ${y}L${toX} ${toY}"/>`
  })

const square = (x: number, y: number, size: number): string[] =>
  sides([x, y], [x + size, y], [x + size, y + size], [x, y + size])

describe('files from drawing and CAD programs', () => {
  /** 60 × 40 with 5 mm corners, less a hole 12 across. */
  const PLATE = 60 * 40 - (4 - Math.PI) * 25 - Math.PI * 36

  it.each([
    ['LibreCAD', cad.LIBRECAD, 1, { hidden: 1 }],
    ['Fusion, by SketchToCut', cad.FUSION_SKETCH, 1, { text: 1 }],
    ['Inkscape', cad.INKSCAPE, 1, {}],
    ['Illustrator', cad.ILLUSTRATOR, 1, {}]
  ])('reads a plate with a hole from %s', (_, text, scale, leftOut) => {
    const drawing = read(text)
    expect(drawing.leftOut).toEqual(leftOut)
    expect(drawing.outlines).toHaveLength(1)
    expect(drawing.holes).toBe(1)
    expect(drawing.width).toBeCloseTo(60 * scale, 1)
    expect(drawing.height).toBeCloseTo(40 * scale, 1)
    expect(areaOf(drawing.outlines[0]) / scale ** 2 / PLATE).toBeCloseTo(1, 2)
  })

  it('reads a part, its holes and its pocket from Fusion, by Shaper Origin', () => {
    const drawing = read(cad.SHAPER)
    expect(drawing).toMatchObject({ holes: 2 })
    expect(drawing.leftOut).toEqual({})
    expect(drawing.width).toBeCloseTo(60)
    const [plate, pocket] = drawing.outlines
    expect(drawing.outlines).toHaveLength(2)
    expect(areaOf(plate) / (2400 - (4 - Math.PI) * 25 - 2 * Math.PI * 16)).toBeCloseTo(1, 2)
    expect(areaOf(pocket) / (Math.PI * 16)).toBeCloseTo(1, 2)
  })
})

describe('joining lines', () => {
  it('joins them whatever their order and direction', () => {
    const [a, b, c, d] = square(0, 0, 10)
    const turned = '<path d="M10 10L10 0"/>'
    expect(b).toBe('<path d="M10 0L10 10"/>')
    const drawing = lines(c + a + turned + d)
    expect(areas(drawing)).toEqual([100])
    expect(drawing.leftOut).toEqual({})
    expect(drawing.outlines[0].pathData.match(/M/g)).toHaveLength(1)
  })

  it('keeps curves as curves, drawn either way', () => {
    // Half circles from the same point to the same point.
    const drawing = lines('<path d="M0 10A10 10 0 0 1 20 10"/><path d="M0 10A10 10 0 0 0 20 10"/>')
    expect(drawing.outlines).toHaveLength(1)
    expect(areaOf(drawing.outlines[0]) / (Math.PI * 100)).toBeCloseTo(1, 2)
    expect(drawing.outlines[0].pathData).toContain('C')
  })

  it('joins ends up to 0.05 mm apart, and says how far apart others are', () => {
    const gap = (size: number): SvgDrawing =>
      lines(`<path d="M0 0H10V10H0V5"/><path d="M0 ${5 - size}L0 0"/>`)
    expect(areas(gap(0.04))).toEqual([100])
    expect(gap(0.04).leftOut).toEqual({})
    const open = gap(0.3)
    expect(open.outlines).toEqual([])
    expect(open.leftOut).toEqual({ line: 1 })
    expect(open.closestEnds).toBeCloseTo(0.3)
  })

  it('joins three or more ends that nearly meet', () => {
    // A square whose first corner is 0.01 mm off, and a line that ends beside it.
    const [top, right, bottom] = square(10, 10, 40)
    const left = '<path d="M10 50L10 10.01"/>'
    for (const stray of ['M10.008 10.004L0 0', 'M0 0L9.995 9.995']) {
      const drawing = lines([top, right, bottom, left, `<path d="${stray}"/>`].join(''))
      expect(areas(drawing)).toEqual([1600])
      expect(drawing.leftOut).toEqual({ line: 1 })
    }
    // Two squares side by side, no two of the four ends at each shared corner in one place.
    const offsets = [0, 0.01, 0.02, 0.012]
    const near = (i: number): number => 50 + offsets[i]
    const beside = [
      `M10 10L${near(0)} 10`,
      `M${near(1)} 10L90 10`,
      `M${near(2)} 10L${near(2)} 50`,
      `M90 10V50L${near(1)} 50`,
      `M${near(0)} 50L10 50L10 10`
    ]
    const drawing = lines(beside.map((d) => `<path d="${d}"/>`).join(''))
    expect(drawing.outlines).toHaveLength(2)
    // Each side is within the 0.02 mm the ends are apart.
    for (const area of areas(drawing)) expect(Math.abs(area - 1600)).toBeLessThanOrEqual(1)
  })

  it('joins an end to a corner where others already meet', () => {
    // Its diagonal stops 0.01 mm short of both corners.
    const diagonal = '<path d="M10.01 10.01L49.99 49.99"/>'
    const drawing = lines([...square(10, 10, 40), diagonal].join(''))
    expect(areas(drawing)).toEqual([800, 800])
    expect(drawing.leftOut).toEqual({})
  })

  it('does not join a line shorter than the gap to itself, or a curve to its own points', () => {
    const tiny = Array.from({ length: 200 }, (_, i) => `<path d="M${50 + i / 50} 50h0.02"/>`)
    expect(lines(tiny.join(''))).toMatchObject({ outlines: [], leftOut: { line: 1 } })
    expect(lines('<path d="M5 5h0.03"/>')).toMatchObject({ outlines: [], leftOut: { line: 1 } })
  })

  it('counts lines that meet as one, and closes no outline that is missing a side', () => {
    const [a, b, c] = square(0, 0, 10)
    const drawing = lines(a + b + c + '<path d="M50 50L60 60"/>')
    expect(drawing.outlines).toEqual([])
    expect(drawing.leftOut).toEqual({ line: 2 })
    expect(drawing.closestEnds).toBeCloseTo(10)
  })

  it('counts a line drawn twice once', () => {
    const outline = square(0, 0, 10)
    const drawing = lines([...outline, ...outline, '<path d="M10 10L10 0"/>'].join(''))
    expect(areas(drawing)).toEqual([100])
    expect(drawing.leftOut).toEqual({})
  })

  it('leaves out lines that stray from an outline, and keeps the outline', () => {
    const drawing = lines(square(0, 0, 10).join('') + '<path d="M10 10L20 20"/>')
    expect(areas(drawing)).toEqual([100])
    expect(drawing.leftOut).toEqual({ line: 1 })
  })

  it('makes an outline of each area where lines branch', () => {
    // Cut in two by a line from corner to corner.
    const split = lines(square(0, 0, 10).join('') + '<path d="M0 0L10 10"/>')
    expect(areas(split)).toEqual([50, 50])
    // Two that touch at a corner.
    const touching = lines([...square(0, 0, 10), ...square(10, 10, 20)].join(''))
    expect(areas(touching).sort((a, b) => a - b)).toEqual([100, 400])
    // Two with a line from one to the other.
    const linked = lines(
      [...square(0, 0, 10), ...square(30, 0, 10), '<path d="M10 0L30 0"/>'].join('')
    )
    expect(areas(linked)).toEqual([100, 100])
    expect(linked.leftOut).toEqual({ line: 1 })
  })

  it('tells lines apart that leave a point in the same direction', () => {
    // A slot: its round ends run on from its sides, and a line crosses at each end of them.
    const slot = lines(`
      <path d="M10 0H30"/><path d="M30 10H10"/>
      <path d="M30 0A5 5 0 0 1 30 10"/><path d="M10 10A5 5 0 0 1 10 0"/>
      <path d="M10 0V10"/><path d="M30 0V10"/>`)
    expect(areas(slot).sort((a, b) => a - b)).toEqual([39, 39, 200])
    expect(slot.leftOut).toEqual({})
  })

  it('follows an outline that crosses itself', () => {
    const bowTie = lines(sides([0, 0], [20, 20], [20, 0], [0, 20]).join(''))
    expect(areas(bowTie)).toEqual([200])
  })

  it('keeps the points of a curve drawn in lines shorter than the gap it joins', () => {
    const count = 4000
    const at = (i: number): string => {
      const angle = (2 * Math.PI * i) / count
      return `${(50 + 10 * Math.cos(angle)).toFixed(6)} ${(50 + 10 * Math.sin(angle)).toFixed(6)}`
    }
    const drawing = lines(
      Array.from({ length: count }, (_, i) => `<path d="M${at(i)}L${at((i + 1) % count)}"/>`).join(
        ''
      )
    )
    expect(drawing.outlines).toHaveLength(1)
    expect(areaOf(drawing.outlines[0]) / (Math.PI * 100)).toBeCloseTo(1, 2)
  })

  it('joins lines in black fill, which a line with no color given has', () => {
    const drawing = lines(square(0, 0, 10).join(''), 'stroke="black"')
    expect(areas(drawing)).toEqual([100])
  })

  it('stops at a limit', { timeout: SLOW }, () => {
    const many = (count: number): string =>
      `<path d="${Array.from({ length: count }, (_, i) => `M${i} 0V9`).join('')}"/>`
    expect(() => lines(many(20_001))).toThrow('too-complex')
    expect(lines(many(20_000)).outlines).toEqual([])
  })

  it.each<[string, (i: number, count: number) => string, lines?: number]>([
    // Fewer: each of these is read a thousand times as it is.
    ['between the same two points', (i) => `M0 0C${i} 9 ${i} 9 9 0`, 500],
    ['from one point', (i) => `M0 0L${Math.cos(i) * 99} ${Math.sin(i) * 99}`],
    ['in a chain', (i) => `M${i} 0L${i + 1} 0`],
    ['around one loop', (i, count) => `M${i} ${i % 2}L${(i + 1) % count} ${((i + 1) % count) % 2}`],
    ['in a grid', (i) => `M${i % 50} ${Math.floor(i / 100)}${i % 100 < 50 ? 'h1' : 'v1'}`]
  ])(
    'reads each of many lines %s only so many times',
    { timeout: SLOW },
    (_, line, few = 2_000) => {
      /** How many times the lines are read, for each line, to join this many. */
      const readsEach = (count: number): number => {
        let reads = 0
        const counted = Array.from(
          { length: count },
          (_, i) =>
            new Proxy(parsePath(line(i, count))!, {
              get: (path, key) => {
                reads++
                return Reflect.get(path, key) as unknown
              }
            })
        )
        joinLines(counted)
        return reads / count
      }
      // Four times the lines would be four times the reads each, were every one compared.
      expect(readsEach(few * 4)).toBeLessThan(readsEach(few) * 1.5)
    }
  )
})

describe('holes drawn as outlines of their own', () => {
  const circle = (r: number, paint = ''): string => `<circle cx="50" cy="50" r="${r}" ${paint}/>`
  const ring = (outer: number, inner: number): number =>
    Math.round(Math.PI * (outer ** 2 - inner ** 2))
  const near = (drawing: SvgDrawing, expected: number[]): void => {
    expect(drawing.outlines).toHaveLength(expected.length)
    for (const [i, area] of areas(drawing).entries()) {
      expect(area / expected[i]).toBeCloseTo(1, 1)
    }
  }

  /** One shape, of this area to within the straight sides its curves become. */
  const exactly = (drawing: SvgDrawing, area: number): void => {
    expect(drawing.outlines).toHaveLength(1)
    expect(Math.abs(areaOf(drawing.outlines[0]) - area)).toBeLessThan(0.6)
  }

  it('makes a line inside another a hole, and one inside the hole an outline again', () => {
    const drawing = lines(circle(10) + circle(40) + circle(20))
    near(drawing, [ring(10, 0), ring(40, 20)])
    expect(drawing.holes).toBe(1)
    expect(drawing.outlines.map((outline) => outline.fillRule)).toEqual([undefined, 'evenodd'])
  })

  it('makes white on a color a hole', () => {
    for (const white of [
      ...['white', '#FFF', '#ffffff', '#ffff', '#FFFFFFFF', 'rgb(255, 255, 255)'],
      ...['rgb(255 255 255)', 'rgba(255, 255, 255, 1)', 'rgb(100% 100% 100% / 100%)'],
      ...['hsl(0, 0%, 100%)', 'hsla(120deg 50% 100% / 1)']
    ]) {
      near(lines(circle(40) + circle(20, `fill="${white}"`), 'fill="black"'), [ring(40, 20)])
    }
  })

  it('takes a color as good as white for white', () => {
    for (const white of ['#FEFEFE', '#fafafa', 'rgb(254, 254, 254)', 'rgb(99%, 99%, 99%)']) {
      expect(lines(circle(40) + circle(20, `fill="${white}"`), 'fill="black"').holes).toBe(1)
    }
    for (const color of [
      ...['#eee', '#ffc', '#f0f0f0', 'rgb(254, 254, 200)', 'rgb(90%, 90%, 90%)'],
      ...['#ffffff80', '#fff8', 'rgba(255, 255, 255, 0.5)', 'hsl(60, 100%, 95%)', 'rgb(255 255)']
    ]) {
      expect(lines(circle(40) + circle(20, `fill="${color}"`), 'fill="black"').holes).toBe(0)
    }
  })

  it('makes holes of white in a part that is nearly white', () => {
    const [light, white] = ['fill="#fafafa"', 'fill="#fff"']
    for (const stroke of ['stroke="none"', 'stroke="black"']) {
      near(lines(circle(40, light) + circle(20, white), stroke), [ring(40, 20)])
    }
    // The size of the page, it is still no background.
    const sheet = lines(`<rect width="200" height="200" ${light}/>` + circle(20, white), '')
    exactly(sheet, 200 * 200 - Math.PI * 400)
    expect(sheet.leftOut).toEqual({})
    // It is one when the white is on a part.
    const page = `<rect width="200" height="200" ${light}/>` + circle(40) + circle(20, white)
    expect(lines(page, 'stroke="none"')).toMatchObject({ holes: 1, leftOut: { page: 1 } })
    // On a color it is a hole itself.
    const hole = lines(circle(40) + circle(20, light) + circle(10, white), 'fill="black"')
    near(hole, [ring(40, 20)])
    expect(hole).toMatchObject({ holes: 1, leftOut: { hidden: 1 } })
  })

  it('takes white with a white line around it for white with none', () => {
    const white = 'fill="#fff" stroke="white"'
    const drawing = lines(circle(40) + circle(20, white) + circle(10, white), 'fill="black"')
    near(drawing, [ring(40, 20)])
    const sheet = `<rect width="200" height="200" ${white}/>`
    expect(lines(sheet + circle(20)).leftOut).toEqual({ page: 1 })
  })

  it('cuts white out of every color under it, and counts it once', () => {
    const [red, white] = ['fill="red"', 'fill="white"']
    const drawing = lines(circle(40) + circle(30, red) + circle(10, white), 'fill="black"')
    near(drawing, [ring(40, 10), ring(30, 10)])
    expect(drawing).toMatchObject({ holes: 1, notches: 0 })
    // Not out of one it is drawn under, where nothing shows of it, or where a larger hole is.
    const under = lines(circle(40) + circle(10, white) + circle(30, red), 'fill="black"')
    near(under, [ring(40, 0), ring(30, 0)])
    expect(under).toMatchObject({ holes: 0, leftOut: { hidden: 1 } })
    const within = lines(
      circle(40) + circle(30, white) + circle(20, red) + circle(10, white),
      'fill="black"'
    )
    near(within, [ring(40, 30), ring(20, 10)])
    expect(within.outlines.map(({ fillRule }) => fillRule)).toEqual(['evenodd', 'evenodd'])
    // Out of a color that is drawn over a smaller white one, which is a notch in what is under it.
    const over = lines(
      '<rect x="10" y="10" width="40" height="40"/>' +
        `<rect x="30" y="20" width="40" height="20" ${white}/>` +
        `<rect x="20" y="15" width="40" height="30" ${red}/>` +
        `<rect x="35" y="28" width="10" height="4" ${white}/>`,
      'fill="black"'
    )
    expect(areas(over)).toEqual([1600 - 400, 1200 - 40])
    expect(over).toMatchObject({ holes: 1, notches: 1 })
  })

  it('leaves out a colored shape that white covers', () => {
    const [red, white] = ['fill="red"', 'fill="white"']
    const covered = circle(40) + circle(10, red) + circle(20, white)
    const drawing = lines(covered, 'fill="black"')
    near(drawing, [ring(40, 20)])
    expect(drawing).toMatchObject({ holes: 1, leftOut: { hidden: 1 } })
    // Drawn again on the white, it shows.
    near(lines(covered + circle(10, red), 'fill="black"'), [ring(40, 20), ring(10, 0)])
  })

  describe('leaves nothing out that shows', () => {
    const [red, white] = ['fill="red"', 'fill="white"']
    const none = (body: string): SvgDrawing => lines(body, 'stroke="none"')
    const sheet = (window: string): string =>
      `<path fill-rule="evenodd" ${white} d="M-50-50h300v300h-300z${window}"/>`

    it.each([
      ['a triangle', 'M0 20L20 20L10 0Z', 200],
      ['a square', 'M10 10h20v20h-20z', 400],
      ['a slanted one', 'M10.1 7.3L33.7 12.9L28.3 41.7L3.3 30.1Z', null],
      ['a disc', 'M30 50a20 20 0 1 0 40 0a20 20 0 1 0-40 0z', Math.PI * 400]
    ])('in a window of just its size: %s', (_, shape, area) => {
      const drawing = none(`<path ${red} d="${shape}"/>` + sheet(shape))
      expect(drawing).toMatchObject({ notches: 0 })
      expect(drawing.leftOut).toEqual({})
      // The sheet is over bare paper, where it is a shape of its own.
      expect(drawing.outlines).toHaveLength(2)
      if (area !== null) near(none(`<path ${red} d="${shape}"/>`), [area])
    })

    it('beside white in a window of it', () => {
      const drawing = none(
        `<path fill-rule="evenodd" ${red} d="M0 0h50v50h-50zM10 10h20v20h-20z"/>` +
          `<path ${white} d="M10 30L30 30L30 10Z"/>`
      )
      expect(areas(drawing)).toEqual([2500 - 400, 200])
      expect(drawing).toMatchObject({ holes: 0, notches: 0 })
      expect(drawing.leftOut).toEqual({})
    })

    it('over white with a line around it', () => {
      const drawing = none(circle(10, `${white} stroke="black"`) + circle(30, red))
      near(drawing, [ring(10, 0), ring(30, 0)])
      expect(drawing.leftOut).toEqual({})
    })

    it('beside white it shares an edge with', () => {
      const drawing = none(
        `<path ${red} d="M20 20h20v20h-20z"/><path ${white} d="M40 10h30v40h-30z"/>` +
          `<path ${white} d="M10 40h60v20h-60z"/>`
      )
      expect(areas(drawing)).toEqual([400, 1200, 1200])
      expect(drawing.leftOut).toEqual({})
    })

    it.each([
      ['a fill opacity', `<g ${white} fill-opacity="0.01">`],
      ['one in percent', `<g ${white} fill-opacity="50%">`],
      ['one in a style', `<g ${white} style="fill-opacity:.5">`],
      ['an opacity', `<g ${white} opacity="0.5">`]
    ])('under white with %s', (_, group) => {
      const covered = circle(20, red)
      const drawing = none(`${covered}${group}${circle(40)}${circle(30)}</g>`)
      expect(drawing).toMatchObject({ holes: 0, notches: 0 })
      expect(drawing.leftOut).toEqual({})
      expect(drawing.outlines).toHaveLength(3)
      const notched = none(`${covered}${group}<rect x="50" y="0" width="50" height="100"/></g>`)
      expect(notched).toMatchObject({ notches: 0 })
      expect(notched.leftOut).toEqual({})
    })

    it('but takes the opacity of a group for all of it, and one that is full for none', () => {
      const plate = circle(40, red) + circle(20, white)
      for (const group of ['opacity="0.5"', 'opacity="1"', 'fill-opacity="100%"', 'opacity="x"']) {
        near(none(`<g ${group}>${plate}</g>`), [ring(40, 20)])
      }
      // The same shape, shown twice: one does not hide the other.
      const twice =
        `<defs><circle id="c" cx="50" cy="50" r="20" fill-opacity="0.5"/></defs>` +
        `<use href="#c" ${red}/><use href="#c" ${white} transform="translate(-50 -50) scale(2)"/>`
      expect(none(twice)).toMatchObject({ holes: 0, notches: 0 })
      expect(none(twice).leftOut).toEqual({})
    })

    it('under white that a clip leaves only part of', () => {
      const clip = 'clip-path="url(#c)"'
      const over = `<g ${clip}>${circle(40, white)}</g>`
      expect(none(circle(20, red) + over).leftOut).toEqual({})
      // One clip on both, as Figma puts on every frame, leaves the white over the color.
      const both = none(`<g ${clip}>${circle(20, red)}${circle(40, white)}</g>`)
      expect(both.leftOut).toEqual({ hidden: 1 })
    })

    it('around a colored shape: its line', () => {
      const lined = '<rect x="20" y="20" width="20" height="20" fill="red" stroke="black"/>'
      const cover = `<rect x="20" y="20" width="30" height="30" ${white}/>`
      expect(none(lined + cover)).toMatchObject({ notches: 0 })
      expect(none(lined + cover).leftOut).toEqual({})
      const halves =
        `<rect x="10" y="10" width="20" height="50" ${white}/>` +
        `<rect x="30" y="10" width="20" height="50" ${white}/>`
      expect(areas(none(lined + halves))).toContain(400)
      expect(none(lined.replace('black', 'white') + cover).leftOut).toEqual({ hidden: 1 })
    })
  })

  describe('keeps a white hole that shows', () => {
    const [red, white] = ['fill="red"', 'fill="white"']
    const none = (body: string): SvgDrawing => lines(body, 'stroke="none"')
    const plate = '<rect x="10" y="10" width="80" height="80"/>'
    const defs =
      '<defs><linearGradient id="g"><stop stop-color="red" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="red"/></linearGradient>' +
      '<clipPath id="c"><rect width="20" height="20"/></clipPath></defs>'
    const over = (paint: string): string => `<rect width="100" height="100" ${paint}/>`
    /** The plate with its hole, and the shape over it. */
    const holed = [6400 - ring(20, 0), 10_000]

    it.each([
      ['a hit area', 'fill="white" fill-opacity="0.01"'],
      ['one that is clear', 'fill="white" fill-opacity="0"'],
      ['a tint', 'fill="rgba(255, 0, 0, 0.1)"'],
      ['a tint in hexadecimal', 'fill="#ff000080"'],
      ['a color with an opacity', 'fill="red" opacity="0.5"'],
      ['a color with none', 'fill="transparent"'],
      ['a color that is not known', 'fill="currentColor"'],
      ['a gradient', 'fill="url(#g)"'],
      ['a clipped color', 'fill="red" clip-path="url(#c)"'],
      ['a blended color', 'fill="red" style="mix-blend-mode:multiply"']
    ])('under %s', (_, paint) => {
      const drawing = none(defs + plate + circle(20, white) + over(paint))
      near(drawing, holed)
      expect(drawing).toMatchObject({ holes: 1 })
      expect(drawing.leftOut).toEqual({})
      // The size of the plate, and of the hole.
      const again = none(defs + plate + circle(20, white) + plate.replace('/>', ` ${paint}/>`))
      near(again, [6400 - ring(20, 0)])
      near(none(defs + plate + circle(20, white) + circle(20, paint)), [
        6400 - ring(20, 0),
        ring(20, 0)
      ])
      // With nothing under it, it is one shape and not two.
      near(none(defs + circle(20, white) + circle(20, paint)), [ring(20, 0)])
    })

    it('but not under a solid color, or one in the same see-through or clipped group', () => {
      const both = circle(20, white) + over(red)
      for (const body of [
        plate + both,
        `${defs}<g opacity="0.5">${plate + both}</g>`,
        `${defs}<g clip-path="url(#c)">${plate + both}</g>`
      ]) {
        const drawing = none(body)
        near(drawing, [6400, 10_000])
        expect(drawing.leftOut).toEqual({ hidden: 1 })
      }
    })

    it('in a see-through group that is over another color', () => {
      const group = `<g opacity="0.5">${plate}${circle(20, white)}</g>`
      const drawing = none(over(red) + group)
      near(drawing, [10_000, 6400 - ring(20, 0)])
      expect(drawing).toMatchObject({ holes: 1 })
      // White on that is a hole in both.
      near(none(over(red) + group + circle(18, white)), [10_000 - ring(18, 0), 6400 - ring(20, 0)])
      // Also with the same outline.
      near(none(plate.replace('/>', ` ${red}/>`) + group), [6400, 6400 - ring(20, 0)])
      // Over the edge of the color in the group, that alone is cut.
      const half = `<rect x="50" width="40" height="100" fill="black"/>`
      const notched = none(over(red) + `<g opacity="0.5">${half}${circle(20, white)}</g>`)
      near(notched, [10_000, 4000 - ring(20, 0) / 2])
      // The other color can be the smaller of the two.
      near(none(circle(30, red) + group), [ring(30, 0), 6400 - ring(20, 0)])
    })

    it('along the hole or the edge of another shape', () => {
      const washer = `<path fill-rule="evenodd" ${red} d="M20 50a30 30 0 1 0 60 0a30 30 0 1 0-60 0zM40 50a10 10 0 1 0 20 0a10 10 0 1 0-20 0z"/>`
      const inHole = none(plate + washer + circle(10, white))
      near(inHole, [6400 - ring(10, 0), ring(30, 10)])
      expect(inHole).toMatchObject({ holes: 1 })
      near(none(plate + circle(30, white) + washer), [6400 - ring(30, 0), ring(30, 10)])
      // What is on it stands on its own, and so does a line around both.
      const line = 'fill="none" stroke="black"'
      const lined = washer + circle(10, `${white} stroke="black"`)
      near(none(lined + circle(5, line)), [ring(30, 10), ring(5, 0)])
      const tinted = circle(20, white) + circle(20, `${red} opacity="0.5"`)
      near(none(circle(40, line) + tinted), [ring(40, 0), ring(20, 0)])
      // Along one of the holes of a white shape, it is cut already.
      const two = `<path ${white} d="M20 20h10v10h-10zM60 60h10v10h-10z"/>`
      const again = none(plate + two + `<path ${white} d="M20 20h10v10h-10z"/>`)
      exactly(again, 6400 - 200)
      expect(again).toMatchObject({ holes: 1 })
      expect(again.leftOut).toEqual({})
      // Also when a clip can leave out some of both, and where only it is on another color.
      const clipped = (shapes: string): string =>
        `<clipPath id="c"><circle cx="50" cy="50" r="30"/></clipPath><g clip-path="url(#c)">${shapes}</g>`
      const twice = none(plate + clipped(two + `<path ${white} d="M20 20h10v10h-10z"/>`))
      exactly(twice, 6400 - 200)
      const group = `<g opacity="0.5">${plate}${two}</g><path ${white} d="M20 20h10v10h-10z"/>`
      expect(areas(none(over(red) + group))).toEqual([10_000 - 100, 6400 - 200])
      // With nothing under both, it is none.
      near(none(washer + circle(10, white)), [ring(30, 10)])
      near(none(circle(30, white) + washer), [ring(30, 10)])
    })

    it('between two shapes that are the same, where a clip leaves some of the second', () => {
      const drawing = none(
        defs + plate + circle(20, white) + plate.replace('/>', ' opacity=".5"/>')
      )
      near(drawing, [6400 - ring(20, 0)])
      const twice = none(
        `${defs}${circle(20, white)}${over(`${red} opacity="0.5"`)}` +
          circle(20, `${white} clip-path="url(#c)"`)
      )
      near(twice, [10_000 - ring(20, 0)])
    })

    it('on a color that is between it and a larger white shape', () => {
      const page = `<rect x="5" y="5" width="90" height="90" ${white}/>`
      const drawing = none(page + over(`${red} opacity="0.5"`) + circle(20, white))
      near(drawing, [8100, 10_000 - ring(20, 0)])
      expect(drawing).toMatchObject({ holes: 1 })
      // Also where it runs over a hole in that.
      const holed = page.replace(
        /<rect.*/,
        `<path fill-rule="evenodd" ${white} d="M5 5h90v90h-90zM45 60h10v20h-10z"/>`
      )
      near(none(holed + over(`${red} opacity="0.5"`) + circle(20, white)), [
        8100 - 200,
        10_000 - ring(20, 0)
      ])
    })

    it('in the color it shares a clip with, and not in one that the clip can leave', () => {
      const group = `<g clip-path="url(#c)">${over(red)}${circle(20, white)}</g>`
      near(none(defs + plate + group), [6400, 10_000 - ring(20, 0)])
    })

    it('under a tint of the outline of a color that another color hides', () => {
      const tint = plate.replace('/>', ` ${red} opacity="0.5"/>`)
      const drawing = none(plate + over('fill="black"') + circle(20, white) + tint)
      near(drawing, [6400, 10_000 - ring(20, 0)])
    })

    it('and a tint past the edge that white cuts of the same outline', () => {
      const cover = `<rect x="50" y="0" width="50" height="100" ${white}/>`
      const tint = plate.replace('/>', ` ${red} opacity="0.5"/>`)
      expect(areas(none(plate + cover + tint))).toEqual([3200, 6400])
    })

    it('and a tint in a window over a hole of the same outline', () => {
      const disc = 'M30 50a20 20 0 1 0 40 0a20 20 0 1 0 -40 0z'
      const tint = plate.replace('/>', ` ${red} opacity="0.5"/>`)
      const page = `<path fill-rule="evenodd" ${white} d="M0 0h100v100h-100z${disc}"/>`
      near(none(plate + circle(20, white) + tint + page), [ring(20, 0)])
    })

    it('and the color a clipped white shape of the same outline leaves', () => {
      near(none(defs + circle(20, red) + circle(20, `${white} clip-path="url(#c)"`)), [ring(20, 0)])
    })

    it('and the color around a hole that a clipped white shape is drawn over the edge of', () => {
      const cover = `<rect x="45" y="45" width="35" height="10" ${white}`
      const holed = '<path fill-rule="evenodd" d="M10 10h80v80h-80zM40 40v20h20v-20z"/>'
      near(none(holed + cover + '/>'), [6400 - 400 - 200])
      expect(areas(none(defs + holed + cover + ' clip-path="url(#c)"/>'))[0]).toBe(6000)
    })

    it('and a tint of the outline of a faint white sheet', () => {
      const sheet = over(`${white} fill-opacity="0.01"`) + circle(20, white)
      const tint = over(`${red} opacity="0.9"`)
      const spot = '<circle cx="10" cy="10" r="5" fill="black"/>'
      const drawing = none(`${spot}<g opacity="0.3">${sheet}${tint}</g>`)
      expect(Math.max(...areas(drawing))).toBeCloseTo(10_000)
    })

    it.each([
      'fill="transparent"',
      'fill="rgba(0, 0, 0, 0)"',
      'fill="#0000"',
      'fill="red" fill-opacity="0"',
      'fill="red" opacity="0"'
    ])('but not in a tint of the outline of one that doesn’t show under it: %s', (clear) => {
      const tint = over(`${red} opacity="0.9"`)
      const dot = ring(20, 0)
      near(none(over(clear) + circle(20, white) + tint), [10_000, dot])
      // One that can show is one shape with the tint, and so are two that don’t.
      const fading = '<rect width="100" height="100" fill="url(#g)"/>'
      near(none(defs + fading + circle(20, white) + tint), [10_000 - dot])
      near(none(over(clear) + circle(20, white) + over(clear)), [10_000 - dot])
    })

    it('but in no color that white in the same see-through group hides', () => {
      const group = over('fill="black"') + over(white) + circle(20, white)
      near(none(`${over(red)}<g opacity="0.3">${group}</g>`), [10_000, ring(20, 0)])
    })

    it('in the color drawn again in a see-through group, not in the one under the group', () => {
      const again = over('fill="black"') + circle(20, white) + over('fill="black" opacity="0.5"')
      const group = `${again}<rect x="5" y="5" width="10" height="10" ${white}/>`
      const holes = ring(20, 0) + 100
      near(none(`${over(red)}<g opacity="0.3">${group}</g>`), [10_000, 10_000 - holes])
    })
  })

  describe('with a viewport inside the drawing', () => {
    const [red, white] = ['fill="red"', 'fill="white"']
    const none = (body: string): SvgDrawing => lines(body, 'stroke="none"')
    const nested = (body: string, attributes = ''): string =>
      `<svg width="100" height="50" ${attributes}>${body}</svg>`
    const symbol = (body: string, attributes = ''): string =>
      `<symbol id="s" ${attributes}>${body}</symbol><use href="#s" width="100" height="50"/>`

    it.each([
      ['a nested one', nested],
      ['a symbol', symbol]
    ])('takes a shape in it for clipped: %s', (_, inside) => {
      const [covered, cover] = [circle(20, red), circle(40, white)]
      expect(none(covered + inside(cover)).leftOut).toEqual({})
      expect(none(covered + inside(cover))).toMatchObject({ notApplied: {} })
      for (const shown of ['overflow="visible"', 'style="overflow:visible"']) {
        expect(none(covered + inside(cover, shown)).leftOut).toEqual({ hidden: 1 })
      }
      expect(none(inside(covered + cover)).leftOut).toEqual({ hidden: 1 })
      const plate = '<rect x="10" y="10" width="80" height="80"/>'
      near(none(plate + circle(20, white) + inside(circle(45, red))), [
        6400 - ring(20, 0),
        ring(45, 0)
      ])
    })
  })

  it('reads a color of any length in one pass', () => {
    const color = `rgb(${' '.repeat(300_000)}1`
    expect(lines(circle(20, `fill="${color}"`), '').outlines).toHaveLength(1)
  })

  describe('over a hole in the path of the outline', () => {
    const plate =
      '<path fill-rule="evenodd" d="M10 10h80v80h-80zM40 50a10 10 0 1 0 20 0a10 10 0 1 0-20 0z"/>'
    // From the middle of the hole out past it, and what of it is in the hole.
    const slot = '<rect x="50" y="45" width="30" height="10"/>'
    const shared = 5 * Math.sqrt(10 ** 2 - 5 ** 2) + 10 ** 2 * Math.asin(5 / 10)

    it.each([
      ['white', 'fill="black"', 'fill="white"'],
      ['lines', 'fill="none" stroke="black"', '']
    ])('leaves standing what either covers, in %s', (_, body, hole) => {
      const over = `<g ${hole}>`
      const larger = lines(plate + over + circle(20) + '</g>', body)
      exactly(larger, 6400 - Math.PI * 400)
      expect(larger).toMatchObject({ holes: 1, notches: 0 })
      expect(larger.leftOut).toEqual({})
      const across = lines(plate + over + slot + '</g>', body)
      exactly(across, 6400 - Math.PI * 100 - 300 + shared)
      expect(across).toMatchObject({ holes: 1, notches: 0 })
      expect(across.leftOut).toEqual({})
      // A hole larger than what is left around it, and a larger one over that.
      const frame =
        '<path fill-rule="evenodd" d="M10 10h80v80h-80zM15 15h70v70h-70z"/>' +
        `${over}<rect x="14" y="14" width="72" height="72"/></g>`
      exactly(lines(frame, body), 6400 - 72 * 72)
    })

    it('keeps a line inside the hole, and one on an island in it, as they were', () => {
      const inside = lines(plate + circle(5))
      near(inside, [6400 - ring(10, 0), ring(5, 0)])
      const island =
        '<path fill-rule="evenodd" d="M10 10h80v80h-80zM20 20h60v60h-60zM40 40h20v20h-20z"/>'
      const drawing = lines(island + '<rect x="50" y="45" width="20" height="10"/>')
      expect(areas(drawing)).toEqual([6400 - 3600 + 400, 200])
      expect(drawing.holes).toBe(0)
    })

    it('cuts white over the hole of a white hole, and keeps color that shows through one', () => {
      const [white, red] = ['fill="white"', 'fill="red"']
      const filled = (body: string): SvgDrawing => lines(body, 'fill="black"')
      const sheet = '<rect x="5" y="5" width="90" height="90"/>'
      const over = filled(sheet + `<g ${white}>${plate}${circle(20)}</g>`)
      exactly(over, 8100 - 6400)
      expect(over).toMatchObject({ holes: 2 })
      expect(over.leftOut).toEqual({})
      const through = filled(circle(20, red) + `<g ${white}>${plate}</g>`)
      exactly(through, Math.PI * 100)
      expect(through.leftOut).toEqual({})
    })

    it('leaves one beside the hole a curve', () => {
      const drawing = lines(plate + '<circle cx="25" cy="25" r="5"/>')
      expect(drawing.holes).toBe(1)
      expect(drawing.outlines[0]).toMatchObject({ fillRule: 'evenodd' })
    })
  })

  it('makes no pocket of white in a white hole, where nothing shows of it', () => {
    const white = 'fill="white"'
    const drawing = lines(circle(40) + circle(20, white) + circle(10, white), 'fill="black"')
    near(drawing, [ring(40, 20)])
    expect(drawing).toMatchObject({ holes: 1, leftOut: { hidden: 1 } })
    // A line around it shows, and so does a color on it.
    const lined = `${white} stroke="black"`
    near(lines(circle(40) + circle(20, white) + circle(10, lined), 'fill="black"'), [
      ring(40, 20),
      ring(10, 0)
    ])
    near(lines(circle(40) + circle(20, white) + circle(10, white) + circle(5), 'fill="black"'), [
      ring(40, 20),
      ring(5, 0)
    ])
  })

  describe('white over an edge', () => {
    const rect = (x: number, y: number, w: number, h: number, paint = 'fill="white"'): string =>
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${paint}/>`
    const plate = rect(10, 10, 80, 80, '')
    const filled = (body: string): SvgDrawing => lines(body, 'fill="black"')

    it('cuts a notch', () => {
      const drawing = filled(plate + rect(70, 40, 40, 20))
      exactly(drawing, 6400 - 400)
      expect(drawing).toMatchObject({ holes: 0, notches: 1, width: 80, height: 80 })
      expect(drawing.leftOut).toEqual({})
      // The place is that of what is left.
      const end = filled(plate + rect(70, 0, 40, 100))
      exactly(end, 60 * 80)
      expect(end.width).toBeCloseTo(60)
    })

    it('cuts one with sides along those of the plate', () => {
      exactly(filled(plate + rect(10, 60, 80, 40)), 80 * 50)
      exactly(filled(plate + rect(70, 10, 40, 80)), 60 * 80)
    })

    it('cuts it with the holes, one of which it runs into', () => {
      const drawing = filled(plate + rect(30, 30, 20, 20) + rect(40, 40, 60, 10))
      exactly(drawing, 6400 - 400 - 400)
      expect(drawing).toMatchObject({ holes: 1, notches: 1 })
    })

    it('cuts what is over two of them out of both', () => {
      const drawing = filled(
        rect(10, 10, 40, 40, '') + rect(60, 10, 40, 40, '') + rect(40, 20, 30, 10)
      )
      expect(areas(drawing)).toEqual([1500, 1500])
      expect(drawing.notches).toBe(1)
    })

    it('leaves a plate in two pieces as one shape', () => {
      const drawing = filled(plate + rect(0, 40, 100, 20))
      exactly(drawing, 80 * 60)
    })

    it('counts one that is a hole in what is around it as that', () => {
      const detail = rect(20, 20, 20, 20, 'fill="red"')
      const drawing = filled(plate + detail + rect(30, 25, 30, 10))
      expect(areas(drawing)).toEqual([6400 - 300, 400 - 100])
      expect(drawing).toMatchObject({ holes: 1, notches: 0 })
    })

    it('cuts nothing out of what is drawn over it, only touches it or is a line', () => {
      for (const body of [
        rect(70, 40, 40, 20) + plate,
        plate + rect(90, 40, 40, 20),
        rect(10, 10, 80, 80, 'fill="none" stroke="black"') + rect(70, 40, 40, 20)
      ]) {
        const drawing = filled(body)
        expect(drawing.notches).toBe(0)
        expect(areas(drawing).sort()).toEqual([6400, 800])
      }
    })
  })

  it('does not take a detail, or what is on a white page, for a hole', () => {
    const detail = lines(circle(40, 'fill="red"') + circle(20) + circle(10, 'fill="blue"'))
    expect(detail).toMatchObject({ holes: 0 })
    expect(detail.outlines).toHaveLength(3)
    const sheet = '<rect x="5" y="5" width="190" height="190" fill="white" stroke="none"/>'
    const page = lines(sheet + circle(20))
    expect(page).toMatchObject({ holes: 0 })
    expect(page.leftOut).toEqual({})
    expect(page.outlines).toHaveLength(2)
  })

  describe('on a white background', () => {
    const page = '<rect width="200" height="200" fill="white" stroke="none"/>'

    it('leaves the background out', () => {
      const drawing = lines(page + circle(40) + circle(20))
      near(drawing, [ring(40, 20)])
      expect(drawing).toMatchObject({ holes: 1, leftOut: { page: 1 } })
      expect(drawing.width).toBeCloseTo(80, 1)
      const joined = lines(page + square(10, 10, 20).join(''))
      expect(areas(joined)).toEqual([400])
      expect(joined.leftOut).toEqual({ page: 1 })
    })

    it('leaves it out of a file as Figma writes it', () => {
      const drawing = read(
        `<svg width="378" height="378" viewBox="0 0 378 378" fill="none" xmlns="http://www.w3.org/2000/svg"><g clip-path="url(#clip0_1_2)"><rect width="378" height="378" fill="white"/><circle cx="100" cy="100" r="50" fill="#D9D9D9"/></g><defs><clipPath id="clip0_1_2"><rect width="378" height="378" fill="white"/></clipPath></defs></svg>`
      )
      expect(drawing.outlines).toHaveLength(1)
      expect(drawing.leftOut).toEqual({ page: 1 })
    })

    it.each([
      ['nearly white', '<rect width="200" height="200" fill="#FEFEFE"/>', 1],
      [
        '0.1 mm short of the page',
        '<rect x=".05" y=".05" width="199.9" height="199.9" fill="white"/>',
        1
      ],
      ['two sheets', '<rect width="200" height="200" fill="white"/>'.repeat(2), 2]
    ])('leaves it out when it is %s', (_, sheet, count) => {
      const drawing = lines(sheet + circle(40) + circle(20), 'stroke="none"')
      expect(drawing.leftOut).toEqual({ page: count })
      expect(drawing.width).toBeCloseTo(80, 1)
    })

    it.each<[string, string, count: number]>([
      ['is all there is', page, 1],
      ['has only an open line on it', page + '<path d="M9 9H50"/>', 1],
      ['is on top of another shape', circle(20) + page, 2],
      ['is on top of a line', square(10, 10, 20).join('') + page, 2],
      [
        'does not reach an edge',
        '<rect width="199" height="200" fill="white" stroke="none"/>' + circle(20),
        2
      ],
      [
        'has round corners',
        '<rect width="200" height="200" rx="9" fill="white" stroke="none"/>' + circle(20),
        2
      ],
      [
        'has a hole',
        '<path fill-rule="evenodd" fill="white" stroke="none" d="M0 0h200v200h-200zM5 5h9v9h-9z"/>' +
          circle(20),
        2
      ],
      ['has a line around it', '<rect width="200" height="200" fill="white"/>' + circle(20), 1],
      ['is not white', '<rect width="200" height="200" fill="#eee" stroke="none"/>' + circle(20), 2]
    ])('keeps a page that %s', (_, body, count) => {
      const drawing = lines(body)
      expect(drawing.leftOut.page).toBeUndefined()
      expect(drawing.outlines).toHaveLength(count)
    })

    it('keeps it when nothing is on the page, or the page has no size', () => {
      const beside = lines(page + '<circle cx="250" cy="50" r="20"/>')
      expect(beside.outlines).toHaveLength(2)
      const unsized = read(
        `<svg xmlns="http://www.w3.org/2000/svg"><rect width="200" height="200" fill="white"/>${circle(20)}</svg>`
      )
      expect(unsized.outlines).toHaveLength(2)
    })
  })

  it('leaves outlines that cross or touch from outside as they are', () => {
    const across = '<rect x="40" y="40" width="40" height="20"/>'
    const beside =
      '<rect x="10" y="10" width="10" height="10"/><rect x="20" y="10" width="10" height="10"/>'
    for (const body of [circle(20) + across, beside]) {
      const drawing = lines(body)
      expect(drawing.holes).toBe(0)
      expect(drawing.outlines).toHaveLength(2)
    }
  })

  it('makes a hole of one that touches the edge from inside', () => {
    const drawing = lines(
      '<rect x="10" y="10" width="40" height="40"/><rect x="10" y="20" width="10" height="10"/>'
    )
    expect(drawing.holes).toBe(1)
    expect(areas(drawing)).toEqual([1500])
  })

  it('goes by what is filled, not by the outside', () => {
    // A washer in one path, and a disc in the middle of its hole.
    const washer =
      '<path d="M10 50a40 40 0 1 0 80 0a40 40 0 1 0-80 0M20 50a30 30 0 1 1 60 0a30 30 0 1 1-60 0z"/>'
    const drawing = lines(washer + circle(10))
    expect(drawing.holes).toBe(0)
    expect(drawing.outlines).toHaveLength(2)
  })

  describe('drawn twice', () => {
    const plate = '<rect x="10" y="10" width="80" height="80"/>'
    // The same circle from another point, the other way round, in two arcs.
    const again = '<path d="M50 30A20 20 0 0 0 50 70A20 20 0 0 0 50 30Z"/>'
    const drawings: Array<[string, SvgDrawing]> = [
      ['a hole', lines(plate + circle(20) + circle(20))],
      ['a hole, three times', lines(plate + circle(20) + circle(20) + circle(20))],
      ['the outside', lines(plate + plate + circle(20))],
      ['both', lines(plate + circle(20) + circle(20) + plate)],
      ['a hole, drawn another way', lines(plate + circle(20) + again)],
      [
        'a hole, 0.03 mm away',
        lines(plate + circle(20) + circle(20, 'transform="translate(.03)"'))
      ],
      ['a hole, in lines', lines(plate + square(30, 30, 35.45).join('').repeat(2))],
      ['a white hole', lines(plate + circle(20, 'fill="white"').repeat(2), 'fill="black"')],
      [
        'a white hole with a line',
        lines(
          plate + circle(20, 'fill="white"') + circle(20, 'fill="none" stroke="red"'),
          'fill="black"'
        )
      ],
      [
        'a filled plate and its line',
        lines(
          plate + `<g fill="none" stroke="red">${plate}</g>` + circle(20, 'fill="white"'),
          'fill="black"'
        )
      ],
      [
        'the hole of a path with one',
        lines(
          '<path fill-rule="evenodd" d="M10 10h80v80h-80zM30 50a20 20 0 1 0 40 0a20 20 0 1 0-40 0z"/>' +
            circle(20)
        )
      ],
      [
        'the outside of a path with a hole',
        lines(
          '<path fill-rule="evenodd" d="M10 10h80v80h-80zM30 50a20 20 0 1 0 40 0a20 20 0 1 0-40 0z"/>' +
            plate
        )
      ]
    ]

    it.each(drawings)('reads %s once', (_, drawing) => {
      near(drawing, [6400 - ring(20, 0)])
      expect(drawing.leftOut).toEqual({})
    })

    it('counts the holes that are left', () => {
      expect(lines(plate + circle(20) + circle(20)).holes).toBe(1)
      expect(lines(plate + plate + circle(20) + circle(10) + circle(10)).holes).toBe(1)
    })

    it('keeps two that are only close', () => {
      const drawing = lines(circle(20) + circle(20.2))
      expect(drawing.outlines).toHaveLength(1)
      expect(drawing.holes).toBe(1)
    })
  })

  it('cuts holes that overlap as one, with what they share', () => {
    const plate = '<rect x="10" y="10" width="80" height="80"/>'
    // From the middle of the circle out past it.
    const slot = '<rect x="50" y="45" width="35" height="10"/>'
    const drawing = lines(plate + circle(20) + slot)
    // What of the slot is in the circle: from its middle to its edge, 5 mm to either side.
    const shared = 5 * Math.sqrt(20 ** 2 - 5 ** 2) + 20 ** 2 * Math.asin(5 / 20)
    exactly(drawing, 6400 - Math.PI * 400 - 350 + shared)
    expect(drawing).toMatchObject({ holes: 2 })
    expect(drawing.leftOut).toEqual({})
    // Sides along each other, with none that cross.
    const [a, b] = [20, 40].map((x) => `<rect x="${x}" y="20" width="30" height="20"/>`)
    const along = lines(plate + a + b)
    exactly(along, 6400 - 50 * 20)
    expect(along).toMatchObject({ holes: 2 })
    expect(along.leftOut).toEqual({})
    // Only touching, they are two holes.
    const [c, d] = [20, 50].map((x) => `<rect x="${x}" y="20" width="30" height="20"/>`)
    expect(lines(plate + c + d)).toMatchObject({ holes: 2 })
    expect(lines(plate + c + d).leftOut).toEqual({})
  })

  describe('that cross themselves', () => {
    const plate = '<rect x="10" y="10" width="80" height="80"/>'
    /** Five points, drawn in one line that crosses itself around the middle. */
    const star = (paint = ''): string => {
      const points = Array.from({ length: 5 }, (_, i) => {
        const angle = (i * 4 * Math.PI) / 5
        return `${50 + 20 * Math.sin(angle)},${50 - 20 * Math.cos(angle)}`
      })
      return `<polygon points="${points.join(' ')}" ${paint}/>`
    }

    it('leaves the middle of a hole standing, as it is drawn', () => {
      const [{ pathData }] = lines(star()).outlines
      const whole = filledArea(flattenPath(parsePath(pathData)!, 0.005, 100_000)!, 'nonzero')
      for (const drawing of [
        lines(plate + star()),
        lines(plate + star('fill="white"'), 'fill="black"')
      ]) {
        exactly(drawing, 6400 - whole)
        expect(drawing).toMatchObject({ holes: 1 })
        expect(drawing.leftOut).toEqual({})
      }
    })

    it('keeps one whose middle is cut in the file', () => {
      const drawing = lines(plate + star('fill-rule="evenodd"'))
      expect(drawing).toMatchObject({ holes: 1 })
      expect(drawing.leftOut).toEqual({})
      const [{ pathData }] = lines(star('fill-rule="evenodd"')).outlines
      const cut = filledArea(flattenPath(parsePath(pathData)!, 0.005, 100_000)!, 'evenodd')
      near(drawing, [6400 - cut])
    })

    it('keeps one that crosses itself and covers nothing twice', () => {
      const eight = lines(plate + '<path d="M30 30L70 70L70 30L30 70z"/>')
      expect(eight).toMatchObject({ holes: 1 })
      expect(eight.leftOut).toEqual({})
      near(eight, [6400 - 800])
    })

    it('cuts a hole where an outline overlaps itself', () => {
      // Two squares in one path, 40 mm of each in the other, and the hole where they overlap.
      const body = '<path d="M10 10h60v60h-60zM30 30h60v60h-60z"/>'
      const drawing = lines(body + circle(5))
      expect(drawing).toMatchObject({ holes: 1 })
      expect(drawing.leftOut).toEqual({})
      exactly(drawing, 2 * 3600 - 1600 - Math.PI * 25)
    })

    it('finds a small overlap in an outline of many corners', () => {
      // A disc of 3,000 corners, with a loop 2 mm across that is gone around twice.
      const around = (n: number, r: number, turns: number, cx: number): string =>
        Array.from({ length: n }, (_, i) => {
          const angle = (i / n) * 2 * Math.PI * turns
          return `${cx + r * Math.sin(angle)} ${50 - r * Math.cos(angle)}`
        }).join('L')
      const disc = `<path d="M${around(3_000, 40, 1, 50)}zM${around(60, 1, 2, 89.5)}z"/>`
      const drawing = lines(disc + circle(5))
      expect(drawing.holes).toBe(1)
      // What of the loop is past the disc is kept. By the even-odd rule it would be left out.
      const past = areaOf(drawing.outlines[0]) - Math.PI * (40 ** 2 - 5 ** 2)
      expect(past).toBeCloseTo(Math.acos(0.5) - 0.5 * Math.sqrt(0.75), 0)
      expect(past).toBeGreaterThan(0.3)
    })

    it('does not mind an end that runs past the start', () => {
      const overrun = '<path d="M10 10H90V90H10V10.01L10.01 10H30"/>'
      expect(lines(overrun + circle(20), 'fill="black"').leftOut).toEqual({})
      const holed = lines(overrun + circle(20, 'fill="white"'), 'fill="black"')
      expect(holed.holes).toBe(1)
      expect(holed.leftOut).toEqual({})
    })
  })

  it('counts a plate with many holes as one shape', () => {
    const holes = Array.from(
      { length: MAX_DRAWING_OUTLINES + 100 },
      (_, i) =>
        `<rect x="${5 + (i % 30) * 5}" y="${5 + Math.floor(i / 30) * 5}" width="2" height="2"/>`
    )
    const drawing = lines('<rect width="180" height="180"/>' + holes.join(''))
    expect(drawing.outlines).toHaveLength(1)
    expect(drawing.holes).toBe(MAX_DRAWING_OUTLINES + 100)
  })
})
