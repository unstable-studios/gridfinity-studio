import Konva from 'konva'
import {
  DRAWER_ID,
  outerRect,
  overlappingBaseplates,
  resizedBaseplate,
  type DrawerData,
  type LayoutBaseplateData
} from '../../../shared/baseplates'
import { computeEdgeAnchor, shiftOntoGrid } from './input-math'
import type { GridConfig, LayoutGroup } from './types'

interface KonvaBaseplatesDeps {
  getGridConfig(): GridConfig
  /** Baseplates were moved or resized on the canvas. */
  onChanged(ids: string[]): void
  onSelected(ids: string[]): void
  /**
   * A drag or resize of baseplates starts, with this node. The engine records everything as it
   * is, and `LayoutEngine.callOffDrag` puts it back.
   */
  onGestureStart(grabbed: Konva.Node): void
  /** A resize is done. A drag is ended by `contents.drop`. */
  onGestureEnd(): void
  /** Set while the engine calls a gesture off: its end is then no change. */
  isCallingOffDrag(): boolean
  /** The bins that go along when these baseplates are dragged. */
  contents: {
    pickUp(baseplateIds: string[]): void
    /** Draw them this far from where they were. */
    carry(dx: number, dy: number): void
    /**
     * Move them this far, and the baseplates with `movePlates`, as one change. Returns whether
     * they did: if not, everything is back where it was.
     */
    drop(dx: number, dy: number, movePlates: () => void): boolean
  }
}

// One teal that stands apart from the blue of bins, the purple of shapes and the amber of
// warnings, on a dark canvas and a light one.
const FILL = 'rgba(20, 184, 166, 0.06)'
const STROKE = '#14b8a6'
const OVERLAP_STROKE = '#f59e0b'
const PREVIEW_DASH = [6, 3]
/** Neither a bin nor a baseplate, on a dark canvas and a light one. */
const DRAWER_STROKE = '#a1a1aa'
/** The red a bin turns when it can't go where it was dropped. */
const REFUSED_STROKE = '#ef4444'
const REFUSED_FILL = 'rgba(239, 68, 68, 0.25)'
const REFUSED_MS = 1000

const NODE_NAME = 'baseplate'
const CELLS_NAME = '__cells'
const DRAWER_NAME = 'drawer'

interface Drag {
  /** The plate under the pointer: the others go as far as it does. */
  lead: string
  /** The plates dragged. The list has them where they started until they are dropped. */
  ids: Set<string>
  dx: number
  dy: number
}

