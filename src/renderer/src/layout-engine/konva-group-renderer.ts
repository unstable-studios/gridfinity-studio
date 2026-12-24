import Konva from 'konva'
import type { GroupRenderer } from './group-renderer'
import type { LayoutGroup, GroupDecoration, GridConfig } from './types'
import { checkGroupCollision } from './collision'
import { snapLowerLeft, computeEdgeAnchor } from './input-math'
import { BIN_LIMITS } from '../../../shared/bin-limits'

/**
 * Dependencies injected from the KonvaEngine.
 * Avoids tight coupling while giving the renderer access to engine state.
 */
export interface KonvaGroupRendererDeps {
  layer: Konva.Layer
  getGridConfig(): GridConfig
  getTransformer(): Konva.Transformer | null
  getAllGroups(): LayoutGroup[]
  /**
   * Atomically finalize a multi-select drag: snap all bins, collision-check,
   * then either commit all data model changes or revert the entire selection.
   * Idempotent — only the first call per drag batch does work.
   */
  finalizeMultiSelectDrag(): void
  /** Whether the drag or resize that is ending was called off, so its end changes nothing. */
  isCallingOffDrag(): boolean
}

/**
 * How a bin looks while a dragged shape is over it. The fill carries the highlight: a bin's own
 * fill is nearly clear, so a tint reads on a dark canvas and a light one, where a change of
 * outline alone does not.
 */
export const DROP_TARGET_STYLE = {
  fill: 'rgba(59, 130, 246, 0.3)',
  stroke: '#3b82f6',
  strokeWidth: 3
} as const

/**
 * How a bin that carries a warning is marked: a solid amber line just inside its outline, and
 * a faint amber tint. Amber reads as a warning on a dark canvas and a light one, and is the
 * color of the warnings in the sidebar. The line is solid and heavy so it is not taken for
 * the bin's artwork, which is thin, dashed and a duller yellow.
 */
export const WARNING_MARK_STYLE = {
  fill: 'rgba(245, 158, 11, 0.14)',
  stroke: '#f59e0b',
  strokeWidth: 3
} as const

/**
 * Whether a child of a bin's node is part of how the bin itself is drawn: its background, its
 * artwork or its warning mark. Everything else in the node is a shape the person put there,
 * which keeps its place on the canvas when the bin is resized around it.
 */
export function isBinFurniture(child: Konva.Node): boolean {
  return (
    child.hasName('__groupBg') || child.hasName('__binArtwork') || child.hasName('__warningMark')
  )
}

/**
 * How far inside the bin's outline the mark is drawn, in world units. Inside, so the mark
 * never makes the bin's bounds, and the selection frame around them, any bigger.
 */
const WARNING_MARK_INSET = 1

/**
 * Konva implementation of GroupRenderer.
 *
 * Handles internally:
 * - Konva.Group positioned at centroid
 * - `.__groupBg` Konva.Rect background
 * - `.__binArtwork` decoration nodes
 * - Transformer node refresh after decoration/size changes
 * - `dragmove`/`dragend` grid snap (lower-left based)
 * - Centroid ↔ lower-left conversion
 */
export class KonvaGroupRenderer implements GroupRenderer {
  readonly konvaGroup: Konva.Group
  private width: number
  private height: number
  private groupId: string
  private deps: KonvaGroupRendererDeps
  private onMoved: (id: string, x: number, y: number) => void
  private onResized:
    ((id: string, x: number, y: number, width: number, height: number) => void) | null = null
  private onCollisionRejected: ((id: string, reason: 'move' | 'resize') => void) | null = null

  /** Last known non-colliding centroid during drag, for live collision prevention. */
  private lastGoodPos: { x: number; y: number } | null = null
  /** Timeout handle for collision flash — cleared before starting a new flash. */
  private flashTimeout: ReturnType<typeof setTimeout> | null = null
  /** Original stroke color from the group style, for reliable flash restore. */
  private origStroke: string
  /** Original stroke width from the group style, for reliable flash restore. */
  private origStrokeWidth: number
  /** Fill from the group style, restored when a drop-target highlight ends. */
  private origFill: string
  /** Whether this group is currently highlighted as a drop target. */
  private highlighted = false
  /** Snapshot of bounds before a resize starts, for edge-anchoring. */
  private preResizeBounds: { x: number; y: number; width: number; height: number } | null = null
  /** Everything a handle changes on the group, as it was before a resize. */
  private preResizeAttrs: Konva.NodeConfig = {}
  /** Non-scaling overlay rect shown during resize as ghost preview. */
  private resizeOverlay: Konva.Rect | null = null
  /** The mark shown while the group carries a warning. */
  private warningMark: Konva.Rect | null = null
  /** Corner radius from the group style, which the warning mark follows. */
  private cornerRadius: number

