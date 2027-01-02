/**
 * What the rest of the window asks of the left panel's element, the one `sidebarRef` holds
 * (`components/left-panel/LeftPanel.tsx`). The panel can be hidden: it is then folded to a small
 * card with the project's name and the button that shows it again, and covers none of the
 * canvas. Everything that measured the element or put the keyboard in it asks here, so each is
 * right for both states.
 */

/**
 * The names `LeftPanel.tsx` writes on its elements: on the panel itself while the outline is
 * hidden, on everything under its title's line, and on the button in the title's line that hides
 * the outline and shows it again. Then the two `LeftPanelTabs.tsx` writes where the panel has
 * tabs, in Design: on the chosen tab's part of the panel, and on each tab.
 */
const FOLDED = 'data-folded'
const BODY = '[data-outline-body]'
const TOGGLE = '[data-outline-toggle]'
const LISTED = '[data-panel-listed]'
const CHOSEN_TAB = '[data-left-tab][aria-selected="true"]'

/**
 * How much of the canvas the left panel covers, from the canvas's left edge at `canvasLeft` (in
 * the window) to the panel's right edge. Nothing while the outline is hidden: the card it folds
 * to stands in a corner, and the canvas, the 3D view and anything placed in the middle of what
 * shows go by the whole width.
 */
export function coveredByLeftPanel(panel: Element | null, canvasLeft: number): number {
  if (!panel || panel.hasAttribute(FOLDED)) return 0
  return Math.max(0, panel.getBoundingClientRect().right - canvasLeft)
}

/** The button that hides the outline and shows it again, which is there in both states. */
export function outlineToggle(): HTMLElement | null {
  return document.querySelector<HTMLElement>(TOGGLE)
}

/**
 * The chosen tab of the left panel, in Design: Outline or Library. Null where the panel has no
 * tabs, as in Preview.
 */
export function chosenLeftTab(): HTMLElement | null {
  return document.querySelector<HTMLElement>(CHOSEN_TAB)
}

/** The controls in `root` that Tab reaches, in order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button, input, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled')
  )
}

/**
 * Put the keyboard in the left panel, for something that had it and went away: on the first
 * control of what the panel lists, or, while the outline is hidden, on the button that shows it,
 * which is all of the outline there is then. Where the panel has tabs, what it lists is the
 * chosen tab's part, under the tabs: the outline's first control, or the Library's picked row.
 * The other tab's part is on the page too, not drawn, and takes no keyboard.
 */
export function focusLeftPanel(panel: HTMLElement | null): void {
  if (!panel) return
  const body = panel.querySelector<HTMLElement>(BODY)
  const listed = body?.querySelector<HTMLElement>(LISTED) ?? body
  const first = panel.hasAttribute(FOLDED) || !listed ? null : (focusables(listed)[0] ?? null)
  ;(first ?? panel.querySelector<HTMLElement>(TOGGLE))?.focus()
}
