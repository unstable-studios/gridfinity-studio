import Konva from 'konva'
import {
  outerRect,
  overlappingBaseplates,
  resizedBaseplate,
  shiftWithinLimits,
  type LayoutBaseplateData
} from '../../../shared/baseplates'
import { computeEdgeAnchor } from './input-math'
import type { GridConfig, LayoutGroup } from './types'

interface KonvaBaseplatesDeps {
  getGridConfig(): GridConfig
  /** Baseplates were moved or resized on the canvas. */
  onChanged(ids: string[]): void
  onSelected(ids: string[]): void
  /** The bins that go along when these baseplates are dragged. */
  contents: {
    pickUp(baseplateIds: string[]): void
    /** Draw them this far from where they were. */
    carry(dx: number, dy: number): void
    /**
     * Move them this far, and the baseplates with `movePlates`, as one change. Returns whether
     * they could go there: if not, nothing is moved.
     */
    drop(dx: number, dy: number, movePlates: () => void): boolean
    putBack(): void
  }
}

// One teal that stands apart from the blue of bins, the purple of shapes and the amber of
// warnings, on a dark canvas and a light one.
const FILL = 'rgba(20, 184, 166, 0.06)'
const STROKE = '#14b8a6'
const OVERLAP_STROKE = '#f59e0b'
const PREVIEW_DASH = [6, 3]
/** The red a bin turns when it can't go where it was dropped. */
const REFUSED_STROKE = '#ef4444'
const REFUSED_FILL = 'rgba(239, 68, 68, 0.25)'
const REFUSED_MS = 1000

const NODE_NAME = 'baseplate'
const CELLS_NAME = '__cells'

interface Drag {
  /** The plate under the pointer: the others go as far as it does. */
  lead: string
  /** Where each plate dragged started, by id. */
  starts: Map<string, { x: number; y: number }>
  dx: number
  dy: number
}

/**
 * The baseplates on a Konva canvas: a layer of their own with its own selection.
 *
 * They can be picked, moved and resized only while `setActive(true)` holds (baseplate mode).
 * At any other time the layer takes no pointer events and has nothing selected.
 */
export class KonvaBaseplates {
  readonly layer = new Konva.Layer({ listening: false })
  private plates: LayoutBaseplateData[] = []
  private nodes = new Map<string, Konva.Group>()
  private transformer = new Konva.Transformer({
    keepRatio: false,
    rotateEnabled: false,
    flipEnabled: false,
    borderStroke: STROKE,
    borderStrokeWidth: 1.5,
    borderDash: [4, 3],
    anchorStroke: STROKE,
    anchorFill: '#18181b',
    anchorSize: 8,
    anchorCornerRadius: 2,
    padding: 2
  })
  private drag: Drag | null = null
  private resizePreview: Konva.Rect | null = null
  private refused: { marks: Konva.Rect[]; timer: ReturnType<typeof setTimeout> } | null = null
  private dragEnabled = true
  private deps: KonvaBaseplatesDeps

  constructor(deps: KonvaBaseplatesDeps) {
    this.deps = deps
    this.layer.add(this.transformer)
  }

  // ─── The list ─────────────────────────────────────────────────────────────

  getAll(): LayoutBaseplateData[] {
    return structuredClone(this.plates)
  }

  get(id: string): LayoutBaseplateData | undefined {
    const plate = this.plates.find((p) => p.id === id)
    return plate && structuredClone(plate)
  }

  /** Put these plates in place of the ones there are. Nothing is selected after. */
  setAll(plates: LayoutBaseplateData[]): void {
    this.clearRefused()
    this.callOffDrag()
    this.callOffResize()
    this.transformer.nodes([])
    this.plates = structuredClone(plates)
    this.redraw()
  }

  add(plate: LayoutBaseplateData): void {
    this.plates.push(structuredClone(plate))
    this.redraw()
  }

  /** Returns whether the plate exists and the patch changes it. */
  update(id: string, patch: Partial<Omit<LayoutBaseplateData, 'id'>>): boolean {
    const plate = this.plates.find((p) => p.id === id)
    return plate !== undefined && this.replace({ ...plate, ...structuredClone(patch) })
  }

