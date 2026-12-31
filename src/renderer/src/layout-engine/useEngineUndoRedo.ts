import { useCallback, useEffect, useRef, useState } from 'react'
import { useUndoRedo } from '@/hooks/useUndoRedo'
import { flushPendingCommits } from '@/lib/pending-commits'
import { isHistoryHeld, onHistoryLetGo } from '@/lib/history-hold'
import { describeChange } from '@/lib/describe-change'
import { stepName } from '@/lib/step-name'
import { commandKey, reachesCanvas } from '@/lib/canvas-keys'
import type { KeyPress } from '@/lib/canvas-keys'
import { UndoRedoStack } from './undo-redo-stack'
import type { UndoHistory } from './undo-redo-stack'
import type { LayoutEngine } from './interface'
import { LAYOUT_CHANGE_EVENTS } from './types'
import type { LayoutSnapshot } from './types'

/**
 * The history command a key press asks for: undo with the command key and Z, redo with Shift
 * added or with Y. Letters are matched by what the layout types, so on QWERTZ the key labeled
 * Z undoes (see `commandKey`).
 */
export function historyCommandForKey(e: KeyPress): 'undo' | 'redo' | undefined {
  const key = commandKey(e)
  if (key === 'z') return 'undo'
  if (key === 'y' || commandKey(e, { shift: true }) === 'z') return 'redo'
  return undefined
}

/**
 * Engine-snapshot-based undo/redo.
 *
 * Uses UndoRedoStack for pure stack logic. This hook wires it to engine
 * events and syncs state to the useUndoRedo zustand store so Navbar and
 * other distant consumers can read undo/redo state.
 */
export function useEngineUndoRedo(engine: LayoutEngine | null): {
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
} {
  const stackRef = useRef(new UndoRedoStack())
  const isUndoingRef = useRef(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [history, setHistory] = useState<UndoHistory>({ labels: [], current: -1 })

  const syncState = useCallback(() => {
    const s = stackRef.current
    setCanUndo(s.canUndo)
    setCanRedo(s.canRedo)
    setHistory(s.history)
  }, [])

  // Bins the change being recorded rotated, from `groupsRotated`, to name the step.
  const rotatedRef = useRef<ReadonlySet<string>>(new Set())

  const pushSnapshot = useCallback(() => {
    // Held back for an adjustment made of real changes, which is recorded when it ends.
    if (!engine || isUndoingRef.current || isHistoryHeld()) return
    const snapshot = engine.toSnapshot()
    const json = JSON.stringify(snapshot)
    const before = stackRef.current.currentJson
    // Several events can report one change. The stack keeps the first and drops the rest,
    // so only a snapshot that differs needs a name.
    if (before === json) return
    // The step is named for what it did, whichever event reported it: by the command that
    // made it if it gave a name, or else from what changed.
    const label = before
      ? (stepName() ??
        describeChange(JSON.parse(before) as LayoutSnapshot, snapshot, rotatedRef.current))
      : 'Change layout'
    stackRef.current.push(json, label)
    syncState()
  }, [engine, syncState])

  const undo = useCallback(() => {
    if (!engine) return
    // An adjustment still waiting to be recorded becomes the step to undo.
    flushPendingCommits()
    isUndoingRef.current = true
    const json = stackRef.current.undo()
    if (json) engine.loadSnapshot(JSON.parse(json))
    syncState()
    isUndoingRef.current = false
  }, [engine, syncState])

  const redo = useCallback(() => {
    if (!engine) return
    flushPendingCommits()
    isUndoingRef.current = true
    const json = stackRef.current.redo()
    if (json) engine.loadSnapshot(JSON.parse(json))
    syncState()
    isUndoingRef.current = false
  }, [engine, syncState])

  const goTo = useCallback(
    (index: number) => {
      if (!engine) return
      flushPendingCommits()
      isUndoingRef.current = true
      const json = stackRef.current.goTo(index)
      if (json) engine.loadSnapshot(JSON.parse(json))
      syncState()
      isUndoingRef.current = false
    },
    [engine, syncState]
  )

  const reset = useCallback(() => {
    if (!engine) return
    stackRef.current.init(JSON.stringify(engine.toSnapshot()))
    syncState()
  }, [engine, syncState])

  // Sync state to zustand store so Navbar and useProjectEngineSync can use it
  useEffect(() => {
    useUndoRedo.setState({ canUndo, canRedo, undo, redo, reset, history, goTo })
  }, [canUndo, canRedo, undo, redo, reset, history, goTo])

  // Initialize baseline snapshot when engine mounts
  useEffect(() => {
    reset()
  }, [reset])

  // Subscribe to engine events for undo snapshot capture.
  // All events push synchronously — the isUndoingRef guard prevents
  // undo/redo restores from being recorded, and JSON equality dedup
  // handles any burst events (e.g. loadSnapshot firing multiple events).
  // One change can raise thousands of events, all about the layout as it is
  // now: only the first is looked at.
  useEffect(() => {
    if (!engine) return
    let seen = -1
    const onChange = (): void => {
      if (engine.getRevision() === seen) return
      seen = engine.getRevision()
      pushSnapshot()
    }

    const unsubs = LAYOUT_CHANGE_EVENTS.map((event) => engine.on(event, onChange))
    // Raised first in its change, once the engine is in its final state: the step is
    // recorded here, knowing which bins rotated, and the events after it add nothing.
    unsubs.push(
      engine.on('groupsRotated', ({ ids }) => {
        rotatedRef.current = new Set(ids)
        try {
          onChange()
        } finally {
          rotatedRef.current = new Set()
        }
      })
    )

    return () => {
      unsubs.forEach((u) => u())
    }
  }, [engine, pushSnapshot])

  // What was done while the history was held is one step, or none if nothing differs.
  useEffect(() => onHistoryLetGo(pushSnapshot), [pushSnapshot])

  // Keyboard shortcuts: Ctrl+Z undo, Ctrl+Shift+Z / Ctrl+Y redo
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      const command = historyCommandForKey(e)
      if (!command || !engine || !reachesCanvas(e)) return
      e.preventDefault()
      if (command === 'undo') undo()
      else redo()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [engine, undo, redo])

  return { undo, redo, canUndo, canRedo }
}
