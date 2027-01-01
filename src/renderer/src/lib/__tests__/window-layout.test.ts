import { describe, expect, it } from 'vitest'
import {
  BESIDE_HISTORY_KEYS,
  BESIDE_HISTORY_PANEL,
  BESIDE_LEFT_PANEL,
  BESIDE_RAIL,
  EDGE_GAP,
  FOLDED_CARD_HEIGHT,
  HINT_REACH,
  HINT_TALLEST,
  HISTORY_EDGE_GAP,
  HISTORY_KEYS_REACH,
  HISTORY_PANEL_FOOT,
  HISTORY_PANEL_MAX_HEIGHT,
  HISTORY_PANEL_TALLEST,
  HISTORY_PANEL_WIDTH,
  LEFT_PANEL_ROOM,
  PROPERTIES_ABOVE_FOOT,
  PROPERTIES_GAP_BELOW,
  PROPERTIES_LEAST_HEIGHT,
  RAIL_TOP_UNDER_CARD,
  RAIL_WIDTH,
  SIDE_PANEL_WIDTH,
  propertiesMaxHeight
} from '../window-layout'

// The smallest page (`src/main/window-size.ts`), and the bar over the canvas in it.
const PAGE = { width: 800, height: 600 }
const BAR = 53
const CANVAS_HEIGHT = PAGE.height - BAR

describe('where the floating parts stand', () => {
  it('is as drawn', () => {
    expect({
      EDGE_GAP,
      SIDE_PANEL_WIDTH,
      LEFT_PANEL_ROOM,
      BESIDE_LEFT_PANEL,
      FOLDED_CARD_HEIGHT,
      RAIL_TOP_UNDER_CARD,
      RAIL_WIDTH,
      BESIDE_RAIL
    }).toEqual({
      EDGE_GAP: 12,
      SIDE_PANEL_WIDTH: 256,
      LEFT_PANEL_ROOM: 268,
      BESIDE_LEFT_PANEL: 280,
      FOLDED_CARD_HEIGHT: 42,
      RAIL_TOP_UNDER_CARD: 66,
      RAIL_WIDTH: 68,
      BESIDE_RAIL: 92
    })
    expect({
      HISTORY_EDGE_GAP,
      HISTORY_KEYS_REACH,
      BESIDE_HISTORY_KEYS,
      HISTORY_PANEL_WIDTH,
      BESIDE_HISTORY_PANEL,
      HISTORY_PANEL_FOOT,
      HISTORY_PANEL_TALLEST
    }).toEqual({
      HISTORY_EDGE_GAP: 8,
      HISTORY_KEYS_REACH: 178,
      BESIDE_HISTORY_KEYS: 190,
      HISTORY_PANEL_WIDTH: 240,
      BESIDE_HISTORY_PANEL: 260,
      HISTORY_PANEL_FOOT: 64,
      HISTORY_PANEL_TALLEST: 320
    })
    expect({
      HINT_TALLEST,
      HINT_REACH,
      PROPERTIES_GAP_BELOW,
      PROPERTIES_ABOVE_FOOT,
      PROPERTIES_LEAST_HEIGHT
    }).toEqual({
      HINT_TALLEST: 72,
      HINT_REACH: 84,
      PROPERTIES_GAP_BELOW: 8,
      PROPERTIES_ABOVE_FOOT: 92,
      PROPERTIES_LEAST_HEIGHT: 204
    })
  })

  it('has each part beside another start a gap past where that one ends', () => {
    expect(LEFT_PANEL_ROOM).toBe(EDGE_GAP + SIDE_PANEL_WIDTH)
    expect(BESIDE_LEFT_PANEL - LEFT_PANEL_ROOM).toBe(EDGE_GAP)
    expect(RAIL_TOP_UNDER_CARD - (EDGE_GAP + FOLDED_CARD_HEIGHT)).toBe(EDGE_GAP)
    expect(BESIDE_RAIL - (EDGE_GAP + RAIL_WIDTH)).toBe(EDGE_GAP)
    expect(BESIDE_HISTORY_KEYS - HISTORY_KEYS_REACH).toBe(EDGE_GAP)
    expect(BESIDE_HISTORY_PANEL - (HISTORY_EDGE_GAP + HISTORY_PANEL_WIDTH)).toBe(EDGE_GAP)
    expect(PROPERTIES_ABOVE_FOOT - HINT_REACH).toBe(PROPERTIES_GAP_BELOW)
    expect(HINT_REACH).toBe(EDGE_GAP + HINT_TALLEST)
  })

  it('leaves the left panel and Properties a gap between them in the narrowest window', () => {
    const propertiesLeft = PAGE.width - EDGE_GAP - SIDE_PANEL_WIDTH
    expect(propertiesLeft - LEFT_PANEL_ROOM).toBeGreaterThanOrEqual(EDGE_GAP)
    // The rail beside the panel is in that gap's place, and clear of Properties.
    expect(BESIDE_LEFT_PANEL + RAIL_WIDTH).toBeLessThanOrEqual(propertiesLeft - EDGE_GAP)
  })

  it('leaves the hint room between what is at either side of it in the narrowest window', () => {
    for (const left of [BESIDE_LEFT_PANEL, BESIDE_RAIL]) {
      for (const right of [BESIDE_HISTORY_KEYS, BESIDE_HISTORY_PANEL]) {
        expect(PAGE.width - left - right, `${left} to ${right}`).toBeGreaterThanOrEqual(240)
      }
    }
  })
})