/**
 * The baseplates on a Konva canvas: a layer of their own with its own selection.
 *
 * They can be picked, moved and resized only while `setActive(true)` holds (baseplate mode).
 * At any other time the layer takes no pointer events and has nothing selected.
 *
 * The drawer's outline is on this layer too, at all times: under the bins while those are worked
 * on, as the baseplates are, and looking the same then. It never takes a click. It can be what
 * is selected, by `DRAWER_ID`: alone, never with baseplates. It is then drawn in the baseplates'
 * color, with no handles.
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
  private drawer: Konva.Rect | null = null
  /** Whether the drawer is what is selected. Then no baseplate is. */
  private drawerSelected = false
  private dragEnabled = true
  private deps: KonvaBaseplatesDeps

  constructor(deps: KonvaBaseplatesDeps) {
    this.deps = deps
    this.layer.add(this.transformer)
    this.transformer.on('transformstart', () => this.deps.onGestureStart(this.transformer))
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
    this.transformer.nodes([])
    this.selectDrawer(false)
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

  move(ids: readonly string[], dx: number, dy: number): void {
    this.plates = this.plates.map((plate) =>
      ids.includes(plate.id) ? { ...plate, x: plate.x + dx, y: plate.y + dy } : plate
    )
    this.redraw()
  }

  remove(id: string): boolean {
    if (!this.plates.some((p) => p.id === id)) return false
    this.plates = this.plates.filter((p) => p.id !== id)
    this.redraw()
    return true
  }

  // ─── Selection and hit testing ────────────────────────────────────────────

  setActive(active: boolean): void {
    this.clearRefused()
    this.layer.listening(active)
    this.transformer.nodes([])
    this.selectDrawer(false)
    // The handles have to be reachable, so in baseplate mode the plates are on top. Their
    // fill is nearly clear, so what stands on them shows through.
    if (active) this.layer.moveToTop()
    this.layer.batchDraw()
  }

  /**
   * Select these baseplates, or the drawer when `DRAWER_ID` is among the ids and no baseplate
   * is: named together, the baseplates are what is selected. Ids of anything else are passed
   * over, and so is the drawer's when there is none.
   */
  select(ids: string[]): void {
    const nodes = ids.flatMap((id) => this.nodes.get(id) ?? [])
    this.transformer.nodes(nodes)
    this.transformer.resizeEnabled(nodes.length === 1)
    this.selectDrawer(nodes.length === 0 && ids.includes(DRAWER_ID))
    this.layer.batchDraw()
  }

  selectedIds(): string[] {
    if (this.drawerSelected) return [DRAWER_ID]
    return this.transformer.nodes().map((node) => node.id())
  }

  /** Whether this is the id of a baseplate. */
  has(id: string): boolean {
    return this.plates.some((plate) => plate.id === id)
  }

  /** Mark the drawer as selected or not, and draw its outline to match. */
  private selectDrawer(selected: boolean): void {
    this.drawerSelected = selected && this.drawer !== null
    this.drawer?.stroke(this.drawerSelected ? STROKE : DRAWER_STROKE)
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
    // The drawer is not one of the plates, and stays selected when they are drawn again.
    this.select(selected.filter((id) => id === DRAWER_ID || present.has(id)))
    this.transformer.moveToTop()
    this.layer.batchDraw()
  }

  /**
   * Outline the drawer under the baseplates, in baseplate mode and out of it. The outline
   * takes no pointer events itself, whatever its layer does, so nothing under or over it is
   * kept from a click. A drawer that is selected stays selected when it changes, and is not
   * once it is gone.
   */
  drawDrawer(drawer: DrawerData | null): void {
    this.drawer?.destroy()
    this.drawer = null
    if (!drawer) this.drawerSelected = false
    if (drawer) {
      this.drawer = new Konva.Rect({
        name: DRAWER_NAME,
        x: drawer.x,
        y: drawer.y - drawer.depth,
        width: drawer.width,
        height: drawer.depth,
        stroke: this.drawerSelected ? STROKE : DRAWER_STROKE,
        strokeWidth: 2,
        strokeScaleEnabled: false,
        listening: false
      })
      this.layer.add(this.drawer)
      this.drawer.moveToBottom()
    }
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
      this.deps.onGestureStart(node)
      this.drag = { lead: id, ids: new Set(moving), dx: 0, dy: 0 }
      this.deps.contents.pickUp(moving)
    })
    node.on('dragmove', () => {
      const drag = this.drag
      if (!drag) return
      if (drag.lead === id) {
        // As bins do: this one snaps to the grid, by the corner of its cells and not of its
        // padding, and the others keep their distance from it.
        const lead = this.plates.find((plate) => plate.id === id)!
        const rest = this.plates.filter((plate) => plate !== lead && drag.ids.has(plate.id))
        const start = this.center(lead)
        const shift = shiftOntoGrid(
          [lead, ...rest],
          node.x() - start.x,
          node.y() - start.y,
          this.deps.getGridConfig()
        )
        Object.assign(drag, shift)
        this.deps.contents.carry(shift.dx, shift.dy)
      }
      this.placeDragged(drag)
    })
    node.on('dragend', () => {
      const drag = this.drag
      if (!drag) return
      const moved = this.deps.contents.drop(drag.dx, drag.dy, () => {
        this.drag = null
        this.move([...drag.ids], drag.dx, drag.dy)
        this.deps.onChanged([...drag.ids])
      })
      if (moved && !this.selectedIds().includes(drag.lead)) {
        this.select([drag.lead])
        this.deps.onSelected([drag.lead])
      }
    })

    node.on('transform', () => this.previewResize(node))
    node.on('transformend', () => {
      if (this.deps.isCallingOffDrag()) return
      this.deps.onGestureEnd()
      this.removePreview()
      const plate = this.plates.find((p) => p.id === id)
      const next = plate && this.resizedBy(node, plate)
      // A click on a handle ends here too, and is not a change.
      const changed = next !== undefined && this.replace(next)
      this.redraw()
      if (changed) this.deps.onChanged([id])
    })
  }

  /** Whether baseplates are being dragged, or one is being resized. */
  isBusy(): boolean {
    return this.drag !== null || this.transformer.isTransforming()
  }

  /** End a drag or resize for `LayoutEngine.callOffDrag`, which then puts everything back. */
  stopGesture(): void {
    this.drag = null
    this.transformer.stopTransform()
    this.removePreview()
  }

  /** The node of every baseplate. */
  allNodes(): Konva.Group[] {
    return [...this.nodes.values()]
  }

  /** Draw the handles around where the selected baseplates are now. */
  updateFrame(): void {
    this.transformer.forceUpdate()
    this.layer.batchDraw()
  }

  private placeDragged(drag: Drag): void {
    for (const plate of this.plates) {
      if (!drag.ids.has(plate.id)) continue
      const { x, y } = this.center(plate)
      this.nodes.get(plate.id)!.position({ x: x + drag.dx, y: y + drag.dy })
    }
    this.updateFrame()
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

  private removePreview(): void {
    this.resizePreview?.destroy()
    this.resizePreview = null
  }
}
