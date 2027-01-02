import type {
  LayoutShape,
  LayoutGroup,
  LayoutSnapshot,
  GridConfig,
  ViewportState,
  ViewportInsets,
  ViewArea,
  ViewFit,
  EngineEventMap,
  GroupDecoration,
  GroupPlacement,
  LayoutPattern,
  LayoutItemGroup,
  LayoutBaseplate
} from './types'
import type { HitResult } from './input-action-handler'
import type { ShapeAABB } from './containment'
import type { ShapeMove } from './arrange'
import type { DrawerData } from '../../../shared/baseplates'
import type { SnapTargets } from '../../../shared/dividers'

export interface LayoutEngine {
  // ─── Lifecycle ──────────────────────────────────────────────────────────────
  mount(container: HTMLDivElement): void
  dispose(): void
  resize(width: number, height: number): void

  // ─── Shape CRUD ─────────────────────────────────────────────────────────────
  addShape(shape: LayoutShape): void
  /**
   * Change a shape's properties. The change is one undo step.
   *
   * With `transient`, it is one step of an adjustment still in progress (a
   * value being scrubbed): the shape updates for live feedback and nothing is
   * recorded. Finish the adjustment with a call that is not transient.
   *
   * This never puts the shape in the bin it is now over: use `translateShapes`
   * for a finished move. A new size can take a pattern's source to another bin,
   * as `updatePattern` can.
   */
  updateShape(id: string, patch: Partial<LayoutShape>, options?: { transient?: boolean }): void
  removeShape(id: string): void
  getShape(id: string): LayoutShape | undefined
  getAllShapes(): LayoutShape[]
  /** World-space box around a shape's outline as drawn, turned and scaled. */
  getShapeBounds(id: string): ShapeAABB | undefined
  /** The box `getShapeBounds` gives for a shape once added in no bin, before adding it. */
  looseShapeBounds(shape: LayoutShape): ShapeAABB
  /**
   * Move shapes by world-space offsets as one change. A shape whose center
   * lands in a different bin, or outside every bin, is reassigned. A pattern's source
   * stays in its bin while the middle of its copies is in it and a copy is over it, and goes
   * to the solid bin there when its own center is in none. A group of pockets keeps its bin
   * while a member is still in it (`binsForItemGroup`). With `into`, the bin a command names,
   * it goes in that bin instead, wherever it was.
   */
  translateShapes(moves: ShapeMove[], options?: { into?: string }): void

  // ─── Group Operations ───────────────────────────────────────────────────────
  /** Add a group. A hollow bin given pockets is added solid, keeping them. */
  createGroup(group: LayoutGroup): void
  /**
   * Change a group. A change of position or size that would put it on top of another group is
   * refused: nothing changes, `collisionRejected` is emitted and the result is false. So is
   * one that would leave a hollow bin with pockets, with no event.
   * A change of size reassigns shapes in the same change: a bin takes in loose shapes whose
   * center is inside it and lets go of its own whose center is outside it, which go to the
   * bin their center is in or to none. Any other group only lets go of its own.
   */
  updateGroup(id: string, patch: Partial<LayoutGroup>): boolean
  /**
   * Move groups, and turn them a quarter turn, as one change. Each lands with its lower-left
   * corner at the placement's x and y, as given: callers snap to the grid. A turned group
   * swaps its width and height, a bin its width and depth units too, and its shapes turn
   * with it about its center, keeping their place in it, and the axes of their patterns. A
   * rectangle or ellipse swaps its
   * width and height instead of turning, so its angle stays as it was. Shapes stay in the
   * groups they were in, and a loose shape a group lands on stays loose, as on a drag.
   *
   * All are checked in their new places together, so a group may move onto where another
   * moved from. If any would be on top of another group, nothing changes,
   * `collisionRejected` is emitted for it (`resize` for one that turns, as its size changes)
   * and the result is false. So is it for a position that is not a finite number, and for
   * an id that names no group. `groupsRotated` names the groups that turned, before the
   * other events of the change, including those of an outer `batch` it is called in.
   */
  placeGroups(placements: GroupPlacement[]): boolean
  removeGroup(id: string): void
  addToGroup(shapeId: string, groupId: string): void
  removeFromGroup(shapeId: string): void
  getGroup(id: string): LayoutGroup | undefined
  getAllGroups(): LayoutGroup[]