  constructor(
    group: LayoutGroup,
    deps: KonvaGroupRendererDeps,
    onMoved: (id: string, x: number, y: number) => void,
    onResized?: (id: string, x: number, y: number, width: number, height: number) => void,
    onCollisionRejected?: (id: string, reason: 'move' | 'resize') => void
  ) {
    this.deps = deps
    this.onMoved = onMoved
    this.onResized = onResized ?? null
    this.onCollisionRejected = onCollisionRejected ?? null
    this.groupId = group.id
    this.width = group.width
    this.height = group.height
    this.origStroke = group.style.stroke
    this.origStrokeWidth = group.style.strokeWidth
    this.origFill = group.style.fill
    this.cornerRadius = group.style.cornerRadius ?? 0

    // Lower-left → centroid
    const centroidX = group.x + group.width / 2
    const centroidY = group.y - group.height / 2

    this.konvaGroup = new Konva.Group({
      x: centroidX,
      y: centroidY,
      rotation: group.rotation,
      draggable: true,
      id: group.id,
      name: 'group'
    })

    const bgRect = new Konva.Rect({
      x: -group.width / 2,
      y: -group.height / 2,
      width: group.width,
      height: group.height,
      fill: group.style.fill,
      stroke: group.style.stroke,
      strokeWidth: group.style.strokeWidth,
      strokeScaleEnabled: false,
      cornerRadius: group.style.cornerRadius ?? 0,
      listening: true,
      name: '__groupBg'
    })
    this.konvaGroup.add(bgRect)

    this.setupSnapHandlers()
    this.setupResizeHandlers()
  }

  update(patch: Partial<LayoutGroup>, current: LayoutGroup): void {
    this.width = current.width
    this.height = current.height

    // Recompute centroid when position or dimensions change
    if (
      patch.x !== undefined ||
      patch.y !== undefined ||
      patch.width !== undefined ||
      patch.height !== undefined
    ) {
      this.konvaGroup.x(current.x + current.width / 2)
      this.konvaGroup.y(current.y - current.height / 2)
    }
    if (patch.rotation !== undefined) {
      this.konvaGroup.rotation(patch.rotation)
    }

    // Update background rect
    if (patch.width !== undefined || patch.height !== undefined || patch.style !== undefined) {
      const bgRect = this.konvaGroup.findOne('.__groupBg')
      if (bgRect) {
        if (patch.width !== undefined) {
          bgRect.setAttrs({ width: current.width, x: -current.width / 2 })
        }
        if (patch.height !== undefined) {
          bgRect.setAttrs({ height: current.height, y: -current.height / 2 })
        }
        if (patch.style) {
          bgRect.setAttrs({
            fill: current.style.fill,
            stroke: current.style.stroke,
            strokeWidth: current.style.strokeWidth,
            cornerRadius: current.style.cornerRadius ?? 0
          })
          // Keep flash-restore values in sync with the configured style
          this.origStroke = current.style.stroke
          this.origStrokeWidth = current.style.strokeWidth
          this.origFill = current.style.fill
          this.cornerRadius = current.style.cornerRadius ?? 0
          // A style change must not wipe out a highlight that is still showing.
          if (this.highlighted) bgRect.setAttrs(DROP_TARGET_STYLE)
        }
      }
      this.warningMark?.setAttrs(this.warningMarkBounds())
    }

    this.refreshTransformerIfSelected()
    this.deps.layer.batchDraw()
  }

