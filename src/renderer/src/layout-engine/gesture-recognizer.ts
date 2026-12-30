/**
 * GestureRecognizer — engine-agnostic input processor.
 *
 * Captures DOM pointer/wheel/keyboard events from the canvas container
 * div (capture phase) and translates them into semantic gestures.
 * The recognizer owns disambiguation: is this a pan, a drag,
 * a click-select, or a rubber-band?
 *
 * Engines implement InputActionHandler to receive high-level commands.
 * The recognizer never touches shapes, groups, or engine internals.
 */

import { finishFields } from '@/lib/pending-commits'
import type { InputActionHandler } from './input-action-handler'

// ─── Constants ──────────────────────────────────────────────────────────────

/** Minimum pointer movement (px) to distinguish drag from click */
const DRAG_THRESHOLD = 5

/** Longest gap (ms) between two clicks on one item that makes them a double-click */
const DOUBLE_CLICK_MS = 400

// ─── Gesture Mode ───────────────────────────────────────────────────────────

type GestureMode = 'idle' | 'panning' | 'dragReady' | 'drawReady' | 'rubberBand' | 'drawing'

/** What a drag draws, while something does. Points are in world units. */
export interface DrawHandler {
  move(start: { x: number; y: number }, current: { x: number; y: number }): void
  end(start: { x: number; y: number }, current: { x: number; y: number }): void
  cancel(): void
}

// ─── GestureRecognizer ──────────────────────────────────────────────────────

export class GestureRecognizer {
  private handler: InputActionHandler | null = null
  private drawHandler: DrawHandler | null = null
  private container: HTMLDivElement | null = null
  private mode: GestureMode = 'idle'

  /** Screen-space coordinates where the current gesture began */
  private startScreenX = 0
  private startScreenY = 0

  /** Most recent screen-space pointer position */
  private lastScreenX = 0
  private lastScreenY = 0

  /** ID of the target object at gesture start (for dragReady → clickSelect) */
  private startTargetId: string | null = null

  /** Where the drawing began, in world units: it stays there when the view zooms meanwhile. */
  private drawStart = { x: 0, y: 0 }

  /** Whether shift was held at gesture start */
  private startShift = false

  /** The last plain click on an item, to tell a double-click */
  private lastClick: { id: string; at: number } | null = null

  /** Active pointer ID for pointer capture release in cancel(). */
  private activePointerId: number | null = null

  // Bound listener references for removal
  private readonly onPointerDown = this.handlePointerDown.bind(this)
  private readonly onPointerMove = this.handlePointerMove.bind(this)
  private readonly onPointerUp = this.handlePointerUp.bind(this)
  private readonly onWheel = this.handleWheel.bind(this)
  private readonly onPointerCancel = this.handlePointerCancel.bind(this)
  private readonly onBlur = this.handleBlur.bind(this)
  private readonly onContextMenu = this.handleContextMenu.bind(this)

  // ─── Lifecycle ──────────────────────────────────────────────────────────────

  /** Attach DOM listeners to the container (capture phase). */
  attach(container: HTMLDivElement): void {
    this.container = container
    container.addEventListener('pointerdown', this.onPointerDown, { capture: true })
    container.addEventListener('pointermove', this.onPointerMove, { capture: true })
    container.addEventListener('pointerup', this.onPointerUp, { capture: true })
    container.addEventListener('pointercancel', this.onPointerCancel, { capture: true })
    container.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
    container.addEventListener('contextmenu', this.onContextMenu, { capture: true })
    window.addEventListener('blur', this.onBlur)
  }

  /** Swap the action handler (e.g., when the engine remounts). Cancels any in-progress gesture. */
  setActionHandler(handler: InputActionHandler): void {
    this.cancel()
    this.handler = handler
  }

  /**
   * Draw with every drag, or stop with null. While a handler is set a press is taken whole,
   * wherever it lands: nothing under it is looked for, and the engine never sees it, so it
   * selects, moves and resizes nothing. A drag draws, on an item as on empty canvas and with
   * Shift held or not, and a press that goes nowhere is a click on empty canvas. What is above
   * the canvas still hears of the press (`takeWhole`). Panning and zooming go on as ever.
   * Cancels any in-progress gesture.
   */
  setDrawHandler(handler: DrawHandler | null): void {
    this.cancel()
    this.drawHandler = handler
  }

