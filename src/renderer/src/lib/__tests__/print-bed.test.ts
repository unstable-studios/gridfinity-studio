import { describe, expect, it } from 'vitest'
import {
  BED_SIDE_LIMITS,
  PRINTERS,
  bedSizeText,
  binFootprint,
  binTooBig,
  clearAreas,
  fitsBed,
  isUsableBed,
  loadBedChoice,
  saveBedChoice,
  tooBigBinIds,
  noPlateText,
  tooBigPiecesText,
  tooBigText
} from '../print-bed'

function memoryStore(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  keys: () => string[]
} {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    keys: () => [...items.keys()]
  }
}

const standard = { baseUnit: 42, tolerance: 0.25 }
/** A bed whose printer needs the front-left corner. */
const cornered = { width: 256, depth: 256, excluded: { width: 18, depth: 28 } }

describe('PRINTERS', () => {
  it('lists each printer once, with a bed that can be used', () => {
    expect(new Set(PRINTERS.map((printer) => printer.id)).size).toBe(PRINTERS.length)
    expect(new Set(PRINTERS.map((printer) => printer.name)).size).toBe(PRINTERS.length)
    for (const printer of PRINTERS) expect(isUsableBed(printer.bed), printer.name).toBe(true)
  })
})

describe('isUsableBed', () => {
  it('takes a bed with two sides inside the limits', () => {
    expect(isUsableBed({ width: 256, depth: 256 })).toBe(true)
    expect(isUsableBed({ width: BED_SIDE_LIMITS.min, depth: BED_SIDE_LIMITS.max })).toBe(true)
  })

  it('refuses a bed that is too small, too large, or not a size', () => {
    expect(isUsableBed({ width: BED_SIDE_LIMITS.min - 1, depth: 200 })).toBe(false)
    expect(isUsableBed({ width: 200, depth: BED_SIDE_LIMITS.max + 1 })).toBe(false)
    expect(isUsableBed({ width: NaN, depth: 200 })).toBe(false)
    expect(isUsableBed({ width: '200', depth: 200 })).toBe(false)
    expect(isUsableBed({ width: 200 })).toBe(false)
    expect(isUsableBed(null)).toBe(false)
    expect(isUsableBed('256x256')).toBe(false)
  })
})

describe('loadBedChoice and saveBedChoice', () => {
  const stored = (value: string): ReturnType<typeof memoryStore> =>
    memoryStore({ 'gfstudio:printBed': value })

  it('has no bed until one is saved', () => {
    expect(loadBedChoice(memoryStore())).toBeNull()
  })

  it('gives back the printer that was chosen, not another with the same bed', () => {
    // The A1 mini and the MINI+ both have a 180 mm bed.
    const store = memoryStore()
    saveBedChoice({ bed: { width: 180, depth: 180 }, printer: 'prusa-mini' }, store)
    expect(loadBedChoice(store)).toEqual({
      bed: { width: 180, depth: 180 },
      printer: 'prusa-mini'
    })
  })

  it('keeps a typed-in size as that, even one a listed printer has', () => {
    const store = memoryStore()
    saveBedChoice({ bed: { width: 220, depth: 220 }, printer: null }, store)
    expect(loadBedChoice(store)).toEqual({ bed: { width: 220, depth: 220 }, printer: null })
  })

  it('gives back the excluded corner of a listed printer, and none for a typed-in size', () => {
    const store = memoryStore()
    const listed = PRINTERS.find((printer) => printer.bed.excluded)!
    saveBedChoice({ bed: listed.bed, printer: listed.id }, store)
    expect(loadBedChoice(store)).toEqual({ bed: listed.bed, printer: listed.id })
    const { width, depth } = listed.bed
    saveBedChoice({ bed: { width, depth }, printer: null }, store)
    expect(loadBedChoice(store)).toEqual({ bed: { width, depth }, printer: null })
  })

  it('gives who had chosen the A1, P1 and X1 as one printer the bed that is safe on each', () => {
    const store = memoryStore()
    const saved = { width: 256, depth: 256, printer: 'bambu-a1-p1-x1' }
    store.setItem('gfstudio:printBed', JSON.stringify(saved))
    const choice = loadBedChoice(store)
    expect(choice?.printer).toBe('bambu-a1-p1-x1')
    expect(choice?.bed).toEqual(cornered)
    expect(PRINTERS.find(({ id }) => id === choice?.printer)?.name).toBe('Bambu Lab P1, X1')
  })

  it('forgets the bed when none is saved over it', () => {
    const store = memoryStore()
    saveBedChoice({ bed: { width: 250, depth: 210 }, printer: 'prusa-mk4s' }, store)
    saveBedChoice(null, store)
    expect(loadBedChoice(store)).toBeNull()
    expect(store.keys()).toEqual([])
  })

  it('has no bed when what is stored is damaged or unsound', () => {
    expect(loadBedChoice(stored('not json'))).toBeNull()
    expect(loadBedChoice(stored('{"width":1,"depth":1}'))).toBeNull()
    expect(loadBedChoice(stored('[256,256]'))).toBeNull()
  })

  it('keeps the size and drops a printer that is not listed or has another bed', () => {
    const size = { bed: { width: 256, depth: 256 }, printer: null }
    expect(loadBedChoice(stored('{"width":256,"depth":256}'))).toEqual(size)
    expect(loadBedChoice(stored('{"width":256,"depth":256,"printer":"gone"}'))).toEqual(size)
    expect(loadBedChoice(stored('{"width":256,"depth":256,"printer":"prusa-xl"}'))).toEqual(size)
  })
})