  setDecorations(decorations: GroupDecoration[]): void {
    // Remove existing decorations
    const existing = this.konvaGroup.find('.__binArtwork')
    for (const node of existing) {
      node.destroy()
    }

    // Add new decorations
    for (const dec of decorations) {
      let node: Konva.Shape
      if (dec.type === 'circle') {
        node = new Konva.Circle({
          x: dec.cx,
          y: dec.cy,
          radius: dec.radius,
          fill: dec.fill,
          stroke: dec.stroke,
          strokeWidth: dec.strokeWidth,
          dash: dec.dash,
          strokeScaleEnabled: false,
          listening: false,
          name: '__binArtwork'
        })
      } else {
        node = new Konva.Rect({
          x: dec.x,
          y: dec.y,
          width: dec.width,
          height: dec.height,
          cornerRadius: dec.cornerRadius ?? 0,
          fill: dec.fill,
          stroke: dec.stroke,
          strokeWidth: dec.strokeWidth,
          dash: dec.dash,
          strokeScaleEnabled: false,
          listening: false,
          name: '__binArtwork'
        })
      }
      this.konvaGroup.add(node)
    }

    // Move bg rect behind everything
    const bg = this.konvaGroup.findOne('.__groupBg')
    if (bg) bg.moveToBottom()

    // Refresh transformer — stale decorations from the previous bin size
    // inflate the Group's getClientRect() bounds, causing the transformer
    // frame to lag behind when a bin shrinks.
    this.refreshTransformerForDecorations()
    this.deps.layer.batchDraw()
  }

  readPosition(): { x: number; y: number; rotation: number } {
    // Centroid → lower-left
    return {
      x: this.konvaGroup.x() - this.width / 2,
      y: this.konvaGroup.y() + this.height / 2,
      rotation: this.konvaGroup.rotation()
    }
  }

  snapToGrid(gridSize: number): void {
    const halfW = this.width / 2
    const halfH = this.height / 2
    const lowerLeftX = this.konvaGroup.x() - halfW
    const lowerLeftY = this.konvaGroup.y() + halfH
    const snapped = snapLowerLeft(lowerLeftX, lowerLeftY, gridSize)
    this.konvaGroup.position({
      x: snapped.x + halfW,
      y: snapped.y - halfH
    })
    this.deps.getTransformer()?.forceUpdate()
    this.deps.layer.batchDraw()
  }

  destroy(): void {
    // In the layer, not in the group.
    this.resizeOverlay?.destroy()
    this.konvaGroup.destroy()
  }

  /** End a resize that is still going, with the group as it was before it. */
  callOffResize(): void {
    if (!this.preResizeBounds) return
    this.preResizeBounds = null
    this.removeResizeOverlay()
    this.konvaGroup.setAttrs(this.preResizeAttrs)
  }

  // ─── Private ──────────────────────────────────────────────────────────────────

  private setupSnapHandlers(): void {
    // Save initial position as last-good for live collision prevention
    this.konvaGroup.on('dragstart', () => {
      this.lastGoodPos = { x: this.konvaGroup.x(), y: this.konvaGroup.y() }
    })

    // Snap to grid + live collision prevention during drag.
    // Multi-select: skip — Konva's Transformer fights per-node corrections.
    this.konvaGroup.on('dragmove', () => {
      const gridConfig = this.deps.getGridConfig()
      const selectedNodes = this.deps.getTransformer()?.nodes() ?? []
      if (selectedNodes.length > 1) return

      if (gridConfig.enabled) {
        this.snapToGrid(gridConfig.size)
      }

      // Live collision check — revert to last good position if overlapping
      const pos = this.readPosition()
      const proposed = { x: pos.x, y: pos.y, width: this.width, height: this.height }
      const collider = checkGroupCollision(proposed, this.groupId, this.deps.getAllGroups())
      if (collider && this.lastGoodPos) {
        this.konvaGroup.position(this.lastGoodPos)
        this.deps.getTransformer()?.forceUpdate()
      } else {
        this.lastGoodPos = { x: this.konvaGroup.x(), y: this.konvaGroup.y() }
      }
    })

    // On drag end: final snap + sync data model.
    // Multi-select: delegate to the engine's atomic finalizeMultiSelectDrag().
    // Single-select: snap, collision-check, commit or revert locally.
    this.konvaGroup.on('dragend', () => {
      if (this.deps.isCallingOffDrag()) return
      const selectedNodes = this.deps.getTransformer()?.nodes() ?? []
      const isMultiSelect = selectedNodes.length > 1

      if (isMultiSelect) {
        // Engine handles snap, collision, commit/revert atomically for all
        // nodes in the selection. Idempotent — only the first bin's dragend
        // triggers actual work; subsequent calls are no-ops.
        this.deps.finalizeMultiSelectDrag()
        this.lastGoodPos = null
        return
      }

      // Single-bin: snap + collision check
      const gridConfig = this.deps.getGridConfig()
      if (gridConfig.enabled) {
        this.snapToGrid(gridConfig.size)
      }

      const pos = this.readPosition()
      const proposed = { x: pos.x, y: pos.y, width: this.width, height: this.height }
      const collider = checkGroupCollision(proposed, this.groupId, this.deps.getAllGroups())
      if (collider && this.lastGoodPos) {
        this.konvaGroup.position(this.lastGoodPos)
        this.deps.getTransformer()?.forceUpdate()
        this.flashCollision()
        this.onCollisionRejected?.(this.groupId, 'move')
        this.lastGoodPos = null
        return
      }

      this.lastGoodPos = null
      this.onMoved(this.groupId, pos.x, pos.y)
    })
  }

