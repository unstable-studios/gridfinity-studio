import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { canJoin, joinBins, planJoin } from '@/lib/join-bins'
import type { JoinPlan } from '@/lib/join-bins'
import { notifyJoinBlocked, notifyJoinHollow } from '@/lib/project-notices'
import { useAppMode } from './useAppMode'
import { isTyping } from './useEditCommands'

type ReadyPlan = Extract<JoinPlan, { kind: 'join' }>

/** Say why a join that can't be done wasn't. */
export function notifyJoinRefused(plan: Exclude<JoinPlan, ReadyPlan>): void {
  if (plan.kind === 'blocked') notifyJoinBlocked(plan.blocker)
  else notifyJoinHollow()
}

/** What to do with the joined bin's id once the bins are joined. */
type OnJoined = (binId: string) => void

/** A join waiting on the person to pick which settings to keep. */
export const useJoinRequest = create<{ plan: ReadyPlan | null; onJoined?: OnJoined }>(() => ({
  plan: null
}))

/**
 * Put the keyboard on a bin's row in the sidebar's list, once it is drawn: for a join started
 * from a control that the join takes away. With `ifLost`, only when the keyboard is nowhere,
 * as when it was on the row of a bin that was joined.
 */
export function focusBinRow(binId: string, { ifLost = false } = {}): void {
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (ifLost && active && active !== document.body && active.isConnected) return
    document.querySelector<HTMLElement>(`[data-bin-row="${CSS.escape(binId)}"]`)?.focus()
  })
}

const focusIfLost: OnJoined = (binId) => focusBinRow(binId, { ifLost: true })

/** The key pressed with the platform's command key to join the selected bins. */
export const JOIN_KEY = { code: 'KeyJ', label: 'J' }

/**
 * Joining the selected bins, as the Arrange menu, the right-click menu, the sidebar and the
 * keyboard offer it. When the bins differ in a setting other than their size and height, it
 * asks first which to keep (`JoinBinsDialog`); when a bin that isn't selected is in the way,
 * it says so instead.
 */
export function useJoinCommand(): { canJoin: boolean; join: (onJoined?: OnJoined) => void } {
  const engine = useLayoutEngine()
  const { selectedIds } = useEngineState()
  const { mode } = useAppMode()
  const designing = mode === 'layout' && engine !== null

  const join = useCallback(
    (onJoined: OnJoined = focusIfLost) => {
      if (!engine || mode !== 'layout') return
      const plan = planJoin(engine, engine.getSelectedIds(), engine.getGridConfig().size)
      if (!plan) return
      if (plan.kind !== 'join') {
        notifyJoinRefused(plan)
      } else if (plan.choices.length === 0) {
        const id = joinBins(engine, plan)
        if (id) onJoined(id)
      } else {
        useJoinRequest.setState({ plan, onJoined })
      }
    },
    [engine, mode]
  )

  return { canJoin: designing && canJoin(engine, selectedIds), join }
}

/** The keyboard shortcut for joining bins. Mount this once. */
export function useJoinShortcut(): void {
  const engine = useLayoutEngine()
  const { mode } = useAppMode()
  const { join } = useJoinCommand()
  const designing = mode === 'layout' && engine !== null

  useEffect(() => {
    if (!designing) return
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.code !== JOIN_KEY.code) return
      if (isTyping(e.target)) return
      // With a dialog open, the canvas behind it is out of reach.
      if (document.querySelector('[role="dialog"]')) return
      if (!canJoin(engine, engine.getSelectedIds())) return
      e.preventDefault()
      join()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [designing, engine, join])
}