describe('binFootprint', () => {
  it('is the grid size less the gap on each side', () => {
    expect(binFootprint({ widthUnits: 1, depthUnits: 1 }, standard)).toEqual({
      width: 41.5,
      depth: 41.5
    })
    expect(binFootprint({ widthUnits: 5, depthUnits: 2 }, standard)).toEqual({
      width: 209.5,
      depth: 83.5
    })
  })

  it('follows the base unit and tolerance of the project', () => {
    expect(
      binFootprint({ widthUnits: 2, depthUnits: 1 }, { baseUnit: 50, tolerance: 0.5 })
    ).toEqual({ width: 99, depth: 49 })
  })
})

describe('fitsBed', () => {
  const bed = { width: 250, depth: 210 }

  it('fits something no bigger than the bed', () => {
    expect(fitsBed({ width: 250, depth: 210 }, bed)).toBe(true)
    expect(fitsBed({ width: 100, depth: 100 }, bed)).toBe(true)
  })

  it('fits something that only fits turned a quarter turn', () => {
    expect(fitsBed({ width: 210, depth: 250 }, bed)).toBe(true)
    expect(fitsBed({ width: 100, depth: 240 }, bed)).toBe(true)
  })

  it('fits something long and narrow from corner to corner', () => {
    // The diagonal of a 180 mm square is 254.6 mm.
    const square = { width: 180, depth: 180 }
    expect(fitsBed({ width: 250, depth: 1 }, square)).toBe(true)
    expect(fitsBed({ width: 1, depth: 250 }, square)).toBe(true)
    expect(fitsBed({ width: 209.5, depth: 41.5 }, square)).toBe(true)
  })

  it('does not fit something too wide to lie at any angle', () => {
    const square = { width: 180, depth: 180 }
    // At 45 degrees a rectangle needs (long + short) / sqrt(2) of a square bed.
    expect(fitsBed({ width: 209.5, depth: 83.5 }, square)).toBe(false)
    expect(fitsBed({ width: 255, depth: 1 }, square)).toBe(false)
    expect(fitsBed({ width: 181, depth: 181 }, square)).toBe(false)
  })

  it('agrees with the 45 degree rule on a square bed', () => {
    const square = { width: 100, depth: 100 }
    // Longer than the bed, it fits a square exactly when long + short is at most 141.42.
    expect(fitsBed({ width: 120, depth: 21 }, square)).toBe(true)
    expect(fitsBed({ width: 120, depth: 22 }, square)).toBe(false)
  })
})