  private setupResizeHandlers(): void {
    // Save bounds; hide group and show a non-scaling overlay as ghost preview.
    this.konvaGroup.on('transformstart', () => {
      const pos = this.readPosition()
      this.preResizeBounds = { x: pos.x, y: pos.y, width: this.width, height: this.height }
      const group = this.konvaGroup
      this.preResizeAttrs = {
        ...group.position(),
        rotation: group.rotation(),
        scaleX: group.scaleX(),
        scaleY: group.scaleY(),
        skewX: group.skewX(),
        skewY: group.skewY()
      }
      this.showResizeOverlay()
    })

    // Update overlay on each transform frame to track the scaled bounds.
    this.konvaGroup.on('transform', () => {
      this.updateResizeOverlay()
    })

    // Konva Transformer applies scale to the group during resize.
    // Don't snap during live drag — modifying scale inside `transform` fights
    // the Transformer's position anchoring. Snap on release only.
    this.konvaGroup.on('transformend', () => {
      if (this.deps.isCallingOffDrag()) return
      this.removeResizeOverlay()
      const gridConfig = this.deps.getGridConfig()
      const gs = gridConfig.size
      const orig = this.preResizeBounds
      if (!orig) return

      const sx = this.konvaGroup.scaleX()
      const sy = this.konvaGroup.scaleY()

      // Edge-anchor + grid quantization using shared math
      const centroidX = this.konvaGroup.x()
      const centroidY = this.konvaGroup.y()
      const anchored = computeEdgeAnchor(
        orig,
        sx,
        sy,
        centroidX,
        centroidY,
        gridConfig.enabled ? gs : 1,
        this.largestSize(orig)
      )
      const finalX = anchored.x
      const finalY = anchored.y
      const newW = anchored.width
      const newH = anchored.height

      // Reset scale
      this.konvaGroup.scaleX(1)
      this.konvaGroup.scaleY(1)

      // Konva ends a transform on every release of a handle, so a click on one, or a drag
      // that snaps back to the same size, ends here too. That is not a change.
      const unchanged = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6
      if (
        unchanged(finalX, orig.x) &&
        unchanged(finalY, orig.y) &&
        unchanged(newW, orig.width) &&
        unchanged(newH, orig.height)
      ) {
        this.konvaGroup.position({ x: orig.x + orig.width / 2, y: orig.y - orig.height / 2 })
        this.deps.getTransformer()?.forceUpdate()
        this.deps.layer.batchDraw()
        this.preResizeBounds = null
        return
      }

      // Collision check
      const proposed = { x: finalX, y: finalY, width: newW, height: newH }
      const collider = checkGroupCollision(proposed, this.groupId, this.deps.getAllGroups())
      if (collider) {
        // Revert to pre-resize state — no flash since this is expected prevention
        this.konvaGroup.position({ x: orig.x + orig.width / 2, y: orig.y - orig.height / 2 })
        this.deps.getTransformer()?.forceUpdate()
        this.preResizeBounds = null
        this.onCollisionRejected?.(this.groupId, 'resize')
        return
      }

      // Commit the new size
      this.width = newW
      this.height = newH

      // Update bg rect
      const bgRect = this.konvaGroup.findOne('.__groupBg')
      if (bgRect) {
        bgRect.setAttrs({ x: -newW / 2, y: -newH / 2, width: newW, height: newH })
      }
      this.warningMark?.setAttrs(this.warningMarkBounds())

      // Translate user-shape children so their world positions stay constant.
      // Lower-left is preserved across the resize, so the bin's centroid
      // shifts; each child's local position (relative to centroid) needs to
      // shift by the centroid delta to keep the child visually anchored.
      const preCentroidX = orig.x + orig.width / 2
      const preCentroidY = orig.y - orig.height / 2
      const postCentroidX = finalX + newW / 2
      const postCentroidY = finalY - newH / 2
      const dx = preCentroidX - postCentroidX
      const dy = preCentroidY - postCentroidY
      if (dx !== 0 || dy !== 0) {
        for (const child of this.konvaGroup.getChildren()) {
          if (isBinFurniture(child)) continue
          child.position({ x: child.x() + dx, y: child.y() + dy })
        }
      }

      // Reposition centroid from the final lower-left
      this.konvaGroup.position({ x: finalX + newW / 2, y: finalY - newH / 2 })

      this.refreshTransformerIfSelected()
      this.deps.layer.batchDraw()
      this.preResizeBounds = null

      this.onResized?.(this.groupId, finalX, finalY, newW, newH)
    })
  }