  // ─── Patterns ───────────────────────────────────────────────────────────────
  /**
   * Add a pattern of a shape or of another pattern (spec 015). Refused, with false, when its
   * id is taken or it would repeat something already repeated or nothing. Its `groupId` is
   * set to its root source's bin.
   *
   * With `transient`, here and in `updatePattern` and `removePattern`, the change is drawn and
   * reported as `patternAdjusting`, but not recorded for undo or saved: a preview, or one step
   * of an adjustment still in progress. Finish with a call that is not transient. A pattern
   * added with `transient` is a preview: `toSnapshot` leaves it out, so it is never saved,
   * until it is removed and added again without `transient`.
   */
  addPattern(pattern: LayoutPattern, options?: { transient?: boolean }): boolean
  /** Add patterns together, in any order. Refused, with false, when `addPattern` would refuse one. */
  addPatterns(patterns: readonly LayoutPattern[]): boolean
  /**
   * Change a pattern. Refused, with false, on the same grounds as `addPattern`. When none of
   * its copies is over its bin any more, it goes to another bin they are over, in the same
   * change, and stays in its bin when there is none that can take it.
   */
  updatePattern(
    id: string,
    patch: Partial<Omit<LayoutPattern, 'id'>>,
    options?: { transient?: boolean }
  ): boolean
  /**
   * Remove a pattern and every pattern around it. Its source stays. Removing a shape removes
   * the patterns of it the same way.
   */
  removePattern(id: string, options?: { transient?: boolean }): void
  /**
   * Put separate items in place of a pattern of pockets, as one change: the pattern goes, its
   * source stays, and each other copy becomes a pocket of its own, or for a pattern of a
   * pattern, a pattern of its own (`unlockedItems`). Returns the ids of the items, the source
   * first. Refused, with none, for a pattern inside another: unlock the outer one first.
   */
  unlockPattern(id: string, newId?: () => string): string[]
  getPattern(id: string): LayoutPattern | undefined
  getPatterns(): LayoutPattern[]
  /**
   * Go one step into the item a double-click is on, `at`. A member of a group enters the group:
   * it is selected on its own, and from then on a click or a drag takes a member at a time,
   * until something outside the group, or nothing, is selected. Nothing else enters a group.
   * Otherwise, when the one item selected is a level of a pattern, that selects the level one
   * in from it: the pattern it repeats, or the root source. Returns whether the selection
   * changed.
   */
  stepIn(at?: string): boolean
  /**
   * Select the level one out from the one item selected, or, from members of a group, the whole
   * group, and leave it. Returns whether the selection changed.
   */
  stepOut(): boolean

  // ─── Item groups ────────────────────────────────────────────────────────────
  /**
   * Make a group of these pockets or bins (spec 016), and return its id. A pattern is one item.
   * A member of a group brings the whole group along, which is merged into the new one. Null,
   * with nothing changed, when they can't be grouped (`planGrouping`). Without a name it keeps
   * the one of a group merged into it, or is "Group" and the next number.
   *
   * The pockets of a group are in one bin at most. At the end of a change that moves any of
   * them, those moved whose center is not in the group's bin are put in none
   * (`binsForItemGroup`). The group keeps its bin while one of them is still in it. Only one
   * dragged as a whole on the canvas goes by its middle.
   */
  groupItems(ids: readonly string[], name?: string): string | null
  /** Take apart every group with one of these in it. Returns the ids of what was in them. */
  ungroupItems(ids: readonly string[]): string[]
  renameItemGroup(id: string, name: string): void
  getItemGroups(): LayoutItemGroup[]
  /** The group an item is in, or null. Any level of a pattern is in the group its outermost is. */
  getItemGroupOf(id: string): string | null
  /** The ids of what is in a group, a pattern by its outermost level. */
  getItemGroupMembers(id: string): string[]
  /** Select a whole group, from outside it. */
  selectItemGroup(id: string): void
  /** The group that is entered, or null. */
  getEnteredItemGroup(): string | null
  /** What a click on an item selects: its whole group, or only it when that is entered. */
  selectionFor(id: string): string[]

