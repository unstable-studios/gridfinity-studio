import { useEffect, useCallback, useRef } from 'react'
import { setBaseUnitGrid } from './useBaseUnitGrid'
import { useLayoutEngine } from './useLayoutEngine'
import { useProject } from '@/hooks/useProject'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { finishFields } from '@/lib/pending-commits'
import { SPACE_VIEW } from '@/lib/window-layout'
import type { LayoutSnapshotData } from '../../../shared/types/project'
import type { LayoutSnapshot } from './types'

/**
 * Runtime type guard for layout snapshot data loaded from project files.
 * Validates structural shape before passing to the engine.
 */
function isValidSnapshot(data: unknown): data is LayoutSnapshot {
  if (data === null || typeof data !== 'object') return false
  const obj = data as Record<string, unknown>
  if (typeof obj.version !== 'string') return false
  if (!Array.isArray(obj.shapes) || !Array.isArray(obj.groups)) return false
  if (!Array.isArray(obj.patterns) || !Array.isArray(obj.baseplates)) return false
  if (!Array.isArray(obj.itemGroups)) return false
  if (obj.gridConfig === null || typeof obj.gridConfig !== 'object') return false
  const gc = obj.gridConfig as Record<string, unknown>
  if (
    typeof gc.size !== 'number' ||
    typeof gc.enabled !== 'boolean' ||
    typeof gc.visible !== 'boolean'
  )
    return false
  return true
}

/**
 * Syncs the layout engine snapshot with the project store.
 *
 * Responsibilities:
 * - Before save: settles fields that are still changing, sets the grid to the
 *   project's base unit, then captures engine.toSnapshot() →
 *   project.layoutSnapshot via registerBeforeSave, so any save path gets
 *   current engine state.
 * - On mutation: immediately syncs the snapshot to the project store so
 *   sessionStorage always has the latest layout (survives page refresh). The
 *   store compares it with what is saved, so the "Unsaved" badge goes away
 *   when Undo, or putting something back, makes them the same again.
 * - After load: ends work on baseplates, reads project.layoutSnapshot →
 *   engine.loadSnapshot(), with the grid at the project's base unit, takes the
 *   layout as the engine has it for the one that was opened, then resets the undo
 *   history, and fits the view to the space of a new project made with a size
 *
 * Call it from a component that stays mounted: the restore resets the undo history, and a
 * remount would run it again (it remembers what it loaded in a ref).
 */
export function useProjectEngineSync(): void {
  const engine = useLayoutEngine()
  const { setLayoutSnapshot, registerBeforeSave } = useProject()
  const project = useProject((s) => s.project)
  const loadId = useProject((s) => s.loadId)
  const loadedLoadIdRef = useRef<number | null>(null)

  // True during engine.loadSnapshot() calls triggered by project load.
  // Engine events fire synchronously during loadSnapshot, and those are not changes.
  const isRestoringRef = useRef(false)

  // On project load: restore engine state from layoutSnapshot.
  // Runs once per load (#598): a project is not identified by `settings.createdAt`, which
  // opening the same file again, or a Save as copy, leaves unchanged.
  const baseUnit = project?.gridfinity.baseUnit
  useEffect(() => {
    if (!engine || !project?.layoutSnapshot) return
    if (loadedLoadIdRef.current === loadId) return
    loadedLoadIdRef.current = loadId

    if (!isValidSnapshot(project.layoutSnapshot)) {
      console.warn('Invalid layout snapshot in project file. Skipping restore.')
      return
    }

    // The grid is the project's base unit. A hand-edited or older file can store another size
    // in its layout, and loading that would put it in the undo baseline, for Undo to restore.
    const snapshot = project.layoutSnapshot as unknown as LayoutSnapshot
    isRestoringRef.current = true
    // Another project is in place of the one that was open, and it starts at its bins. Left on,
    // work on baseplates would show them dimmed and out of reach, with the Select tool active.
    // Undo and redo load a snapshot too, another way (`useEngineUndoRedo`), and leave the work.
    engine.setBaseplateMode(false)
    engine.loadSnapshot({
      ...snapshot,
      gridConfig: { ...snapshot.gridConfig, size: baseUnit ?? snapshot.gridConfig.size }
    })
    isRestoringRef.current = false
    setLayoutSnapshot(engine.toSnapshot() as unknown as LayoutSnapshotData, { loaded: true })
    // Loading a project is not an undoable edit: the loaded state is the baseline.
    useUndoRedo.getState().reset()
    // A new project made with a size opens on its space, and an example on the home view, where
    // it is built. Any other opens where the view is.
    const opening = useProject.getState().openingView
    if (opening?.load !== loadId) return
    const drawer = engine.getDrawer()
    if (opening.view === 'home') {
      engine.resetView()
    } else if (drawer) {
      const { x, y, width, depth } = drawer
      engine.fitView({ minX: x, maxX: x + width, minY: y - depth, maxY: y }, SPACE_VIEW)
    }
  }, [engine, project?.layoutSnapshot, loadId, baseUnit, setLayoutSnapshot])

  const captureSnapshot = useCallback((): void => {
    if (!engine) return
    const snapshot = engine.toSnapshot()
    // LayoutSnapshot → LayoutSnapshotData: structurally equivalent
    setLayoutSnapshot(snapshot as unknown as LayoutSnapshotData)
  }, [engine, setLayoutSnapshot])

  // Register snapshot capture as a before-save callback so ANY save path
  // (Navbar, keyboard shortcut, etc.) captures engine state automatically.
  useEffect(() => {
    return registerBeforeSave(() => {
      // Asked for by closing the window, a save comes with no key in it.
      engine?.callOffDrag()
      // Settled after the save, a field would mark the project unsaved again.
      finishFields()
      // One of them can be the base unit, which the grid otherwise takes only after the save.
      const unit = useProject.getState().project?.gridfinity.baseUnit
      if (engine && unit !== undefined && unit !== engine.getGridConfig().size) {
        setBaseUnitGrid(engine, unit)
      }
      captureSnapshot()
    })
  }, [engine, registerBeforeSave, captureSnapshot])

  // Sync engine state to project store on every mutation so sessionStorage
  // is always current. No debounce: one change is captured once, when it is complete. Each
  // capture writes the whole project out, for the session and to compare with what is saved.
  useEffect(() => {
    if (!engine) return

    // One change can raise thousands of events, all about the layout as it is now.
    let captured = -1
    const onMutation = (): void => {
      if (engine.getRevision() === captured) return
      captured = engine.getRevision()
      // The restore takes the layout itself, when it is done.
      if (!isRestoringRef.current) captureSnapshot()
    }

    const unsubs = [
      engine.on('shapeCreated', onMutation),
      engine.on('shapeDeleted', onMutation),
      engine.on('shapeMoved', onMutation),
      engine.on('shapeResized', onMutation),
      engine.on('shapeUpdated', onMutation),
      engine.on('groupChanged', onMutation),
      engine.on('groupMoved', onMutation),
      engine.on('groupResized', onMutation),
      engine.on('patternsChanged', onMutation),
      engine.on('itemGroupsChanged', onMutation),
      engine.on('baseplatesChanged', onMutation),
      engine.on('drawerChanged', onMutation),
      engine.on('gridMoved', onMutation)
    ]

    return () => {
      unsubs.forEach((u) => u())
    }
  }, [engine, captureSnapshot])
}