  /**
   * How large a handle can make the bin, in mm: the size limit, or the size it had (`from`)
   * when that is past it.
   */
  private largestSize(from: { width: number; height: number }): { width: number; height: number } {
    const unit = this.deps.getGridConfig().size
    return {
      width: Math.max(BIN_LIMITS.widthUnits * unit, from.width),
      height: Math.max(BIN_LIMITS.depthUnits * unit, from.height)
    }
  }

  private refreshTransformerIfSelected(): void {
    const transformer = this.deps.getTransformer()
    if (!transformer) return
    const selectedNodes = transformer.nodes()
    if (selectedNodes.some((n) => n.id() === this.groupId)) {
      transformer.forceUpdate()
    }
  }

  /** Create a non-scaling overlay rect on the layer as resize ghost preview. */
  private showResizeOverlay(): void {
    const bgRect = this.konvaGroup.findOne('.__groupBg') as Konva.Rect | undefined
    const stroke = bgRect?.stroke() ?? '#666666'
    const strokeWidth = bgRect?.strokeWidth() ?? 1
    const cornerRadius = bgRect?.cornerRadius() ?? 0

    this.resizeOverlay = new Konva.Rect({
      x: this.konvaGroup.x() - this.width / 2,
      y: this.konvaGroup.y() - this.height / 2,
      width: this.width,
      height: this.height,
      fill: 'rgba(113, 113, 122, 0.08)',
      stroke,
      strokeWidth,
      cornerRadius: cornerRadius as number,
      dash: [6, 3],
      listening: false,
      name: '__resizeOverlay'
    })
    this.resizeOverlay.setAttr('__origStroke', stroke)
    this.deps.layer.add(this.resizeOverlay)

    // Hide the actual group so only the overlay is visible
    this.konvaGroup.opacity(0)
    this.deps.layer.batchDraw()
  }

  /** Update overlay to show grid-snapped dimensions anchored to the correct edge. */
  private updateResizeOverlay(): void {
    if (!this.resizeOverlay || !this.preResizeBounds) return
    const gridConfig = this.deps.getGridConfig()
    const gs = gridConfig.size
    const orig = this.preResizeBounds
    const sx = this.konvaGroup.scaleX()
    const sy = this.konvaGroup.scaleY()
    const cx = this.konvaGroup.x()
    const cy = this.konvaGroup.y()

    // Edge-anchor + grid quantization using shared math
    const overlayAnchored = computeEdgeAnchor(
      orig,
      sx,
      sy,
      cx,
      cy,
      gridConfig.enabled ? gs : 1,
      this.largestSize(orig)
    )
    const snapW = overlayAnchored.width
    const snapH = overlayAnchored.height
    const overlayLeft = overlayAnchored.x
    const overlayTop = overlayAnchored.y - overlayAnchored.height // lower-left y → top-left y

    // Check if snapped dimensions would collide
    const proposed = { x: overlayAnchored.x, y: overlayAnchored.y, width: snapW, height: snapH }
    const wouldCollide = checkGroupCollision(proposed, this.groupId, this.deps.getAllGroups())

    this.resizeOverlay.setAttrs({
      x: overlayLeft,
      y: overlayTop,
      width: snapW,
      height: snapH,
      stroke: wouldCollide ? '#ef4444' : this.resizeOverlay.getAttr('__origStroke'),
      fill: wouldCollide ? 'rgba(239, 68, 68, 0.08)' : 'rgba(113, 113, 122, 0.08)'
    })
    this.deps.layer.batchDraw()
  }