  // ─── Baseplates ─────────────────────────────────────────────────────────────
  /** Add a baseplate (spec 014). It is drawn under every bin and shape. */
  addBaseplate(plate: LayoutBaseplate): void
  /**
   * Change a baseplate. A patch that changes nothing is not a change. With `transient` it is one
   * step of a change still in progress: finish with a call that is not transient, which records
   * it even with an empty patch.
   */
  updateBaseplate(
    id: string,
    patch: Partial<Omit<LayoutBaseplate, 'id'>>,
    options?: { transient?: boolean }
  ): void
  /** Remove a baseplate. What stands on it stays. */
  removeBaseplate(id: string): void
  getBaseplate(id: string): LayoutBaseplate | undefined
  getAllBaseplates(): LayoutBaseplate[]
  /**
   * Move baseplates by this much, as one change, with the bins on them when contents move
   * (`setMoveContents`). Returns whether it could: when a bin would land on one that stays,
   * nothing moves and `baseplateMoveRefused` is emitted.
   */
  moveBaseplates(ids: readonly string[], dx: number, dy: number): boolean
  /**
   * Set the drawer the baseplates go in, or take it away with null. With `transient` it is
   * one step of a change still in progress: the last step has to be set again without it to be
   * recorded.
   *
   * The drawer is outlined on the canvas at all times, in baseplate mode and out of it, where
   * the outline lies under the bins and shapes as the baseplates do. It looks the same in both
   * and never takes a click: `objectAt` and `objectsInRect` never give it.
   *
   * The drawer can be what is selected, by the id `DRAWER_ID` (`shared/baseplates.ts`): alone,
   * never with baseplates. Its outline then takes the baseplates' color, with no handles, and
   * still takes no clicks. It stays selected when it changes, and is not once it is taken away,
   * a snapshot is loaded or work on baseplates ends.
   */
  setDrawer(drawer: DrawerData | null, options?: { transient?: boolean }): void
  getDrawer(): DrawerData | null
  /**
   * Work on the baseplates instead of the bins and shapes, or go back. While on, only
   * baseplates can be hit, selected, moved and resized, and the rest is dimmed; while off,
   * baseplates can't be. Changing it calls off a drag, clears the selection and raises
   * `baseplateModeChanged`. It is not part of a snapshot.
   *
   * `select` starts and ends the work too, by what it is given. An emptied selection, an undo
   * and a redo leave it as it is.
   *
   * The engine owns this: it is the one record of whether baseplates are being worked on. No
   * tool has to be active for it. React reads it with `useWorkingOnBaseplates`
   * (`hooks/useBaseplateWork.ts`) and keeps no copy.
   */
  setBaseplateMode(on: boolean): void
  /** Whether baseplates are being worked on: see `setBaseplateMode`. */
  getBaseplateMode(): boolean
  /**
   * Whether dragging baseplates takes the bins on them along, as the project is set. Which
   * bins those are is settled when the drag starts (`binsOnBaseplates`), and until it ends
   * the layout has everything where it was. When a bin would land on one that stays, nothing
   * moves and `baseplateMoveRefused` is emitted.
   */
  setMoveContents(on: boolean): void

  // ─── Group Decorations ─────────────────────────────────────────────────────
  /** Render non-interactive artwork within a group (replaces any existing decorations) */
  setGroupDecorations(groupId: string, decorations: GroupDecoration[]): void

  // ─── Group Warnings ────────────────────────────────────────────────────────
  /**
   * Mark these groups, and no others, as carrying a warning. The mark is drawn on the canvas
   * for the person to see. It is not part of a snapshot or of an undo step, and setting it
   * raises no event.
   *
   * An id with no group is kept: the mark appears if a group with that id is created, as when
   * an undo brings one back.
   */
  setGroupWarnings(groupIds: readonly string[]): void
  /** The groups that exist and carry a warning. */
  getGroupWarnings(): string[]

  // ─── Selection ──────────────────────────────────────────────────────────────
  /**
   * Select these, in place of what is selected. What they are decides what is worked on
   * (`setBaseplateMode`): baseplates or the drawer (`DRAWER_ID`) and nothing else start work on
   * baseplates, and bins, shapes or patterns and nothing else end it. None, some of each, or an
   * id of nothing there is change neither; what is not of the side worked on is then passed
   * over. The drawer named with baseplates is passed over too.
   *
   * A switch comes first, with one `baseplateModeChanged` while nothing is selected, and then
   * one `selectionChanged` with the new selection.
   */
  select(ids: string[]): void
  /** Alias for select() — used by InputActionHandler. */
  selectIds(ids: string[]): void
  /**
   * Add these to what is selected. Ids that are all of the other side (see `select`) are
   * selected in place of it, as `select` would.
   */
  addToSelection(ids: string[]): void
  removeFromSelection(ids: string[]): void
  clearSelection(): void
  getSelectedIds(): string[]

  // ─── Viewport ───────────────────────────────────────────────────────────────
  panTo(x: number, y: number): void
  zoomTo(level: number, center?: { x: number; y: number }): void
  resetView(): void
  /**
   * Show all of `area` at once: as large as fits between `fit.insets` with `fit.margin` around
   * it, but no closer than `resetView` shows things (a grid cell at 64 px), so a small area is
   * not blown up to fill the canvas, and no further out than `zoomTo` goes. It is centered in
   * the room that is clear of `fit.clearOf` as well, where it fits there at that size. An area
   * too large to show whole is centered between the insets. Insets given here are for this call
   * alone: `setViewportInsets` and `resetView` are as they were.
   */
  fitView(area: ViewArea, fit?: ViewFit): void
  getViewport(): ViewportState

  /**
   * Set viewport insets for UI overlays (sidebar, toolbar).
   * Affects where resetView() and initial mount position the origin.
   */
  setViewportInsets(insets: ViewportInsets): void