  /** Whether a drag is drawing now. */
  isDrawing(): boolean {
    return this.mode === 'drawing'
  }

  /** Remove all DOM listeners and reset state. */
  dispose(): void {
    this.cancel()
    if (this.container) {
      this.container.removeEventListener('pointerdown', this.onPointerDown, { capture: true })
      this.container.removeEventListener('pointermove', this.onPointerMove, { capture: true })
      this.container.removeEventListener('pointerup', this.onPointerUp, { capture: true })
      this.container.removeEventListener('pointercancel', this.onPointerCancel, { capture: true })
      this.container.removeEventListener('wheel', this.onWheel, { capture: true })
      this.container.removeEventListener('contextmenu', this.onContextMenu, { capture: true })
      window.removeEventListener('blur', this.onBlur)
      this.container = null
    }
    this.handler = null
  }

  /** Cancel any in-progress gesture and reset to idle. */
  cancel(): void {
    if (this.mode === 'panning') {
      this.handler?.setDragEnabled(true)
    }
    if (this.mode === 'rubberBand') {
      this.handler?.hideRubberBand()
      this.handler?.setDragEnabled(true)
    }
    if (this.mode === 'drawReady') {
      this.handler?.setDragEnabled(true)
    }
    if (this.mode === 'drawing') {
      this.drawHandler?.cancel()
      this.handler?.setDragEnabled(true)
    }
    if (this.activePointerId !== null) {
      this.container?.releasePointerCapture(this.activePointerId)
      this.activePointerId = null
    }
    this.mode = 'idle'
    this.startTargetId = null
  }

  // ─── Event Handlers ─────────────────────────────────────────────────────────

