/**
 * The pocket library: common items and the pockets that hold them. Adding an item here is all
 * it takes to offer it.
 *
 * Sizes are the largest the source allows, not typical ones, so every item made to it fits.
 * They come from published standards and manufacturers' datasheets only, each with its address.
 * Never take one from another product's library, models or drawings.
 *
 * Every item stands upright: batteries on their flat end, cards and coin cells on edge. It can
 * then be lifted out, and more fit in a bin. `depth` is not from the source: it is how deep
 * the pocket is cut to hold the item and leave enough of it out to grip.
 */

/** An item's outline as seen from above, in mm. */
export type ItemOutline =
  | { type: 'round'; diameter: number }
  | { type: 'rect'; width: number; height: number }
  | { type: 'hex'; acrossFlats: number }

export type LibraryCategory = 'Batteries' | 'Bits' | 'Memory cards' | 'Plugs'

export interface LibraryItem {
  id: string
  /** Also the name its pockets are given. */
  name: string
  category: LibraryCategory
  outline: ItemOutline
  /** The box around what is wider than the pocket and sits on top of the bin, such as a grip. */
  above?: { width: number; height: number }
  depth: number
  /**
   * How much larger than the outline the pocket is cut, on every side. The outline is the
   * item's own size, so the clearance is counted once. The project's tolerance has no part in
   * it: that makes the outside of the bin smaller than its grid squares.
   */
  clearance: number
  /** Where the outline's size comes from. */
  source: { title: string; url: string }
}

export const POCKET_LIBRARY: readonly LibraryItem[] = [
  {
    id: 'aaa',
    name: 'AAA',
    category: 'Batteries',
    outline: { type: 'round', diameter: 10.5 },
    depth: 12,
    clearance: 0.25,
    // IEC LR03, 10.50 mm at most.
    source: {
      title: 'Energizer EN92 datasheet',
      url: 'https://data.energizer.com/pdfs/EN92EU0126.pdf'
    }
  },
  {
    id: 'aa',
    name: 'AA',
    category: 'Batteries',
    outline: { type: 'round', diameter: 14.5 },
    depth: 12,
    clearance: 0.25,
    // IEC LR6, 13.50 to 14.50 mm.
    source: {
      title: 'Energizer E91 datasheet',
      url: 'https://courses.egr.uh.edu/ECE/ECE2100/Archive/Spring%202024%20Honors/E91.pdf'
    }
  },
  {
    id: 'c',
    name: 'C',
    category: 'Batteries',
    outline: { type: 'round', diameter: 26.2 },
    depth: 12,
    clearance: 0.25,
    // IEC LR14, 24.90 to 26.20 mm.
    source: {
      title: 'Energizer E93 datasheet',
      url: 'https://data.energizer.com/pdfs/E93_Max_NA.pdf'
    }
  },
  {
    id: 'd',
    name: 'D',
    category: 'Batteries',
    outline: { type: 'round', diameter: 34.2 },
    depth: 12,
    clearance: 0.25,
    // IEC LR20, 32.30 to 34.20 mm.
    source: {
      title: 'Energizer E95 datasheet',
      url: 'https://data.energizer.com/pdfs/E95_Max_NA.pdf'
    }
  },
  {
    id: '18650',
    name: '18650',
    category: 'Batteries',
    // A bare cell, section 3.2: 18.5 +0.15/-0.3 mm. No standard sets a limit, so this is the
    // largest of the makers' limits read. A cell with a protection circuit can be larger.
    outline: { type: 'round', diameter: 18.65 },
    depth: 12,
    clearance: 0.25,
    source: {
      title: 'LG INR18650 MJ1 specification',
      url: 'https://cdn.shopify.com/s/files/1/0721/2761/1190/files/LG-MJ1.pdf'
    }
  },
  {
    id: 'cr2032',
    name: 'CR2032',
    category: 'Batteries',
    outline: { type: 'rect', width: 20, height: 3.2 },
    depth: 10,
    clearance: 0.25,
    // 20.0 mm across and 3.2 mm thick at most.
    source: {
      title: 'Panasonic CR2032 datasheet',
      url: 'https://energy.panasonic.com/dam/master/pdf/en/datasheet/lithium/CR2032_Datasheet_EN.pdf'
    }
  },
  {
    id: 'hex-bit',
    name: '1/4 in hex bit',
    category: 'Bits',
    outline: { type: 'hex', acrossFlats: 6.35 },
    depth: 12,
    clearance: 0.25,
    // Tables 3 and 5, forms C 6.3 and E 6.3: 6.29 to 6.35 mm across the flats.
    source: {
      title: 'ISO 1173:2001',
      url: 'https://www.sis.se/api/document/preview/617442/'
    }
  },
  {
    id: 'sd',
    name: 'SD',
    category: 'Memory cards',
    outline: { type: 'rect', width: 24.1, height: 2.25 },
    depth: 12,
    clearance: 0.25,
    // Table 6: 24.0 ± 0.1 mm wide and 2.1 ± 0.15 mm thick.
    source: {
      title: 'SD specification 1.01',
      url: 'https://www.mikrocontroller.net/attachment/1026/sdphysical_simplifyed_Ver101.pdf'
    }
  },
  {
    id: 'microsd',
    name: 'microSD',
    category: 'Memory cards',
    outline: { type: 'rect', width: 11.1, height: 1.1 },
    depth: 8,
    clearance: 0.25,
    // Section 4.1: 11 ± 0.1 mm wide, and 1.0 ± 0.1 mm thick at the grip, its thickest part.
    source: {
      title: 'Delkin microSD datasheet',
      url: 'https://static.datasheets.com/doc/2035580-delkin-devices-s225sfrsr-c1047-b-ds.pdf'
    }
  },
  {
    id: 'usb-a',
    name: 'USB-A plug',
    category: 'Plugs',
    // The metal shell goes in the pocket, and the plug's grip rests on the bin.
    outline: { type: 'rect', width: 12.1, height: 4.6 },
    above: { width: 16, height: 8 },
    depth: 12,
    clearance: 0.25,
    // Figure 6-9: a shell of 12.00 ± 0.10 by 4.50 ± 0.10 mm, a grip of 16.0 by 8.0 mm at most.
    source: {
      title: 'USB 2.0 specification',
      url: 'https://eater.net/downloads/usb_20.pdf'
    }
  }
]