  /** Put `next` in place of the plate with its id. Returns whether that changes anything. */
  private replace(next: LayoutBaseplateData): boolean {
    const at = this.plates.findIndex((p) => p.id === next.id)
    if (JSON.stringify(next) === JSON.stringify(this.plates[at])) return false
    this.plates[at] = next
    this.redraw()
    return true
  }

  remove(id: string): boolean {
    if (!this.plates.some((p) => p.id === id)) return false
    // One removed in the middle of a drag ends the drag for them all.
    this.callOffDrag()
    this.plates = this.plates.filter((p) => p.id !== id)
    this.redraw()
    return true
  }

  // ─── Selection and hit testing ────────────────────────────────────────────

  setActive(active: boolean): void {
    this.clearRefused()
    this.callOffDrag()
    this.callOffResize()
    this.layer.listening(active)
    this.transformer.nodes([])
    // The handles have to be reachable, so in baseplate mode the plates are on top. Their
    // fill is nearly clear, so what stands on them shows through.
    if (active) this.layer.moveToTop()
    this.layer.batchDraw()
  }

  select(ids: string[]): void {
    this.callOffResize()
    const nodes = ids.flatMap((id) => this.nodes.get(id) ?? [])
    this.transformer.nodes(nodes)
    this.transformer.resizeEnabled(nodes.length === 1)
    this.layer.batchDraw()
  }

  selectedIds(): string[] {
    return this.transformer.nodes().map((node) => node.id())
  }

  /** The plate a node is part of, for the handles the plate they resize. */
  idOf(node: Konva.Node): string | null {
    for (let up: Konva.Node | null = node; up; up = up.parent) {
      if (up.name() === NODE_NAME) return up.id()
      if (up === this.transformer) return this.selectedIds()[0] ?? null
    }
    return null
  }

  inRect(rect: { x: number; y: number; width: number; height: number }): string[] {
    const { size } = this.deps.getGridConfig()
    return this.plates.flatMap((plate) => {
      const box = outerRect(plate, size)
      const hit =
        box.minX < rect.x + rect.width &&
        box.maxX > rect.x &&
        box.minY < rect.y + rect.height &&
        box.maxY > rect.y
      return hit ? [plate.id] : []
    })
  }

  setDragEnabled(enabled: boolean): void {
    this.dragEnabled = enabled
    for (const node of this.nodes.values()) node.draggable(enabled)
  }

  // ─── Drawing ──────────────────────────────────────────────────────────────

  /** Draw every plate from the list again. The selected ones stay selected. */
  redraw(): void {
    const { size } = this.deps.getGridConfig()
    const selected = this.selectedIds()
    this.callOffResize()
    const present = new Set(this.plates.map((p) => p.id))
    for (const [id, node] of this.nodes) {
      if (present.has(id)) continue
      node.destroy()
      this.nodes.delete(id)
    }
    const overlapping = overlappingBaseplates(this.plates, size)
    for (const plate of this.plates) {
      let node = this.nodes.get(plate.id)
      if (!node) {
        node = new Konva.Group({ id: plate.id, name: NODE_NAME, draggable: this.dragEnabled })
        this.wire(node)
        this.nodes.set(plate.id, node)
        this.layer.add(node)
      }
      node.destroyChildren()
      node.setAttrs({ ...this.center(plate), scaleX: 1, scaleY: 1, opacity: 1 })
      node.add(...this.artwork(plate, overlapping.has(plate.id)))
      node.moveToTop()
    }
    // Set again, not only updated: a frame around new children is measured afresh.
    this.transformer.nodes([])
    this.select(selected.filter((id) => present.has(id)))
    this.transformer.moveToTop()
    this.layer.batchDraw()
  }

  /** A node sits at the middle of its plate's cells, so a resize scales about it. */
  private center(plate: LayoutBaseplateData): { x: number; y: number } {
    const { size } = this.deps.getGridConfig()
    return {
      x: plate.x + (plate.widthUnits * size) / 2,
      y: plate.y - (plate.depthUnits * size) / 2
    }
  }

