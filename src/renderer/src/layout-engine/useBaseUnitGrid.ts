import { useEffect } from 'react'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import type { LayoutSnapshotData } from '../../../shared/types/project'
import { useLayoutEngine } from './useLayoutEngine'

/**
 * Keeps the grid at the project's base unit when that is changed in the settings, and returns it.
 * A loaded project already has it: `useProjectEngineSync`, to be called before this, loads the
 * layout at the project's base unit.
 */
export function useBaseUnitGrid(): number {
  const engine = useLayoutEngine()
  const baseUnit = useProject((s) => s.project?.gridfinity.baseUnit) ?? 42
  useEffect(() => {
    if (!engine) return
    const changed = engine.getGridConfig().size !== baseUnit
    engine.setGridConfig({ size: baseUnit, enabled: true, visible: true })
    if (!changed) return
    // The engine reports no change of its grid's size. Without this the layout in the project
    // keeps the old one, and differs from what is saved once the base unit is set back.
    const { setLayoutSnapshot } = useProject.getState()
    setLayoutSnapshot(engine.toSnapshot() as unknown as LayoutSnapshotData)
    // A new base unit starts a new history (#598). Steps recorded on the old grid would bring
    // back bins sized for it, and the grid change itself records no step.
    useUndoRedo.getState().reset()
  }, [engine, baseUnit])
  return baseUnit
}
