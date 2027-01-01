/**
 * The smallest the window's page gets: what the app draws in, without the frame the platform
 * draws around it (the title bar, and on Windows the borders). The layout is worked out for a
 * page of this size (`src/renderer/src/lib/window-layout.ts`), so it is the page that is kept
 * to it, whatever the frame takes on the platform.
 *
 * 800 wide: the left panel and the properties are 256px each and float over the canvas at either
 * side, and below this the two would overlap. 600 tall: the tallest tool rail, the properties
 * with its heading and Delete selected in place, and the hint under the canvas all fit.
 */
export const MIN_PAGE_SIZE = { width: 800, height: 600 } as const

export interface Size {
  width: number
  height: number
}

/** A size as `BrowserWindow` gives it: width, then height. */
type Pair = readonly number[]

/**
 * Bounds no smaller than the page may be, for a size saved by a version with no smallest
 * height, or written by hand. Saved bounds are of the window with its frame, and stay so: a
 * window is never smaller than its page, so one saved under the page's minimum is raised to it
 * here, before the window is made, and the frame is added once it can be measured
 * (`pageToGrowTo`). Anything that is not a size at all gives the minimum.
 */
export function atLeastMinimum<T extends Size>(bounds: T): T {
  const side = (saved: number, least: number): number =>
    Number.isFinite(saved) ? Math.max(Math.round(saved), least) : least
  return {
    ...bounds,
    width: side(bounds.width, MIN_PAGE_SIZE.width),
    height: side(bounds.height, MIN_PAGE_SIZE.height)
  }
}

/**
 * The smallest the window with its frame may be, for its page to be no smaller than the
 * minimum: the minimum and the frame, which is the window's size (`getSize`) less its page's
 * (`getContentSize`). A platform that reports a page larger than its window has no frame to
 * add.
 */
export function minimumWindowSize(window: Pair, page: Pair): Size {
  const frame = (at: 0 | 1): number => Math.max(0, Math.round(window[at] - page[at]) || 0)
  return { width: MIN_PAGE_SIZE.width + frame(0), height: MIN_PAGE_SIZE.height + frame(1) }
}

/**
 * The size to give a page that is smaller than the minimum either way, with the other way as it
 * is, or null for a page that is large enough: a window restored from bounds that were large
 * enough with a thinner frame, or from the minimum itself, which leaves the frame out.
 */
export function pageToGrowTo(page: Pair): Size | null {
  const [width, height] = page
  if (width >= MIN_PAGE_SIZE.width && height >= MIN_PAGE_SIZE.height) return null
  return {
    width: Math.max(width, MIN_PAGE_SIZE.width),
    height: Math.max(height, MIN_PAGE_SIZE.height)
  }
}