  private artwork(plate: LayoutBaseplateData, overlaps: boolean): Konva.Shape[] {
    const { size } = this.deps.getGridConfig()
    const width = plate.widthUnits * size
    const height = plate.depthUnits * size
    const { left, right, front, back } = plate.padding
    const stroke = overlaps ? OVERLAP_STROKE : STROKE
    const outline = { stroke, strokeWidth: 1.5, strokeScaleEnabled: false }
    const parts: Konva.Shape[] = [
      new Konva.Rect({
        ...outline,
        x: -width / 2,
        y: -height / 2,
        width,
        height,
        fill: FILL,
        name: CELLS_NAME
      })
    ]
    if (left + right + front + back > 0) {
      parts.push(
        new Konva.Rect({
          ...outline,
          x: -width / 2 - left,
          y: -height / 2 - back,
          width: width + left + right,
          height: height + back + front,
          listening: false
        })
      )
    }
    const line = (points: number[]): void => {
      parts.push(
        new Konva.Line({
          points,
          stroke,
          strokeWidth: 0.75,
          strokeScaleEnabled: false,
          opacity: 0.6,
          listening: false
        })
      )
    }
    for (let column = 1; column < plate.widthUnits; column++) {
      const x = -width / 2 + column * size
      line([x, -height / 2, x, height / 2])
    }
    for (let row = 1; row < plate.depthUnits; row++) {
      const y = -height / 2 + row * size
      line([-width / 2, y, width / 2, y])
    }
    return parts
  }

  /**
   * Mark these bins red for a moment: they had no place where they were dragged. Drawn here
   * and not on the bins, which are dimmed while baseplates are worked on.
   */
  markRefused(bins: readonly LayoutGroup[]): void {
    this.clearRefused()
    const marks = bins.map(
      ({ x, y, width, height }) =>
        new Konva.Rect({
          x,
          y: y - height,
          width,
          height,
          fill: REFUSED_FILL,
          stroke: REFUSED_STROKE,
          strokeWidth: 3,
          strokeScaleEnabled: false,
          listening: false
        })
    )
    this.layer.add(...marks)
    this.refused = { marks, timer: setTimeout(() => this.clearRefused(), REFUSED_MS) }
  }

  clearRefused(): void {
    if (!this.refused) return
    clearTimeout(this.refused.timer)
    for (const mark of this.refused.marks) mark.destroy()
    this.refused = null
  }

  // ─── Moving and resizing ──────────────────────────────────────────────────

  private wire(node: Konva.Group): void {
    const id = node.id()
    // The handles go around the cells: padding keeps its width when the plate is resized.
    const whole = node.getClientRect.bind(node)
    node.getClientRect = (config) => {
      const cells = config?.skipTransform && node.findOne<Konva.Rect>(`.${CELLS_NAME}`)
      return cells ? { ...cells.position(), ...cells.size() } : whole(config)
    }
    node.on('dragstart', () => {
      // Konva starts dragging the rest of the selection too: that is still this drag.
      if (this.drag) return
      this.clearRefused()
      const selected = this.selectedIds()
      const moving = selected.includes(id) ? selected : [id]
      this.drag = {
        lead: id,
        starts: new Map(moving.map((each) => [each, this.nodes.get(each)!.position()])),
        dx: 0,
        dy: 0
      }
      this.deps.contents.pickUp(moving)
    })
    node.on('dragmove', () => {
      const drag = this.drag
      if (!drag) return this.putBack(node)
      if (drag.lead === id) {
        // By whole cells from where it started, so a plate that is off the grid stays as far
        // off it as it was.
        const { size } = this.deps.getGridConfig()
        const start = drag.starts.get(id)!
        const moving = this.plates.filter((plate) => drag.starts.has(plate.id))
        const shift = shiftWithinLimits(moving, node.x() - start.x, node.y() - start.y, size)
        Object.assign(drag, shift)
        this.deps.contents.carry(shift.dx, shift.dy)
      }
      this.placeDragged(drag)
    })
    node.on('dragend', () => {
      const drag = this.drag
      if (!drag) return this.putBack(node)
      if (drag.dx === 0 && drag.dy === 0) return this.callOffDrag()
      const moved = this.deps.contents.drop(drag.dx, drag.dy, () => {
        this.drag = null
        this.plates = this.plates.map((plate) =>
          drag.starts.has(plate.id)
            ? { ...plate, x: plate.x + drag.dx, y: plate.y + drag.dy }
            : plate
        )
        this.redraw()
        this.deps.onChanged([...drag.starts.keys()])
      })
      if (!moved) return this.callOffDrag()
      if (!this.selectedIds().includes(drag.lead)) {
        this.select([drag.lead])
        this.deps.onSelected([drag.lead])
      }
    })

    node.on('transform', () => this.previewResize(node))
    node.on('transformend', () => {
      this.removePreview()
      const plate = this.plates.find((p) => p.id === id)
      const next = plate && this.resizedBy(node, plate)
      // A click on a handle ends here too, and is not a change.
      const changed = next !== undefined && this.replace(next)
      this.redraw()
      if (changed) this.deps.onChanged([id])
    })
  }