  /** Remove overlay and restore group visibility. */
  private removeResizeOverlay(): void {
    if (this.resizeOverlay) {
      this.resizeOverlay.destroy()
      this.resizeOverlay = null
    }
    this.konvaGroup.opacity(1)
    this.deps.layer.batchDraw()
  }

  /** Where the warning mark goes, in the group's own coordinates. */
  private warningMarkBounds(): {
    x: number
    y: number
    width: number
    height: number
    cornerRadius: number
  } {
    // A bin too small to hold an inset mark gets one of no size at its center.
    const inset = Math.min(WARNING_MARK_INSET, this.width / 2, this.height / 2)
    return {
      x: -this.width / 2 + inset,
      y: -this.height / 2 + inset,
      width: this.width - inset * 2,
      height: this.height - inset * 2,
      cornerRadius: Math.max(0, this.cornerRadius - inset)
    }
  }

  setWarning(warned: boolean): void {
    if (warned === (this.warningMark !== null)) return
    if (warned) {
      this.warningMark = new Konva.Rect({
        ...this.warningMarkBounds(),
        ...WARNING_MARK_STYLE,
        strokeScaleEnabled: false,
        listening: false,
        name: '__warningMark'
      })
      this.konvaGroup.add(this.warningMark)
      // Under the bin's artwork and over its background.
      this.warningMark.moveToBottom()
      this.konvaGroup.findOne('.__groupBg')?.moveToBottom()
    } else {
      this.warningMark?.destroy()
      this.warningMark = null
    }
    this.deps.layer.batchDraw()
  }

  /** Highlight this group as a drop target during shape drag. */
  highlight(): void {
    if (this.highlighted) return
    const bgRect = this.konvaGroup.findOne('.__groupBg') as Konva.Rect | undefined
    if (!bgRect) return
    this.highlighted = true
    bgRect.setAttrs(DROP_TARGET_STYLE)
    this.deps.layer.batchDraw()
  }

  /** Remove drop-target highlight, restoring the bin's own fill and stroke. */
  unhighlight(): void {
    if (!this.highlighted) return
    const bgRect = this.konvaGroup.findOne('.__groupBg') as Konva.Rect | undefined
    if (!bgRect) return
    this.highlighted = false
    bgRect.fill(this.origFill)
    bgRect.stroke(this.origStroke)
    bgRect.strokeWidth(this.origStrokeWidth)
    this.deps.layer.batchDraw()
  }

  /**
   * Brief red flash on the group border to indicate a collision rejection.
   * Cancels any pending flash timeout before starting a new one, and restores
   * the stroke from the configured group style (not from current visual state,
   * which may already be red from a previous flash).
   */
  flashCollision(): void {
    const bgRect = this.konvaGroup.findOne('.__groupBg') as Konva.Rect | undefined
    if (!bgRect) return

    // Cancel any pending restore so flashes don't stack
    if (this.flashTimeout !== null) {
      clearTimeout(this.flashTimeout)
      this.flashTimeout = null
    }

    bgRect.stroke('#ef4444')
    bgRect.strokeWidth(2)
    this.deps.layer.batchDraw()
    this.flashTimeout = setTimeout(() => {
      this.flashTimeout = null
      if (this.highlighted) {
        // A shape was dragged over the bin while it flashed: go back to the highlight.
        bgRect.setAttrs(DROP_TARGET_STYLE)
      } else {
        bgRect.stroke(this.origStroke)
        bgRect.strokeWidth(this.origStrokeWidth)
      }
      this.deps.layer.batchDraw()
    }, 300)
  }

  /** Full transformer reset for decoration changes (clears NODES_RECT cache). */
  private refreshTransformerForDecorations(): void {
    const transformer = this.deps.getTransformer()
    if (!transformer) return
    const selectedNodes = transformer.nodes()
    if (selectedNodes.some((n) => n.id() === this.groupId)) {
      transformer.nodes([])
      transformer.nodes(selectedNodes)
    }
  }
}
