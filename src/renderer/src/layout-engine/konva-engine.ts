import Konva from 'konva'
import mitt from 'mitt'
import type { LayoutEngine } from './interface'
import type {
  LayoutShape,
  LayoutGroup,
  LayoutSnapshot,
  LayoutPattern,
  LayoutItemGroup,
  LayoutBaseplate,
  GridConfig,
  ViewportState,
  ViewportInsets,
  ViewArea,
  ViewFit,
  EngineEventMap,
  GroupDecoration,
  GroupPlacement
} from './types'
import { KonvaGroupRenderer, isBinFurniture } from './konva-group-renderer'
import { TOUCH_TOLERANCE, checkGroupCollision, wouldOverlapAnotherGroup } from './collision'
import { quarterTurnAxes, quarterTurnShape, quarterTurnSize } from './quarter-turn'
import type { HitResult } from './input-action-handler'
import { largestFirst } from './stacking'
import {
  NO_ITEM_GROUPS,
  binsForItemGroup,
  binUnderItemGroup,
  indexItemGroups,
  nextItemGroupName,
  planGrouping,
  refusingItemGroup
} from './item-groups'
import type { ItemGroupIndex, PlacedMember } from './item-groups'
import {
  binsOnBaseplates,
  binForCopies,
  binsUnderCopies,
  binUnderMiddle,
  boxCenter,
  findContainingBinGroup,
  groupContainsPoint,
  isOverGroup,
  movedBox
} from './containment'
import type { ShapeAABB } from './containment'
import type { ShapeMove } from './arrange'
import { isBinGroup, isDivider } from './types'
import { canHold, canHoldPockets, isHollowBin } from './bin-contents'
import { DEFAULT_GRIDFINITY_CONFIG, depthToOpacity } from '../../../shared/types/project'
import { WALL_THICKNESS } from '../../../shared/gridfinity-dimensions'
import {
  MIN_DIVIDER_LENGTH,
  clipToInside,
  dividerEnds,
  dividerFromEnds,
  keepInside,
  snapEnd,
  snapMove
} from '../../../shared/dividers'
import type { Inside, SnapTargets } from '../../../shared/dividers'
import { onGrid } from './input-math'
import { viewToFit } from './fit-view'
import { polygonBboxCenter } from './polygon-center'
import { konvaShapeBounds } from './konva-shape-bounds'
import { KonvaBaseplates } from './konva-baseplates'
import { DEFAULT_BASEPLATE_SETTINGS, DRAWER_ID } from '../../../shared/baseplates'
import type { DrawerData } from '../../../shared/baseplates'
import { KonvaPatternRenderer, PATTERN_COPY, PATTERN_NODE } from './konva-pattern-renderer'
import {
  PATTERN_LIMITS,
  expandPattern,
  indexPatterns,
  layoutInstanceCount,
  livePatterns,
  settledChains,
  sourceChain,
  type ExpandOptions,
  type PatternLayout
} from '../../../shared/patterns'
import { settleItemGroups } from '../../../shared/item-groups'
import { patternFieldErrors } from '../../../shared/validation/project-validator'
import { outermostFinder } from '../lib/pattern-tree'
import { grownBox, pocketReach } from '../lib/pocket-reach'
import { unlockedItems } from '../lib/unlock-pattern'

// ─── Constants ──────────────────────────────────────────────────────────────────

const DEFAULT_BG = '#18181b'
const DEFAULT_GRID_COLOR = '#27272a'
const DEFAULT_GRID_ORIGIN = 'rgba(113, 113, 122, 0.35)'
const GRID_EXTENT = 10000
/** The furthest out, and the closest, the view zooms. */
const ZOOM_RANGE = { min: 0.1, max: 10 }

/**
 * A grid finer than this, in mm, is drawn with a line every few cells: each line is a shape of
 * its own on the canvas, and a cell of 1 mm would take 160,000 of them.
 */
const FINEST_GRID = 4

/** Changes after which the drawn patterns may be out of date. */
const PATTERN_INPUTS = new Set<keyof EngineEventMap>([
  'shapeMoved',
  'shapeResized',
  'shapeCreated',
  'shapeDeleted',
  'shapeUpdated',
  'shapeAdjusting',
  'shapeReassigned',
  'groupChanged',
  'groupMoved',
  'groupResized',
  'patternsChanged',
  'patternAdjusting'
])

/** Changes to one shape, named by `id`: they matter to patterns only for a source. */
const ONE_SHAPE_EVENTS = new Set<keyof EngineEventMap>([
  'shapeMoved',
  'shapeResized',
  'shapeUpdated',
  'shapeAdjusting'
])

/** Changes after which an item group may hold other items than it says, or too few. */
const ITEM_GROUP_INPUTS = new Set<keyof EngineEventMap>([
  'shapeCreated',
  'shapeDeleted',
  'shapeReassigned',
  'groupChanged',
  'patternsChanged',
  'itemGroupsChanged'
])

/** How faint bins and shapes are while baseplates are worked on. */
const DIMMED_OPACITY = 0.35

/**
 * How a pocket in no bin is drawn. Amber, like the mark on a bin that carries a warning
 * (`WARNING_MARK_STYLE`): it isn't cut. The line is heavier than a pocket's own and dashed, so
 * it stands out by more than its color. That is at least 3.5:1 on the light and dark canvas.
 */
export const LOOSE_POCKET_STYLE = {
  fill: 'rgba(245, 158, 11, 0.14)',
  stroke: '#c46508',
  strokeWidth: 2,
  dash: [8, 4]
}

const ZERO_EXTENT = { width: 0, height: 0 }

/** An array's count is its number of values, as repair makes it on open. */
function countsMatch(pattern: LayoutPattern): boolean {
  return pattern.axes.every(
    (axis) => axis.spacing.mode !== 'array' || axis.spacing.values.length === axis.count
  )
}

const CORNER_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
/** A divider is made longer or shorter from its ends. Its thickness is set in the sidebar. */
const END_ANCHORS = ['middle-left', 'middle-right']

/** How near a divider's end must come to a wall or another divider to snap to it, in px. */
const DIVIDER_SNAP_PX = 8

/** The fine grid a divider's end snaps to with Ctrl or Cmd held, in mm, as shapes are drawn. */
const DIVIDER_GRID = 1
const ALL_ANCHORS = [
  ...CORNER_ANCHORS,
  'top-center',
  'middle-left',
  'middle-right',
  'bottom-center'
]

// ─── Helpers ────────────────────────────────────────────────────────────────────

function layoutShapeToKonva(shape: LayoutShape): Konva.Shape {
  let node: Konva.Shape

  switch (shape.type) {
    case 'rect':
      node = new Konva.Rect({
        width: shape.width,
        height: shape.height,
        cornerRadius: shape.cornerRadius ?? 0,
        // Offset so x,y = centroid
        offsetX: shape.width / 2,
        offsetY: shape.height / 2
      })
      break
    case 'circle':
      // Konva ellipses are center-based by default — matches centroid convention
      node = new Konva.Ellipse({
        radiusX: shape.radiusX,
        radiusY: shape.radiusY
      })
      break
    case 'polygon': {
      const c = polygonBboxCenter(shape.points)
      node = new Konva.Line({
        points: shape.points.flatMap((p) => [p.x, p.y]),
        closed: true,
        offsetX: c.x,
        offsetY: c.y
      })
      break
    }
    case 'svgPath':
      node = new Konva.Path({
        data: shape.pathData,
        fillRule: shape.fillRule
      })
      break
    case 'meshImport':
      node = new Konva.Rect({
        width: 100,
        height: 100,
        offsetX: 50,
        offsetY: 50
      })
      break
    case 'divider':
      // Along its line, centered on its center, with its ends rounded past its ends as they
      // are printed: half its thickness at each end.
      node = new Konva.Rect({
        width: shape.length + shape.thickness,
        height: shape.thickness,
        cornerRadius: shape.thickness / 2,
        offsetX: (shape.length + shape.thickness) / 2,
        offsetY: shape.thickness / 2
      })
      break
  }

  node.setAttrs({
    id: shape.id,
    name: 'shape',
    x: shape.x,
    y: shape.y,
    rotation: shape.rotation,
    fill: shape.fill,
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    strokeScaleEnabled: false,
    scaleX: shape.scaleX ?? 1,
    scaleY: shape.scaleY ?? 1,
    draggable: true
  })

  return node
}

/**
 * Every item on the canvas as it was when a gesture started, whole. The data of the bins
 * (`groupMap`) is not in it: a gesture changes only their nodes until it is committed.
 */
interface GestureStart {
  /** The node of each shape, bin, pattern at every level and baseplate, with all its attributes. */
  nodes: Map<string, { node: Konva.Node; attrs: Konva.NodeConfig }>
  shapes: Map<string, LayoutShape>
  /** What the frame around the selection was on, and how far it was turned. */
  frame: { nodes: Konva.Node[]; rotation: number }
  /** The bin each shape and pattern the gesture is on, and the middle of its group, was over. */
  bins: Map<string, string | null>
  /** The item whose drag this is: the one the pointer has hold of. */
  lead: Konva.Node | null
  /** What a drag of several items moves, or null when the lead goes alone: see `movingWith`. */
  moving: Set<Konva.Node> | null
  /** How far a drag of several items has gone, in mm. */
  moved: { x: number; y: number }
}

function noGesture(): GestureStart {
  return {
    nodes: new Map(),
    shapes: new Map(),
    frame: { nodes: [], rotation: 0 },
    bins: new Map(),
    lead: null,
    moving: null,
    moved: { x: 0, y: 0 }
  }
}