/** The size of the box around an item's outline, turned a quarter turn or not. */
export function outlineBox(
  outline: ItemOutline,
  turned: boolean
): { width: number; height: number } {
  const box =
    outline.type === 'round'
      ? { width: outline.diameter, height: outline.diameter }
      : outline.type === 'rect'
        ? { width: outline.width, height: outline.height }
        : // Flats at the left and right, and a corner at the top and bottom.
          { width: outline.acrossFlats, height: (2 * outline.acrossFlats) / Math.sqrt(3) }
  return turned ? { width: box.height, height: box.width } : box
}

type ShapeOutline =
  | { type: 'circle'; radiusX: number; radiusY: number }
  | { type: 'rect'; width: number; height: number }
  | { type: 'polygon'; points: { x: number; y: number }[] }

/** The shape an item's pocket is drawn as, turned a quarter turn or not. */
export function outlineShape(outline: ItemOutline, turned: boolean): ShapeOutline {
  if (outline.type === 'round') {
    return { type: 'circle', radiusX: outline.diameter / 2, radiusY: outline.diameter / 2 }
  }
  if (outline.type === 'rect') return { type: 'rect', ...outlineBox(outline, turned) }
  const radius = outline.acrossFlats / Math.sqrt(3)
  const points = Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 6 + (i * Math.PI) / 3
    const x = radius * Math.cos(angle)
    const y = radius * Math.sin(angle)
    return turned ? { x: y, y: x } : { x, y }
  })
  return { type: 'polygon', points }
}

/** An item's size in words, such as "Ø 14.5 mm". */
export function sizeText(outline: ItemOutline): string {
  if (outline.type === 'round') return `Ø ${outline.diameter} mm`
  if (outline.type === 'rect') return `${outline.width} × ${outline.height} mm`
  return `${outline.acrossFlats} mm across flats`
}
