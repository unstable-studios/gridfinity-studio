/**
 * Where the parts that float over the canvas stand, in px: the left panel and the card it folds
 * to, the tool rail, the hint, Properties and History. Each number that follows from others is
 * written here as what it follows from, once, and the parts read it from here, so that one of
 * them moved or resized takes the others along.
 *
 * The smallest window's page is 800 by 600 (`src/main/window-size.ts`), and everything here fits
 * in it.
 */

/** The gap a floating part keeps to the window's edge, and to the part beside it. */
export const EDGE_GAP = 12

// ─── The left panel ──────────────────────────────────────────────────────────

/** How wide the left panel is, and Properties across from it. */
export const SIDE_PANEL_WIDTH = 256

/**
 * What the left panel takes of the canvas's left side while the outline shows. The 2D view
 * starts clear of it whether the outline shows or not, so that what is drawn at the origin is
 * never under the panel (`LayoutEngineContext.tsx`).
 */
export const LEFT_PANEL_ROOM = EDGE_GAP + SIDE_PANEL_WIDTH

/** Where what stands beside the left panel starts: the tool rail, and the hint. */
export const BESIDE_LEFT_PANEL = LEFT_PANEL_ROOM + EDGE_GAP

/** How tall the card is that the left panel folds to while the outline is hidden. */
export const FOLDED_CARD_HEIGHT = 42

// ─── The tool rail ───────────────────────────────────────────────────────────

/** The rail's top while the outline is hidden: under the card, with the gap between them. */
export const RAIL_TOP_UNDER_CARD = EDGE_GAP + FOLDED_CARD_HEIGHT + EDGE_GAP

/** How wide the rail is. Its buttons make it so (`ToolRail.tsx`). */
export const RAIL_WIDTH = 68

/** Where what stands beside the rail starts while the outline is hidden: the hint. */
export const BESIDE_RAIL = EDGE_GAP + RAIL_WIDTH + EDGE_GAP

// ─── History ─────────────────────────────────────────────────────────────────

/** The gap History's button, its panel and the line of keys under them keep to the right. */
export const HISTORY_EDGE_GAP = 8

/**
 * How far in from the window's right edge the line of keys under the History button reaches at
 * its longest, with a step to undo and one to redo (`Viewport.tsx`).
 */
export const HISTORY_KEYS_REACH = 178

/** Where what stands left of those keys ends, from the window's right edge: the hint. */
export const BESIDE_HISTORY_KEYS = HISTORY_KEYS_REACH + EDGE_GAP

/** How wide the History panel is. */
export const HISTORY_PANEL_WIDTH = 240

/** Where what stands left of the open History panel ends, from the right edge: the hint. */
export const BESIDE_HISTORY_PANEL = HISTORY_EDGE_GAP + HISTORY_PANEL_WIDTH + EDGE_GAP

/** How far the History panel's foot is from the foot of the canvas: over its button. */
export const HISTORY_PANEL_FOOT = 64

/** The tallest the History panel gets, in a window with room for it. */
export const HISTORY_PANEL_TALLEST = 320

// ─── The hint ────────────────────────────────────────────────────────────────

/**
 * The room Properties always keeps for the hint under it: three lines, which the longest hint
 * takes in the narrowest room it gets while History is closed, beside the left panel in a window
 * 800 wide, in the font this was measured in. A hint drawn taller than this, in another font or
 * beside the open History panel, is gone by as it is drawn (`propertiesMaxHeight`).
 */
export const HINT_TALLEST = 72

/** How far the top of a hint of that height is from the foot of the canvas. */
export const HINT_REACH = EDGE_GAP + HINT_TALLEST

// ─── The view of a new project's space ───────────────────────────────────────

/**
 * How the view is fitted to the space a new project starts with (`LayoutEngine.fitView`). The
 * space shows whole between what is there as the project opens: the left panel's place with the
 * rail beside it, and under the canvas the hint at its tallest, which the History button and its
 * keys stand beside. Where the window is wide enough for it at that size, it is also clear of
 * the place Properties opens in, so that selecting something covers none of it; a narrow window
 * has no room to keep that free, and there the space runs under it. Like the view's start
 * (`LEFT_PANEL_ROOM`), none of this goes by whether the outline is hidden.
 */
export const SPACE_VIEW = {
  insets: { left: BESIDE_LEFT_PANEL + RAIL_WIDTH, bottom: HINT_REACH },
  clearOf: { right: EDGE_GAP + SIDE_PANEL_WIDTH },
  /** What stays free around the space, so its outline never touches a panel or the window. */
  margin: 24
}

// ─── Properties ──────────────────────────────────────────────────────────────

/** The gap Properties keeps to what is under it: the hint, or the History panel. */
export const PROPERTIES_GAP_BELOW = 8

/**
 * How far Properties ends from the foot of the canvas while History is closed: over the hint,
 * whose left end is under it in a narrow window, and so over the History button too.
 */
export const PROPERTIES_ABOVE_FOOT = HINT_REACH + PROPERTIES_GAP_BELOW

/**
 * The height Properties keeps when History is open in a short window: its heading, some fields
 * and Delete selected. History is no taller than leaves that.
 */
export const PROPERTIES_LEAST_HEIGHT = 204

/**
 * The tallest Properties may be, as CSS: from the gap under the top of the canvas to where it
 * ends, which is over whatever reaches highest under it. That is the room it always keeps for
 * the hint; the hint itself when it is drawn taller than that (`hintHeight`, as it is drawn);
 * and the History panel while that is open (`historyPanelHeight` over 0, as it is drawn).
 */
export function propertiesMaxHeight(historyPanelHeight: number, hintHeight = 0): string {
  const overHint = Math.max(HINT_REACH, EDGE_GAP + Math.ceil(hintHeight))
  const overHistory = historyPanelHeight > 0 ? HISTORY_PANEL_FOOT + historyPanelHeight : 0
  const below = Math.max(overHint, overHistory) + PROPERTIES_GAP_BELOW
  return `calc(100% - ${EDGE_GAP + below}px)`
}

/**
 * The tallest the History panel may be, as CSS: its tallest, or in a short window what the
 * canvas has left once Properties has its least, over the panel, with the gaps.
 */
export const HISTORY_PANEL_MAX_HEIGHT = `min(${HISTORY_PANEL_TALLEST}px, 100% - ${
  EDGE_GAP + PROPERTIES_LEAST_HEIGHT + PROPERTIES_GAP_BELOW + HISTORY_PANEL_FOOT
}px)`