  private handlePointerDown(e: PointerEvent): void {
    if (!this.handler) return

    const isPan = this.isPanTrigger(e)

    if (isPan) {
      // Pan gesture: Alt + primary, or middle-click
      this.mode = 'panning'
      this.startScreenX = e.clientX
      this.startScreenY = e.clientY
      this.lastScreenX = e.clientX
      this.lastScreenY = e.clientY
      this.handler.setDragEnabled(false)
      this.activePointerId = e.pointerId
      this.container?.setPointerCapture(e.pointerId)
      this.takeWhole(e)
      return
    }

    // Only handle primary button from here
    if (e.button !== 0) return

    if (this.drawHandler) {
      // A drawing tool takes the press whole, as a pan does: no hit test, and the engine
      // starts no drag or resize of what is under it.
      this.mode = 'drawReady'
      this.startTargetId = null
      this.startScreenX = e.clientX
      this.startScreenY = e.clientY
      this.lastScreenX = e.clientX
      this.lastScreenY = e.clientY
      this.startShift = e.shiftKey
      this.handler.setDragEnabled(false)
      this.activePointerId = e.pointerId
      this.container?.setPointerCapture(e.pointerId)
      this.takeWhole(e)
      return
    }

    // Hit-test to determine what's under the pointer
    const sc = this.toContainerCoords(e.clientX, e.clientY)
    const world = this.handler.screenToWorld(sc.x, sc.y)
    const hit = this.handler.objectAt(world.x, world.y)

    this.startScreenX = e.clientX
    this.startScreenY = e.clientY
    this.lastScreenX = e.clientX
    this.lastScreenY = e.clientY
    this.startShift = e.shiftKey

    if (hit) {
      // Press on a shape/group → dragReady (wait for threshold or release)
      // Let event propagate so the engine can start native drag/resize
      this.mode = 'dragReady'
      this.startTargetId = hit.id
    } else {
      // Press on empty canvas → rubberBand candidate (wait for threshold)
      // Don't stopPropagation here — the engine may need the event for
      // control/handle detection (resize handles near edges).
      this.mode = 'dragReady'
      this.startTargetId = null
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.handler) return

    switch (this.mode) {
      case 'panning': {
        const dx = e.clientX - this.lastScreenX
        const dy = e.clientY - this.lastScreenY
        this.lastScreenX = e.clientX
        this.lastScreenY = e.clientY
        this.handler.applyPan(dx, dy)
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'dragReady': {
        const dx = e.clientX - this.startScreenX
        const dy = e.clientY - this.startScreenY
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist >= DRAG_THRESHOLD) {
          if (this.startTargetId === null && !this.handler.isInteracting()) {
            // Empty canvas drag (no engine interaction in progress) → rubber-band
            // Suppress the engine's own drag handling meanwhile
            this.handler.setDragEnabled(false)
            this.activePointerId = e.pointerId
            this.container?.setPointerCapture(e.pointerId)
            this.mode = 'rubberBand'
            this.updateRubberBand(e)
            e.preventDefault()
            e.stopPropagation()
          } else {
            // Object drag or engine-initiated interaction (resize/transform)
            // → let the engine handle it natively
            this.mode = 'idle'
            this.startTargetId = null
          }
        }
        break
      }

      case 'drawReady': {
        const dx = e.clientX - this.startScreenX
        const dy = e.clientY - this.startScreenY
        if (Math.sqrt(dx * dx + dy * dy) >= DRAG_THRESHOLD) {
          this.mode = 'drawing'
          const [start, current] = this.dragPoints(e)
          this.drawStart = start
          this.drawHandler?.move(start, current)
        }
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'drawing': {
        this.drawHandler?.move(this.drawStart, this.dragPoints(e)[1])
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'rubberBand': {
        this.updateRubberBand(e)
        e.preventDefault()
        e.stopPropagation()
        break
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.handler) return
    // Only a plain click on an item can be the first of a double-click: every other way a
    // press ends forgets the last click.
    const last = this.lastClick
    this.lastClick = null

    switch (this.mode) {
      case 'panning': {
        this.handler.setDragEnabled(true)
        this.mode = 'idle'
        if (this.activePointerId !== null) {
          this.container?.releasePointerCapture(this.activePointerId)
          this.activePointerId = null
        }
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'dragReady': {
        // Pointer released without exceeding drag threshold → click
        if (this.startTargetId) {
          // Click on a shape/group
          if (this.startShift) {
            // Shift-click: toggle selection
            const selected = this.handler.getSelectedIds()
            const ids = this.handler.selectionFor(this.startTargetId)
            if (ids.every((id) => selected.includes(id))) {
              this.handler.removeFromSelection(ids)
            } else {
              this.handler.addToSelection(ids)
            }
          } else {
            this.handler.selectIds(this.handler.selectionFor(this.startTargetId))
            // A second click on the same item steps into it, as into a group or a pattern.
            const now = e.timeStamp
            if (last && last.id === this.startTargetId && now - last.at <= DOUBLE_CLICK_MS) {
              this.handler.stepIn(this.startTargetId)
            } else {
              this.lastClick = { id: this.startTargetId, at: now }
            }
          }
        } else {
          // Click on empty canvas
          if (!this.startShift) {
            this.handler.clearSelection()
          }
        }
        this.mode = 'idle'
        this.startTargetId = null
        break
      }

      case 'drawReady': {
        // Released without drawing: a click on empty canvas, whatever is under it.
        this.handler.setDragEnabled(true)
        if (this.activePointerId !== null) {
          this.container?.releasePointerCapture(this.activePointerId)
          this.activePointerId = null
        }
        this.mode = 'idle'
        if (!this.startShift) this.handler.clearSelection()
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'drawing': {
        this.handler.setDragEnabled(true)
        if (this.activePointerId !== null) {
          this.container?.releasePointerCapture(this.activePointerId)
          this.activePointerId = null
        }
        this.mode = 'idle'
        this.drawHandler?.end(this.drawStart, this.dragPoints(e)[1])
        e.preventDefault()
        e.stopPropagation()
        break
      }

      case 'rubberBand': {
        // Finalize rubber-band selection
        const rect = this.computeRubberBandRect(e)
        const hits = this.handler.objectsInRect(rect)
        if (hits.length > 0) {
          if (this.startShift) {
            this.handler.addToSelection(hits.map((h) => h.id))
          } else {
            this.handler.selectIds(hits.map((h) => h.id))
          }
        } else if (!this.startShift) {
          this.handler.clearSelection()
        }
        this.handler.hideRubberBand()
        this.handler.setDragEnabled(true)
        if (this.activePointerId !== null) {
          this.container?.releasePointerCapture(this.activePointerId)
          this.activePointerId = null
        }
        this.mode = 'idle'
        e.preventDefault()
        e.stopPropagation()
        break
      }
    }
  }

  private handleWheel(e: WheelEvent): void {
    if (!this.handler) return
    e.preventDefault()
    const sc = this.toContainerCoords(e.clientX, e.clientY)
    this.handler.applyZoom(e.deltaY, sc.x, sc.y)
  }

  /** The system took the press away (a touch that became a scroll, a pen lifted out of range). */
  private handlePointerCancel(): void {
    this.cancel()
  }

  private handleBlur(): void {
    this.cancel()
  }

  /**
   * Take a press whole: the canvas never hears of it, so the engine tests nothing under it and
   * starts no drag or resize, and the browser makes no mouse press of it. The rest of the
   * window loses nothing by that. The keyboard goes to the canvas (`takeKeyboard`), and what is
   * above the canvas hears of the press as of any other (`passOn`).
   */
  private takeWhole(e: PointerEvent): void {
    this.takeKeyboard()
    e.preventDefault()
    e.stopPropagation()
    this.passOn(e)
  }

  /**
   * Tell what is above the canvas of a press that was stopped on its way down to it. A press
   * that is stopped there goes nowhere else, and what waits at the document for a press outside
   * of it never ends: a menu of the menu bar stays open, and keeps Delete, Esc and undo from
   * the canvas. So a copy of the press starts from the container's parent and goes up from
   * there, as the press would have gone on from the canvas. What listens above the container for
   * a press on its way down hears both, the press and its copy: today that is only the
   * Properties panel noting that the keyboard went elsewhere, which is the same either time.
   */
  private passOn(e: PointerEvent): void {
    this.container?.parentElement?.dispatchEvent(new PointerEvent(e.type, e))
  }

  /**
   * Take the keyboard for the canvas, as the browser does for a press on it. A press that is
   * taken whole is cancelled, and the browser then leaves the keyboard where it was: with a
   * field that is being typed in, or with the button last clicked. So a field enters its value
   * here, before the press does anything, and Delete, Esc and undo after it are for the canvas.
   */
  private takeKeyboard(): void {
    finishFields()
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur()
  }

  private handleContextMenu(e: MouseEvent): void {
    // Suppress context menu on middle-click release
    if (this.mode === 'panning') {
      e.preventDefault()
      return
    }
    // A press that opens a menu is not the start of a drag. On a Mac, Ctrl+click arrives as
    // a primary press followed by this event, and the menu then swallows the release.
    this.cancel()
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  /**
   * Convert viewport-relative clientX/clientY to container-relative coordinates.
   * DOM events report positions relative to the browser viewport, but engines
   * expect coordinates relative to their container element.
   */
  private toContainerCoords(clientX: number, clientY: number): { x: number; y: number } {
    if (!this.container) return { x: clientX, y: clientY }
    const rect = this.container.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  /** Check if this event should trigger a pan gesture. */
  private isPanTrigger(e: PointerEvent): boolean {
    // Middle-click (button 1)
    if (e.button === 1) return true
    // Alt + primary click
    if (e.button === 0 && e.altKey) return true
    return false
  }

  /** Where the drag started and where the pointer is, in world units. */
  private dragPoints(e: PointerEvent): [{ x: number; y: number }, { x: number; y: number }] {
    const toWorld = (clientX: number, clientY: number): { x: number; y: number } => {
      const at = this.toContainerCoords(clientX, clientY)
      return this.handler?.screenToWorld(at.x, at.y) ?? { x: 0, y: 0 }
    }
    return [toWorld(this.startScreenX, this.startScreenY), toWorld(e.clientX, e.clientY)]
  }

  /** Compute the world-space rubber-band rectangle. */
  private computeRubberBandRect(e: PointerEvent): {
    x: number
    y: number
    width: number
    height: number
  } {
    const [start, end] = this.dragPoints(e)

    const x = Math.min(start.x, end.x)
    const y = Math.min(start.y, end.y)
    const width = Math.abs(end.x - start.x)
    const height = Math.abs(end.y - start.y)

    return { x, y, width, height }
  }

  /** Update the rubber-band overlay. */
  private updateRubberBand(e: PointerEvent): void {
    const rect = this.computeRubberBandRect(e)
    this.handler?.showRubberBand(rect)
  }
}