describe('how tall Properties and History may be', () => {
  /** What a `calc(100% - Npx)` leaves of the canvas's height. */
  const of = (css: string, height: number): number => {
    const [, less] = /^calc\(100% - (\d+)px\)$/.exec(css)!
    return height - Number(less)
  }

  it('ends Properties over the hint and its gap, from the gap under the top', () => {
    expect(propertiesMaxHeight(0)).toBe(`calc(100% - ${EDGE_GAP + PROPERTIES_ABOVE_FOOT}px)`)
    const foot = EDGE_GAP + of(propertiesMaxHeight(0), CANVAS_HEIGHT)
    expect(CANVAS_HEIGHT - foot).toBe(PROPERTIES_ABOVE_FOOT)
  })

  it('ends it over the History panel while that is open, however tall that is', () => {
    for (const history of [60, 180, HISTORY_PANEL_TALLEST]) {
      const foot = EDGE_GAP + of(propertiesMaxHeight(history), CANVAS_HEIGHT)
      const historyTop = CANVAS_HEIGHT - HISTORY_PANEL_FOOT - history
      expect(historyTop - foot, `History ${history} tall`).toBe(PROPERTIES_GAP_BELOW)
    }
  })

  it('ends it over the hint as it is drawn, when that is taller than the room it keeps', () => {
    // No taller than the room kept: Properties stays where it is, whatever the hint says.
    for (const hint of [0, 40, HINT_TALLEST]) {
      expect(propertiesMaxHeight(0, hint), `a hint ${hint} tall`).toBe(propertiesMaxHeight(0))
    }
    for (const hint of [HINT_TALLEST + 16, 120.4]) {
      const foot = EDGE_GAP + of(propertiesMaxHeight(0, hint), CANVAS_HEIGHT)
      const hintTop = CANVAS_HEIGHT - EDGE_GAP - Math.ceil(hint)
      expect(hintTop - foot, `a hint ${hint} tall`).toBe(PROPERTIES_GAP_BELOW)
    }
    // Over whichever reaches higher, the hint or the open History panel.
    expect(propertiesMaxHeight(60, 200)).toBe(propertiesMaxHeight(0, 200))
    expect(propertiesMaxHeight(180, HINT_TALLEST + 16)).toBe(propertiesMaxHeight(180))
  })

  it('keeps History short enough in a short window for Properties to have its least', () => {
    const [, tallest, less] = /^min\((\d+)px, 100% - (\d+)px\)$/.exec(HISTORY_PANEL_MAX_HEIGHT)!
    expect(Number(tallest)).toBe(HISTORY_PANEL_TALLEST)
    const history = Math.min(HISTORY_PANEL_TALLEST, CANVAS_HEIGHT - Number(less))
    expect(history, 'History is there to read in the smallest window').toBeGreaterThanOrEqual(200)
    expect(of(propertiesMaxHeight(history), CANVAS_HEIGHT)).toBe(PROPERTIES_LEAST_HEIGHT)
    // With room, History is its tallest and Properties has more than its least.
    expect(of(propertiesMaxHeight(HISTORY_PANEL_TALLEST), 900)).toBeGreaterThan(
      PROPERTIES_LEAST_HEIGHT
    )
  })
})
