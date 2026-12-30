import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { binsOnBaseplates } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isDivider } from '@/layout-engine/types'
import type { LayoutGroup } from '@/layout-engine/types'
import { planBaseplatePaste, planBaseplatePasteAt } from '@/lib/baseplates'
import type { BaseplatePastePlan, CopiedBaseplates } from '@/lib/baseplates'
import { refusesNewPockets } from '@/lib/pattern-edits'
import { unlockProblem } from '@/lib/pattern-settings'
import { flushPendingCommits } from '@/lib/pending-commits'
import { notifyNoRoomForBaseplates } from '@/lib/project-notices'
import { removeItems } from '@/lib/remove-items'
import { DEFAULT_BASEPLATE_SETTINGS } from '../../../shared/baseplates'
import { useAppMode } from './useAppMode'
import { useSelectToolForNewBaseplates, useWorkingOnBaseplates } from './useBaseplateWork'
import {
  addPlanned,
  contentOf,
  largeBinIds,
  refusesLargeCopies,
  useRenaming,
  type EditCommands
} from './useEditCommands'
import { useProject } from './useProject'

interface BaseplateClipboard {
  /** With the bins that were on them, when contents moved with baseplates at the time. */
  copied: CopiedBaseplates
  isCopy: boolean
  /** The bins past the size limit in `copied`, and those pasted from them, by id. */
  largeBins: string[]
}

const EMPTY: BaseplateClipboard = {
  copied: { plates: [], contents: null },
  isCopy: true,
  largeBins: []
}

/**
 * The baseplates last cut or copied. Kept apart from the clipboard for bins and shapes, which
 * can't be pasted in baseplate mode, nor baseplates outside it.
 */
const useBaseplateClipboard = create<BaseplateClipboard>(() => EMPTY)

/** What was copied belongs to its project: another can have a different grid. */
export function clearBaseplateClipboard(): void {
  useBaseplateClipboard.setState(EMPTY)
}

const binsOf = ({ contents }: CopiedBaseplates | BaseplatePastePlan): LayoutGroup[] =>
  contents?.groups ?? []

/** The selected baseplates, and the bins on them when contents move with baseplates. */
function selectedBaseplates(engine: LayoutEngine): CopiedBaseplates {
  const ids = engine.getSelectedIds()
  const { moveContents } = useProject.getState().project?.baseplates ?? DEFAULT_BASEPLATE_SETTINGS
  const bins = moveContents ? binsOnBaseplates(engine.toSnapshot(), ids) : []
  return {
    plates: ids.flatMap((id) => engine.getBaseplate(id) ?? []),
    contents: contentOf(engine, bins)
  }
}

/**
 * Add what a paste planned, as one change, and select the baseplates. Returns whether it was
 * added: with too many pockets nothing is, and a notice says so.
 */
function addPlan(engine: LayoutEngine, { plates, contents }: BaseplatePastePlan): boolean {
  if (contents) {
    const pockets = contents.shapes
      .filter((shape) => !isDivider(shape))
      .map(({ id }) => ({ id, groupId: contents.shapeGroup.get(id) ?? null }))
    if (refusesNewPockets(engine, pockets, contents.groups, contents.patterns)) return false
  }
  // A size still being scrolled is a step of its own.
  flushPendingCommits()
  engine.batch(() => {
    for (const plate of plates) engine.addBaseplate(plate)
    if (contents) addPlanned(engine, contents)
  })
  engine.select(plates.map((plate) => plate.id))
  return true
}

const newId = (): string => crypto.randomUUID()
const NOTHING = (): void => {}

/**
 * The edit commands while baseplates are worked on (spec 014). When contents move with
 * baseplates, cut, copy and duplicate take the bins on them along. Deleting never does. Used
 * through `useEditCommands`.
 */
