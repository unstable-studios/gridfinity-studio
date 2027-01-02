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

/** What a pan or a zoom leaves as it is: the selection and the layout, not the viewport. */
type EngineContents = Omit<EngineState, 'viewport'>

// Mutation events — always bump tick so dependents re-read engine data
const MUTATION_EVENTS: (keyof EngineEventMap)[] = [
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

/** Call `listener` on any change to the layout, as it happens. Returns an unsubscribe function. */
export function onLayoutChange(engine: LayoutEngine, listener: () => void): () => void {
  const unsubs = MUTATION_EVENTS.map((event) => engine.on(event, listener))
  return () => {
    for (const unsub of unsubs) unsub()
  }
}

const sameContents = (a: EngineContents, b: EngineContents): boolean =>
  a.tick === b.tick &&
  a.enteredGroup === b.enteredGroup &&
  a.selectedIds.length === b.selectedIds.length &&
  a.selectedIds.every((id, i) => id === b.selectedIds[i])

const sameState = (a: EngineState, b: EngineState): boolean =>
  sameContents(a, b) &&
  a.viewport.panX === b.viewport.panX &&
  a.viewport.panY === b.viewport.panY &&
  a.viewport.zoom === b.viewport.zoom

/**
 * The engine's state as a store for `useSyncExternalStore`: `read` takes it from the engine,
 * `stateEvents` are the events that change it without changing the layout, and a new object is
 * handed out only when it is not the `same` as the last.
 */
function useEngineStore<State extends { tick: number }>(
  initial: State,
  stateEvents: readonly (keyof EngineEventMap)[],
  read: (engine: LayoutEngine, tick: number) => State,
  same: (a: State, b: State) => boolean
): State {
  const { engine } = useLayoutEngineContext()
  const stateRef = useRef(initial)
  const tickRef = useRef(0)

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!engine) return () => {}

      const unsubs: (() => void)[] = []

      // Events that change the state itself — checked in getSnapshot
      for (const event of stateEvents) {
        unsubs.push(engine.on(event, onStoreChange))
      }

      for (const event of MUTATION_EVENTS) {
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
    [engine, stateEvents]
  )

  const getSnapshot = useCallback(() => {
    if (!engine) return stateRef.current

    const newState = read(engine, tickRef.current)
    // Only return a new object if something actually changed
    if (same(stateRef.current, newState)) return stateRef.current

    stateRef.current = newState
    return newState
  }, [engine, read, same])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

const STATE_EVENTS: (keyof EngineEventMap)[] = ['selectionChanged', 'viewportChanged']
const INITIAL_STATE: EngineState = {
  selectedIds: [],
  enteredGroup: null,
  viewport: { panX: 0, panY: 0, zoom: 1 },
  tick: 0
}
const readState = (engine: LayoutEngine, tick: number): EngineState => ({
  selectedIds: engine.getSelectedIds(),
  enteredGroup: engine.getEnteredItemGroup(),
  viewport: engine.getViewport(),
  tick
})

export function useEngineState(): EngineState {
  return useEngineStore(INITIAL_STATE, STATE_EVENTS, readState, sameState)
}

const CONTENTS_EVENTS: (keyof EngineEventMap)[] = ['selectionChanged']
const INITIAL_CONTENTS: EngineContents = { selectedIds: [], enteredGroup: null, tick: 0 }
const readContents = (engine: LayoutEngine, tick: number): EngineContents => ({
  selectedIds: engine.getSelectedIds(),
  enteredGroup: engine.getEnteredItemGroup(),
  tick
})

/**
 * The selection and the layout's tick, without the viewport. For what a pan or a zoom changes
 * nothing in, such as which commands can run: a component that reads this, and not
 * `useEngineState`, is not drawn again on every step of a pan or a zoom.
 */
export function useEngineContents(): EngineContents {
  return useEngineStore(INITIAL_CONTENTS, CONTENTS_EVENTS, readContents, sameContents)
}
