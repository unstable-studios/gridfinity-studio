import { useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import type { LayoutEngine } from './interface'
import type { EngineEventMap, ViewportState } from './types'
import type { LayoutEngineContextValue } from './engine-context'
import { LayoutEngineCtx } from './engine-context'

export function useLayoutEngineContext(): LayoutEngineContextValue {
  return useContext(LayoutEngineCtx)
}

export function useLayoutEngine(): LayoutEngine | null {
  const { engine } = useLayoutEngineContext()
  return engine
}

// ─── Reactive state hooks via useSyncExternalStore ─────────────────────────────

interface EngineState {
  selectedIds: string[]
  /** The item group that is entered, or null. Leaving it can keep the selection as it was. */
  enteredGroup: string | null
  viewport: ViewportState
  /** Monotonic tick that increments on any engine mutation (group/shape change) */
  tick: number
}

export function useEngineState(): EngineState {
  const { engine } = useLayoutEngineContext()
  const stateRef = useRef<EngineState>({
    selectedIds: [],
    enteredGroup: null,
    viewport: { panX: 0, panY: 0, zoom: 1 },
    tick: 0
  })
  const tickRef = useRef(0)

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!engine) return () => {}

      const unsubs: (() => void)[] = []

      // Events that change selection/viewport — checked in getSnapshot
      const stateEvents: (keyof EngineEventMap)[] = ['selectionChanged', 'viewportChanged']

      // Mutation events — always bump tick so dependents re-read engine data
      const mutationEvents: (keyof EngineEventMap)[] = [
        'shapeMoved',
        'shapeResized',
        'shapeCreated',
        'shapeUpdated',
        'shapeAdjusting',
        'shapeDeleted',
        'groupChanged',
        'groupMoved',
        'groupResized',
        'patternsChanged',
        'patternAdjusting',
        'itemGroupsChanged',
        'baseplatesChanged',
        'baseplatesAdjusting',
        'drawerChanged',
        'gridMoved',
        'drawerAdjusting'
      ]

      for (const event of stateEvents) {
        unsubs.push(engine.on(event, onStoreChange))
      }

      for (const event of mutationEvents) {
        unsubs.push(
          engine.on(event, () => {
            tickRef.current++
            onStoreChange()
          })
        )
      }

      // The engine may have changed before this subscription existed (a
      // project loads in an effect that runs ahead of later components'
      // subscriptions). Bump the tick so React re-reads engine data once.
      tickRef.current++

      return () => {
        for (const unsub of unsubs) unsub()
      }
    },
    [engine]
  )

  const getSnapshot = useCallback(() => {
    if (!engine) return stateRef.current

    const newState: EngineState = {
      selectedIds: engine.getSelectedIds(),
      enteredGroup: engine.getEnteredItemGroup(),
      viewport: engine.getViewport(),
      tick: tickRef.current
    }

    // Only return a new object if something actually changed
    const prev = stateRef.current
    if (
      prev.tick === newState.tick &&
      prev.enteredGroup === newState.enteredGroup &&
      prev.selectedIds.length === newState.selectedIds.length &&
      prev.selectedIds.every((id, i) => id === newState.selectedIds[i]) &&
      prev.viewport.panX === newState.viewport.panX &&
      prev.viewport.panY === newState.viewport.panY &&
      prev.viewport.zoom === newState.viewport.zoom
    ) {
      return prev
    }

    stateRef.current = newState
    return newState
  }, [engine])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
