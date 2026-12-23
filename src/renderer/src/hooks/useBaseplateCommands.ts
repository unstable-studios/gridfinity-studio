import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import type { LayoutBaseplate } from '@/layout-engine/types'
import { planBaseplatePaste, planBaseplatePasteAt } from '@/lib/baseplates'
import { unlockProblem } from '@/lib/pattern-settings'
import { removeItems } from '@/lib/remove-items'
import { useAppMode } from './useAppMode'
import { useRenaming, type EditCommands } from './useEditCommands'

/**
 * The baseplates last cut or copied. Kept apart from the clipboard for bins and shapes, which
 * can't be pasted in baseplate mode, nor baseplates outside it.
 */
const useBaseplateClipboard = create<{ plates: LayoutBaseplate[]; isCopy: boolean }>(() => ({
  plates: [],
  isCopy: true
}))

/** What was copied belongs to its project: another can have a different grid. */
export function clearBaseplateClipboard(): void {
  useBaseplateClipboard.setState({ plates: [], isCopy: true })
}

const newId = (): string => crypto.randomUUID()
const NOTHING = (): void => {}

/**
 * The edit commands while baseplates are worked on (spec 014). They never touch the bins that
 * stand on them. Used through `useEditCommands`.
 */
export function useBaseplateCommands(): EditCommands {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const { mode, activeTool } = useAppMode()
  const hasContent = useBaseplateClipboard((s) => s.plates.length > 0)
  const editing = mode === 'layout' && activeTool === 'baseplate' && engine !== null

  const selected = useCallback(
    (): LayoutBaseplate[] =>
      engine?.getSelectedIds().flatMap((id) => engine.getBaseplate(id) ?? []) ?? [],
    [engine]
  )

  /** Add baseplates as one change, and select them. */
  const addAll = useCallback(
    (plates: LayoutBaseplate[]): void => {
      if (!engine) return
      engine.batch(() => {
        for (const plate of plates) engine.addBaseplate(plate)
      })
      engine.select(plates.map((plate) => plate.id))
    },
    [engine]
  )

  const planAt = useCallback(
    (point: { x: number; y: number }): LayoutBaseplate[] | null => {
      const { plates, isCopy } = useBaseplateClipboard.getState()
      if (!engine || plates.length === 0) return null
      const { size } = engine.getGridConfig()
      return planBaseplatePasteAt(plates, engine.getAllBaseplates(), size, point, isCopy, newId)
    },
    [engine]
  )

  const actions = useMemo(() => {
    const toClipboard = (isCopy: boolean): void => {
      const plates = selected()
      if (plates.length > 0) useBaseplateClipboard.setState({ plates, isCopy })
    }
    const remove = (): void => {
      if (engine) removeItems(engine, engine.getSelectedIds())
    }
    const pasteBeside = (plates: LayoutBaseplate[], isCopy: boolean): void => {
      if (!engine || plates.length === 0) return
      const { size } = engine.getGridConfig()
      addAll(planBaseplatePaste(plates, engine.getAllBaseplates(), size, isCopy, newId))
    }
    return {
      copy: () => toClipboard(true),
      cut: () => {
        toClipboard(false)
        remove()
      },
      paste: () => {
        const { plates, isCopy } = useBaseplateClipboard.getState()
        pasteBeside(plates, isCopy)
        // After a cut, this put back the things themselves. Any later paste is a copy.
        useBaseplateClipboard.setState({ isCopy: true })
      },
      canPasteAt: (point: { x: number; y: number }) => planAt(point) !== null,
      pasteAt: (point: { x: number; y: number }) => {
        const plates = planAt(point)
        if (!plates) return
        addAll(plates)
        useBaseplateClipboard.setState({ isCopy: true })
      },
      duplicate: () => pasteBeside(selected(), true),
      remove,
      rename: () => {
        const plates = selected()
        if (plates.length === 1) useRenaming.setState({ id: plates[0].id })
      },
      selectAll: () => engine?.select(engine.getAllBaseplates().map((plate) => plate.id))
    }
  }, [engine, selected, addAll, planAt])

  // `tick` is read so this is worked out again after every change to the canvas.
  void tick
  return {
    ...actions,
    canCopy: editing && selectedIds.length > 0,
    canPaste: editing && hasContent,
    canSelectAll: editing && engine.getAllBaseplates().length > 0,
    canRename: editing && selectedIds.length === 1,
    // Only pockets are patterned.
    canPattern: false,
    patternReason: null,
    pattern: NOTHING,
    unlockReason: unlockProblem([], []),
    offersUnlock: false,
    unlock: NOTHING
  }
}
