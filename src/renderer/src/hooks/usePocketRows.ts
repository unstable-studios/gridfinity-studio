import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { useEngineContents, useLayoutEngine } from '@/layout-engine'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { arrangeBinPockets } from '@/lib/arrange-pockets'
import { notifyPocketsLeftOut } from '@/lib/project-notices'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'
import { useAppMode } from './useAppMode'
import { useProject } from './useProject'

/** Allow rotation, shared by the Arrange section's checkbox and the Arrange menu. */
const useRotation = create<{ allowRotation: boolean; setAllowRotation: (on: boolean) => void }>(
  (set) => ({
    allowRotation: false,
    setAllowRotation: (allowRotation) => set({ allowRotation })
  })
)

/**
 * Arranging the selected bin's pockets in rows, as the Arrange section and the Arrange menu
 * offer it. `canArrange` says whether one bin with pockets is selected.
 */
export function usePocketRows(): {
  canArrange: boolean
  allowRotation: boolean
  setAllowRotation: (on: boolean) => void
  arrange: () => void
} {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineContents()
  const { mode } = useAppMode()
  const { allowRotation, setAllowRotation } = useRotation()
  const tolerance =
    useProject((s) => s.project?.gridfinity.tolerance) ?? DEFAULT_GRIDFINITY_CONFIG.tolerance
  const designing = mode === 'layout' && engine !== null

  // Measured again after every change to the canvas (`tick`).
  const canArrange = useMemo(
    () =>
      designing &&
      selectedIds.length === 1 &&
      arrangeTarget(engine, selectedIds, tolerance)?.kind === 'binPockets',
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designing, engine, selectedIds, tick, tolerance]
  )

  const arrange = useCallback(() => {
    const selected = engine?.getSelectedIds() ?? []
    if (!engine || selected.length !== 1) return
    const result = arrangeBinPockets(engine, selected[0], allowRotation, tolerance)
    if (result && result.left.length > 0) {
      notifyPocketsLeftOut(result.left, result.rotationWouldHelp)
    }
  }, [engine, allowRotation, tolerance])

  return { canArrange, allowRotation, setAllowRotation, arrange }
}