describe('a bed with an excluded corner', () => {
  it('is clear beside the corner and behind it', () => {
    expect(clearAreas(cornered)).toEqual([
      { width: 238, depth: 256 },
      { width: 256, depth: 228 }
    ])
    expect(clearAreas({ width: 256, depth: 256 })).toEqual([{ width: 256, depth: 256 }])
  })

  it('takes a bin beside the corner or behind it, and none that must reach into it', () => {
    // 6 units are 251.5 mm: too wide to stand beside the corner, too deep to lie behind it.
    const six = { widthUnits: 6, depthUnits: 6 }
    expect(binTooBig(six, standard, cornered)).toBe(true)
    expect(binTooBig(six, standard, { width: 256, depth: 256 })).toBe(false)
    expect(binTooBig({ widthUnits: 6, depthUnits: 5 }, standard, cornered)).toBe(false)
    expect(binTooBig({ widthUnits: 5, depthUnits: 6 }, standard, cornered)).toBe(false)
    expect(fitsBed({ width: 256, depth: 238 }, cornered)).toBe(true)
    expect(fitsBed({ width: 256, depth: 239 }, cornered)).toBe(false)
  })

  it('says the same as trying every angle', () => {
    const { width, depth, excluded } = cornered
    /** Turned by `angle` and pushed into the far corner, where it is clearest of the near one. */
    const clearAt = (long: number, short: number, angle: number): boolean => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      const left = width - (long * cos + short * sin)
      const front = depth - (long * sin + short * cos)
      if (left < 0 || front < 0) return false
      // How far the excluded corner reaches into the box around it.
      const [x, y] = [excluded.width - left, excluded.depth - front]
      // The side of it that faces that corner runs from (short × sin, 0) to (0, short × cos).
      return x <= 0 || y <= 0 || x * cos + y * sin <= short * sin * cos
    }
    for (let long = 200.3; long < 365; long += 3) {
      for (let short = 5.2; short <= long; short += 3) {
        let any = false
        for (let step = 0; step <= 900 && !any; step++) {
          const angle = (step / 900) * (Math.PI / 2)
          any = clearAt(long, short, angle) || clearAt(short, long, angle)
        }
        expect(fitsBed({ width: long, depth: short }, cornered), `${long} × ${short}`).toBe(any)
      }
    }
  })

  it('counts the pieces of a split bin that are too large, for each reason', () => {
    const units = (widthUnits: number, depthUnits: number) => ({ widthUnits, depthUnits })
    const text = (...pieces: ReturnType<typeof units>[]): string | null =>
      tooBigPiecesText(pieces, standard, cornered)
    expect(text(units(7, 6), units(6, 6), units(5, 6))).toBe(
      '1 piece is larger than the print bed. 1 piece is too large to clear the corner the printer keeps free.'
    )
    expect(text(units(6, 6), units(6, 6))).toBe(
      '2 pieces are too large to clear the corner the printer keeps free.'
    )
    expect(text(units(5, 6))).toBeNull()
  })

  it('says why no plate takes a bin, as plates are centered', () => {
    const no = 'too large to clear the corner the printer keeps free'
    expect(noPlateText({ width: 251.5, depth: 251.5 }, cornered)).toBe(`is ${no}`)
    // 5.5 units: 25.5 mm are left beside it, and it needs 18 on each side.
    expect(noPlateText({ width: 230.5, depth: 251.5 }, cornered)).toBe(
      'fits the print bed only off center'
    )
    expect(noPlateText({ width: 293.5, depth: 41.5 }, cornered)).toBe(
      'fits the print bed only at an angle'
    )
  })

  it('says which of the two a bin is: too large for the bed, or for the corner', () => {
    expect(tooBigText({ width: 251.5, depth: 251.5 }, cornered)).toBe(
      'too large to clear the corner the printer keeps free'
    )
    expect(tooBigText({ width: 293.5, depth: 251.5 }, cornered)).toBe('larger than the print bed')
  })
})

describe('binTooBig', () => {
  const miniBed = { width: 180, depth: 180 }

  it('is never too big when no bed is chosen', () => {
    expect(binTooBig({ widthUnits: 40, depthUnits: 40 }, standard, null)).toBe(false)
  })

  it('tells a bin that fits from one that does not', () => {
    // 4 units is 167.5 mm, 5 units is 209.5 mm.
    expect(binTooBig({ widthUnits: 4, depthUnits: 4 }, standard, miniBed)).toBe(false)
    expect(binTooBig({ widthUnits: 5, depthUnits: 2 }, standard, miniBed)).toBe(true)
    expect(binTooBig({ widthUnits: 2, depthUnits: 5 }, standard, miniBed)).toBe(true)
  })

  it('lets a long bin one unit wide lie across the corners', () => {
    expect(binTooBig({ widthUnits: 5, depthUnits: 1 }, standard, miniBed)).toBe(false)
    expect(binTooBig({ widthUnits: 7, depthUnits: 1 }, standard, miniBed)).toBe(true)
  })
})

describe('tooBigBinIds', () => {
  const bins = [
    { id: 'small', metadata: { widthUnits: 2, depthUnits: 2 } },
    { id: 'wide', metadata: { widthUnits: 5, depthUnits: 2 } },
    { id: 'long', metadata: { widthUnits: 5, depthUnits: 1 } },
    { id: 'huge', metadata: { widthUnits: 6, depthUnits: 6 } }
  ]

  it('names the bins that do not fit, in their own order', () => {
    expect(tooBigBinIds(bins, standard, { width: 180, depth: 180 })).toEqual(['wide', 'huge'])
  })

  it('names none on a bed that takes them all, or with no bed', () => {
    expect(tooBigBinIds(bins, standard, { width: 360, depth: 360 })).toEqual([])
    expect(tooBigBinIds(bins, standard, null)).toEqual([])
  })
})

describe('bedSizeText', () => {
  it('gives width, then depth, in mm', () => {
    expect(bedSizeText({ width: 250, depth: 210 })).toBe('250 × 210 mm')
  })

  it('names the corner the printer keeps free', () => {
    expect(bedSizeText(cornered)).toBe('256 × 256 mm, less 18 × 28 mm at the front left')
  })
})
