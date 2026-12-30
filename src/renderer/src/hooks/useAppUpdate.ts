/**
 * The main process's autoUpdater state in the renderer, and what can be done about it.
 *
 * The state machine lives in main (`src/main/index.ts` + `src/shared/types/
 * updates.ts`). `useAppUpdateWatch` follows it from the one place that is mounted once;
 * `useAppUpdate` reads what it last heard, from anywhere.
 *
 * In dev or browser-fallback (no `window.api.updates`), state stays `idle`
 * and the actions are no-ops so callers don't need to guard.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { GITHUB_REPO } from '@/lib/app-links'
import type { UpdateAction } from '@/lib/update-menu'
import { IDLE_STATE, type UpdateState } from '../../../shared/types/updates'

/** What the main process last reported, while `useAppUpdateWatch` is mounted. */
const useUpdateStore = create<{ state: UpdateState }>(() => ({ state: IDLE_STATE }))

/** Where the update stands. */
export function useAppUpdate(): UpdateState {
  return useUpdateStore((s) => s.state)
}

/** What each update line in the Help menu and in About does when chosen. */
export const updateActions: Record<UpdateAction, () => void> = {
  // Look for an update now.
  check: () => {
    window.api?.updates?.check()?.catch((err) => {
      console.warn('[useAppUpdate] check failed:', err)
    })
  },
  // Restart into the one that was downloaded.
  install: () => {
    window.api?.updates?.installNow()?.catch((err) => {
      console.warn('[useAppUpdate] installNow failed:', err)
    })
  },
  download: () => window.open(`${GITHUB_REPO}/releases/latest`, '_blank')
}

/**
 * Subscribes to the main process's update state, for `useAppUpdate` to read. Mount this once:
 * the state starts over at `idle` when it unmounts.
 */
export function useAppUpdateWatch(): void {
  useEffect(() => {
    const updates = window.api?.updates
    if (!updates) return

    let cancelled = false
    updates.getState().then(
      (state) => {
        if (!cancelled) useUpdateStore.setState({ state })
      },
      (err) => {
        // Initial sync failed (e.g. main not ready, IPC channel missing) —
        // stay on IDLE_STATE; subsequent broadcasts will still arrive.
        console.warn('[useAppUpdate] getState failed:', err)
      }
    )

    const off = updates.onStateChange((state) => useUpdateStore.setState({ state }))
    return () => {
      cancelled = true
      off()
      useUpdateStore.setState({ state: IDLE_STATE })
    }
  }, [])
}