/** Whether two pieces of a layout hold the same. */
function sameData(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The outermost pattern a level of one is in, which is what is in the bin. Else the node itself. */
function wholePattern(node: Konva.Node): Konva.Node {
  const parent = node.getParent()
  return node.name() === PATTERN_NODE && parent?.name() === PATTERN_NODE
    ? wholePattern(parent)
    : node
}

/** Whether a drag that ends this far from where it began moved nothing, but for rounding. */
function isPutBack({ x, y }: { x: number; y: number }): boolean {
  return Math.hypot(x, y) < TOUCH_TOLERANCE
}

// ─── KonvaEngine ────────────────────────────────────────────────────────────────

export class KonvaEngine implements LayoutEngine {
  private stage: Konva.Stage | null = null
  private mainLayer: Konva.Layer | null = null
  private gridLayer: Konva.Layer | null = null
  private disposed = false
  private resizeObserver: ResizeObserver | null = null
  private emitter = mitt<EngineEventMap>()
  private batchDepth = 0
  /** A shape or bin was removed in the batch: drop the patterns left without a source at its end. */
  private deadPatternsPending = false
  private batchedEvents: Array<() => void> = []
  /** Counts the changes reported, a batch as one: see `getRevision`. */
  private revision = 0
  /** Bins and the layer whose shapes are to be stacked again when the change is done. */
  private unstacked = new Set<Konva.Container>()
  private interacting = false
  private _dragEnabled = true
  private transformer: Konva.Transformer | null = null

  // Internal state maps
  private shapeMap = new Map<string, LayoutShape>()
  private konvaMap = new Map<string, Konva.Shape>()
  private groupMap = new Map<string, LayoutGroup>()
  private rendererMap = new Map<string, KonvaGroupRenderer>()
  private gridConfig: GridConfig = {
    size: 42,
    enabled: true,
    visible: true,
    origin: { x: 0, y: 0 }
  }
  private baseplates = new KonvaBaseplates({
    getGridConfig: () => this.gridConfig,
    onChanged: (ids) => this.emit('baseplatesChanged', { ids }),
    onSelected: (ids) => this.emit('selectionChanged', { ids }),
    onGestureStart: (grabbed) => this.startGesture(grabbed),
    onGestureEnd: () => this.endGesture(),
    isCallingOffDrag: () => this.callingOffDrag,
    contents: {
      pickUp: (ids) => this.pickUpContents(ids),
      carry: (dx, dy) => this.carryContents(dx, dy),
      drop: (dx, dy, movePlates) => this.dropContents(dx, dy, movePlates)
    }
  })
  /** Whether baseplates are dragged with the bins on them: see `setMoveContents`. */
  private moveContents = DEFAULT_BASEPLATE_SETTINGS.moveContents
  /** The bins a drag of baseplates takes along. */
  private carried = new Set<string>()
  /** Whether baseplates are worked on instead of bins and shapes: see `setBaseplateMode`. */
  private baseplateMode = false
  /** The drawer the baseplates go in (spec 014), when one is set. */
  private drawer: DrawerData | null = null
  /** The drawer from before a transient change that is not recorded yet, or null without one. */
  private adjustedDrawer: { from: DrawerData | null } | null = null
  /** The baseplates with a transient change that is not recorded yet, as they were before it. */
  private adjustedBaseplates = new Map<string, LayoutBaseplate>()
  private patterns: LayoutPattern[] = []
  private itemGroups: LayoutItemGroup[] = []
  /** The group whose members are selected one by one, until something else is: see `stepIn`. */
  private enteredGroup: string | null = null
  /**
   * Shapes that moved or changed bins, each with the bin it was in before: their groups' bins
   * are settled at the end of the change.
   */
  private movedShapes = new Map<string, string | null>()
  /** Whether item groups moved as a whole go by their middle: only in a drag on the canvas. */
  private groupsByCenter = false
  /** Set when a change may have left the item groups out of step, until the end of it. */
  private itemGroupsStale = false
  private patternRenderer = new KonvaPatternRenderer({
    layout: () => this.patternLayout(),
    shapeNode: (id) => this.konvaMap.get(id),
    expandOptions: () => this.expandOptions(),
    onCreate: (group, id) => this.wirePatternGroup(group, id)
  })
  /** Patterns added with `transient`: previews, left out of every snapshot. */
  private previewPatternIds = new Set<string>()
  /** Set while a snapshot loads, so patterns are drawn once, at the end. */
  private loadingSnapshot = false
  /** Set when a change inside a batch may need patterns drawn again, at the batch's end. */
  private patternsStale = false
  /** Sources that may have changed, or their patterns: checked at the end of the change. */
  private sourcesToCheck = new Set<string>()
  /** For a source being changed, what decided its bin before the change (`binKey`). */
  private binKeysBefore = new Map<string, string>()
  private themeColors = {
    background: DEFAULT_BG,
    grid: DEFAULT_GRID_COLOR,
    gridOrigin: DEFAULT_GRID_ORIGIN
  }
  private bgRect: Konva.Rect | null = null
  private gridBgRect: Konva.Rect | null = null
  private insets: ViewportInsets = {}
  /** mm per height unit — used to derive depth-based shape opacity. */
  private unitHeight = 7
  /** How far in from a bin's edge on the canvas the inside of its walls is, in mm. */
  private wallInset = DEFAULT_GRIDFINITY_CONFIG.tolerance + WALL_THICKNESS
  /** Groups marked as carrying a warning, including ids that have no group at the moment. */
  private warnedGroupIds = new Set<string>()
  /** Currently highlighted group ID during shape drag (for drop-target feedback). */
  private highlightedGroupId: string | null = null
  /**
   * Items selected together with the bin they are in. The handles are only on the bin, so they
   * are not among the selected ids, but a drag of one is a drag of the selection.
   */
  private selectedInBins = new Set<string>()
  /** The selected shapes as they were when the handles were grabbed. */
  private shapesAtTransformStart: string | null = null
  /** What the last drag, resize or turn started from: see `startGesture`. */
  private gesture = noGesture()
  /** Set while a gesture is called off: its end is then not a drop or a new size. */
  private callingOffDrag = false

  // Pan/zoom, click-select, and rubber-band now handled by GestureRecognizer (#226)

  // ─── Lifecycle ──────────────────────────────────────────────────────────────

  mount(container: HTMLDivElement): void {
    const width = container.clientWidth || 800
    const height = container.clientHeight || 600

    this.stage = new Konva.Stage({
      container,
      width,
      height
    })

    this.gridLayer = new Konva.Layer({ listening: false })
    this.mainLayer = new Konva.Layer()

    this.stage.add(this.gridLayer)
    this.stage.add(this.baseplates.layer)
    this.stage.add(this.mainLayer)

    // Create transformer
    this.transformer = new Konva.Transformer({
      keepRatio: false,
      borderStroke: '#60a5fa',
      borderStrokeWidth: 1.5,
      borderDash: [4, 3],
      anchorStroke: '#60a5fa',
      anchorFill: '#18181b',
      anchorSize: 8,
      anchorCornerRadius: 2,
      rotateAnchorOffset: 20,
      padding: 2,
      // A resize is of the shape alone, however heavy its line is.
      ignoreStroke: true
    })
    this.mainLayer.add(this.transformer)
    this.transformer.on('transformstart', () => {
      this.shapesAtTransformStart = this.transformedShapesState()
      if (this.transformer) this.startGesture(this.transformer)
    })
    this.transformer.on('transformend', () => this.finishShapeTransform())

    // Visible background on grid layer (beneath grid lines)
    this.gridBgRect = new Konva.Rect({
      x: -GRID_EXTENT,
      y: -GRID_EXTENT,
      width: GRID_EXTENT * 2,
      height: GRID_EXTENT * 2,
      fill: this.themeColors.background,
      listening: false
    })
    this.gridLayer.add(this.gridBgRect)

    // Transparent click-detection rect on main layer
    this.bgRect = new Konva.Rect({
      x: -GRID_EXTENT,
      y: -GRID_EXTENT,
      width: GRID_EXTENT * 2,
      height: GRID_EXTENT * 2,
      fill: 'transparent',
      listening: true,
      name: 'background'
    })
    this.mainLayer.add(this.bgRect)
    this.bgRect.moveToBottom()

    this.drawGrid()
    this.setupEventHandlers()

    // Center origin in the visible (unoccluded) area of the viewport
    this.centerOrigin()

    this.resizeObserver = new ResizeObserver((entries) => {
      if (this.disposed || !this.stage) return
      for (const entry of entries) {
        const { width: w, height: h } = entry.contentRect
        this.stage.width(w)
        this.stage.height(h)
        this.redrawGrid()
      }
    })
    this.resizeObserver.observe(container)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.emitter.all.clear()
    window.removeEventListener('mouseup', this.endInteraction, true)
    this.resizeObserver?.disconnect()
    this.resizeObserver = null

    this.patternRenderer.destroyAll()
    this.baseplates.clearRefused()
    if (this.stage) {
      this.stage.destroy()
      this.stage = null
    }

    this.mainLayer = null
    this.gridLayer = null
    this.transformer = null
    this.shapeMap.clear()
    this.konvaMap.clear()
    this.groupMap.clear()
    this.rendererMap.clear()
  }

  resize(width: number, height: number): void {
    if (!this.stage || this.disposed) return
    this.stage.width(width)
    this.stage.height(height)
    this.redrawGrid()
  }

  // ─── Shape CRUD ─────────────────────────────────────────────────────────────

  addShape(shape: LayoutShape): void {
    if (this.disposed || !this.mainLayer) return
    this.callOffDrag()
    const node = layoutShapeToKonva(shape)
    this.shapeMap.set(shape.id, { ...shape })
    this.konvaMap.set(shape.id, node)

    // Shapes move freely — no grid snap (only bins snap to the bin grid).

    // Highlight target bin during shape drag (drop-target feedback)
    node.on('dragmove', () => {
      // A pattern's copies go where its source goes.
      this.patternRenderer.follow(shape.id)
      if (this.gesture.moving) return
      // The bin the drop would use (`reassignByCentroid`).
      const targetBin = this.binUnder(node.id())
      // A bin that would refuse the shape is not lit up as somewhere to drop it.
      const data = this.shapeMap.get(node.id())
      const own = targetBin && data && canHold(targetBin, data) ? targetBin.id : null
      const inGroup = this.binWithItsGroup(node.id(), () => this.memberBoxes(node.id()))
      const targetId = inGroup === undefined ? own : inGroup
      if (targetId !== this.highlightedGroupId) {
        if (this.highlightedGroupId) {
          this.rendererMap.get(this.highlightedGroupId)?.unhighlight()
        }
        if (targetId) {
          this.rendererMap.get(targetId)?.highlight()
        }
        this.highlightedGroupId = targetId
      }
    })

    // A divider dragged on its own snaps to the walls and to the other dividers, and stays
    // inside its bin.
    if (isDivider(shape)) {
      node.on('dragmove', (e) => {
        if (!this.gesture.moving) this.snapDividerDrag(shape.id, e.evt)
      })
    }

    this.wireDrag(node, () => {
      if (this.refuseMove([shape.id]) || this.refusesPocketLimit([shape.id])) {
        this.clearDropHighlight()
        this.putBack([shape.id])
        return
      }
      // One change: listeners see the shape at its new position and in its
      // new bin together, so the move is a single undo step.
      this.batch(() => {
        this.evaluateShapeReassignment(shape.id)

        const data = this.shapeMap.get(shape.id)
        if (data) {
          data.x = node.x()
          data.y = node.y()
        }
        this.emit('shapeMoved', { id: shape.id, x: node.x(), y: node.y() })
      })
    })

    // Rects and ellipses: reset scale live so they stay crisp and corner radii don't distort.
    // The end of a transform is handled once for every shape in it: `finishShapeTransform`.
    node.on('transform', () => this.foldScaleIntoSize(shape.id))

    if (shape.groupId && this.rendererMap.has(shape.groupId)) {
      this.rendererMap.get(shape.groupId)!.konvaGroup.add(node)
    } else {
      this.mainLayer.add(node)
      // Keep transformer on top
      this.transformer?.moveToTop()
    }
    this.restackShapes(node.getParent())

    this.applyBinLook(shape, node)
    this.mainLayer.batchDraw()
    this.emit('shapeCreated', { shape: { ...shape } })
  }

  /**
   * Put the shapes in `parent` (a bin, or the layer for loose shapes) largest at the bottom,
   * so the smallest shape under the pointer is the one a click or drag takes.
   *
   * Shapes only trade places with each other: the places that held shapes still hold shapes,
   * and everything else (bins, a bin's background and its artwork) is left exactly where it
   * was. In the layer that can put one loose shape above a bin that another was above.
   *
   * In a batch, and while a snapshot loads, it is done once at the end: sorting thousands of
   * shapes again for each one added takes minutes.
   */
  private restackShapes(parent: Konva.Node | null | undefined): void {
    if (!(parent instanceof Konva.Container)) return
    if (this.batchDepth > 0 || this.loadingSnapshot) this.unstacked.add(parent)
    else this.stackShapes(parent)
  }

  private stackPending(): void {
    const parents = [...this.unstacked]
    this.unstacked.clear()
    for (const parent of parents) this.stackShapes(parent)
  }

  private stackShapes(parent: Konva.Container): void {
    const nodes = parent
      .getChildren((child) => child.name() === 'shape')
      .sort((a, b) => a.zIndex() - b.zIndex())
    if (nodes.length < 2) return
    // The places shapes have now, bottom first. They are handed out again in the new order.
    const places = nodes.map((node) => node.zIndex())
    const order = largestFirst(
      nodes.map((node) => {
        const bounds = this.getShapeBounds(node.id())
        const area = bounds ? (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY) : 0
        return { id: node.id(), area }
      })
    )
    order.forEach((id, i) => {
      const node = this.konvaMap.get(id)
      if (!node) return
      const from = node.zIndex()
      const to = places[i]
      if (from === to) return
      // Swap with the shape that is in its place. Moving one node shifts every node between
      // the two places by one, and moving the other back undoes exactly that shift.
      const other = parent.children[to]
      node.zIndex(to)
      other.zIndex(from)
    })
  }

  /**
   * Rects and ellipses take a resize as a new size, not a scale, so they stay crisp and
   * corner radii don't distort. Polygons and paths are vector shapes and keep their scale.
   */
  private foldScaleIntoSize(id: string): void {
    const data = this.shapeMap.get(id)
    const node = this.konvaMap.get(id)
    if (!data || !node) return
    // A handle dragged past the opposite edge gives a negative scale. These shapes are the
    // same mirrored, so only the amount counts: a size is never negative.
    const sx = Math.abs(node.scaleX())
    const sy = Math.abs(node.scaleY())
    if (node.scaleX() === 1 && node.scaleY() === 1) return

    if (data.type === 'rect') {
      node.scaleX(1)
      node.scaleY(1)
      data.width = (node as Konva.Rect).width() * sx
      data.height = (node as Konva.Rect).height() * sy
      ;(node as Konva.Rect).width(data.width)
      ;(node as Konva.Rect).height(data.height)
      node.offsetX(data.width / 2)
      node.offsetY(data.height / 2)
    } else if (data.type === 'circle') {
      node.scaleX(1)
      node.scaleY(1)
      const ellipse = node as Konva.Ellipse
      data.radiusX = ellipse.radiusX() * sx
      data.radiusY = ellipse.radiusY() * sy
      ellipse.radiusX(data.radiusX)
      ellipse.radiusY(data.radiusY)
    } else if (data.type === 'divider') {
      // Only its length: the end handles pull along the line. The node is longer than the
      // line by its rounded ends.
      node.scaleX(1)
      node.scaleY(1)
      const rect = node as Konva.Rect
      data.length = Math.max(0, rect.width() * sx - data.thickness)
      rect.width(data.length + data.thickness)
      node.offsetX(rect.width() / 2)
    }
  }

  /** The shapes the handles are on. A bin handles its own resize. */
  private transformedShapeIds(): string[] {
    return (this.transformer?.nodes() ?? [])
      .filter((node) => node.name() === 'shape')
      .map((node) => node.id())
  }

  /** The shapes the handles are on, as text to compare before and after a transform. */
  private transformedShapesState(): string {
    return JSON.stringify(this.transformedShapeIds().map((id) => this.getShape(id)))
  }

  /**
   * The handles were let go after turning or resizing the selected shapes. Each shape goes
   * to the bin its center is now in, then all of them are stored and reported together, so
   * the whole transform is one change and one undo step.
   */
  private finishShapeTransform(): void {
    if (this.disposed || !this.transformer || this.callingOffDrag) return
    const ids = this.transformedShapeIds()
    if (ids.length === 0) return

    // A click on a handle that moved nothing is not a change.
    const before = this.shapesAtTransformStart
    this.shapesAtTransformStart = null
    if (before !== null && before === this.transformedShapesState()) return

    // The pocket of a pattern in a bin goes by its copies, as in any change to a pattern: that
    // is settled at the end of the change (`checkSourceBins`).
    const byCenter = ids.filter(
      (id) => !this.isPatternSource(id) || !this.shapeMap.get(id)?.groupId
    )
    // Turned or resized so its center, or that of its group of pockets, is in a bin that can't
    // hold it, every shape goes back.
    const refused =
      before !== null && (this.refuseMove(byCenter) || this.refusesPocketLimit(byCenter))
    if (refused) {
      this.putBack(ids)
      return
    }

    this.batch(() => {
      for (const id of ids) this.foldScaleIntoSize(id)
      for (const id of byCenter) this.reassignByCentroid(id)
      for (const id of ids) {
        const data = this.shapeMap.get(id)
        const node = this.konvaMap.get(id)
        if (!data || !node) continue
        // Read after reassigning: a shape's position is measured from its bin.
        // A skew cannot be stored. None is expected now, and none is left to show a shape
        // that is not the one saved.
        node.skewX(0)
        node.skewY(0)
        data.x = node.x()
        data.y = node.y()
        data.rotation = node.rotation()
        // A polygon or path says only that it changed, below.
        this.noteMoved(id, data.groupId)
        if (data.type === 'divider') this.fitDivider(id, 'handles')

        if (data.type === 'rect') {
          this.emit('shapeResized', { id, width: data.width, height: data.height })
        } else if (data.type === 'circle') {
          this.emit('shapeResized', { id, radiusX: data.radiusX, radiusY: data.radiusY })
        } else {
          if (data.type === 'polygon') {
            const sx = node.scaleX()
            const sy = node.scaleY()
            const pts = (node as Konva.Line).points()
            data.points = []
            for (let i = 0; i < pts.length; i += 2) {
              data.points.push({ x: pts[i] * sx, y: pts[i + 1] * sy })
            }
          }
          // A polygon or path has no size to report, but it has changed all the same.
          this.emit('shapeUpdated', { id })
        }
      }
      // Nor is it moved for its group (spec 016): that stays in the bin.
      for (const id of ids) if (!byCenter.includes(id)) this.movedShapes.delete(id)
      // A resized shape may now be larger or smaller than its neighbors.
      const parents = new Set(ids.map((id) => this.konvaMap.get(id)?.getParent()))
      for (const parent of parents) this.restackShapes(parent)
      // Turning a selection changes which of its handles are safe to offer.
      this.limitResizeHandles()
      this.transformer?.forceUpdate()
      this.mainLayer?.batchDraw()
    })
  }

  updateShape(id: string, patch: Partial<LayoutShape>, options?: { transient?: boolean }): void {
    if (this.disposed) return
    this.callOffDrag()
    const existing = this.shapeMap.get(id)
    if (!existing) return
    if (this.isPatternSource(id)) this.beforeSourceChange(id)

    const updated = { ...existing, ...patch, id } as LayoutShape
    this.shapeMap.set(id, updated)

    const node = this.konvaMap.get(id)
    if (!node) return

    const attrs: Record<string, unknown> = {}
    if (patch.x !== undefined) attrs.x = patch.x
    if (patch.y !== undefined) attrs.y = patch.y
    if (patch.rotation !== undefined) attrs.rotation = patch.rotation
    if (patch.fill !== undefined) attrs.fill = patch.fill
    if (patch.stroke !== undefined) attrs.stroke = patch.stroke
    if (patch.strokeWidth !== undefined) attrs.strokeWidth = patch.strokeWidth
    if ('width' in patch && patch.width !== undefined) attrs.width = patch.width
    if ('height' in patch && patch.height !== undefined) attrs.height = patch.height
    if ('radiusX' in patch && patch.radiusX !== undefined) attrs.radiusX = patch.radiusX
    if ('radiusY' in patch && patch.radiusY !== undefined) attrs.radiusY = patch.radiusY
    if ('cornerRadius' in patch) attrs.cornerRadius = patch.cornerRadius ?? 0
    if (updated.type === 'divider') {
      if ('length' in patch || 'thickness' in patch) {
        attrs.width = updated.length + updated.thickness
        attrs.offsetX = (updated.length + updated.thickness) / 2
      }
      if ('thickness' in patch) {
        attrs.height = updated.thickness
        attrs.offsetY = updated.thickness / 2
        attrs.cornerRadius = updated.thickness / 2
      }
    }

    if (updated.type === 'polygon' && 'points' in patch) {
      // Its handles leave a scale on the node, which the new points already have in them.
      const center = polygonBboxCenter(updated.points)
      attrs.points = updated.points.flatMap(({ x, y }) => [x, y])
      attrs.offsetX = center.x
      attrs.offsetY = center.y
      attrs.scaleX = 1
      attrs.scaleY = 1
    }
    if (updated.type === 'svgPath' || updated.type === 'meshImport') {
      if (patch.scaleX !== undefined) attrs.scaleX = patch.scaleX
      if (patch.scaleY !== undefined) attrs.scaleY = patch.scaleY
    }

    // Update rect offset when dimensions change (centroid convention)
    if (updated.type === 'rect') {
      if ('width' in patch || 'height' in patch) {
        attrs.offsetX = updated.width / 2
        attrs.offsetY = updated.height / 2
      }
    }

    node.setAttrs(attrs)
    // A change of size or angle can change which shape is the smaller. Not while a value is
    // being scrubbed: the order settles when the change does.
    const resized = [
      'width',
      'height',
      'radiusX',
      'radiusY',
      'points',
      'pathData',
      'length',
      'thickness',
      'rotation',
      'scaleX',
      'scaleY'
    ].some((key) => key in patch)
    if (resized && !options?.transient) this.restackShapes(node.getParent())

    if (['metadata', 'fill', 'stroke', 'strokeWidth'].some((key) => key in patch)) {
      this.applyBinLook(updated, node)
    }

    // A new ratio lock or angle can change which resize handles the selection may have.
    if (
      (patch.lockAspectRatio !== undefined || patch.rotation !== undefined) &&
      this.getSelectedIds().includes(id)
    ) {
      this.limitResizeHandles()
    }

    this.mainLayer?.batchDraw()

    this.emit(options?.transient ? 'shapeAdjusting' : 'shapeUpdated', { id })
  }

  /**
   * Draw a shape for the bin it is in, or for being in none. A pocket in no bin isn't cut, and
   * is marked (`LOOSE_POCKET_STYLE`). In a bin, the deeper its pocket relative to the deepest
   * that is safe there, the more solid it is, and Auto (depth null or not set) is fully solid.
   */
  private applyBinLook(shape: LayoutShape, node: Konva.Shape): void {
    const loose = shape.groupId === null && !isDivider(shape)
    const { fill, stroke, strokeWidth } = shape
    node.setAttrs(loose ? LOOSE_POCKET_STYLE : { fill, stroke, strokeWidth, dash: [] })
    if (!shape.groupId) {
      node.opacity(1)
      return
    }
    const group = this.groupMap.get(shape.groupId)
    if (!group || !isBinGroup(group)) {
      node.opacity(1)
      return
    }
    const meta = shape.metadata as { pocket?: { depth?: number | null } } | undefined
    const opacity = depthToOpacity(meta?.pocket?.depth, group.metadata.heightUnits, this.unitHeight)
    node.opacity(opacity)
  }

  /** Take the drop-target highlight off whichever bin has it. */
  private clearDropHighlight(): void {
    if (!this.highlightedGroupId) return
    this.rendererMap.get(this.highlightedGroupId)?.unhighlight()
    this.highlightedGroupId = null
  }

  removeShape(id: string): void {
    if (this.disposed) return
    const node = this.konvaMap.get(id)
    if (!node) return
    this.callOffDrag()

    const shape = this.shapeMap.get(id)
    if (shape?.groupId) {
      const group = this.groupMap.get(shape.groupId)
      if (group) {
        group.childIds = group.childIds.filter((cid) => cid !== id)
      }
    }

    node.destroy()
    this.shapeMap.delete(id)
    this.konvaMap.delete(id)
    this.mainLayer?.batchDraw()
    // One change: the shape and the patterns of it go together.
    this.batch(() => {
      this.emit('shapeDeleted', { id })
      this.deadPatternsPending = true
    })
  }

  looseShapeBounds(shape: LayoutShape): ShapeAABB {
    const node = layoutShapeToKonva(shape)
    const top = new Konva.Group()
    top.add(node)
    const bounds = konvaShapeBounds(node, top)
    top.destroy()
    return bounds
  }

  getShapeBounds(id: string): ShapeAABB | undefined {
    const node = this.konvaMap.get(id)
    if (!node || !this.mainLayer) return undefined
    return konvaShapeBounds(node, this.mainLayer)
  }

  translateShapes(moves: ShapeMove[], options?: { into?: string }): void {
    this.callOffDrag()
    if (this.disposed) return
    this.batch(() => {
      const moving = moves.filter(({ dx, dy }) => dx !== 0 || dy !== 0)
      const startBins = this.binsUnder(moving.map(({ id }) => id))
      const moved = new Map<string, { x: number; y: number }>()
      for (const { id, dx, dy } of moving) {
        const node = this.konvaMap.get(id)
        if (!node) continue
        moved.set(id, node.position())
        // Bins are neither rotated nor scaled, so a world-space offset is the
        // same offset in a bin's local coordinates.
        node.position({ x: node.x() + dx, y: node.y() + dy })
      }
      // A move that would put a shape in a bin that can't hold it moves nothing.
      const ids = [...moved.keys()]
      if (this.refuseMove(ids, [], startBins) || this.refusesPocketLimit(ids)) {
        for (const [id, start] of moved) this.konvaMap.get(id)?.position(start)
        this.mainLayer?.batchDraw()
        return
      }
      // Each counts as having been in the bin named, so that is the one its group keeps. Also one
      // that is where it should be already.
      if (options?.into) for (const { id } of moves) this.movedShapes.set(id, options.into)
      // Reassign after every shape is in place, then report final positions. A divider
      // stays inside the walls of the bin it ends up in.
      for (const id of moved.keys()) this.reassignByCentroid(id)
      for (const id of moved.keys()) this.fitDivider(id, 'moved')
      for (const id of moved.keys()) {
        const node = this.konvaMap.get(id)
        const data = this.shapeMap.get(id)
        if (!node || !data) continue
        data.x = node.x()
        data.y = node.y()
        this.emit('shapeMoved', { id, x: node.x(), y: node.y() })
      }
      this.transformer?.forceUpdate()
      this.mainLayer?.batchDraw()
    })
  }

  getShape(id: string): LayoutShape | undefined {
    const data = this.shapeMap.get(id)
    if (!data) return undefined

    const node = this.konvaMap.get(id)
    if (!node) return { ...data }

    const result = { ...data }
    result.x = node.x()
    result.y = node.y()
    result.rotation = node.rotation()
    const sx = node.scaleX()
    const sy = node.scaleY()

    if (result.type === 'rect') {
      result.width = (node as Konva.Rect).width() * sx
      result.height = (node as Konva.Rect).height() * sy
    } else if (result.type === 'circle') {
      result.radiusX = (node as Konva.Ellipse).radiusX() * sx
      result.radiusY = (node as Konva.Ellipse).radiusY() * sy
    } else if (result.type === 'polygon') {
      const pts = (node as Konva.Line).points()
      result.points = []
      for (let i = 0; i < pts.length; i += 2) {
        result.points.push({ x: pts[i] * sx, y: pts[i + 1] * sy })
      }
    } else if (result.type === 'divider') {
      result.length = (node as Konva.Rect).width() * sx - result.thickness
    } else if (sx !== 1 || sy !== 1) {
      result.scaleX = sx
      result.scaleY = sy
    } else {
      // A path or mesh at its own size has no scale, whether or not it had one before.
      delete result.scaleX
      delete result.scaleY
    }

    return result
  }

  getAllShapes(): LayoutShape[] {
    return Array.from(this.shapeMap.keys()).map((id) => this.getShape(id)!)
  }

  // ─── Group Operations ──────────────────────────────────────────────────────

  createGroup(given: LayoutGroup): void {
    if (this.disposed || !this.mainLayer) return
    this.callOffDrag()
    // A hollow bin holds no pockets. One given with some is made solid, keeping them, as a
    // file is put right when it is opened (`repairLayout`). Its shapes may not be added yet:
    // those it holds are checked as they are added.
    const group =
      isHollowBin(given) && given.childIds.some((id) => this.isPocket(id))
        ? { ...given, metadata: { ...given.metadata, hollow: false } }
        : given
    this.groupMap.set(group.id, { ...group })
    if (group.itemGroupId && !this.loadingSnapshot) this.itemGroupsStale = true

    const renderer = new KonvaGroupRenderer(
      group,
      {
        layer: this.mainLayer,
        getGridConfig: () => this.gridConfig,
        getTransformer: () => this.transformer,
        setHandles: (nodes) => this.setHandles(nodes),
        getAllGroups: () => this.getAllGroups(),
        isDraggedWithOthers: () => this.gesture.moving !== null,
        isCallingOffDrag: () => this.callingOffDrag
      },
      (id, x, y) => {
        // One that snaps back to where it was has not moved, so nothing changes.
        const node = this.rendererMap.get(id)!.konvaGroup
        const from = this.startOf(node)
        if (isPutBack({ x: node.x() - from.x, y: node.y() - from.y })) {
          this.putBack([id])
          return
        }
        const g = this.groupMap.get(id)
        if (g) {
          g.x = x
          g.y = y
        }
        this.emit('groupMoved', { id, x, y })
      },
      (id, x, y, width, height) => {
        // One change: the new size and every shape taken in or released by it are
        // reported together, so the resize is a single undo step.
        this.batch(() => {
          const g = this.groupMap.get(id)
          const before = g ? { ...g } : undefined
          if (g) {
            g.x = x
            g.y = y
            g.width = width
            g.height = height
            // Update bin metadata units if this is a bin group
            const meta = g.metadata as Record<string, unknown> | undefined
            if (meta && typeof meta.widthUnits === 'number') {
              meta.widthUnits = Math.round(width / this.gridConfig.size)
              meta.depthUnits = Math.round(height / this.gridConfig.size)
            }
            // The user-handle resize commits state directly through this callback and
            // doesn't go through updateGroup, so it reassigns shapes here too.
            this.reassignShapesAfterResize(id, before)
          }
          this.emit('groupResized', { id, width, height })
          this.emit('groupChanged', { groupId: id, childIds: [...(g?.childIds ?? [])] })
        })
      },
      (id, reason) => {
        this.emit('collisionRejected', { id, reason })
      }
    )
    this.rendererMap.set(group.id, renderer)
    renderer.setWarning(this.warnedGroupIds.has(group.id))

    this.wireDrag(renderer.konvaGroup, () => renderer.drop())

    // Move children into group (positions relative to group centroid)
    const centroidX = group.x + group.width / 2
    const centroidY = group.y - group.height / 2
    for (const childId of group.childIds) {
      const node = this.konvaMap.get(childId)
      if (node) {
        const absX = node.x()
        const absY = node.y()
        node.moveTo(renderer.konvaGroup)
        node.position({ x: absX - centroidX, y: absY - centroidY })
      }
      const shape = this.shapeMap.get(childId)
      if (shape) shape.groupId = group.id
      if (shape && node) this.applyBinLook(shape, node)
    }
    this.restackShapes(renderer.konvaGroup)

    this.mainLayer.add(renderer.konvaGroup)
    this.transformer?.moveToTop()
    this.mainLayer.batchDraw()
    this.emit('groupChanged', { groupId: group.id, childIds: [...group.childIds] })
  }

  updateGroup(id: string, patch: Partial<LayoutGroup>): boolean {
    if (this.disposed) return false
    this.callOffDrag()
    const group = this.groupMap.get(id)
    if (!group) return false
    const renderer = this.rendererMap.get(id)
    if (!renderer) return false
    // A bin with pockets can't be made hollow, nor a hollow bin given pockets. A bin with
    // dividers can't be made solid, nor a solid bin given dividers.
    const next = { ...group, ...patch }
    const holding = (patch.childIds ?? group.childIds).flatMap((childId) => {
      const child = this.shapeMap.get(childId)
      return child ? [child] : []
    })
    if (holding.some((child) => !canHold(next, child))) return false

    const movesOrResizes =
      patch.x !== undefined ||
      patch.y !== undefined ||
      patch.width !== undefined ||
      patch.height !== undefined
    if (movesOrResizes) {
      const proposed = {
        x: patch.x ?? group.x,
        y: patch.y ?? group.y,
        width: patch.width ?? group.width,
        height: patch.height ?? group.height
      }
      if (wouldOverlapAnotherGroup(group, proposed, id, this.getAllGroups())) {
        renderer.flashCollision()
        const resizes = patch.width !== undefined || patch.height !== undefined
        this.emit('collisionRejected', { id, reason: resizes ? 'resize' : 'move' })
        return false
      }
    }

    // Lower-left is anchored across width/height changes, so the bin's
    // centroid moves by (deltaW/2, -deltaH/2). Children are rendered relative
    // to the centroid, so without compensation they drift by the same
    // amount. Compensate here so every resize path (sidebar, programmatic,
    // user-handle drag) preserves child world position.
    const deltaW = (patch.width ?? group.width) - group.width
    const deltaH = (patch.height ?? group.height) - group.height
    const dx = -deltaW / 2
    const dy = deltaH / 2

    const before = { ...group }
    Object.assign(group, patch, { id })

    if (dx !== 0 || dy !== 0) {
      for (const child of renderer.konvaGroup.getChildren()) {
        if (isBinFurniture(child)) continue
        child.position({ x: child.x() + dx, y: child.y() + dy })
      }
    }

    renderer.update(patch, group)

    this.batch(() => {
      // A patch that repeats the current size, such as a click on it in the sidebar, is not
      // a resize and takes nothing in.
      if (deltaW !== 0 || deltaH !== 0) {
        this.reassignShapesAfterResize(id, before)
      }
      this.emit('groupChanged', { groupId: id, childIds: [...group.childIds] })
    })
    return true
  }

  placeGroups(placements: GroupPlacement[]): boolean {
    if (this.disposed) return false
    this.callOffDrag()
    // Each group's bounds once placed, and whether it turns.
    const placed = new Map<string, { bounds: LayoutGroup; turn: boolean }>()
    if (placements.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return false
    for (const { id, x, y, turn = false } of placements) {
      const group = this.groupMap.get(id)
      // A group that isn't there can't be placed: nothing changes, as with `updateGroup`.
      if (!group || !this.rendererMap.has(id)) return false
      const width = turn ? group.height : group.width
      const height = turn ? group.width : group.height
      if (!turn && x === group.x && y === group.y) continue
      placed.set(id, { bounds: { ...group, x, y, width, height }, turn })
    }
    if (placed.size === 0) return true

    // Every group as it will be, so a group may land where another moved from.
    const after = this.getAllGroups().map((group) => placed.get(group.id)?.bounds ?? group)
    for (const [id, { bounds, turn }] of placed) {
      if (checkGroupCollision(bounds, id, after) === null) continue
      this.rendererMap.get(id)?.flashCollision()
      this.emit('collisionRejected', { id, reason: turn ? 'resize' : 'move' })
      return false
    }

    this.batch(() => {
      // Said first, so whatever records the change knows which groups were rotated.
      const rotated = [...placed].filter(([, { turn }]) => turn).map(([id]) => id)
      if (rotated.length > 0) this.emit('groupsRotated', { ids: rotated })
      for (const [id, { bounds, turn }] of placed) {
        const group = this.groupMap.get(id)!
        const renderer = this.rendererMap.get(id)!
        if (turn) this.turnContents(group, renderer)
        const patch = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
        Object.assign(group, patch)
        renderer.update(patch, group)
        this.emit('groupMoved', { id, x: group.x, y: group.y })
        if (turn) this.emit('groupResized', { id, width: group.width, height: group.height })
        this.emit('groupChanged', { groupId: id, childIds: [...group.childIds] })
      }
      this.transformer?.forceUpdate()
      this.mainLayer?.batchDraw()
    })
    return true
  }

  /**
   * Turn a group's shapes and artwork a quarter turn clockwise on the canvas about its
   * center, and a bin's units and the axes of its pockets' patterns with them. Shapes are placed relative to the center, which a
   * turn keeps, so each keeps its place in the group. A rectangle or ellipse swaps its width
   * and height rather than taking 90° more, so a square-cornered slot stays one. Callers
   * update the group's size and batch.
   */
  private turnContents(group: LayoutGroup, renderer: KonvaGroupRenderer): void {
    const toCheck = new Set(this.sourcesToCheck)
    const moved = new Map(this.movedShapes)
    if (isBinGroup(group)) {
      const { widthUnits, depthUnits } = group.metadata
      group.metadata = { ...group.metadata, widthUnits: depthUnits, depthUnits: widthUnits }
    }
    // Konva places nodes as stored, Y down: the shown-frame turn with Y turned over.
    for (const child of renderer.konvaGroup.getChildren()) {
      if (!child.hasName('__binArtwork')) continue
      const turned = quarterTurnShape(
        { x: child.x(), y: child.y(), rotation: child.rotation() },
        false
      )
      child.setAttrs({ x: turned.x, y: turned.y, rotation: turned.rotation })
    }
    for (const id of group.childIds) {
      const node = this.konvaMap.get(id)
      const data = this.shapeMap.get(id)
      if (!node || !data) continue
      const isBox = data.type === 'rect' || data.type === 'circle'
      const turned = quarterTurnShape(
        { x: node.x(), y: node.y(), rotation: node.rotation() },
        isBox
      )
      node.setAttrs({ x: turned.x, y: turned.y, rotation: turned.rotation })
      if (turned.swapSides) node.scale({ x: node.scaleY(), y: node.scaleX() })
      if (data.type === 'rect') {
        const rect = node as Konva.Rect
        const { width, height } = quarterTurnSize({ width: rect.width(), height: rect.height() })
        rect.setAttrs({ width, height, offsetX: width / 2, offsetY: height / 2 })
        data.width = rect.width() * rect.scaleX()
        data.height = rect.height() * rect.scaleY()
      } else if (data.type === 'circle') {
        const ellipse = node as Konva.Ellipse
        ellipse.setAttrs({ radiusX: ellipse.radiusY(), radiusY: ellipse.radiusX() })
        data.radiusX = ellipse.radiusX() * ellipse.scaleX()
        data.radiusY = ellipse.radiusY() * ellipse.scaleY()
      }
      data.x = node.x()
      data.y = node.y()
      data.rotation = node.rotation()
      this.emit('shapeMoved', { id, x: data.x, y: data.y })
      if (data.type === 'rect') {
        this.emit('shapeResized', { id, width: data.width, height: data.height })
      } else if (data.type === 'circle') {
        this.emit('shapeResized', { id, radiusX: data.radiusX, radiusY: data.radiusY })
      }
      this.emit('shapeUpdated', { id })
    }
    this.turnPatterns(new Set(group.childIds))
    // Turned together with the bin, a pocket is where it was in it: no reason to change bins.
    this.movedShapes = moved
    for (const id of group.childIds) {
      if (toCheck.has(id)) continue
      this.sourcesToCheck.delete(id)
      this.binKeysBefore.delete(id)
    }
  }

  /** Turn the axes of every pattern that repeats one of these shapes a quarter turn clockwise. */
  private turnPatterns(shapeIds: ReadonlySet<string>): void {
    if (this.patterns.length === 0) return
    const chains = settledChains(this.idLayout())
    const ids: string[] = []
    this.patterns = this.patterns.map((pattern) => {
      const root = chains.get(pattern.id)?.root
      if (root?.kind !== 'shape' || !shapeIds.has(root.id)) return pattern
      ids.push(pattern.id)
      return { ...pattern, axes: quarterTurnAxes(pattern.axes) }
    })
    if (ids.length > 0) this.emit('patternsChanged', { ids })
  }

  /**
   * After a group is resized, settle the shapes it can affect. Shapes in other groups are
   * left alone, even one whose center is now inside this group: only a drop or a move takes
   * a shape from its group. Callers batch
   * and emit `groupChanged` for this group, so the reassignments and the resize are one
   * change.
   *
   * For a bin: loose shapes whose center is inside it are taken in, and its own shapes whose
   * center is outside it go to the bin their center is in, as on a drop, or to none. Only
   * this bin is considered for a shape inside it, so a shape centered on the wall it shares
   * with another bin stays with it or joins it. A hollow bin takes none in, and refuses the
   * ones that were not over it as it was (`before`).
   *
   * A group that is not a bin only releases its children whose center is now outside it.
   *
   * A released shape would otherwise stay parented but unselectable (hit-testing is gated
   * by the parent's AABB) and bake pockets past the bin walls (#297).
   */
  private reassignShapesAfterResize(groupId: string, before?: LayoutGroup): void {
    const group = this.getGroup(groupId)
    if (!group) return
    const isBin = isBinGroup(group)
    const refused: string[] = []
    const taking: string[] = []
    for (const [id, shape] of [...this.shapeMap]) {
      const own = shape.groupId === groupId
      if (!own && !(isBin && shape.groupId === null)) continue
      const bounds = this.getShapeBounds(id)
      if (!bounds) continue
      const center = boxCenter(bounds)
      const inside = groupContainsPoint(group, center.x, center.y)
      if (own && isDivider(shape)) {
        // Part of the bin: cut back to its new walls, or gone with the part of it cut off.
        this.fitDivider(id, 'bin')
      } else if (own && !inside) {
        if (isBin) this.reassignByCentroid(id)
        else this.detachFromGroup(id)
      } else if (!own && inside && !canHold(group, shape)) {
        // Left out, and said so, unless it was over the bin before and is only left as it was.
        if (!before || !groupContainsPoint(before, center.x, center.y)) refused.push(id)
      } else if (!own && inside) {
        taking.push(id)
      }
    }
    // A patterned bin resized over loose pockets can take the layout past its pocket limit:
    // they are all left out, and said so.
    if (!this.refusesPocketLimit(taking, [], false)) {
      for (const id of taking) {
        if (this.attachToGroup(id, groupId)) {
          this.emit('shapeReassigned', { shapeId: id, oldGroupId: null, newGroupId: groupId })
        }
      }
    }
    if (refused.length > 0) this.emit('shapesRefused', { groupId, shapeIds: refused, moved: false })
  }

  removeGroup(id: string): void {
    if (this.disposed || !this.mainLayer) return
    const group = this.groupMap.get(id)
    if (!group) return
    this.callOffDrag()

    const renderer = this.rendererMap.get(id)
    if (renderer) {
      // Its shapes stay where they are: from the middle of the bin to the layer.
      const middle = renderer.konvaGroup.position()
      for (const child of [...renderer.konvaGroup.getChildren()]) {
        if (child.name() !== 'shape') continue
        child.position({ x: middle.x + child.x(), y: middle.y + child.y() })
        child.moveTo(this.mainLayer)
      }
      renderer.destroy()
    }

    for (const childId of group.childIds) {
      const [shape, node] = [this.shapeMap.get(childId), this.konvaMap.get(childId)]
      if (shape) shape.groupId = null
      if (shape && node) this.applyBinLook(shape, node)
    }

    this.groupMap.delete(id)
    this.rendererMap.delete(id)
    this.restackShapes(this.mainLayer)
    this.transformer?.moveToTop()
    this.mainLayer.batchDraw()
    // One change: the bin and the patterns of it go together.
    this.batch(() => {
      this.emit('groupChanged', { groupId: id, childIds: [] })
      this.deadPatternsPending = true
    })
  }

  addToGroup(shapeId: string, groupId: string): void {
    this.callOffDrag()
    const group = this.groupMap.get(groupId)
    const shape = this.shapeMap.get(shapeId)
    if (group && shape && !canHold(group, shape)) {
      this.emit('shapesRefused', { groupId, shapeIds: [shapeId], moved: false })
      return
    }
    const oldGroupId = this.shapeMap.get(shapeId)?.groupId ?? null
    if (!this.attachToGroup(shapeId, groupId)) return
    this.batch(() => {
      if (this.itemGroups.length > 0) this.noteMoved(shapeId, oldGroupId)
      if (oldGroupId) this.emitGroupChanged(oldGroupId)
      this.emitGroupChanged(groupId)
    })
  }

  removeFromGroup(shapeId: string): void {
    this.callOffDrag()
    const groupId = this.detachFromGroup(shapeId)
    if (groupId) this.emitGroupChanged(groupId)
  }

  private emitGroupChanged(groupId: string): void {
    const group = this.groupMap.get(groupId)
    if (group) this.emit('groupChanged', { groupId, childIds: [...group.childIds] })
  }

  /** Move a shape into a group without emitting. Returns whether it moved. */
  private attachToGroup(shapeId: string, groupId: string): boolean {
    if (this.disposed || !this.stage) return false
    const newGroup = this.groupMap.get(groupId)
    const newRenderer = this.rendererMap.get(groupId)
    const node = this.konvaMap.get(shapeId)
    const shape = this.shapeMap.get(shapeId)

    if (!newGroup || !newRenderer || !node || !shape) return false
    if (shape.groupId === groupId || !canHold(newGroup, shape)) return false

    // Compute world position via getAbsolutePosition (screen-space) and undo
    // the stage transform. Reading node.x()/y() directly is unsafe when the
    // shape was just moved out of another group: removeFromGroup can leave
    // the node's local position in a coord space that depends on parentage
    // history. getAbsolutePosition() always reports the current screen pos.
    const absPos = node.getAbsolutePosition()
    const stageScale = this.stage.scaleX()
    const stagePos = this.stage.position()
    const worldX = (absPos.x - stagePos.x) / stageScale
    const worldY = (absPos.y - stagePos.y) / stageScale

    // If currently in another group, drop our childIds bookkeeping for that
    // group. node.moveTo() handles the visual reparenting; without this
    // splice the shape would be listed in both groups' childIds.
    if (shape.groupId) {
      const oldGroup = this.groupMap.get(shape.groupId)
      if (oldGroup) {
        oldGroup.childIds = oldGroup.childIds.filter((id) => id !== shapeId)
      }
    }

    node.moveTo(newRenderer.konvaGroup)
    // konvaGroup lives in mainLayer (world-space) coords; the node's new
    // local position is world minus the group's centroid.
    const groupPos = newRenderer.konvaGroup.position()
    node.position({ x: worldX - groupPos.x, y: worldY - groupPos.y })
    this.restackShapes(newRenderer.konvaGroup)

    newGroup.childIds = [...newGroup.childIds, shapeId]
    shape.groupId = groupId
    // How deep a pocket looks depends on the bin it is in.
    this.applyBinLook(shape, node)
    // A divider put in a bin lies inside its walls.
    this.fitDivider(shapeId, 'moved')

    this.mainLayer?.batchDraw()
    return true
  }

  /** Move a shape out of its group without emitting. Returns the group it left. */
  private detachFromGroup(shapeId: string): string | null {
    if (this.disposed || !this.mainLayer || !this.stage) return null
    const shape = this.shapeMap.get(shapeId)
    if (!shape?.groupId) return null

    const group = this.groupMap.get(shape.groupId)
    const renderer = this.rendererMap.get(shape.groupId)
    const node = this.konvaMap.get(shapeId)

    if (!group || !renderer || !node) return null

    // Convert screen-space getAbsolutePosition() → world (mainLayer-local).
    // Setting node.position(absPos) directly would leave the node at the
    // raw screen coords inside mainLayer, which is wrong whenever the stage
    // has any zoom or pan applied.
    const absPos = node.getAbsolutePosition()
    const stageScale = this.stage.scaleX()
    const stagePos = this.stage.position()
    const worldX = (absPos.x - stagePos.x) / stageScale
    const worldY = (absPos.y - stagePos.y) / stageScale

    node.moveTo(this.mainLayer)
    node.position({ x: worldX, y: worldY })
    this.restackShapes(this.mainLayer)

    group.childIds = group.childIds.filter((id) => id !== shapeId)
    shape.groupId = null
    this.applyBinLook(shape, node)

    this.transformer?.moveToTop()
    this.mainLayer.batchDraw()
    return group.id
  }

  // ─── Baseplates ─────────────────────────────────────────────────────────────

  addBaseplate(plate: LayoutBaseplate): void {
    if (this.disposed) return
    this.callOffDrag()
    this.baseplates.add(plate)
    this.emit('baseplatesChanged', { ids: [plate.id] })
  }

  updateBaseplate(
    id: string,
    patch: Partial<Omit<LayoutBaseplate, 'id'>>,
    options?: { transient?: boolean }
  ): void {
    if (this.disposed) return
    this.callOffDrag()
    const current = this.baseplates.get(id)
    const changed = this.baseplates.update(id, patch)
    if (options?.transient) {
      if (!current || !changed) return
      if (!this.adjustedBaseplates.has(id)) this.adjustedBaseplates.set(id, current)
      this.emit('baseplatesAdjusting', { ids: [id] })
      return
    }
    const start = this.adjustedBaseplates.get(id)
    this.adjustedBaseplates.delete(id)
    // An adjustment that ends where it began is not a change.
    const isBack = start !== undefined && sameData(start, this.baseplates.get(id))
    if (isBack && changed) this.emit('baseplatesAdjusting', { ids: [id] })
    if (!isBack && (changed || start)) this.emit('baseplatesChanged', { ids: [id] })
  }

  removeBaseplate(id: string): void {
    if (this.disposed) return
    this.callOffDrag()
    this.adjustedBaseplates.delete(id)
    if (this.baseplates.remove(id)) this.emit('baseplatesChanged', { ids: [id] })
  }

  getBaseplate(id: string): LayoutBaseplate | undefined {
    return this.baseplates.get(id)
  }

  getAllBaseplates(): LayoutBaseplate[] {
    return this.baseplates.getAll()
  }

  moveBaseplates(ids: readonly string[], dx: number, dy: number): boolean {
    if (this.disposed) return false
    this.callOffDrag()
    if (dx === 0 && dy === 0) return true
    const going = this.moveContents ? binsOnBaseplates(this.toSnapshot(), ids) : []
    const blocked = this.blockedBins(new Set(going), dx, dy)
    if (blocked.length > 0) {
      this.refuseBaseplateMove(blocked)
      return false
    }
    this.batch(() => {
      this.baseplates.move(ids, dx, dy)
      this.emit('baseplatesChanged', { ids: [...ids] })
      for (const id of going) {
        const group = this.groupMap.get(id)!
        const place = { x: group.x + dx, y: group.y + dy }
        Object.assign(group, place)
        this.rendererMap.get(id)!.update(place, group)
        this.emit('groupMoved', { id, ...place })
      }
    })
    return true
  }

  setDrawer(drawer: DrawerData | null, options?: { transient?: boolean }): void {
    if (this.disposed) return
    this.callOffDrag()
    const changed = !sameData(drawer, this.drawer)
    const start = this.adjustedDrawer
    if (changed) {
      if (options?.transient) this.adjustedDrawer ??= { from: this.drawer }
      const wasSelected = this.baseplates.selectedIds().includes(DRAWER_ID)
      this.drawer = structuredClone(drawer)
      this.baseplates.drawDrawer(this.drawer)
      // A drawer that is removed while it is selected leaves nothing selected, and says so.
      if (wasSelected && !this.drawer) this.emit('selectionChanged', { ids: [] })
    }
    if (options?.transient) {
      if (changed) this.emit('drawerAdjusting', {})
      return
    }
    this.adjustedDrawer = null
    // An adjustment that ends where it began is not a change.
    const isBack = start !== null && sameData(start.from, this.drawer)
    if (isBack && changed) this.emit('drawerAdjusting', {})
    if (!isBack && (changed || start)) this.emit('drawerChanged', {})
  }

  getDrawer(): DrawerData | null {
    return structuredClone(this.drawer)
  }

  setBaseplateMode(on: boolean): void {
    if (this.disposed || !this.mainLayer || on === this.baseplateMode) return
    this.callOffDrag()
    this.clearSelection()
    this.switchBaseplateMode(on)
  }

  /**
   * Start or end work on baseplates, and tell of it. What is selected is the caller's to deal
   * with first: `setBaseplateMode` clears it, and `select` puts the new selection in its place.
   */
  private switchBaseplateMode(on: boolean): void {
    if (!this.mainLayer) return
    this.baseplateMode = on
    this.baseplates.setActive(on)
    // Bins and shapes take no pointer events then, so a press goes through to a plate.
    this.mainLayer.listening(!on)
    this.mainLayer.opacity(on ? DIMMED_OPACITY : 1)
    if (!on) this.mainLayer.moveToTop()
    this.stage?.batchDraw()
    // Straight to the listeners: the layout has not changed, so this is not counted as a change.
    this.emitter.emit('baseplateModeChanged', { on })
  }

  /**
   * Whether these are all baseplates or the drawer (true), or all bins, shapes or patterns
   * (false). Null when they are neither: none, some of each, or an id of nothing there is.
   */
  private sideOf(ids: string[]): boolean | null {
    if (ids.length === 0) return null
    const isPlate = (id: string): boolean =>
      this.baseplates.has(id) || (id === DRAWER_ID && this.drawer !== null)
    if (ids.every(isPlate)) return true
    const isItem = (id: string): boolean =>
      this.shapeMap.has(id) || this.groupMap.has(id) || this.patterns.some((p) => p.id === id)
    return ids.every(isItem) ? false : null
  }

  /**
   * Start work on baseplates when everything about to be selected is a baseplate or the
   * drawer, and end it when everything is a bin, a shape or a pattern. The switch comes before
   * the selection, and drops the one there was without a word: `setBaseplateMode` would clear
   * the new one.
   */
  private workOnSideOf(ids: string[]): void {
    const side = this.sideOf(ids)
    if (side === null || side === this.baseplateMode || !this.mainLayer) return
    this.callOffDrag()
    this.dropSelection()
    this.switchBaseplateMode(side)
  }

  getBaseplateMode(): boolean {
    return this.baseplateMode
  }

  setMoveContents(on: boolean): void {
    this.moveContents = on
  }

  private pickUpContents(baseplateIds: string[]): void {
    if (this.moveContents) {
      this.carried = new Set(binsOnBaseplates(this.toSnapshot(), baseplateIds))
    }
  }

  /** Where the node of a bin that a baseplate takes along was before the drag. */
  private carriedFrom(id: string): { x: number; y: number } | undefined {
    if (!this.carried.has(id)) return undefined
    return this.startOf(this.rendererMap.get(id)!.konvaGroup)
  }

  private carryContents(dx: number, dy: number): void {
    for (const id of this.carried) {
      const { x, y } = this.carriedFrom(id)!
      this.rendererMap.get(id)!.konvaGroup.position({ x: x + dx, y: y + dy })
    }
    this.mainLayer?.batchDraw()
  }

  /** As a drag of several bins: they all go, or none when one would land on a bin that stays. */
  private dropContents(dx: number, dy: number, movePlates: () => void): boolean {
    if (dx === 0 && dy === 0) {
      this.callOffDrag()
      return false
    }
    const going = new Set(this.carried)
    const blocked = this.blockedBins(going, dx, dy)
    if (blocked.length > 0) {
      this.callOffDrag()
      this.refuseBaseplateMove(blocked)
      return false
    }
    this.carryContents(dx, dy)
    this.endGesture()
    this.batch(() => {
      movePlates()
      for (const id of going) {
        const { x, y } = this.rendererMap.get(id)!.readPosition()
        Object.assign(this.groupMap.get(id)!, { x, y })
        this.emit('groupMoved', { id, x, y })
      }
    })
    return true
  }

  /** Of the bins `going`, those that would land on a bin that stays when they all move. */
  private blockedBins(going: Set<string>, dx: number, dy: number): LayoutGroup[] {
    const groups = this.getAllGroups()
    return groups.filter((group) => {
      if (!going.has(group.id)) return false
      const there = { ...group, x: group.x + dx, y: group.y + dy }
      return checkGroupCollision(there, group.id, groups, going) !== null
    })
  }

  private refuseBaseplateMove(blocked: LayoutGroup[]): void {
    this.baseplates.markRefused(blocked)
    this.emit('baseplateMoveRefused', { groupIds: blocked.map(({ id }) => id) })
  }

  /**
   * A drag, or a resize of baseplates, is over, however it ended. What it started from is
   * forgotten, so nothing can put back what is done.
   */
  private endGesture(): void {
    this.gesture = noGesture()
    this.carried.clear()
  }

  setGroupDecorations(groupId: string, decorations: GroupDecoration[]): void {
    if (this.disposed) return
    const renderer = this.rendererMap.get(groupId)
    if (!renderer) return
    renderer.setDecorations(decorations)
  }

  setGroupWarnings(groupIds: readonly string[]): void {
    if (this.disposed) return
    this.warnedGroupIds = new Set(groupIds)
    for (const [id, renderer] of this.rendererMap) {
      renderer.setWarning(this.warnedGroupIds.has(id))
    }
  }

  getGroupWarnings(): string[] {
    return [...this.groupMap.keys()].filter((id) => this.warnedGroupIds.has(id))
  }

  getGroup(id: string): LayoutGroup | undefined {
    const group = this.groupMap.get(id)
    if (!group) return undefined
    const renderer = this.rendererMap.get(id)
    if (renderer) {
      // One a baseplate takes along is where it was until the drag ends, as the baseplate is.
      const pos = renderer.readPosition(this.carriedFrom(id))
      return { ...group, x: pos.x, y: pos.y, rotation: pos.rotation }
    }
    return { ...group }
  }

  getAllGroups(): LayoutGroup[] {
    return Array.from(this.groupMap.keys()).map((id) => this.getGroup(id)!)
  }

  // ─── Patterns ───────────────────────────────────────────────────────────────

  addPattern(pattern: LayoutPattern, options?: { transient?: boolean }): boolean {
    if (this.disposed) return false
    const taken = this.shapeMap.has(pattern.id) || this.groupMap.has(pattern.id)
    if (taken || this.patterns.some((p) => p.id === pattern.id)) return false
    const added = this.setPatterns(
      [...this.patterns, structuredClone(pattern)],
      [pattern.id],
      options?.transient
    )
    if (added && options?.transient) this.previewPatternIds.add(pattern.id)
    return added
  }

  addPatterns(patterns: readonly LayoutPattern[]): boolean {
    if (this.disposed) return false
    const ids = patterns.map((pattern) => pattern.id)
    const taken = new Set(this.patterns.map((pattern) => pattern.id))
    for (const id of ids) {
      if (taken.has(id) || this.shapeMap.has(id) || this.groupMap.has(id)) return false
      taken.add(id)
    }
    return (
      patterns.length === 0 ||
      this.setPatterns([...this.patterns, ...structuredClone([...patterns])], ids)
    )
  }

  updatePattern(
    id: string,
    patch: Partial<Omit<LayoutPattern, 'id'>>,
    options?: { transient?: boolean }
  ): boolean {
    if (this.disposed) return false
    const existing = this.patterns.find((p) => p.id === id)
    if (!existing) return false
    const updated = { ...structuredClone(existing), ...structuredClone(patch), id }
    return this.setPatterns(
      this.patterns.map((p) => (p.id === id ? updated : p)),
      [id],
      options?.transient
    )
  }

  removePattern(id: string, options?: { transient?: boolean }): void {
    if (this.disposed) return
    this.callOffDrag()
    // A pattern around this one would repeat nothing: it goes too.
    const doomed = new Set([id])
    let grew = true
    while (grew) {
      grew = false
      for (const p of this.patterns) {
        if (!doomed.has(p.id) && doomed.has(p.sourceId)) {
          doomed.add(p.id)
          grew = true
        }
      }
    }
    const kept = this.patterns.filter((p) => !doomed.has(p.id))
    if (kept.length === this.patterns.length) return
    this.beforePatternChange(this.patterns, [id], options?.transient)
    // Its source takes its place in a group.
    const itemGroupId = this.itemGroupIndex().groupOf(id)
    const sourceId = this.patterns.find((p) => p.id === id)?.sourceId
    this.patterns = kept
    if (itemGroupId && sourceId) this.setItemGroup(sourceId, itemGroupId)
    for (const gone of doomed) this.previewPatternIds.delete(gone)
    this.emit(options?.transient ? 'patternAdjusting' : 'patternsChanged', { ids: [...doomed] })
  }

  unlockPattern(id: string, newId: () => string = () => crypto.randomUUID()): string[] {
    this.callOffDrag()
    if (this.disposed || this.patterns.some((p) => p.sourceId === id)) return []
    const layout = this.patternLayout()
    const pattern = this.patterns.find((p) => p.id === id)
    const box = (shapeId: string): ShapeAABB | undefined => {
      const [drawn, shape] = [this.getShapeBounds(shapeId), this.shapeMap.get(shapeId)]
      return drawn && shape && grownBox(drawn, pocketReach(shape, this.getTolerance()))
    }
    const items = pattern && unlockedItems(pattern, layout, this.expandOptions(), box, newId)
    if (!items) return []
    const itemGroupId = this.itemGroupIndex().groupOf(id)
    this.batch(
      () => {
        this.removePattern(id)
        for (const shape of items.shapes) this.addShape(shape)
        // Its bin takes them in one go: a pattern can hold thousands.
        const binId = items.shapes.find((shape) => shape.groupId !== null)?.groupId
        const bin = binId ? this.groupMap.get(binId) : undefined
        if (bin) {
          const inBin = items.shapes.filter((shape) => shape.groupId === bin.id)
          bin.childIds = [...bin.childIds, ...inBin.map((shape) => shape.id)]
          this.emitGroupChanged(bin.id)
        }
        if (items.sourceLoose) {
          const left = this.detachFromGroup(items.sourceLoose)
          if (left) this.emitGroupChanged(left)
        }
        if (items.patterns.length > 0) {
          this.setPatterns(
            [...this.patterns, ...items.patterns],
            items.patterns.map((p) => p.id)
          )
        }
        if (itemGroupId) for (const item of items.ids) this.setItemGroup(item, itemGroupId)
      },
      { binsSettled: true }
    )
    return items.ids
  }

  getPattern(id: string): LayoutPattern | undefined {
    const pattern = this.patterns.find((p) => p.id === id)
    return pattern && structuredClone(pattern)
  }

  getPatterns(): LayoutPattern[] {
    return structuredClone(this.patterns)
  }

  stepIn(at?: string): boolean {
    const itemGroup = at === undefined ? null : this.itemGroupIndex().groupOf(at)
    if (at !== undefined && itemGroup !== null && itemGroup !== this.enteredGroup) {
      this.enteredGroup = itemGroup
      this.select([outermostFinder(this.patterns)(at)])
      return true
    }
    const step = this.levelStep(1)
    if (step) this.select([step])
    return step !== null
  }

  stepOut(): boolean {
    const step = this.levelStep(-1)
    if (step) this.select([step])
    return step !== null || this.stepOutOfItemGroup()
  }

  /** From some members of a group, or from inside it, to the whole group. */
  private stepOutOfItemGroup(): boolean {
    const selected = this.getSelectedIds()
    const index = this.itemGroupIndex()
    const [itemGroup, ...others] = new Set(selected.map((id) => index.groupOf(id)))
    if (!itemGroup || others.length > 0) return false
    const isWhole = index.membersOf(itemGroup).every((id) => selected.includes(id))
    if (isWhole && this.enteredGroup !== itemGroup) return false
    this.selectItemGroup(itemGroup)
    return true
  }

  /** The level one step in or out from the one item selected, in its pattern. */
  private levelStep(direction: 1 | -1): string | null {
    const selected = this.getSelectedIds()
    if (selected.length !== 1) return null
    const chain = this.chainThrough(selected[0])
    if (!chain) return null
    return chain[chain.indexOf(selected[0]) + direction] ?? null
  }

  /**
   * Take these patterns if every one of them repeats something and has axes a file may hold,
   * and report the change: as `patternAdjusting` when it is `transient`.
   */
  private setPatterns(next: LayoutPattern[], ids: string[], transient = false): boolean {
    this.callOffDrag()
    const layout = { ...this.idLayout(), patterns: next }
    if (livePatterns(layout).length !== next.length) return false
    const named = new Set(ids)
    const changed = next.filter((p) => named.has(p.id))
    if (changed.some((p) => patternFieldErrors(p).length > 0 || !countsMatch(p))) return false
    this.beforePatternChange(next, ids, transient)
    this.patterns = next
    this.emit(transient ? 'patternAdjusting' : 'patternsChanged', { ids })
    return true
  }

  private isPatternSource(shapeId: string): boolean {
    return this.patterns.some((p) => p.sourceId === shapeId)
  }

  /**
   * What decides the bin a pattern's source is in: its box in the bin, and the axes of every
   * pattern around it. Not its name or depth, say.
   */
  private binKey(rootId: string): string {
    const node = this.konvaMap.get(rootId)
    const parent = node?.getParent()
    const box = node && parent ? konvaShapeBounds(node, parent) : null
    return JSON.stringify([box, this.patternsAround(rootId).map((p) => p.axes)])
  }

  /** Call before a source or its patterns change, for each step of a scrub too. */
  private beforeSourceChange(rootId: string): void {
    if (!this.binKeysBefore.has(rootId)) this.binKeysBefore.set(rootId, this.binKey(rootId))
  }

  /** Call before the patterns `ids`, as they are in `patterns`, are added, changed or removed. */
  private beforePatternChange(patterns: LayoutPattern[], ids: string[], transient = false): void {
    const layout = { ...this.idLayout(), patterns }
    const index = indexPatterns(layout)
    const byId = new Map(patterns.map((pattern) => [pattern.id, pattern]))
    for (const id of ids) {
      const pattern = byId.get(id)
      const root = pattern && sourceChain(pattern, layout, index).root
      if (root?.kind !== 'shape') continue
      this.beforeSourceChange(root.id)
      if (!transient) this.sourcesToCheck.add(root.id)
    }
  }

  /** How patterns are expanded: by the grid, and by each shape's box as drawn. */
  private expandOptions(): ExpandOptions {
    return {
      baseUnit: this.gridConfig.size,
      shapeExtent: (id) => {
        const box = this.getShapeBounds(id)
        return box ? { width: box.maxX - box.minX, height: box.maxY - box.minY } : ZERO_EXTENT
      }
    }
  }

  /** The layout as drawn, for drawing patterns: every shape read from its node. */
  private patternLayout(): PatternLayout & { shapes: LayoutShape[]; groups: LayoutGroup[] } {
    return { shapes: this.getAllShapes(), groups: this.getAllGroups(), patterns: this.patterns }
  }

  /** The layout's ids and bin sizes only, for following pattern chains. */
  private idLayout(): PatternLayout & Pick<LayoutSnapshot, 'shapes' | 'groups' | 'patterns'> {
    return {
      shapes: [...this.shapeMap.values()],
      groups: [...this.groupMap.values()],
      patterns: this.patterns
    }
  }

  /** Drop the patterns whose chain no longer ends at a shape or a bin. */
  private dropDeadPatterns(): void {
    if (this.loadingSnapshot || this.patterns.length === 0) return
    const live = new Set(livePatterns(this.idLayout()))
    const dropped = this.patterns.filter((p) => !live.has(p)).map((p) => p.id)
    if (dropped.length === 0) return
    this.patterns = this.patterns.filter((p) => live.has(p))
    this.emit('patternsChanged', { ids: dropped })
  }

  /** Every level of a pattern is in the bin its root source is in. */
  private settlePatternBins(): void {
    if (this.patterns.length === 0) return
    const chains = settledChains(this.idLayout())
    for (const pattern of this.patterns) {
      const root = chains.get(pattern.id)?.root
      if (root) pattern.groupId = root.kind === 'shape' ? this.shapeMap.get(root.id)!.groupId : null
    }
  }

  /** Draw the patterns as they are now, keeping the selection on the new drawing. */
  private refreshPatterns(): void {
    if (this.loadingSnapshot || !this.mainLayer || !this.transformer) return
    if (this.patterns.length === 0 && this.patternRenderer.outermost().length === 0) return
    this.settlePatternBins()
    const selected = this.getSelectedIds()
    if (!this.patternRenderer.sync(this.patternLayout())) return
    const nodes = this.nodesFor(selected)
    this.setHandles(nodes)
    if (nodes.length !== selected.length) {
      this.emit('selectionChanged', { ids: nodes.map((node) => node.id()) })
    }
    this.mainLayer.batchDraw()
  }

  /**
   * Put the handles on these. Konva leaves out what is inside a bin that is among them, also
   * when the bin has taken it in since it was selected, so that is recorded as selected in it.
   */
  private setHandles(nodes: Konva.Node[]): void {
    if (!this.transformer) return
    this.transformer.nodes(nodes)
    const kept = new Set(this.transformer.nodes())
    for (const node of nodes) if (!kept.has(node)) this.selectedInBins.add(node.id())
  }

  private nodesFor(ids: string[]): Konva.Node[] {
    return ids
      .map(
        (id) =>
          (this.konvaMap.get(id) as Konva.Node | undefined) ??
          (this.rendererMap.get(id)?.konvaGroup as Konva.Node | undefined) ??
          this.patternRenderer.node(id)
      )
      .filter((n): n is Konva.Node => n !== undefined)
  }

  /** An outermost pattern's levels, outermost first, ending with its root source. */
  private levelChain(outerId: string): string[] {
    const pattern = this.patterns.find((p) => p.id === outerId)
    if (!pattern) return []
    const chain = sourceChain(pattern, this.idLayout())
    return chain.root ? [...chain.patterns.map((p) => p.id), chain.root.id] : []
  }

  /** The levels of the pattern an item is a level of, if it is one. */
  private chainThrough(id: string): string[] | null {
    for (const outer of this.patternRenderer.outermost()) {
      const chain = this.levelChain(outer.id)
      if (chain.includes(id)) return chain
    }
    return null
  }

  private outermostFor(rootId: string): string | null {
    return this.patternRenderer.outermost().find((o) => o.rootId === rootId)?.id ?? null
  }

  /**
   * What a click on a pattern takes: the level of it selected now, or else the pattern. In a
   * group that isn't entered, always the pattern: a click there is on the whole group.
   */
  private patternHit(outerId: string): HitResult {
    const chain = this.levelChain(outerId)
    const itemGroup = this.itemGroupIndex().groupOf(outerId)
    const selected = itemGroup === this.enteredGroup ? this.getSelectedIds() : []
    const at = selected.length === 1 ? chain.indexOf(selected[0]) : -1
    const id = chain[Math.max(at, 0)] ?? outerId
    return { type: id === chain[chain.length - 1] ? 'shape' : 'pattern', id }
  }

  /**
   * The patterns that repeat a shape, innermost first. From the patterns themselves: the ones
   * drawn are behind in the middle of a change.
   */
  private patternsAround(rootId: string): LayoutPattern[] {
    const levels: LayoutPattern[] = []
    const around = (id: string): LayoutPattern | undefined =>
      this.patterns.find((p) => p.sourceId === id)
    for (let next = around(rootId); next; next = around(next.id)) levels.push(next)
    return levels
  }

  /**
   * The box around each copy of the pattern on this root source, the source's own first, worked
   * out from where and how big the source is now: while it is changed the copies drawn are
   * behind. Null for a shape in no pattern.
   */
  private copyBoxes(rootId: string): ShapeAABB[] | null {
    const pattern = this.patternsAround(rootId).at(-1)
    const box = this.getShapeBounds(rootId)
    if (!pattern || !box) return null
    return expandPattern(pattern, this.idLayout(), this.expandOptions()).map(({ dx, dy }) =>
      movedBox(box, dx, dy)
    )
  }

  private wirePatternGroup(group: Konva.Group, outerId: string): void {
    group.on('dragend', () => this.patternRenderer.dragging(outerId, false))
    this.wireDrag(group, () => {
      if (this.refuseMove([], [outerId]) || this.refusesPocketLimit([], [outerId])) {
        this.clearDropHighlight()
        this.putBack([outerId])
        return
      }
      this.batch(() => this.commitPatternMove(outerId))
    })
    // After what is drawn now is recorded: a source shown for editing would stay behind while
    // its copies move.
    group.on('dragstart', () => this.patternRenderer.dragging(outerId, true))
    group.on('dragmove', () => {
      if (this.gesture.moving) return
      // A bin that would refuse its pockets is not lit up as somewhere to drop it.
      const copies = this.patternCopies(outerId)
      const inGroup = this.binWithItsGroup(outerId, () => copies ?? [])
      const isRefused = (): boolean => this.patternRefusedBy(outerId, copies) !== null
      const own = (): string | null => (isRefused() ? null : this.patternDropBin(outerId, copies))
      const targetId = inGroup === undefined ? own() : inGroup
      if (targetId === this.highlightedGroupId) return
      if (this.highlightedGroupId) this.rendererMap.get(this.highlightedGroupId)?.unhighlight()
      if (targetId) this.rendererMap.get(targetId)?.highlight()
      this.highlightedGroupId = targetId
    })
  }

  /**
   * The box around each copy of an outermost pattern where its group is now. A pattern can have
   * thousands: what asks more than one thing about the same place works them out once.
   */
  private patternCopies(outerId: string): ShapeAABB[] | null {
    const drawn = this.patternRenderer.outermost().find((o) => o.id === outerId)
    const rest = this.patternRenderer.restingOffset(outerId)
    const boxes = drawn && this.copyBoxes(drawn.rootId)
    if (!drawn || !rest || !boxes) return null
    // While the group is dragged the source stays where it was.
    return boxes.map((box) => movedBox(box, drawn.group.x() - rest.x, drawn.group.y() - rest.y))
  }

  /**
   * The bin of `groups` an outermost pattern goes in where its group is now, if any
   * (`binForCopies`): of all of them to tell what a drop is refused for, and of those that can
   * hold pockets for a drop that isn't.
   */
  private patternBinUnder(
    outerId: string,
    groups = this.getAllGroups(),
    copies = this.patternCopies(outerId)
  ): LayoutGroup | null {
    return copies && binForCopies(groups, copies)
  }

  /**
   * The id of the bin a pattern goes in when it is dropped where its group is now, if any. A
   * hollow bin is passed over: a drop it is a reason to refuse has been refused before
   * (`patternRefusedBy`).
   */
  private patternDropBin(outerId: string, copies = this.patternCopies(outerId)): string | null {
    const solid = this.getAllGroups().filter(canHoldPockets)
    return this.patternBinUnder(outerId, solid, copies)?.id ?? null
  }

  /**
   * The bin that refuses an outermost pattern where its group is now, if any: one that can't
   * hold its pockets, and that it was not over when the drag started.
   */
  private patternRefusedBy(
    outerId: string,
    copies = this.patternCopies(outerId)
  ): { groupId: string; rootId: string } | null {
    const rootId = this.patternRenderer.outermost().find((o) => o.id === outerId)?.rootId
    const target = this.patternBinUnder(outerId, this.getAllGroups(), copies)
    if (!rootId || !target || canHoldPockets(target)) return null
    if (target.id === this.shapeMap.get(rootId)?.groupId) return null
    return this.gesture.bins.get(outerId) === target.id ? null : { groupId: target.id, rootId }
  }

  /**
   * A pattern's group was dragged: move its root source by as much, and put the source in the
   * bin the pattern is over (`patternDropBin`), unless it stays in the one it has. The copies
   * follow on the next draw.
   */
  private commitPatternMove(outerId: string, keepsBin = false): void {
    this.clearDropHighlight()
    const drawn = this.patternRenderer.outermost().find((o) => o.id === outerId)
    const rest = this.patternRenderer.restingOffset(outerId)
    if (!drawn || !rest) return
    const node = this.konvaMap.get(drawn.rootId)
    const data = this.shapeMap.get(drawn.rootId)
    if (!node || !data) return
    const dx = drawn.group.x() - rest.x
    const dy = drawn.group.y() - rest.y
    if (dx === 0 && dy === 0) return

    const target = keepsBin ? data.groupId : this.patternDropBin(outerId)
    // The group and the root source are in the same parent.
    node.position({ x: node.x() + dx, y: node.y() + dy })
    this.moveToBin(drawn.rootId, target)
    data.x = node.x()
    data.y = node.y()
    this.emit('shapeMoved', { id: drawn.rootId, x: node.x(), y: node.y() })
  }

  // ─── Dragging ───────────────────────────────────────────────────────────────

  /**
   * Hear the drags of an item, and of it only. Konva passes the drag of a pocket on to its bin,
   * which would take it for its own, and start to move everything selected with the bin.
   * `dropAlone` ends a drag of just this item.
   */
  private wireDrag(node: Konva.Node, dropAlone: () => void): void {
    node.on('dragstart dragmove dragend', (e) => {
      e.cancelBubble = true
    })
    node.on('dragstart', ({ target }) => this.startGesture(target))
    node.on('dragmove', () => {
      if (this.gesture.lead === node) this.moveTogether()
    })
    node.on('dragend', () => {
      // Konva ends the drag of each item it moved. The lead's is first, and ends them all.
      if (this.callingOffDrag || this.gesture.lead !== node) return
      if (this.gesture.moving) this.dropTogether(this.gesture.moving)
      else dropAlone()
      this.endGesture()
    })
  }

  /**
   * What a drag of `grabbed` moves: everything selected when it is part of the selection, or
   * null when it goes alone. Any level of a pattern moves the whole pattern, and so does its
   * pocket, by whichever copy it is dragged. What is in a bin that moves goes with it, and is
   * not listed.
   *
   * An item in a group takes the whole group along, selected or not, unless the group is
   * entered: a member selected in the sidebar is not pulled out of its group by a drag.
   */
  private movingWith(grabbed: Konva.Node): Set<Konva.Node> | null {
    const selected = this.transformer?.nodes() ?? []
    const moving = new Set(selected.map(wholePattern))
    // One that has left its bin since it was selected stays where it is.
    const inBin = this.nodesFor([...this.selectedInBins])
      .map(wholePattern)
      .filter((node) => moving.has(node.getParent()!))
    const same = this.drawnAs(grabbed)
    const withBin = inBin.some((node) => same.includes(node))
    const inSelection = withBin || same.some((node) => moving.has(node))
    // One selected in a bin that goes too brings its group along.
    const together = this.withItemGroups(new Set(inSelection ? [...moving, ...inBin] : [grabbed]))
    const several = withBin || (inSelection && selected.length > 1) || together.size > 1
    return several ? together : null
  }

  /** The nodes one item is drawn as: a pattern's own and its root source's, or just this one. */
  private drawnAs(node: Konva.Node): Konva.Node[] {
    const id = node.id()
    const pattern = this.patternRenderer.outermost().find((o) => o.id === id || o.rootId === id)
    return pattern ? this.nodesFor([pattern.id, pattern.rootId]) : [node]
  }

  /** These nodes, with those of every other member of their groups, but the one entered. */
  private withItemGroups(nodes: ReadonlySet<Konva.Node>): Set<Konva.Node> {
    const index = this.itemGroupIndex()
    const all = new Set(nodes)
    const groups = new Set([...nodes].map((node) => index.groupOf(node.id())))
    groups.delete(null)
    groups.delete(this.enteredGroup)
    // A pattern goes by its pocket when that is selected, in the sidebar: it is what shows.
    const selected = new Set(this.transformer?.nodes())
    for (const group of groups) {
      for (const member of index.membersOf(group!)) {
        const root = this.konvaMap.get(this.rootOf(member))
        const [node] = root && selected.has(root) ? [root] : this.nodesFor([member])
        if (node) all.add(node)
      }
    }
    // What is in a bin that moves goes with it.
    for (const node of all) {
      const parent = node.getParent()
      if (parent && all.has(parent)) all.delete(node)
    }
    return all
  }

  /** Where a node was when the gesture started, measured from what it is in. */
  private startOf(node: Konva.Node): { x: number; y: number } {
    const { x = 0, y = 0 } = this.gesture.nodes.get(node.id())!.attrs
    return { x, y }
  }

  /**
   * Put a node that is dragged with others where the pointer has taken it, or back in its place
   * in the bin or pattern it is in, which takes it along.
   */
  private placeDragged(node: Konva.Node): void {
    const { moving, moved } = this.gesture
    const { x, y } = this.startOf(node)
    node.position(moving?.has(node) ? { x: x + moved.x, y: y + moved.y } : { x, y })
    this.patternRenderer.follow(node.id())
  }

  /**
   * Move everything in a drag of several items as far as the lead. Konva moves them too, one
   * by one from where each was on the screen when it joined in, which leaves out what it does
   * not drag and moves a pocket twice when its bin goes too.
   */
  private moveTogether(): void {
    const { lead, moving, moved } = this.gesture
    if (!lead || !moving) return
    const { x, y } = this.startOf(lead)
    const bin = lead.getParent()
    // Measured from its bin. When that moves too, it was where the last move left it as Konva
    // put the lead under the pointer.
    const before = bin && moving.has(bin) ? { ...moved } : { x: 0, y: 0 }
    moved.x = before.x + lead.x() - x
    moved.y = before.y + lead.y() - y
    for (const node of new Set([lead, ...(this.transformer?.nodes() ?? []), ...moving])) {
      this.placeDragged(node)
    }
  }

  /**
   * Record every item as it is, once, as a drag, resize or turn starts, to put them back if it
   * is called off or refused. `grabbed` is the node whose start this is.
   *
   * All of them, not the ones the gesture is on: Konva starts the drag of one node after
   * another, some of them moves later. Nothing is recorded again until the gesture is over,
   * when some have moved. Together with this, a command that changes the layout calls the
   * gesture off first, so nothing but the gesture has changed an item in between.
   */
  private startGesture(grabbed: Konva.Node): void {
    const nodes = this.transformer?.nodes() ?? []
    const going =
      (grabbed !== this.transformer && this.transformer?.isTransforming()) ||
      this.draggedNodes().some((node) => node !== grabbed)
    if (going) {
      if (this.gesture.moving) this.placeDragged(grabbed)
      return
    }
    const items = [
      ...this.konvaMap.values(),
      ...[...this.rendererMap.values()].map((renderer) => renderer.konvaGroup),
      ...this.patternRenderer.nodes(),
      ...this.baseplates.allNodes()
    ]
    const moving = this.movingWith(grabbed)
    this.gesture = {
      nodes: new Map(items.map((node) => [node.id(), { node, attrs: { ...node.attrs } }])),
      shapes: structuredClone(this.shapeMap),
      frame: { nodes, rotation: this.transformer?.rotation() ?? 0 },
      bins: new Map(),
      lead: grabbed,
      moving,
      moved: { x: 0, y: 0 }
    }
    for (const node of [...nodes, ...(moving ?? []), grabbed]) {
      const id = node.id()
      const { bins } = this.gesture
      if (bins.has(id)) continue
      if (node.name() === 'shape') bins.set(id, this.binUnder(id)?.id ?? null)
      if (node.name() === PATTERN_NODE) bins.set(id, this.patternBinUnder(id)?.id ?? null)
    }
    for (const [itemGroup, bin] of this.binsUnderGroupsOf([...this.gesture.bins.keys()])) {
      this.gesture.bins.set(itemGroup, bin)
    }
  }

  /** The items being dragged. */
  private draggedNodes(): Konva.Node[] {
    if (!Konva.isDragging()) return []
    return [...this.gesture.nodes.values()].flatMap(({ node }) => (node.isDragging() ? node : []))
  }

  /** Put these items back exactly as they were when the gesture started. */
  private putBack(ids: Iterable<string>): void {
    const { nodes, shapes, frame } = this.gesture
    for (const id of ids) {
      const start = nodes.get(id)
      if (!start?.node.getLayer()) continue
      const { node, attrs } = start
      for (const key of Object.keys({ ...node.attrs, ...attrs })) {
        if (node.attrs[key] !== attrs[key]) node.setAttr(key, attrs[key])
      }
      const shape = shapes.get(id)
      if (shape) {
        this.shapeMap.set(id, shape)
        // Copies dragged along with a source go back with it.
        this.patternRenderer.follow(id)
      }
    }
    this.patternRenderer.applyShown()
    // The frame around several shapes keeps its turn until something else is selected, as a
    // right-click can in the middle of a drag.
    const selected = this.transformer?.nodes() ?? []
    if (selected.length === frame.nodes.length && selected.every((n) => frame.nodes.includes(n))) {
      this.transformer?.rotation(frame.rotation)
    }
    this.transformer?.forceUpdate()
    this.mainLayer?.batchDraw()
    this.baseplates.updateFrame()
  }

  callOffDrag(): boolean {
    this.clearDropHighlight()
    const transforming = this.transformer?.isTransforming() ?? false
    const dragged = this.draggedNodes()
    const onBaseplates = this.baseplates.isBusy()
    if (!transforming && !onBaseplates && dragged.length === 0) return false
    this.callingOffDrag = true
    try {
      if (transforming) this.transformer?.stopTransform()
      if (onBaseplates) this.baseplates.stopGesture()
      for (const node of dragged) node.stopDrag()
    } finally {
      this.callingOffDrag = false
    }
    // The selection is not part of it: no gesture changes what is selected.
    this.putBack(this.gesture.nodes.keys())
    this.endGesture()
    return true
  }

  /**
   * Let go of several items, as one change: all of them move, or none does. The first bin snaps
   * to the grid, and the others keep their distance from it, as do the pockets outside a bin
   * that moves when the rest of their item group is in it. Every other pocket stays where it was
   * let go of. A bin on one that stays, or a shape or pattern where it can't go, puts everything
   * back. Each shape and pattern then goes in the bin it is over. What is in a bin that moves
   * keeps its place there, and a pocket outside its group's bin that moves with it stays outside.
   * Bins that snap back to where they were have not moved, so nothing of them changes.
   */
  private dropTogether(moving: ReadonlySet<Konva.Node>): void {
    this.moveTogether()
    this.clearDropHighlight()
    const { nodes } = this.gesture
    const idsOf = (name: string): string[] =>
      [...moving].flatMap((node) => (node.name() === name ? node.id() : []))
    const binIds = idsOf('group')
    const shapeIds = idsOf('shape')
    // Its pocket selected too is the one to go by.
    const roots = new Map(this.patternRenderer.outermost().map(({ id, rootId }) => [id, rootId]))
    const patternIds = idsOf(PATTERN_NODE).filter((id) => !shapeIds.includes(roots.get(id)!))

    const going = new Set(binIds)
    // Measured from its group's bin, a pocket that moves with that has not moved.
    const carried = this.withTheirGroupsBin([...shapeIds, ...patternIds], going)

    if (this.gridConfig.enabled && binIds.length > 0) {
      const [first] = this.nodesFor(binIds)
      this.rendererMap.get(first.id())!.snapToGrid(this.gridConfig)
      const from = this.startOf(first)
      this.gesture.moved = { x: first.x() - from.x, y: first.y() - from.y }
      for (const node of moving) {
        const follows = going.has(node.id()) || carried.has(node.id())
        if (follows && node !== first) this.placeDragged(node)
      }
    }

    const droppedShapes = shapeIds.filter((id) => !carried.has(id))
    const droppedPatterns = patternIds.filter((id) => !carried.has(id))

    const groups = this.getAllGroups()
    const collides = groups.some(
      (group) => going.has(group.id) && checkGroupCollision(group, group.id, groups, going)
    )
    if (collides) {
      this.putBack(nodes.keys())
      for (const id of binIds) {
        this.rendererMap.get(id)!.flashCollision()
        this.emit('collisionRejected', { id, reason: 'move' })
      }
      return
    }
    if (
      this.refuseMove(droppedShapes, droppedPatterns, this.gesture.bins, true) ||
      this.refusesPocketLimit(droppedShapes, droppedPatterns)
    ) {
      this.putBack(nodes.keys())
      return
    }
    const binsStay = binIds.length > 0 && isPutBack(this.gesture.moved)
    if (binsStay) {
      this.putBack([...binIds, ...carried])
      if (droppedShapes.length === 0 && droppedPatterns.length === 0) return
    }

    this.batch(() => {
      this.groupsByCenter = true
      for (const id of droppedShapes) {
        this.reassignByCentroid(id)
        this.fitDivider(id, 'moved')
      }
      for (const id of binsStay ? [] : binIds) {
        const { x, y } = this.rendererMap.get(id)!.readPosition()
        Object.assign(this.groupMap.get(id)!, { x, y })
        this.emit('groupMoved', { id, x, y })
      }
      // Read after reassigning: a shape's position is measured from its bin.
      for (const id of binsStay ? droppedShapes : shapeIds) {
        const { x, y } = this.konvaMap.get(id)!.position()
        Object.assign(this.shapeMap.get(id)!, { x, y })
        this.emit('shapeMoved', { id, x, y })
      }
      for (const id of patternIds) this.commitPatternMove(id, carried.has(id))
      for (const id of carried) this.movedShapes.delete(this.rootOf(id))
    })
    this.transformer?.forceUpdate()
    this.mainLayer?.batchDraw()
  }

  /**
   * Evaluate whether a shape dragged on its own should be reassigned to a different bin
   * (or unassigned) based on its world-space centroid after a drag ends. Several items
   * dragged together are dropped as a whole by `dropTogether`.
   */
  private evaluateShapeReassignment(shapeId: string): void {
    // Clear any drag highlight
    this.clearDropHighlight()

    this.reassignByCentroid(shapeId)
  }

  /**
   * Why a shape can't go where its center is: the id of the bin there that can't hold it, or
   * null for a divider with no bin there. Undefined when it can go there: in a bin that holds
   * it, its own bin, or, for a shape that is not a divider, no bin.
   */
  private refusingBin(shapeId: string, startBins = this.gesture.bins): string | null | undefined {
    const data = this.shapeMap.get(shapeId)
    const target = this.binUnder(shapeId)
    if (!data) return undefined
    if (!target) return isDivider(data) ? null : undefined
    if (target.id === data.groupId || canHold(target, data)) return undefined
    // A loose shape that was already over the bin is only moved: nothing is added to it.
    if (!isDivider(data) && startBins.get(shapeId) === target.id) return undefined
    return target.id
  }

  /**
   * Whether putting these shapes, and the root sources of these outermost patterns, in the
   * bins now under them takes the layout past its pocket limit, every copy counted. Only a
   * bin that is patterned itself can raise the count. Says so with `pocketLimitRefused`;
   * `moved` is false for pockets left out, not put back.
   */
  private refusesPocketLimit(shapeIds: string[], outerIds: string[] = [], moved = true): boolean {
    if (this.patterns.length === 0 || shapeIds.length + outerIds.length === 0) return false
    const binFor = new Map<string, string | null>()
    const holding = (bin: LayoutGroup | null): string | null =>
      bin && canHoldPockets(bin) ? bin.id : null
    for (const id of shapeIds) binFor.set(id, holding(this.binUnder(id)))
    for (const outerId of outerIds) {
      const rootId = this.patternRenderer.outermost().find((o) => o.id === outerId)?.rootId
      if (rootId) binFor.set(rootId, this.patternDropBin(outerId))
    }
    if (!this.exceedsPocketLimit(binFor)) return false
    this.emit('pocketLimitRefused', { max: PATTERN_LIMITS.layout, moved })
    return true
  }

  /** Whether putting shapes in the bins `binFor` gives them passes the layout's pocket limit. */
  private exceedsPocketLimit(binFor: Map<string, string | null>): boolean {
    const layout = this.idLayout()
    const regrouped = {
      ...layout,
      shapes: layout.shapes.map((shape) =>
        binFor.has(shape.id) ? { ...shape, groupId: binFor.get(shape.id)! } : shape
      )
    }
    const after = layoutInstanceCount(regrouped)
    return after > PATTERN_LIMITS.layout && after > layoutInstanceCount(layout)
  }

  /**
   * The bin a shape's center is in, if any. The source of a pattern can be outside every bin
   * its copies cut, so it also goes by the middle of its copies, as a whole pattern dropped
   * there does: it stays in its own bin while that is the one there, and goes to the one there
   * when its center is in none that can hold it. A hollow bin there is passed over: it is no
   * reason to refuse a move of the source, whose center is not in it.
   */
  private binUnder(shapeId: string): LayoutGroup | null {
    const data = this.shapeMap.get(shapeId)
    const bounds = this.getShapeBounds(shapeId)
    if (!data || !bounds) return null
    // The shape as drawn. A path's own position is its origin, which can sit outside it.
    const center = boxCenter(bounds)
    const under = findContainingBinGroup(this.getAllGroups(), center.x, center.y)
    if (under && under.id === data.groupId) return under
    const copies = this.copyBoxes(shapeId)
    const middle = copies && binUnderMiddle(this.getAllGroups(), copies)
    if (!middle || middle.id === data.groupId) return middle ?? under
    return canHold(middle, data) && !(under && canHold(under, data)) ? middle : under
  }

  /**
   * The bin each of these shapes, and the middle of each of their groups, is over before a move,
   * to tell what the move takes it to.
   */
  private binsUnder(shapeIds: string[]): Map<string, string | null> {
    return new Map([
      ...shapeIds.map((id): [string, string | null] => [id, this.binUnder(id)?.id ?? null]),
      ...this.binsUnderGroupsOf(shapeIds)
    ])
  }

  /** The bin the middle of each group of pockets with one of these items in it is over. */
  private binsUnderGroupsOf(ids: readonly string[]): Map<string, string | null> {
    const index = this.itemGroupIndex()
    const under = new Map<string, string | null>()
    for (const id of ids) {
      const itemGroup = index.groupOf(id)
      if (itemGroup === null || under.has(itemGroup) || !this.holdsPockets(itemGroup)) continue
      const members = this.placedMembers(index.membersOf(itemGroup), new Set())
      under.set(itemGroup, binUnderItemGroup(members, this.getAllGroups())?.id ?? null)
    }
    return under
  }

  /** Those of these pockets and patterns whose item group is in one of `bins`. */
  private withTheirGroupsBin(ids: readonly string[], bins: ReadonlySet<string>): Set<string> {
    if (bins.size === 0 || ids.length === 0) return new Set()
    const index = this.itemGroupIndex()
    const inThem = [...this.shapeMap.values()].filter(({ groupId }) => bins.has(groupId ?? ''))
    const itemGroups = new Set(inThem.map(({ id }) => index.groupOf(id)))
    itemGroups.delete(null)
    return new Set(ids.filter((id) => itemGroups.has(index.groupOf(id))))
  }

  private holdsPockets(itemGroup: string): boolean {
    return this.itemGroups.some(({ id, kind }) => id === itemGroup && kind === 'pockets')
  }

  /**
   * Whether these shapes and outermost patterns can't go where they are now: over a bin that
   * can't hold them, and that they were not over before the move (`startBins`, the gesture's
   * unless given). One in a group of pockets goes by the group instead (`refusingItemGroup`, with
   * `groupsByCenter` as its `byCenter`), so one that is alone over such a bin is not refused. Says
   * so for each such bin, with `shapesRefused` naming the shapes, a pattern by its root source, as
   * moves.
   */
  private refuseMove(
    shapeIds: string[],
    outerIds: string[] = [],
    startBins = this.gesture.bins,
    groupsByCenter = false
  ): boolean {
    const byBin = new Map<string | null, string[]>()
    const refuse = (bin: string | null, ids: string[]): void => {
      byBin.set(bin, [...(byBin.get(bin) ?? []), ...ids])
    }
    const index = this.itemGroupIndex()
    const movedOf = new Map<string, Set<string>>()
    for (const id of [...shapeIds, ...outerIds]) {
      const itemGroup = index.groupOf(id)
      if (itemGroup !== null && this.holdsPockets(itemGroup)) {
        movedOf.set(itemGroup, (movedOf.get(itemGroup) ?? new Set()).add(this.rootOf(id)))
      } else if (this.shapeMap.has(id)) {
        const bin = this.refusingBin(id, startBins)
        if (bin !== undefined) refuse(bin, [id])
      } else {
        const refused = this.patternRefusedBy(id)
        if (refused) refuse(refused.groupId, [refused.rootId])
      }
    }
    for (const [itemGroup, moved] of movedOf) {
      // A pattern is drawn where it is dropped, and its source still where it was.
      const members = this.placedMembers(index.membersOf(itemGroup), moved).map((member) =>
        outerIds.includes(member.id)
          ? { ...member, boxes: () => this.patternCopies(member.id) ?? member.boxes() }
          : member
      )
      const bin = refusingItemGroup(members, this.getAllGroups(), groupsByCenter)
      if (bin && startBins.get(itemGroup) !== bin.id) refuse(bin.id, [...moved])
    }
    for (const [groupId, ids] of byBin) {
      this.emit('shapesRefused', { groupId, shapeIds: ids, moved: true })
    }
    return byBin.size > 0
  }

  /**
   * Put a shape in the bin it is over (`binUnder`), or in none. A bin that can't hold it
   * leaves it in none: callers that move shapes refuse such a move first.
   */
  private reassignByCentroid(shapeId: string): void {
    const data = this.shapeMap.get(shapeId)
    if (!data || !this.konvaMap.has(shapeId)) return
    const targetBin = this.binUnder(shapeId)
    this.moveToBin(shapeId, targetBin && canHold(targetBin, data) ? targetBin.id : null)
  }

  /** Put a shape in a bin, or in none, where it is on the canvas, and report it. */
  private moveToBin(shapeId: string, targetGroupId: string | null): void {
    const currentGroupId = this.shapeMap.get(shapeId)?.groupId ?? null
    if (targetGroupId === currentGroupId) return

    if (currentGroupId) this.detachFromGroup(shapeId)
    if (targetGroupId) this.attachToGroup(shapeId, targetGroupId)

    if (currentGroupId) this.emitGroupChanged(currentGroupId)
    if (targetGroupId) this.emitGroupChanged(targetGroupId)
    this.emit('shapeReassigned', {
      shapeId,
      oldGroupId: currentGroupId,
      newGroupId: targetGroupId
    })
  }

  /**
   * Settle the bins of the sources in `sourcesToCheck` when what decides them has changed. A
   * pocket keeps its bin while a copy is over it. Otherwise it goes to the best other bin with
   * a copy over it that can take it (`binsUnderCopies`), or stays when there is none: marked
   * as reaching outside its bin, which a loose pocket is not. Only one whose pattern is gone
   * can be left in no bin. `batch` runs this last, so every change to a pattern or its source,
   * however it is made, is checked as part of its own undo step.
   */
  private checkSourceBins(): void {
    const ids = [...this.sourcesToCheck]
    this.sourcesToCheck.clear()
    for (const id of ids) {
      const before = this.binKeysBefore.get(id)
      this.binKeysBefore.delete(id)
      if (before !== undefined && before === this.binKey(id)) continue
      const data = this.shapeMap.get(id)
      const own = data?.groupId ? this.getGroup(data.groupId) : undefined
      const box = this.getShapeBounds(id)
      if (!data || !own || !box || !isBinGroup(own)) continue

      const canTake = (bin: LayoutGroup): boolean =>
        canHold(bin, data) && !this.exceedsPocketLimit(new Map([[id, bin.id]]))
      if (!this.isPatternSource(id)) {
        if (isOverGroup(box, own)) continue
        const under = binForCopies(this.getAllGroups(), [box])
        this.moveChangedSource(id, under && canTake(under) ? under.id : null)
        continue
      }

      if (isOverGroup(box, own)) continue
      const copies = this.copyBoxes(id) ?? [box]
      if (copies.some((copy) => isOverGroup(copy, own))) continue
      const other = binsUnderCopies(this.getAllGroups(), copies).find(canTake)
      if (other) this.moveChangedSource(id, other.id)
    }
  }

  /**
   * Put the source of a pattern in another bin because the pattern changed. One in a group of
   * pockets (spec 016) goes there only when no other member is in a bin. Otherwise its group is
   * settled as if it had moved, which leaves it in none.
   */
  private moveChangedSource(id: string, binId: string | null): void {
    this.moveToBin(id, binId)
    const index = this.itemGroupIndex()
    const itemGroup = index.groupOf(id)
    const others = itemGroup === null ? [] : index.membersOf(itemGroup).map((m) => this.rootOf(m))
    const isAlone = others.every((other) => other === id || !this.shapeMap.get(other)?.groupId)
    if (isAlone) this.movedShapes.delete(id)
  }

  // ─── Item groups ────────────────────────────────────────────────────────────

  groupItems(ids: readonly string[], name?: string): string | null {
    if (this.disposed) return null
    this.callOffDrag()
    const plan = planGrouping(this.idLayout(), ids)
    if (plan.problem) return null
    const index = this.itemGroupIndex()
    const merged = this.itemGroups.filter((group) =>
      plan.members.some((member) => index.groupOf(member) === group.id)
    )
    const kept = merged.length === 1 ? merged[0].name : undefined
    const group: LayoutItemGroup = {
      id: crypto.randomUUID(),
      name: name ?? kept ?? nextItemGroupName(this.itemGroups),
      kind: plan.kind,
      parentId: null
    }
    this.batch(() => {
      this.itemGroups = [...this.itemGroups.filter((other) => !merged.includes(other)), group]
      for (const member of plan.members) {
        this.setItemGroup(member, group.id)
        // Grouping moves nothing: also what was put in a bin in this change stays in it.
        this.movedShapes.delete(this.rootOf(member))
      }
      this.enteredGroup = null
      this.emit('itemGroupsChanged', { ids: [group.id, ...merged.map(({ id }) => id)] })
    })
    return group.id
  }

  ungroupItems(ids: readonly string[]): string[] {
    if (this.disposed) return []
    const index = this.itemGroupIndex()
    const groups = new Set(ids.map((id) => index.groupOf(id)))
    groups.delete(null)
    if (groups.size === 0) return []
    this.callOffDrag()
    const members = [...groups].flatMap((id) => index.membersOf(id!))
    this.batch(() => {
      this.itemGroups = this.itemGroups.filter(({ id }) => !groups.has(id))
      for (const member of members) this.setItemGroup(member, null)
      if (groups.has(this.enteredGroup)) this.enteredGroup = null
      this.emit('itemGroupsChanged', { ids: [...groups].map((id) => id!) })
    })
    return members
  }

  renameItemGroup(id: string, name: string): void {
    const group = this.itemGroups.find((other) => other.id === id)
    if (this.disposed || !group || group.name === name) return
    this.callOffDrag()
    this.itemGroups = this.itemGroups.map((other) => (other === group ? { ...group, name } : other))
    this.emit('itemGroupsChanged', { ids: [id] })
  }

  getItemGroups(): LayoutItemGroup[] {
    return structuredClone(this.itemGroups)
  }

  getItemGroupOf(id: string): string | null {
    return this.itemGroupIndex().groupOf(id)
  }

  getItemGroupMembers(id: string): string[] {
    return this.itemGroupIndex().membersOf(id)
  }

  selectItemGroup(id: string): void {
    this.enteredGroup = null
    this.select(this.getItemGroupMembers(id))
  }

  getEnteredItemGroup(): string | null {
    return this.enteredGroup
  }

  selectionFor(id: string): string[] {
    if (this.baseplateMode) return [id]
    const index = this.itemGroupIndex()
    const itemGroup = index.groupOf(id)
    return itemGroup === null || itemGroup === this.enteredGroup ? [id] : index.membersOf(itemGroup)
  }

  private itemGroupIndex(): ItemGroupIndex {
    return this.itemGroups.length === 0 ? NO_ITEM_GROUPS : indexItemGroups(this.idLayout())
  }

  /** Set the group stored on a shape, bin or pattern. Callers report the change. */
  private setItemGroup(id: string, itemGroupId: string | null): void {
    const item =
      this.shapeMap.get(id) ?? this.groupMap.get(id) ?? this.patterns.find((p) => p.id === id)
    if (!item) return
    if (itemGroupId === null) delete item.itemGroupId
    else item.itemGroupId = itemGroupId
  }

  /** The shape or bin at the bottom of a pattern, or the item itself when it is none. */
  private rootOf(id: string): string {
    let at = id
    for (let i = 0; i <= this.patterns.length; i++) {
      const pattern = this.patterns.find((p) => p.id === at)
      if (!pattern) break
      at = pattern.sourceId
    }
    return at
  }

  /** The box around each copy of a pocket or a pattern of pockets, by where its source is. */
  private memberBoxes(id: string): ShapeAABB[] {
    const root = this.rootOf(id)
    const box = this.getShapeBounds(root)
    return this.copyBoxes(root) ?? (box ? [box] : [])
  }

  /**
   * The members of a group of pockets where they are. `moved` has those whose shape moved, with
   * the bin each was in when the change has already put some of them in others.
   */
  private placedMembers(
    ids: readonly string[],
    moved: ReadonlySet<string> | ReadonlyMap<string, string | null>
  ): PlacedMember[] {
    return ids.map((id) => {
      const root = this.rootOf(id)
      const before = 'get' in moved ? moved.get(root) : undefined
      return {
        id,
        binId: before === undefined ? (this.shapeMap.get(root)?.groupId ?? null) : before,
        isPattern: root !== id,
        boxes: () => this.memberBoxes(id),
        moved: moved.has(root)
      }
    })
  }

  /**
   * The bin a member dropped on its own is in when it is where `boxes` are: its group's, or
   * null. Undefined for an item that is in no group of pockets, which goes by its own place.
   */
  private binWithItsGroup(id: string, boxes: () => ShapeAABB[]): string | null | undefined {
    const index = this.itemGroupIndex()
    const itemGroup = index.groupOf(id)
    if (itemGroup === null) return undefined
    const member = outermostFinder(this.patterns)(id)
    const members = this.placedMembers(
      index.membersOf(itemGroup),
      new Set([this.rootOf(member)])
    ).map((placed) => (placed.id === member ? { ...placed, boxes } : placed))
    return binsForItemGroup(members, this.getAllGroups()).get(member)?.id ?? null
  }

  /**
   * Put the pockets of every group with one that moved in the group's bin, or in none: a group
   * is never cut in two bins (`binsForItemGroup`). `batch` runs this last, so a drag, a resized
   * bin and every other way of moving a pocket settle it as part of their own undo step.
   */
  private settleItemGroupBins(): void {
    const moved = this.movedShapes
    this.movedShapes = new Map()
    if (this.itemGroups.length === 0) return
    const index = this.itemGroupIndex()
    const groups = new Set([...moved.keys()].map((id) => index.groupOf(id)))
    for (const { id, kind } of this.itemGroups) {
      if (kind !== 'pockets' || !groups.has(id)) continue
      const members = this.placedMembers(index.membersOf(id), moved)
      const bins = binsForItemGroup(members, this.getAllGroups(), this.groupsByCenter)
      const binFor = new Map(
        [...bins].map(([member, bin]) => [this.rootOf(member), bin?.id ?? null])
      )
      const tooMany = this.exceedsPocketLimit(binFor)
      for (const [shapeId, binId] of binFor) this.moveToBin(shapeId, tooMany ? null : binId)
    }
    this.movedShapes.clear()
  }

  /** Bring the groups in step with their items, as opening a file does. */
  private settleItemGroupMembers(): void {
    this.settlePatternBins()
    // A preview of a pattern takes no place in a group until it is made.
    const patterns = this.patterns.filter((pattern) => !this.previewPatternIds.has(pattern.id))
    const before = this.itemGroups
    const settled = settleItemGroups({ ...this.idLayout(), patterns, itemGroups: before })
    if (settled.itemGroups !== before || settled.changed.size > 0) {
      this.itemGroups = settled.itemGroups
      for (const [id, itemGroupId] of settled.changed) this.setItemGroup(id, itemGroupId)
      const now = new Set(settled.itemGroups.map(({ id }) => id))
      if (this.enteredGroup !== null && !now.has(this.enteredGroup)) this.enteredGroup = null
      const gone = before.flatMap(({ id }) => (now.has(id) ? [] : [id]))
      const joined = [...settled.changed.values()].flatMap((id) => id ?? [])
      this.emit('itemGroupsChanged', { ids: [...new Set([...gone, ...joined])] })
    }
    this.itemGroupsStale = false
  }

  // ─── Selection ──────────────────────────────────────────────────────────────

  select(ids: string[]): void {
    if (this.disposed || !this.transformer) return
    this.workOnSideOf(ids)
    if (this.baseplateMode) {
      // Or the handles would go on with what they are on next.
      this.callOffDrag()
      this.baseplates.select(ids)
      this.emit('selectionChanged', { ids: this.baseplates.selectedIds() })
      return
    }

    const nodes = this.nodesFor(ids)

    const groupIds = ids.filter((id) => this.rendererMap.has(id))
    // A pattern is moved as a whole. Its size and turn come from its source.
    const hasPattern = ids.some((id) => this.patternRenderer.node(id))
    // A pattern's source is drawn as itself only while it is selected.
    this.patternRenderer.showSources(ids.filter((id) => this.patternRenderer.isRoot(id)))

    this.selectedInBins.clear()
    this.setHandles(nodes)
    // The handles are on a bin alone when what is in it is selected with it.
    const isSingleBin = groupIds.length === 1 && this.transformer.nodes().length === 1
    // Konva mirrors what is pulled past its opposite edge by turning it 180°. A shape can be
    // mirrored. A bin is never turned.
    this.transformer.flipEnabled(!isSingleBin)

    if (isSingleBin) {
      // Single bin: enable resize, disable rotate
      this.transformer.resizeEnabled(true)
      this.transformer.rotateEnabled(false)
      this.transformer.keepRatio(false)
    } else if (groupIds.length > 0 || hasPattern) {
      // Multi-select with bins, or a pattern: disable resize and rotate
      this.transformer.resizeEnabled(false)
      this.transformer.rotateEnabled(false)
    } else {
      this.transformer.resizeEnabled(true)
      this.transformer.rotateEnabled(true)
    }
    this.limitResizeHandles()

    this.mainLayer?.batchDraw()
    if (this.enteredGroup !== null) {
      const index = this.itemGroupIndex()
      const inside = ids.length > 0 && ids.every((id) => index.groupOf(id) === this.enteredGroup)
      if (!inside) this.enteredGroup = null
    }
    this.emit('selectionChanged', { ids: [...ids] })
  }

  /** Select these, and keep what was selected together with a bin that still is. */
  private changeSelection(ids: string[]): void {
    const kept = this.nodesFor([...this.selectedInBins])
    this.select(ids)
    const selected = new Set<Konva.Node | null>(this.transformer?.nodes())
    for (const node of kept) {
      if (selected.has(wholePattern(node).getParent())) this.selectedInBins.add(node.id())
    }
  }

  /**
   * Which resize handles the selected shapes get.
   *
   * Stretching a selection along one side squashes any shape in it that is turned against
   * the selection's frame into a parallelogram. A rectangle or an ellipse cannot be stored
   * as one, so the canvas would show a shape that is not the one saved and cut. Such a
   * selection gets the corner handles only, and keeps its proportions: growing it evenly
   * leaves every shape the kind of shape it was.
   */
  private limitResizeHandles(): void {
    if (!this.transformer) return
    const nodes = this.transformer.nodes()
    const shapes = nodes.filter((node) => node.name() === 'shape')
    // A bin is not turned, and sets its own rule in `select`.
    if (shapes.length !== nodes.length) {
      this.transformer.enabledAnchors(ALL_ANCHORS)
      return
    }
    // A divider is made longer or shorter on its own, from its ends. Stretching it in a
    // selection would turn it into a shape that is not a divider.
    const dividers = shapes.filter((node) => {
      const data = this.shapeMap.get(node.id())
      return data !== undefined && isDivider(data)
    })
    if (dividers.length > 0) {
      const one = shapes.length === 1
      this.transformer.resizeEnabled(one)
      this.transformer.enabledAnchors(one ? END_ANCHORS : [])
      this.transformer.keepRatio(false)
      return
    }

    const frame = shapes.length > 1 ? this.transformer.rotation() : null
    const againstFrame =
      frame !== null &&
      shapes.some((node) => {
        // A quarter turn against the frame only swaps width and height.
        const turn = Math.abs(node.rotation() - frame) % 90
        return Math.min(turn, 90 - turn) > 1e-6
      })
    // Otherwise the ratio is kept only when every shape asks for it.
    const allLocked =
      shapes.length > 0 &&
      shapes.every((node) => this.shapeMap.get(node.id())?.lockAspectRatio === true)

    this.transformer.enabledAnchors(againstFrame ? CORNER_ANCHORS : ALL_ANCHORS)
    this.transformer.keepRatio(againstFrame || allLocked)
  }

  selectIds(ids: string[]): void {
    this.select(ids)
  }

  addToSelection(ids: string[]): void {
    if (this.disposed || !this.transformer) return
    // Of the other side, they are the whole selection: nothing selected there stays.
    const side = this.sideOf(ids)
    if (side !== null && side !== this.baseplateMode) {
      this.select(ids)
      return
    }
    // A pattern added takes the place of a level of it, selected in the sidebar.
    const outermost = outermostFinder(this.patterns)
    const added = new Set(ids.map(outermost))
    const kept = this.getSelectedIds().filter((id) => ids.includes(id) || !added.has(outermost(id)))
    const merged = new Set([...kept, ...ids])
    this.changeSelection([...merged])
  }

  removeFromSelection(ids: string[]): void {
    if (this.disposed || !this.transformer) return
    const currentIds = this.getSelectedIds()
    const remaining = currentIds.filter((id) => !ids.includes(id))
    for (const id of ids) this.selectedInBins.delete(id)
    this.changeSelection(remaining)
  }

  clearSelection(): void {
    if (this.disposed || !this.transformer) return
    if (this.baseplateMode) this.callOffDrag()
    this.dropSelection()
    this.emit('selectionChanged', { ids: [] })
  }

  /** Leave nothing selected on either side, and tell nobody. */
  private dropSelection(): void {
    this.patternRenderer.showSources([])
    this.transformer?.nodes([])
    this.selectedInBins.clear()
    this.enteredGroup = null
    this.baseplates.select([])
    this.mainLayer?.batchDraw()
  }

  getSelectedIds(): string[] {
    if (!this.transformer) return []
    if (this.baseplateMode) return this.baseplates.selectedIds()
    return this.transformer.nodes().map((n) => n.id())
  }

  // ─── Viewport ───────────────────────────────────────────────────────────────

  panTo(x: number, y: number): void {
    if (this.disposed || !this.stage) return
    this.stage.position({ x: -x, y: -y })
    this.stage.batchDraw()
    this.emit('viewportChanged', {
      panX: x,
      panY: y,
      zoom: this.stage.scaleX()
    })
  }

  zoomTo(level: number, center?: { x: number; y: number }): void {
    if (this.disposed || !this.stage) return
    const clamped = Math.max(ZOOM_RANGE.min, Math.min(ZOOM_RANGE.max, level))

    if (center) {
      const oldScale = this.stage.scaleX()
      const mousePointTo = {
        x: (center.x - this.stage.x()) / oldScale,
        y: (center.y - this.stage.y()) / oldScale
      }
      this.stage.scale({ x: clamped, y: clamped })
      this.stage.position({
        x: center.x - mousePointTo.x * clamped,
        y: center.y - mousePointTo.y * clamped
      })
    } else {
      this.stage.scale({ x: clamped, y: clamped })
    }

    this.stage.batchDraw()
    const vp = this.getViewport()
    this.emit('viewportChanged', vp)
  }

  resetView(): void {
    if (this.disposed || !this.stage) return
    this.centerOrigin()
    this.stage.batchDraw()
    const vp = this.getViewport()
    this.emit('viewportChanged', vp)
  }

  fitView(area: ViewArea, fit: ViewFit = {}): void {
    if (this.disposed || !this.stage) return
    const canvas = { width: this.stage.width(), height: this.stage.height() }
    const { zoom, panX, panY } = viewToFit(area, canvas, fit, {
      min: ZOOM_RANGE.min,
      max: this.homeZoom()
    })
    this.stage.scale({ x: zoom, y: zoom })
    this.stage.position({ x: -panX, y: -panY })
    this.stage.batchDraw()
    this.emit('viewportChanged', this.getViewport())
  }

  getViewport(): ViewportState {
    if (!this.stage) return { panX: 0, panY: 0, zoom: 1 }
    return {
      panX: -this.stage.x() || 0,
      panY: -this.stage.y() || 0,
      zoom: this.stage.scaleX()
    }
  }

  setViewportInsets(insets: ViewportInsets): void {
    const prev = this.insets
    if (prev.left === insets.left && prev.bottom === insets.bottom) return
    this.insets = insets
    if (this.stage && !this.disposed) {
      this.centerOrigin()
      this.stage.batchDraw()
      const vp = this.getViewport()
      this.emit('viewportChanged', vp)
    }
  }

  // ─── Grid ───────────────────────────────────────────────────────────────────

  setGridConfig(config: Partial<GridConfig>): void {
    this.callOffDrag()
    Object.assign(this.gridConfig, structuredClone(config))
    this.redrawGrid()
    this.baseplates.redraw()
  }

  setGridOrigin(origin: { x: number; y: number }): void {
    if (this.disposed) return
    const { x, y } = this.gridConfig.origin
    if (origin.x === x && origin.y === y) return
    this.setGridConfig({ origin })
    this.emit('gridMoved', {})
  }

  getGridConfig(): GridConfig {
    return structuredClone(this.gridConfig)
  }

  setWallInset(mm: number): void {
    this.wallInset = mm
  }

  getTolerance(): number {
    return this.wallInset - WALL_THICKNESS
  }

  dividerTargets(groupId: string, exceptId?: string): SnapTargets | null {
    const group = this.groupMap.get(groupId)
    if (!group || !isHollowBin(group)) return null
    const others = group.childIds.flatMap((id) => {
      // From the node: a shape's stored position is not updated as it is put in a bin.
      const shape = id === exceptId ? undefined : this.getShape(id)
      return shape && isDivider(shape) ? [dividerEnds(shape)] : []
    })
    return { inside: this.dividerInside(group), others }
  }

  dividerReach(): number {
    return DIVIDER_SNAP_PX / (this.stage?.scaleX() || 1)
  }

  /** The inside of a bin's walls, from its center. */
  private dividerInside(group: LayoutGroup): Inside {
    return {
      halfWidth: Math.max(0, group.width / 2 - this.wallInset),
      halfDepth: Math.max(0, group.height / 2 - this.wallInset)
    }
  }

  /** Whether `id` is a shape that is a pocket, not a divider. */
  private isPocket(id: string): boolean {
    const shape = this.shapeMap.get(id)
    return shape !== undefined && !isDivider(shape)
  }

  /**
   * A divider being dragged: moved as far as makes the end nearer to something snap to it,
   * and kept inside its bin's walls. With Ctrl or Cmd held, its first end is on the fine grid.
   */
  private snapDividerDrag(id: string, keys: { ctrlKey: boolean; metaKey: boolean }): void {
    const data = this.shapeMap.get(id)
    const node = this.konvaMap.get(id)
    if (!data || !isDivider(data) || !node || !data.groupId) return
    const targets = this.dividerTargets(data.groupId, id)
    if (!targets) return
    let line = { x: node.x(), y: node.y(), rotation: node.rotation(), length: data.length }
    if (keys.ctrlKey || keys.metaKey) {
      const [a] = dividerEnds(line)
      line = {
        ...line,
        x: line.x + Math.round(a.x / DIVIDER_GRID) * DIVIDER_GRID - a.x,
        y: line.y + Math.round(a.y / DIVIDER_GRID) * DIVIDER_GRID - a.y
      }
    }
    const offset = snapMove(dividerEnds(line), targets, this.dividerReach())
    node.position({ x: line.x + offset.x, y: line.y + offset.y })
  }

  /**
   * Settle a divider after something changed it, so it lies inside its bin's walls. After
   * its handles, it is cut back to the walls with each end snapped. After its bin is made
   * smaller, it is cut back with each end the cut moved snapped, and removed when too
   * little is left. After a move, it is moved back inside the walls, and cut back only if
   * it is longer than they allow. A divider is never left shorter than a divider can be.
   * Callers batch it with the change.
   */
  private fitDivider(id: string, after: 'handles' | 'bin' | 'moved'): void {
    const data = this.shapeMap.get(id)
    const node = this.konvaMap.get(id)
    if (!data || !isDivider(data) || !node || !data.groupId) return
    const targets = this.dividerTargets(data.groupId, id)
    if (!targets) return
    const reach = this.dividerReach()
    let line = { x: node.x(), y: node.y(), rotation: node.rotation(), length: data.length }
    if (after === 'moved') {
      const back = snapMove(dividerEnds(line), targets, 0)
      line = { ...line, x: line.x + back.x, y: line.y + back.y }
    }
    const ends = dividerEnds(line)
    const clipped = clipToInside(ends[0], ends[1], targets.inside)
    const settled = clipped?.map((end, i) => {
      const cut = Math.hypot(end.x - ends[i].x, end.y - ends[i].y) > 1e-9
      const snap = after === 'handles' || (after === 'bin' && cut)
      return keepInside((snap && snapEnd(end, targets, reach)) || end, targets.inside)
    })
    let fitted = settled && dividerFromEnds(settled[0], settled[1])
    if (!fitted || fitted.length < MIN_DIVIDER_LENGTH) {
      if (after === 'bin') {
        this.removeShape(id)
        return
      }
      fitted = { ...line, length: MIN_DIVIDER_LENGTH }
    }
    // The same way along, so the angle moves only by as much as an end did.
    const turn = ((((fitted.rotation - line.rotation) % 360) + 540) % 360) - 180
    const rotation = line.rotation + turn
    const near = 1e-9
    const same =
      Math.abs(fitted.x - node.x()) < near &&
      Math.abs(fitted.y - node.y()) < near &&
      Math.abs(fitted.length - data.length) < near &&
      Math.abs(rotation - node.rotation()) < near
    if (same) return
    Object.assign(data, { x: fitted.x, y: fitted.y, rotation, length: fitted.length })
    // The node is longer than the line by its rounded ends.
    node.setAttrs({
      x: fitted.x,
      y: fitted.y,
      rotation,
      width: fitted.length + data.thickness,
      offsetX: (fitted.length + data.thickness) / 2
    })
  }

  setUnitHeight(mm: number): void {
    if (mm === this.unitHeight) return
    this.unitHeight = mm
    // Refresh opacities for every grouped shape since maxDepth changed.
    for (const [id, shape] of this.shapeMap) {
      const node = this.konvaMap.get(id)
      if (node) this.applyBinLook(shape, node)
    }
    // A pattern's copies take their source's depth shading.
    this.refreshPatterns()
    this.mainLayer?.batchDraw()
  }

  // ─── Theme ───────────────────────────────────────────────────────────────

  setThemeColors(colors: { background: string; grid: string; gridOrigin: string }): void {
    this.themeColors = colors
    if (this.gridBgRect) {
      this.gridBgRect.fill(colors.background)
    }
    this.redrawGrid()
  }

  // ─── Events ─────────────────────────────────────────────────────────────────

  on<K extends keyof EngineEventMap>(
    event: K,
    handler: (payload: EngineEventMap[K]) => void
  ): () => void {
    this.emitter.on(event, handler)
    return () => this.emitter.off(event, handler)
  }

  batch(fn: () => void, options?: { binsSettled?: boolean }): void {
    this.batchDepth++
    const toCheck = options?.binsSettled ? new Set(this.sourcesToCheck) : null
    const moved = options?.binsSettled ? new Map(this.movedShapes) : null
    try {
      fn()
    } finally {
      for (const id of toCheck ? this.sourcesToCheck : []) {
        if (toCheck?.has(id)) continue
        this.sourcesToCheck.delete(id)
        this.binKeysBefore.delete(id)
      }
      if (moved) this.movedShapes = moved
      // A shape or bin removed and added back in one batch, as a join does, keeps its
      // patterns: they are dropped only if their source is still gone at the end.
      if (this.batchDepth === 1 && this.deadPatternsPending) {
        this.deadPatternsPending = false
        this.dropDeadPatterns()
      }
      if (this.batchDepth === 1 && this.sourcesToCheck.size > 0) this.checkSourceBins()
      if (this.batchDepth === 1 && this.movedShapes.size > 0) this.settleItemGroupBins()
      if (this.batchDepth === 1) this.groupsByCenter = false
      if (this.batchDepth === 1 && this.itemGroupsStale) this.settleItemGroupMembers()
      this.batchDepth--
      if (this.batchDepth === 0) {
        this.stackPending()
        if (this.patternsStale) {
          this.patternsStale = false
          this.refreshPatterns()
        }
        const events = this.batchedEvents
        this.batchedEvents = []
        this.revision++
        for (const fire of events) fire()
      }
    }
  }

  /**
   * Whether a change can alter how patterns are drawn. A change to one shape counts only when
   * a pattern repeats that shape, so a scrub on any other pocket leaves the copies as they
   * are. Shapes added, removed or moved between bins, bin changes and pattern changes count.
   */
  private touchesPatterns<K extends keyof EngineEventMap>(
    event: K,
    payload: EngineEventMap[K]
  ): boolean {
    if (this.patterns.length === 0 && this.patternRenderer.outermost().length === 0) return false
    if (!PATTERN_INPUTS.has(event)) return false
    if (!ONE_SHAPE_EVENTS.has(event)) return true
    const { id } = payload as { id: string }
    if (this.patterns.some((pattern) => pattern.sourceId === id)) return true
    return this.patternRenderer.isRoot(id)
  }

  /** Note what a change means for the item groups, to be settled at the end of it. */
  private noteForItemGroups<K extends keyof EngineEventMap>(
    event: K,
    payload: EngineEventMap[K]
  ): void {
    if (this.loadingSnapshot) return
    if (event === 'shapeCreated') {
      const { shape } = payload as EngineEventMap['shapeCreated']
      if (shape.itemGroupId) this.itemGroupsStale = true
    }
    if (this.itemGroups.length === 0) return
    if (ITEM_GROUP_INPUTS.has(event)) this.itemGroupsStale = true
    if (event === 'shapeMoved' || event === 'shapeResized') {
      const { id } = payload as { id: string }
      this.noteMoved(id, this.shapeMap.get(id)?.groupId ?? null)
    } else if (event === 'shapeReassigned') {
      const { shapeId, oldGroupId } = payload as EngineEventMap['shapeReassigned']
      this.noteMoved(shapeId, oldGroupId)
    }
  }

  /** Note that a shape moved out of or in `binId`. The first bin noted in a change counts. */
  private noteMoved(id: string, binId: string | null): void {
    if (!this.movedShapes.has(id)) this.movedShapes.set(id, binId)
  }

  private emit<K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]): void {
    this.noteForItemGroups(event, payload)
    const touchesPatterns = this.touchesPatterns(event, payload)
    // Not while a value is being scrubbed: the bin settles when the change does. One that did
    // not change what decides the bin is passed over then.
    if (touchesPatterns && ONE_SHAPE_EVENTS.has(event) && event !== 'shapeAdjusting') {
      this.sourcesToCheck.add((payload as { id: string }).id)
    }
    const unsettled =
      this.sourcesToCheck.size > 0 || this.movedShapes.size > 0 || this.itemGroupsStale
    if (this.batchDepth === 0 && unsettled) {
      this.batch(() => this.emit(event, payload))
      return
    }
    if (touchesPatterns) {
      // In a batch, once at its end: a drawing made in the middle would put back a pattern
      // the batch has dragged but not yet moved.
      if (this.batchDepth > 0) this.patternsStale = true
      else this.refreshPatterns()
    }
    if (this.batchDepth > 0) {
      const fire = (): void => {
        this.emitter.emit(event, payload)
      }
      // Ahead of everything else in the change, even in an outer batch: whatever records the
      // change on its first event knows which groups rotated.
      if (event === 'groupsRotated') this.batchedEvents.unshift(fire)
      else this.batchedEvents.push(fire)
    } else {
      this.revision++
      this.emitter.emit(event, payload)
    }
  }

  getRevision(): number {
    return this.revision
  }

  // ─── Serialization ──────────────────────────────────────────────────────────

  toSnapshot(): LayoutSnapshot {
    return {
      version: '1.0.0',
      shapes: this.getAllShapes(),
      groups: this.getAllGroups(),
      // A preview is drawn, never saved or recorded.
      patterns: structuredClone(this.patterns.filter((p) => !this.previewPatternIds.has(p.id))),
      itemGroups: structuredClone(this.itemGroups),
      baseplates: this.baseplates.getAll(),
      ...(this.drawer && { drawer: structuredClone(this.drawer) }),
      gridConfig: this.getGridConfig()
    }
  }

  loadSnapshot(snapshot: LayoutSnapshot): void {
    if (this.disposed) return
    this.callOffDrag()
    this.batch(() => {
      this.loadingSnapshot = true
      try {
        this.loadShapesAndGroups(snapshot)
      } finally {
        this.loadingSnapshot = false
      }
      // The patterns are the snapshot's own, and are drawn here.
      this.deadPatternsPending = false
      this.patternsStale = false
      this.sourcesToCheck.clear()
      this.binKeysBefore.clear()
      this.movedShapes.clear()
      this.itemGroupsStale = false
      this.stackPending()
      // Drawn again from scratch, so the copies stack with the shapes and bins just loaded.
      this.patternRenderer.destroyAll()
      this.refreshPatterns()
      this.emit('snapshotLoaded', {})
    })
  }

  private loadShapesAndGroups(snapshot: LayoutSnapshot): void {
    for (const id of [...this.shapeMap.keys()]) {
      this.removeShape(id)
    }
    for (const id of [...this.groupMap.keys()]) {
      this.removeGroup(id)
    }

    const { x, y } = this.gridConfig.origin
    this.setGridConfig(snapshot.gridConfig)
    const { origin } = this.gridConfig
    if (origin.x !== x || origin.y !== y) this.emit('gridMoved', {})
    const plates = [...this.baseplates.getAll(), ...snapshot.baseplates]
    this.baseplates.setAll(snapshot.baseplates)
    this.adjustedBaseplates.clear()
    this.adjustedDrawer = null
    this.setDrawer(snapshot.drawer ?? null)
    if (plates.length > 0) {
      this.emit('baseplatesChanged', { ids: [...new Set(plates.map((plate) => plate.id))] })
    }
    this.patterns = structuredClone(snapshot.patterns)
    this.itemGroups = structuredClone(snapshot.itemGroups)
    this.enteredGroup = null
    this.previewPatternIds.clear()
    this.selectedInBins.clear()

    const ungrouped = snapshot.shapes.filter((s) => !s.groupId)
    const grouped = snapshot.shapes.filter((s) => s.groupId)

    for (const shape of ungrouped) {
      this.addShape(shape)
    }
    for (const group of snapshot.groups) {
      // Its shapes are added after it, so a hollow bin with pockets and no dividers is made
      // solid here, as one given its pockets as it is created is.
      const held = grouped.filter((shape) => shape.groupId === group.id)
      const pocketed =
        isHollowBin(group) && held.length > 0 && !held.some((shape) => isDivider(shape))
      this.createGroup(
        pocketed ? { ...group, metadata: { ...group.metadata, hollow: false } } : group
      )
    }
    for (const shape of grouped) {
      this.addShape(shape)
    }
    // In the order they came, so a layout that is loaded and read again is the same one.
    this.shapeMap = new Map(snapshot.shapes.map(({ id }) => [id, this.shapeMap.get(id)!]))
  }

  // ─── Capabilities ───────────────────────────────────────────────────────────

  capabilities(): Set<string> {
    return new Set([
      'rect',
      'circle',
      'polygon',
      'svgPath',
      'meshImport',
      'divider',
      'group',
      'baseplate',
      'selection'
    ])
  }

  // ─── Interaction State ──────────────────────────────────────────────────────

  isInteracting(): boolean {
    return this.interacting
  }

  // ─── Input Action Handler ─────────────────────────────────────────────────

  applyPan(dx: number, dy: number): void {
    if (this.disposed || !this.stage) return
    this.stage.position({
      x: this.stage.x() + dx,
      y: this.stage.y() + dy
    })
    this.stage.batchDraw()
    this.emit('viewportChanged', this.getViewport())
  }

  applyZoom(delta: number, centerX: number, centerY: number): void {
    if (this.disposed || !this.stage) return
    const oldScale = this.stage.scaleX()
    const scaleBy = 1.08
    const direction = delta > 0 ? -1 : 1
    const newScale = direction > 0 ? oldScale * scaleBy : oldScale / scaleBy
    this.zoomTo(newScale, { x: centerX, y: centerY })
  }

  setDragEnabled(enabled: boolean): void {
    if (this.disposed || this._dragEnabled === enabled) return
    this._dragEnabled = enabled
    for (const node of this.konvaMap.values()) {
      node.draggable(enabled)
    }
    for (const renderer of this.rendererMap.values()) {
      renderer.konvaGroup.draggable(enabled)
    }
    this.patternRenderer.setDraggable(enabled)
    this.baseplates.setDragEnabled(enabled)
  }

  objectAt(worldX: number, worldY: number): HitResult | null {
    if (!this.stage) return null
    const scale = this.stage.scaleX()
    const pos = this.stage.position()
    const screenX = worldX * scale + pos.x
    const screenY = worldY * scale + pos.y

    const node = this.stage.getIntersection({ x: screenX, y: screenY })
    if (!node) return null
    if (this.baseplateMode) {
      const id = this.baseplates.idOf(node)
      return id === null ? null : { type: 'baseplate', id }
    }

    // Walk up to find a tagged node or Transformer
    let current: Konva.Node | null = node
    while (current) {
      const name = current.name()
      // Any copy in a pattern stands for the level of it that is selected, or the pattern.
      if (name === PATTERN_COPY || name === PATTERN_NODE) {
        let outer: Konva.Node = current
        for (let up = current.parent; up; up = up.parent) {
          if (up.name() === PATTERN_NODE) outer = up
        }
        return this.patternHit(outer.id())
      }
      if (name === 'shape' && this.patternRenderer.isRoot(current.id())) {
        const outerId = this.outermostFor(current.id())
        if (outerId) return this.patternHit(outerId)
      }
      if (name === 'shape' || name === 'group') {
        return {
          type: name === 'shape' ? 'shape' : 'group',
          id: current.id()
        }
      }
      if (name === '__groupBg' && current.parent) {
        const parentId = current.parent.id()
        if (this.rendererMap.has(parentId)) {
          return { type: 'group', id: parentId }
        }
      }
      // Transformer anchors: resolve to the first transformed node
      if (current instanceof Konva.Transformer) {
        const nodes = current.nodes()
        if (nodes.length > 0) {
          const primary = nodes[0]
          const pName = primary.name()
          if (pName === PATTERN_NODE) return { type: 'pattern', id: primary.id() }
          if (pName === 'shape' || pName === 'group') {
            return { type: pName === 'shape' ? 'shape' : 'group', id: primary.id() }
          }
        }
      }
      current = current.parent
    }

    return null
  }

  objectsInRect(rect: { x: number; y: number; width: number; height: number }): HitResult[] {
    if (!this.stage) return []
    if (this.baseplateMode) {
      return this.baseplates.inRect(rect).map((id) => ({ type: 'baseplate', id }))
    }
    const hits = this.itemsInRect(rect)
    const index = this.itemGroupIndex()
    // Inside the group entered, the members it touches. Anywhere else, whole groups.
    const { enteredGroup } = this
    if (enteredGroup !== null && hits.every(({ id }) => index.groupOf(id) === enteredGroup)) {
      return hits
    }
    const all = new Map(hits.map((hit) => [hit.id, hit]))
    for (const { id } of hits) {
      const itemGroup = index.groupOf(id)
      for (const member of itemGroup === null ? [] : index.membersOf(itemGroup)) {
        const type = this.shapeMap.has(member)
          ? 'shape'
          : this.groupMap.has(member)
            ? 'group'
            : 'pattern'
        all.set(member, { type, id: member })
      }
    }
    return [...all.values()]
  }

  /** The items a rectangle touches, each on its own. */
  private itemsInRect(rect: { x: number; y: number; width: number; height: number }): HitResult[] {
    if (!this.stage) return []
    const scale = this.stage.scaleX()
    const pos = this.stage.position()

    // Convert world-space rect to screen-space for getClientRect() comparison
    const selBox = {
      x: rect.x * scale + pos.x,
      y: rect.y * scale + pos.y,
      width: rect.width * scale,
      height: rect.height * scale
    }

    const hits: HitResult[] = []

    const inBand = (box: ShapeAABB): boolean =>
      box.minX < rect.x + rect.width &&
      box.maxX > rect.x &&
      box.minY < rect.y + rect.height &&
      box.maxY > rect.y

    // A pattern is one item, the source with its copies, hit by any copy's box as drawn in
    // world space: the box around them all reaches into the gaps between them.
    const layer = this.mainLayer
    for (const { id, group } of layer ? this.patternRenderer.outermost() : []) {
      // Most patterns are nowhere near the band: the box around them all, on screen, says so.
      const all = group.getClientRect()
      if (
        all.x >= selBox.x + selBox.width ||
        all.x + all.width <= selBox.x ||
        all.y >= selBox.y + selBox.height ||
        all.y + all.height <= selBox.y
      ) {
        continue
      }
      const copies = group.find<Konva.Shape>(`.${PATTERN_COPY}`)
      if (copies.some((copy) => inBand(konvaShapeBounds(copy, layer!)))) {
        hits.push({ type: 'pattern', id })
      }
    }

    // A shape by the box around it as drawn, in world space: the box Konva gives a turned
    // shape reaches past it, so a band over only that empty corner would select it.
    for (const id of this.konvaMap.keys()) {
      if (this.patternRenderer.isRoot(id)) continue
      const box = this.getShapeBounds(id)
      if (box && inBand(box)) {
        hits.push({ type: 'shape', id })
      }
    }

    for (const [id, renderer] of this.rendererMap) {
      const nodeBox = renderer.konvaGroup.getClientRect()
      if (
        nodeBox.x < selBox.x + selBox.width &&
        nodeBox.x + nodeBox.width > selBox.x &&
        nodeBox.y < selBox.y + selBox.height &&
        nodeBox.y + nodeBox.height > selBox.y
      ) {
        hits.push({ type: 'group', id })
      }
    }

    return hits
  }

  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    if (!this.stage) return { x: screenX, y: screenY }
    const scale = this.stage.scaleX()
    const pos = this.stage.position()
    return {
      x: (screenX - pos.x) / scale,
      y: (screenY - pos.y) / scale
    }
  }

  private rubberBandRect: Konva.Rect | null = null

  showRubberBand(rect: { x: number; y: number; width: number; height: number }): void {
    // In the layer worked on: the other one is dimmed.
    const layer = this.baseplateMode ? this.baseplates.layer : this.mainLayer
    if (!layer) return
    if (!this.rubberBandRect) {
      this.rubberBandRect = new Konva.Rect({
        fill: 'rgba(100, 150, 255, 0.1)',
        stroke: 'rgba(100, 150, 255, 0.6)',
        strokeWidth: 1,
        dash: [4, 4],
        listening: false
      })
      layer.add(this.rubberBandRect)
    }
    this.rubberBandRect.setAttrs({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      visible: true
    })
    layer.batchDraw()
  }

  hideRubberBand(): void {
    if (!this.rubberBandRect) return
    const layer = this.rubberBandRect.getLayer()
    this.rubberBandRect.destroy()
    this.rubberBandRect = null
    layer?.batchDraw()
  }

  // ─── Private: Viewport centering ────────────────────────────────────────────

  /**
   * Position the world origin near the bottom-left of the unoccluded stage
   * area with 1.5 grid-unit padding. Zoom is derived from grid size alone
   * (not viewport dimensions) so resizing the window changes how many cells
   * are visible, not how large they appear.
   */
  private centerOrigin(): void {
    if (!this.stage) return
    const h = this.stage.height()
    const l = this.insets.left ?? 0
    const b = this.insets.bottom ?? 0
    const gs = this.gridConfig.size
    const zoom = this.homeZoom()
    const pad = 1.5 * gs * zoom
    const ox = l + pad
    const oy = h - b - pad
    this.stage.scale({ x: zoom, y: zoom })
    this.stage.position({ x: ox, y: oy })
  }

  /** The zoom the view starts at and goes back to: each grid cell ≈ 64 screen pixels. */
  private homeZoom(): number {
    return 64 / this.gridConfig.size
  }

  // ─── Private: Grid ──────────────────────────────────────────────────────────

  private drawGrid(): void {
    if (!this.gridLayer || !this.stage || !this.gridConfig.visible) return

    const cell = this.gridConfig.size
    // By fours, so the lines between are on cells too.
    const size = cell < FINEST_GRID ? cell * 4 * Math.ceil(FINEST_GRID / cell) : cell
    const sub = size / 4
    const { grid, gridOrigin } = this.themeColors
    const { origin } = this.gridConfig
    /** The lines `step` apart along one axis, one of them at `at`. */
    const lines = (step: number, at: number): number[] => {
      const found: number[] = []
      const first = at + Math.ceil((-GRID_EXTENT - at) / step) * step
      for (let line = first; line <= GRID_EXTENT; line += step) found.push(line)
      return found
    }
    const isMajor = (line: number, at: number): boolean =>
      Math.abs(line - onGrid(line, size, at)) < 0.001

    const addLine = (points: number[], stroke: string, strokeWidth: number, opacity = 1): void => {
      this.gridLayer!.add(
        new Konva.Line({ points, stroke, strokeWidth, listening: false, opacity })
      )
    }

    // Subdivision lines
    for (const x of lines(sub, origin.x)) {
      if (isMajor(x, origin.x)) continue
      addLine([x, -GRID_EXTENT, x, GRID_EXTENT], grid, 0.25, 0.4)
    }
    for (const y of lines(sub, origin.y)) {
      if (isMajor(y, origin.y)) continue
      addLine([-GRID_EXTENT, y, GRID_EXTENT, y], grid, 0.25, 0.4)
    }

    // Major grid lines
    for (const x of lines(size, origin.x)) {
      if (x === 0) continue
      addLine([x, -GRID_EXTENT, x, GRID_EXTENT], grid, 0.5)
    }
    for (const y of lines(size, origin.y)) {
      if (y === 0) continue
      addLine([-GRID_EXTENT, y, GRID_EXTENT, y], grid, 0.5)
    }

    // Where positions are measured from, wherever the grid's own origin is.
    addLine([0, -GRID_EXTENT, 0, GRID_EXTENT], gridOrigin, 1.5)
    addLine([-GRID_EXTENT, 0, GRID_EXTENT, 0], gridOrigin, 1.5)

    this.gridLayer.batchDraw()
  }

  private redrawGrid(): void {
    if (!this.gridLayer) return
    this.gridLayer.destroyChildren()
    // Re-add the background rect to grid layer
    if (this.gridBgRect) {
      this.gridBgRect = new Konva.Rect({
        x: -GRID_EXTENT,
        y: -GRID_EXTENT,
        width: GRID_EXTENT * 2,
        height: GRID_EXTENT * 2,
        fill: this.themeColors.background,
        listening: false
      })
      this.gridLayer.add(this.gridBgRect)
    }
    this.drawGrid()
  }

  // ─── Private: Event handlers ────────────────────────────────────────────────

  private setupEventHandlers(): void {
    if (!this.stage) return

    // Click-select, rubber-band, and pan/zoom now handled by GestureRecognizer (#226).
    // Only interaction state tracking remains here — set interacting only when
    // an actual object is under the pointer (not empty canvas / background).
    this.stage.on('mousedown', (e) => {
      const t = e.target
      // Only the primary button moves or resizes anything. A right-click opens a menu,
      // which takes the release, so it must not count as an interaction that never ends.
      if (e.evt.button !== 0) return
      if (t && t !== this.stage && t !== this.bgRect) this.interacting = true
    })
    this.stage.on('contextmenu', () => {
      this.interacting = false
    })
    // On the window: a drag can be let go of over a panel or outside the window.
    window.addEventListener('mouseup', this.endInteraction, true)
  }

  private readonly endInteraction = (): void => {
    this.interacting = false
  }

  // ─── Private: Pan & Zoom ────────────────────────────────────────────────────

  // setupPanZoom removed — pan/zoom now handled by GestureRecognizer (#226)
}
