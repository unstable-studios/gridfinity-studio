import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { useLayoutEngine, useEngineContents } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import {
  binForCopies,
  boxCenter,
  findContainingBinGroup,
  movedBox,
  type ShapeAABB
} from '@/layout-engine/containment'
import { canHoldPockets, isHollowBin } from '@/layout-engine/bin-contents'
import { binsForItemGroup, isInBin, refusingItemGroup } from '@/layout-engine/item-groups'
import { isDivider } from '@/layout-engine/types'
import type { LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { rowOf } from '@/lib/focus-row'
import { storedName } from '@/lib/item-name'
import {
  notifyCopyTooLarge,
  notifyDividersRefused,
  notifyPocketsRefused
} from '@/lib/project-notices'
import {
  copySelection,
  planPaste,
  planPasteAt,
  type ClipboardContent,
  type PastePlan
} from '@/lib/clipboard'
import { removeItems } from '@/lib/remove-items'
import { commandKey, menuIsOpen, reachesCanvas } from '@/lib/canvas-keys'
import type { KeyPress } from '@/lib/canvas-keys'
import { selectedItemGroup } from '@/lib/item-group-commands'
import {
  PATTERN_IN_GROUP_TEXT,
  UNLOCK_OUTER_TEXT,
  patternTarget,
  unlockProblem
} from '@/lib/pattern-settings'
import { engineExpandOptions, refusesNewPockets } from '@/lib/pattern-edits'
import { outermostFinder } from '@/lib/pattern-tree'
import { overBinLimits } from '../../../shared/bin-limits'
import { expandPattern, indexPatterns } from '../../../shared/patterns'
import { useAppMode } from './useAppMode'
import { useWorkingOnBaseplates } from './useBaseplateWork'
import { clearBaseplateClipboard, useBaseplateCommands } from './useBaseplateCommands'
import { showLeftTab, useLeftTab } from './useLeftTab'
import { useOutlineOpen } from './useOutlineOpen'
import { useProject } from './useProject'

interface ClipboardState {
  content: ClipboardContent | null
  /** How many paste offsets the next paste of loose shapes is moved by. */
  nextOffset: number
  /** The bins past the size limit in `content`, and those pasted from them, by id. */
  largeBins: string[]
}

/** What was last cut or copied. Kept in the app, not on the system clipboard. */
const useClipboard = create<ClipboardState>(() => ({
  content: null,
  nextOffset: 0,
  largeBins: []
}))

/** What a copy of these items holds, or null when that is nothing. */
export function contentOf(engine: LayoutEngine, ids: string[]): ClipboardContent | null {
  const groups = engine.getAllGroups()
  return copySelection(
    groups,
    engine.getAllShapes(),
    ids,
    (shapeId, fromCenter) => {
      const bounds = engine.getShapeBounds(shapeId)
      if (!bounds) return null
      const { x, y } = boxCenter(bounds)
      return findContainingBinGroup(groups, x + fromCenter.x, y + fromCenter.y)?.id ?? null
    },
    {
      patterns: engine.getPatterns(),
      itemGroups: engine.getItemGroups(),
      options: engineExpandOptions(engine)
    }
  )
}

/**
 * Finds the boxes a pasted shape will cover on the canvas, its own first: one for each copy
 * when `outermostId` is the pattern around it, and only its own when that is the shape itself.
 */
function pastedCopies(
  engine: LayoutEngine,
  plan: PastePlan
): (shape: LayoutShape, outermostId: string) => ShapeAABB[] {
  const layout = { shapes: plan.shapes, groups: plan.groups, patterns: plan.patterns }
  const index = indexPatterns(layout)
  const patterns = new Map(plan.patterns.map((pattern) => [pattern.id, pattern]))
  return (shape, outermostId) => {
    const box = engine.looseShapeBounds(shape)
    const pattern = patterns.get(outermostId)
    if (!pattern) return [box]
    const options = {
      baseUnit: engine.getGridConfig().size,
      shapeExtent: () => ({ width: box.maxX - box.minX, height: box.maxY - box.minY })
    }
    return expandPattern(pattern, layout, options, index).map(({ dx, dy }) => movedBox(box, dx, dy))
  }
}

export interface EditCommands {
  /** Something is selected that can be cut, copied or duplicated: anything but the drawer. */
  canCopy: boolean
  /** Something is selected, so it can be deleted. */
  canRemove: boolean
  canPaste: boolean
  canSelectAll: boolean
  /** Exactly one bin, shape or item group is selected. */
  canRename: boolean
  /** One pocket or one pattern is selected, so it can be patterned (spec 015). */
  canPattern: boolean
  /** One item or a group of pockets is selected, so Pattern is worth offering. */
  offersPattern: boolean
  /** Why Pattern can't run, when it can't. */
  patternReason: string | null
  /** Open the Pattern dialog for the selection. */
  pattern: () => void
  /** Why Unlock pattern can't run, or null when one outermost pattern is selected. */
  unlockReason: string | null
  /** One pattern is selected, at any level, so Unlock pattern is worth offering. */
  offersUnlock: boolean
  /** Put separate items in place of the selected pattern, and select them. */
  unlock: () => void
  copy: () => void
  cut: () => void
  paste: () => void
  /** Whether what was copied fits with its middle at `point`, in world units. */
  canPasteAt: (point: { x: number; y: number }) => boolean
  /** Paste with the middle of what was copied at `point`. */
  pasteAt: (point: { x: number; y: number }) => void
  /** Paste a copy of the selection without changing what is on the clipboard. */
  duplicate: () => void
  remove: () => void
  /** Start typing a new name for the selected bin, shape or group, in its row in the left panel. */
  rename: () => void
  selectAll: () => void
}

/** The item the Pattern dialog is open for, if it is open. */
export const usePatternDialog = create<{ sourceId: string | null }>(() => ({ sourceId: null }))

/**
 * The row in the left panel's lists whose name is being typed, if any. Start one with
 * `startRenaming`, never by setting this.
 */
export const useRenaming = create<{ id: string | null }>(() => ({ id: null }))

/**
 * Start typing a new name for an item, in its row in the left panel: every way a rename starts
 * comes here. The row draws the field, so the Outline tab is shown first, with the panel if the
 * outline is hidden (`showLeftTab`), and the rows the row is under are opened (`reveal`). An
 * item with no row on the page a frame later, as a bin while the panel lists baseplates, is not
 * being renamed: nothing stays waiting to show up when its row next does.
 */
export function startRenaming(id: string): void {
  showLeftTab('outline')
  useOutlineOpen.getState().reveal(id)
  useRenaming.setState({ id })
  requestAnimationFrame(() => {
    if (useRenaming.getState().id === id && rowOf(id) === null) useRenaming.setState({ id: null })
  })
}

/**
 * The bin each shape of a pasted item group goes in (spec 016), or the one that refuses it. The
 * group stays in the bin it was copied from while one of its pockets still lands there, as when it
 * is moved by a command. `byCenter` is for Paste here, which goes by the group's middle, as a drag
 * does.
 */
function landItemGroup(
  plan: PastePlan,
  shapes: readonly LayoutShape[],
  outermost: (id: string) => string,
  copyBoxes: (shape: LayoutShape, outermostId: string) => ShapeAABB[],
  bins: readonly LayoutGroup[],
  byCenter: boolean
): { refusedBy: LayoutGroup } | { landing: Map<string, LayoutGroup | null> } {
  const placed = shapes.map((shape) => {
    const member = {
      id: shape.id,
      isPattern: outermost(shape.id) !== shape.id,
      boxes: () => copyBoxes(shape, outermost(shape.id)),
      moved: !plan.inPlace && !plan.liesOn.has(shape.id)
    }
    // The bin can have been deleted, moved, resized or made hollow since.
    const bin = bins.find(({ id }) => id === plan.wasIn.get(shape.id))
    return { ...member, binId: bin && canHoldPockets(bin) && isInBin(member, bin) ? bin.id : null }
  })
  const refusedBy = refusingItemGroup(placed, bins, byCenter)
  if (refusedBy) return { refusedBy }
  const landing = binsForItemGroup(placed, bins, byCenter)
  // One copied lying loose on a bin copied with it is loose on the bin's copy too.
  for (const id of landing.keys()) if (plan.liesOn.has(id)) landing.set(id, null)
  return { landing }
}

/**
 * Add new bins, shapes, patterns and item groups. `landing` is the bin for each shape that is not
 * pasted with its own. Callers batch.
 */
export function addPlanned(
  engine: LayoutEngine,
  plan: PastePlan,
  landing?: ReadonlyMap<string, LayoutGroup | null>
): void {
  for (const group of plan.groups) engine.createGroup(group)
  for (const shape of plan.shapes) {
    engine.addShape(shape)
    const groupId = plan.shapeGroup.get(shape.id) ?? landing?.get(shape.id)?.id
    if (groupId) engine.addToGroup(shape.id, groupId)
  }
  for (const pattern of plan.patterns) engine.addPattern(pattern)
  for (const { members, name } of plan.itemGroups) engine.groupItems(members, name)
}

export const largeBinIds = (bins: readonly LayoutGroup[]): string[] =>
  bins.filter((bin) => overBinLimits(bin.metadata)).map((bin) => bin.id)

/**
 * Whether a paste would make a second bin past the size limit, which is refused with a notice.
 * One that is no longer in the layout, as after a cut, can be put back.
 */
export function refusesLargeCopies(engine: LayoutEngine, largeBins: readonly string[]): boolean {
  if (!largeBins.some((id) => engine.getGroup(id))) return false
  notifyCopyTooLarge()
  return true
}

/**
 * Cut, copy, paste and the other edit commands for bins and shapes, or for baseplates in
 * baseplate mode. They work in Design only. Use `useEditShortcuts` in the one place that should also listen for the keys.
 */
export function useEditCommands(): EditCommands {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineContents()
  const { mode } = useAppMode()
  const workingOnBaseplates = useWorkingOnBaseplates()
  const baseplates = useBaseplateCommands()
  const hasContent = useClipboard((s) => s.content !== null)
  const designing = mode === 'layout' && engine !== null

  const copyToClipboard = useCallback(
    (nextOffset: number): ClipboardContent | null => {
      if (!engine) return null
      const content = contentOf(engine, engine.getSelectedIds())
      if (content) {
        const ids = largeBinIds(content.groups)
        // A copy of a pasted bin still goes back to the bin that one came from.
        useClipboard.setState(({ largeBins }) => ({
          content,
          nextOffset,
          largeBins: ids.some((id) => largeBins.includes(id)) ? [...largeBins, ...ids] : ids
        }))
      }
      return content
    },
    [engine]
  )

  // A copy is pasted beside the original. A cut is pasted where it was.
  const copy = useCallback(() => void copyToClipboard(1), [copyToClipboard])

  const cut = useCallback(() => {
    if (!engine) return
    engine.callOffDrag()
    if (copyToClipboard(0)) removeItems(engine, engine.getSelectedIds())
  }, [engine, copyToClipboard])

  /** Add what a paste planned to the layout, as one change, and select it. */
  const applyPaste = useCallback(
    (plan: PastePlan, byCenter = false): void => {
      if (!engine) return
      // A shape pasted on its own joins the bin its center lands in, the same rule a dragged
      // shape follows. One landing in a bin that can't hold it refuses the whole paste, as a
      // drop of a selection is refused, before anything is added. The exception is a shape
      // copied lying loose on a bin copied with it: it is pasted the same way, loose on the
      // bin's copy. A divider pasted on its own goes in the hollow bin its center lands in, and
      // in no other place. A pattern goes by all its copies, as when dragged (`binForCopies`).
      const outermost = outermostFinder(plan.patterns)
      const copyBoxes = pastedCopies(engine, plan)
      const groups = [...engine.getAllGroups(), ...plan.groups]
      const landing = new Map<string, LayoutGroup | null>()
      for (const { members } of plan.itemGroups) {
        const shapes = plan.shapes.filter((shape) => members.includes(outermost(shape.id)))
        // One pasted with its bin keeps its places around it.
        const withBin = shapes.every(({ id }) => plan.shapeGroup.has(id) || plan.liesOn.has(id))
        if (withBin) continue
        const landed = landItemGroup(plan, shapes, outermost, copyBoxes, groups, byCenter)
        if ('refusedBy' in landed) {
          notifyPocketsRefused(storedName(landed.refusedBy.metadata) ?? 'the bin', false)
          return
        }
        for (const [id, bin] of landed.landing) landing.set(id, bin)
      }
      for (const shape of plan.shapes) {
        if (plan.shapeGroup.has(shape.id) || landing.has(shape.id)) continue
        const bin = binForCopies(groups, copyBoxes(shape, outermost(shape.id)))
        if (isDivider(shape)) {
          if (!bin || !isHollowBin(bin)) {
            notifyDividersRefused(false, groups.some(isHollowBin))
            return
          }
        } else if (plan.liesOn.has(shape.id)) {
          continue
        } else if (bin && !canHoldPockets(bin)) {
          notifyPocketsRefused(storedName(bin.metadata) ?? 'the bin', false)
          return
        }
        landing.set(shape.id, bin)
      }
      // Counted where each pocket lands, with the pasted bins and patterns: a pocket in a
      // patterned bin counts once for each copy of the bin.
      const added = plan.shapes
        .filter((shape) => !isDivider(shape))
        .map((shape) => ({
          id: shape.id,
          groupId: plan.shapeGroup.get(shape.id) ?? landing.get(shape.id)?.id ?? null
        }))
      if (refusesNewPockets(engine, added, plan.groups, plan.patterns)) return
      engine.batch(() => addPlanned(engine, plan, landing))
      const large = largeBinIds(plan.groups)
      if (large.length > 0) {
        useClipboard.setState((s) => ({ largeBins: [...s.largeBins, ...large] }))
      }
      const alone = plan.shapes.filter((shape) => !plan.shapeGroup.has(shape.id))
      engine.select([...plan.groups.map((g) => g.id), ...alone.map((s) => outermost(s.id))])
    },
    [engine]
  )

  const pasteContent = useCallback(
    (content: ClipboardContent, offset: number): void => {
      if (!engine) return
      applyPaste(
        planPaste(content, engine.getAllGroups(), engine.getGridConfig(), offset, () =>
          crypto.randomUUID()
        )
      )
    },
    [engine, applyPaste]
  )

  /** Null when nothing is copied, or a copied bin would land on another. */
  const planAt = useCallback(
    (point: { x: number; y: number }): PastePlan | null => {
      const { content, nextOffset } = useClipboard.getState()
      if (!engine || !content) return null
      // After a cut the first paste puts back the things themselves, under their own names.
      const grid = engine.getGridConfig()
      return planPasteAt(content, engine.getAllGroups(), grid, point, nextOffset > 0, () =>
        crypto.randomUUID()
      )
    },
    [engine]
  )

  const canPasteAt = useCallback(
    (point: { x: number; y: number }) => planAt(point) !== null,
    [planAt]
  )

  const pasteAt = useCallback(
    (point: { x: number; y: number }) => {
      const plan = planAt(point)
      if (!engine || !plan || refusesLargeCopies(engine, useClipboard.getState().largeBins)) return
      applyPaste(plan, true)
      // After a cut, this put back the things themselves. Any later paste is a copy.
      useClipboard.setState((s) => ({ nextOffset: Math.max(1, s.nextOffset) }))
    },
    [engine, planAt, applyPaste]
  )

  const paste = useCallback(() => {
    const { content, nextOffset, largeBins } = useClipboard.getState()
    if (!engine || !content || refusesLargeCopies(engine, largeBins)) return
    pasteContent(content, nextOffset)
    useClipboard.setState({ nextOffset: nextOffset + 1 })
  }, [engine, pasteContent])

  const duplicate = useCallback(() => {
    if (!engine) return
    const content = contentOf(engine, engine.getSelectedIds())
    if (!content || refusesLargeCopies(engine, largeBinIds(content.groups))) return
    pasteContent(content, 1)
  }, [engine, pasteContent])

  const remove = useCallback(() => {
    if (engine) removeItems(engine, engine.getSelectedIds())
  }, [engine])

  const rename = useCallback(() => {
    if (!engine) return
    const ids = engine.getSelectedIds()
    const id =
      ids.length === 1 && !engine.getPattern(ids[0]) ? ids[0] : selectedItemGroup(engine, ids)?.id
    if (id) startRenaming(id)
  }, [engine])

  const pattern = useCallback(() => {
    if (!engine) return
    const layout = {
      shapes: engine.getAllShapes(),
      groups: engine.getAllGroups(),
      patterns: engine.getPatterns()
    }
    const target = patternTarget(layout, engine.getSelectedIds())
    if (target.ok) usePatternDialog.setState({ sourceId: target.sourceId })
  }, [engine])

  const unlock = useCallback(() => {
    if (!engine || unlockProblem(engine.getPatterns(), engine.getSelectedIds())) return
    const items = engine.unlockPattern(engine.getSelectedIds()[0])
    if (items.length > 0) engine.select(items)
  }, [engine])

  const selectAll = useCallback(() => {
    if (!engine) return
    // As a selection box around everything does, with the shapes in bins: they come along with
    // their bin, and a drag by one of them moves everything.
    const outermost = outermostFinder(engine.getPatterns())
    engine.select([
      ...engine.getAllGroups().map((g) => g.id),
      ...engine.getAllShapes().map((s) => outermost(s.id))
    ])
  }, [engine])

  // `tick` is read so this is worked out again after every change to the canvas.
  void tick
  const canSelectAll =
    designing && (engine.getAllGroups().length > 0 || engine.getAllShapes().length > 0)
  const canCopy = designing && selectedIds.length > 0
  const canPaste = designing && hasContent
  // A pattern is named in its properties: its row has no name to type in.
  const itemGroup = designing ? selectedItemGroup(engine, selectedIds) : null
  const canRename =
    designing &&
    (itemGroup !== null || (selectedIds.length === 1 && !engine.getPattern(selectedIds[0])))
  const target = designing
    ? patternTarget(
        {
          shapes: engine.getAllShapes(),
          groups: engine.getAllGroups(),
          patterns: engine.getPatterns()
        },
        selectedIds
      )
    : null
  const canPattern = target?.ok === true
  const groupOfPockets = itemGroup?.kind === 'pockets'
  const offersPattern = selectedIds.length === 1 || groupOfPockets
  const patternReason =
    target && !target.ok ? (groupOfPockets ? PATTERN_IN_GROUP_TEXT : target.reason) : null
  const unlockReason = unlockProblem(designing ? engine.getPatterns() : [], selectedIds)
  const offersUnlock = unlockReason === null || unlockReason === UNLOCK_OUTER_TEXT

  if (workingOnBaseplates) return baseplates
  return {
    canCopy,
    canRemove: canCopy,
    canPaste,
    canSelectAll,
    canRename,
    canPattern,
    offersPattern,
    patternReason,
    pattern,
    unlockReason,
    offersUnlock,
    unlock,
    copy,
    cut,
    paste,
    canPasteAt,
    pasteAt,
    duplicate,
    remove,
    rename,
    selectAll
  }
}

type EditCommand = 'copy' | 'cut' | 'paste' | 'selectAll'

/** The edit shortcuts, by the letter the keyboard layout types. */
const EDIT_KEYS: Record<string, EditCommand> = { c: 'copy', x: 'cut', v: 'paste', a: 'selectAll' }

/**
 * The edit command a key press asks for: the platform's command key and a letter, matched by
 * the letter the layout types, as Join and the arrange shortcuts are.
 */
export function editCommandForKey(e: KeyPress): EditCommand | undefined {
  const key = commandKey(e)
  return key !== null && Object.hasOwn(EDIT_KEYS, key) ? EDIT_KEYS[key] : undefined
}

/**
 * The keyboard shortcuts for the edit commands, and what is reset when the project changes: the
 * clipboard and the name being typed in a row. Which rows of the outline are closed, and which
 * tab the left panel shows, is reset each time a project is put in place (`loadId`), the open
 * one's own file included, and not by Save as. Mount this once: two would run every shortcut
 * twice.
 */
export function useEditShortcuts(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const designing = mode === 'layout' && engine !== null
  const { copy, cut, paste, canPaste, selectAll } = useEditCommands()

  // What was copied belongs to the project it came from. Another project can have a
  // different grid, where a pasted bin would not fit. This lives here, in the one hook that
  // is mounted once: in `useEditCommands` it would run again, and empty the clipboard, each
  // time a menu appeared.
  const projectKey = useProject((s) => s.project?.settings.createdAt)
  useEffect(() => {
    useClipboard.setState({ content: null, nextOffset: 0, largeBins: [] })
    useRenaming.setState({ id: null })
  }, [projectKey])

  // Which rows are closed is the person's view of one project as it is open now. Every project
  // put in place starts all open: a new one, an opened one or an example, the same file opened
  // again too, which `settings.createdAt` cannot tell apart. Save and Save as put none in place.
  // So is the tab the left panel shows: a project put in place is first read in its outline.
  const loadId = useProject((s) => s.loadId)
  useEffect(() => {
    useOutlineOpen.getState().reset()
    useLeftTab.setState({ tab: 'outline' })
  }, [loadId])

  // Cutting the last baseplate lets the base unit change, and one cut before would then be
  // pasted off the grid.
  const baseUnit = useProject((s) => s.project?.gridfinity.baseUnit)
  useEffect(clearBaseplateClipboard, [projectKey, baseUnit])

  useEffect(() => {
    if (!designing) return
    const onKey = (e: KeyboardEvent): void => {
      const name = editCommandForKey(e)
      if (!name) return
      if (!reachesCanvas(e)) {
        // Select all in an open menu would select the page's text behind it.
        if (name === 'selectAll' && menuIsOpen()) e.preventDefault()
        return
      }
      // Text selected on the page is what the person means to copy.
      if (name === 'copy' && !window.getSelection()?.isCollapsed) return
      const commands: Record<EditCommand, [enabled: boolean, run: () => void]> = {
        copy: [engine.getSelectedIds().length > 0, copy],
        cut: [engine.getSelectedIds().length > 0, cut],
        paste: [canPaste, paste],
        selectAll: [true, selectAll]
      }
      const [enabled, run] = commands[name]
      // With nothing to act on, the key keeps its usual meaning, such as copying selected text.
      if (!enabled) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designing, engine, copy, cut, paste, canPaste, selectAll])
}