  /** Put back what is being moved or resized. It stays selected. */
  cancel(): void {
    this.callOffDrag()
    // Selecting ends a resize.
    this.select(this.selectedIds())
  }

  /** End a drag that is still going, with everything back where it was. */
  callOffDrag(): void {
    const drag = this.drag
    if (!drag) return
    this.drag = null
    this.deps.contents.putBack()
    this.placeDragged({ ...drag, dx: 0, dy: 0 })
  }

  /** A drag that was called off, as by an undo, still moves its node: undo that. */
  private putBack(node: Konva.Group): void {
    const plate = this.plates.find((p) => p.id === node.id())
    if (plate) node.position(this.center(plate))
    this.transformer.forceUpdate()
  }

  private placeDragged(drag: Drag): void {
    for (const [id, start] of drag.starts) {
      this.nodes.get(id)?.position({ x: start.x + drag.dx, y: start.y + drag.dy })
    }
    this.transformer.forceUpdate()
    this.layer.batchDraw()
  }

  /** `plate` with the whole cells its handles were dragged to. */
  private resizedBy(node: Konva.Group, plate: LayoutBaseplateData): LayoutBaseplateData {
    const { size } = this.deps.getGridConfig()
    const box = computeEdgeAnchor(
      {
        x: plate.x,
        y: plate.y,
        width: plate.widthUnits * size,
        height: plate.depthUnits * size
      },
      node.scaleX(),
      node.scaleY(),
      node.x(),
      node.y(),
      size
    )
    return resizedBaseplate(
      plate,
      {
        x: box.x,
        y: box.y,
        widthUnits: Math.round(box.width / size),
        depthUnits: Math.round(box.height / size)
      },
      size
    )
  }

  /** While a handle is dragged, an outline of the whole cells it would make. */
  private previewResize(node: Konva.Group): void {
    const plate = this.plates.find((p) => p.id === node.id())
    if (!plate) return
    if (!this.resizePreview) {
      this.resizePreview = new Konva.Rect({
        stroke: STROKE,
        strokeWidth: 1.5,
        strokeScaleEnabled: false,
        dash: PREVIEW_DASH,
        fill: FILL,
        listening: false
      })
      this.layer.add(this.resizePreview)
      node.opacity(0)
    }
    const { size } = this.deps.getGridConfig()
    const next = this.resizedBy(node, plate)
    const height = next.depthUnits * size
    this.resizePreview.setAttrs({
      x: next.x,
      y: next.y - height,
      width: next.widthUnits * size,
      height
    })
    this.layer.batchDraw()
  }

  /**
   * End a resize that is still going without changing the plate, as when it is deleted or
   * another is selected meanwhile. Otherwise the handles would go on with what they are on next.
   */
  private callOffResize(): void {
    if (!this.transformer.isTransforming()) return
    const [node] = this.transformer.nodes()
    // Let go of the node first, or stopping would resize it.
    this.transformer.nodes([])
    this.transformer.stopTransform()
    this.removePreview()
    node?.setAttrs({ scaleX: 1, scaleY: 1, opacity: 1 })
    if (node instanceof Konva.Group) this.putBack(node)
  }

  private removePreview(): void {
    this.resizePreview?.destroy()
    this.resizePreview = null
  }
}