export function useBaseplateCommands(): EditCommands {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const { mode } = useAppMode()
  const working = useWorkingOnBaseplates()
  const selectToolForNew = useSelectToolForNewBaseplates()
  const hasContent = useBaseplateClipboard((s) => s.copied.plates.length > 0)
  const editing = mode === 'layout' && working && engine !== null

  const planAt = useCallback(
    (point: { x: number; y: number }): BaseplatePastePlan | null => {
      const { copied, isCopy } = useBaseplateClipboard.getState()
      if (!engine || copied.plates.length === 0) return null
      const there = { plates: engine.getAllBaseplates(), bins: engine.getAllGroups() }
      const grid = engine.getGridConfig()
      return planBaseplatePasteAt(copied, there, grid, point, isCopy, newId)
    },
    [engine]
  )

  const actions = useMemo(() => {
    const toClipboard = (isCopy: boolean): CopiedBaseplates | null => {
      const copied = engine && selectedBaseplates(engine)
      if (!copied || copied.plates.length === 0) return null
      const ids = largeBinIds(binsOf(copied))
      // A copy of a pasted bin still goes back to the bin that one came from.
      useBaseplateClipboard.setState(({ largeBins }) => ({
        copied,
        isCopy,
        largeBins: ids.some((id) => largeBins.includes(id)) ? [...largeBins, ...ids] : ids
      }))
      return copied
    }
    const planBeside = (
      copied: CopiedBaseplates,
      isCopy: boolean,
      how: 'paste' | 'duplicate'
    ): BaseplatePastePlan | null => {
      if (!engine || copied.plates.length === 0) return null
      const there = { plates: engine.getAllBaseplates(), bins: engine.getAllGroups() }
      const grid = engine.getGridConfig()
      const plan = planBaseplatePaste(copied, there, grid, isCopy, newId)
      if (!plan) notifyNoRoomForBaseplates(how)
      return plan
    }
    /** Add what is on the clipboard. When that is refused, it stays there as it was. */
    const pasteCopied = (plan: () => BaseplatePastePlan | null): void => {
      if (!engine || refusesLargeCopies(engine, useBaseplateClipboard.getState().largeBins)) return
      const planned = plan()
      if (!planned || !addPlan(engine, planned)) return
      selectToolForNew()
      // After a cut, this put back the things themselves. Any later paste is a copy.
      useBaseplateClipboard.setState(({ largeBins }) => ({
        isCopy: true,
        largeBins: [...largeBins, ...largeBinIds(binsOf(planned))]
      }))
    }
    return {
      copy: () => void toClipboard(true),
      cut: () => {
        const copied = toClipboard(false)
        if (!engine || !copied) return
        // The bins too: the paste brings them back, and would otherwise make a second one of each.
        removeItems(
          engine,
          [...copied.plates, ...binsOf(copied)].map(({ id }) => id)
        )
      },
      paste: () => {
        const { copied, isCopy } = useBaseplateClipboard.getState()
        pasteCopied(() => planBeside(copied, isCopy, 'paste'))
      },
      canPasteAt: (point: { x: number; y: number }) => planAt(point) !== null,
      pasteAt: (point: { x: number; y: number }) => pasteCopied(() => planAt(point)),
      duplicate: () => {
        const copied = engine && selectedBaseplates(engine)
        if (!copied || refusesLargeCopies(engine, largeBinIds(binsOf(copied)))) return
        const plan = planBeside(copied, true, 'duplicate')
        if (plan && addPlan(engine, plan)) selectToolForNew()
      },
      remove: () => {
        if (engine) removeItems(engine, engine.getSelectedIds())
      },
      rename: () => {
        const ids = engine?.getSelectedIds() ?? []
        if (ids.length === 1 && engine?.getBaseplate(ids[0])) useRenaming.setState({ id: ids[0] })
      },
      selectAll: () => engine?.select(engine.getAllBaseplates().map((plate) => plate.id))
    }
  }, [engine, planAt, selectToolForNew])

  // `tick` is read so this is worked out again after every change to the canvas.
  void tick
  // The drawer can be selected too. It is only ever deleted: it has no name, and one project
  // has one drawer.
  const plates = editing ? selectedIds.filter((id) => engine.getBaseplate(id) !== undefined) : []
  return {
    ...actions,
    canCopy: plates.length > 0,
    canRemove: editing && selectedIds.length > 0,
    canPaste: editing && hasContent,
    canSelectAll: editing && engine.getAllBaseplates().length > 0,
    canRename: plates.length === 1,
    // Only pockets are patterned.
    canPattern: false,
    offersPattern: false,
    patternReason: null,
    pattern: NOTHING,
    unlockReason: unlockProblem([], []),
    offersUnlock: false,
    unlock: NOTHING
  }
}