  // ─── Grid ───────────────────────────────────────────────────────────────────
  /** Set the grid up. Not recorded for undo: `setGridOrigin` is. */
  setGridConfig(config: Partial<GridConfig>): void
  /** Put a corner of the grid here. What is on the canvas stays where it is. */
  setGridOrigin(origin: { x: number; y: number }): void
  getGridConfig(): GridConfig

  // ─── Events ─────────────────────────────────────────────────────────────────
  on<K extends keyof EngineEventMap>(
    event: K,
    handler: (payload: EngineEventMap[K]) => void
  ): () => void

  /**
   * Run several mutations as one change. Events raised inside `fn` are
   * delivered after it returns, so a listener that reads the engine sees the
   * final state. Each payload still describes its own mutation as it was made.
   *
   * With `binsSettled`, a pocket `fn` leaves beside its bin stays in it: its edge can cut the
   * bin from there. Otherwise a pattern with no copy over its bin can go to another one.
   */
  batch(fn: () => void, options?: { binsSettled?: boolean }): void
  /**
   * A number that goes up with every change reported. All the events of one change, a batch
   * included, are delivered at one revision, so a listener that reads the whole layout can do
   * it for the first and skip the rest.
   */
  getRevision(): number

  // ─── Serialization ─────────────────────────────────────────────────────────
  toSnapshot(): LayoutSnapshot
  /** Replace the layout, as one change that ends with `snapshotLoaded`. */
  loadSnapshot(snapshot: LayoutSnapshot): void

  // ─── Theme ────────────────────────────────────────────────────────────────
  setThemeColors(colors: { background: string; grid: string; gridOrigin: string }): void

  /**
   * Update the project's `unitHeight` (mm per height unit). Used to derive
   * each shape's render-time opacity from its pocket depth — see
   * `depthToOpacity` in shared/types/project. Triggers a refresh of all
   * grouped shapes' opacities.
   */
  setUnitHeight(mm: number): void

  /**
   * How far in from a bin's edge on the canvas the inside of its walls is, in mm: the gap
   * between a bin and its grid cells and the wall's thickness. Dividers snap to it and stay
   * inside it.
   */
  setWallInset(mm: number): void

  /** The gap between a bin's solid and its edge on the canvas, in mm, by `setWallInset`. */
  getTolerance(): number

  /**
   * What a divider's ends snap to in the hollow bin `groupId`: the inside of its walls and
   * the other dividers in it, leaving out `exceptId`. Null when the bin is not hollow.
   * Positions are from the bin's center.
   */
  dividerTargets(groupId: string, exceptId?: string): SnapTargets | null

  /** How near, in mm at the current zoom, an end must come to something to snap to it. */
  dividerReach(): number

  // ─── Capabilities ──────────────────────────────────────────────────────────
  capabilities(): Set<string>

  // ─── Interaction State ─────────────────────────────────────────────────────
  isInteracting(): boolean
  /**
   * End what is being dragged or resized on the canvas, if anything, with every bin, shape,
   * pattern and baseplate back where it was. It is not a change: nothing is emitted, and letting
   * go does nothing more. What is selected stays selected. What is dropped already stays. Returns
   * whether there was anything to end.
   *
   * Until a drag ends the layout reads as it is drawn, half way. So a command that reads the
   * layout and then changes it calls this first. `callOffDragOnCommand` does it for every key.
   * Every method here that changes an item does it too. A dragged baseplate and the bins that go
   * along are the exception: they read as where they were until they are dropped.
   */
  callOffDrag(): boolean

  // ─── Input Action Handler Methods ───────────────────────────────────────────

  /** Translate the viewport by a screen-space pixel delta. */
  applyPan(dx: number, dy: number): void

  /**
   * Scale the viewport centered on the given screen-space point.
   * `delta` is the raw wheel deltaY; the handler applies the
   * zoom curve and clamping (0.1x–10x).
   */
  applyZoom(delta: number, centerX: number, centerY: number): void

  /**
   * Enable or disable the engine's internal drag handling.
   * Called by the gesture recognizer to suppress drags during pan.
   */
  setDragEnabled(enabled: boolean): void

  /**
   * Return the topmost shape or group at the given world-space point,
   * or null if the point is on empty canvas.
   */
  objectAt(worldX: number, worldY: number): HitResult | null

  /**
   * Return all shapes and groups whose bounding boxes intersect
   * the given world-space rectangle.
   */
  objectsInRect(rect: { x: number; y: number; width: number; height: number }): HitResult[]

  /** Convert screen-space (client) coordinates to world-space. */
  screenToWorld(screenX: number, screenY: number): { x: number; y: number }

  // ─── Rubber-Band Overlay ──────────────────────────────────────────────────

  /** Show a selection rectangle at the given world-space bounds. */
  showRubberBand(rect: { x: number; y: number; width: number; height: number }): void

  /** Remove the rubber-band overlay. */
  hideRubberBand(): void
}
