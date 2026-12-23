/**
 * Bake loop: watches the LayoutEngine for changes, converts each bin + its
 * child shapes, pattern copies included, into CSG params, dispatches `bakePockets` to the geometry
 * worker, and stores the resulting mesh in `useProject.bakeResults` keyed by
 * bin id. The Preview canvas reads from `bakeResults` and renders.
 *
 * Mounted once at the App level inside LayoutEngineProvider.
 *
 * - Debounced: small edits in rapid succession only trigger one bake per bin.
 * - Per-bin in-flight tracking with explicit `bakeStatus` (idle/baking/ready/
 *   error) so the UI can distinguish "stale-but-rebaking" from "ready".
 * - If a mutation lands during a bake, the in-flight bake completes and a
 *   follow-up bake starts as soon as it settles, whether it succeeded or
 *   failed (no edits dropped). `BakeQueue` owns that bookkeeping.
 * - On bake failure, status becomes 'error' so UI can surface it and disable
 *   export. It is not tried again until the next edit.
 * - An edit drops every 'ready' status at once, in Design too, and a bake running at the
 *   time ends not ready, so Export waits for a bake of the layout as it is.
 * - A bin with too many grid cells is not built, and is an error from the start.
 * - Cleans up results when bins are deleted, and ignores a bake that was
 *   still running for a deleted bin.
 * - `enabled` gates new bakes — caller passes `mode === 'review'` so we don't
 *   burn CPU baking while the user is editing in Layout mode.
 */
import { useEffect, useRef } from 'react'
import { useLayoutEngine, useEngineState } from '@/layout-engine'
import { isBinGroup } from '@/layout-engine/types'
import { useGeometryWorker } from './useGeometryWorker'
import type { BakePocketsResult } from '@/lib/geometry-builds'
import { BakeEdits, BakeQueue } from '@/lib/bake-queue'
import { buildBinParams } from '@/lib/bin-params'
import { binPocketShapes } from '@/lib/pattern-pockets'
import { engineExpandOptions } from '@/lib/pattern-edits'
import { useProject } from './useProject'
import { tooLargeToBuild } from '../../../shared/bin-limits'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'

const DEBOUNCE_MS = 200

/**
 * Mounts the bake loop. Returns nothing — it's a side-effect hook.
 */
export function useBinBaker(enabled: boolean): void {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  const { ready, bakePockets } = useGeometryWorker()
  const gridfinity = useProject((s) => s.project?.gridfinity)

  // Bin IDs we've previously baked, to detect deletions.
  const lastSeenBinIdsRef = useRef<Set<string>>(new Set())
  const queueRef = useRef<BakeQueue<BakePocketsResult> | null>(null)
  const editsRef = useRef(new BakeEdits())

  useEffect(() => {
    if (!engine) return
    queueRef.current = new BakeQueue<BakePocketsResult>({
      // Reads the engine and settings when the bake starts: a queued bake can
      // start long after the edit that requested it.
      bake: (binId) => {
        const bin = engine.getGroup(binId)
        if (!bin || !isBinGroup(bin)) return null
        if (tooLargeToBuild(bin.metadata)) {
          const { setBakeResult, setBakeStatus } = useProject.getState()
          setBakeResult(binId, null)
          setBakeStatus(binId, 'error')
          return null
        }
        // Every copy of a pocket pattern is cut as a pocket of its own (spec 015), from the
        // layout as it is saved: a preview in the Pattern dialog is not cut.
        const childShapes = binPocketShapes(binId, engine.toSnapshot(), engineExpandOptions(engine))
        const config = useProject.getState().project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
        editsRef.current.start(binId)
        return bakePockets(buildBinParams(bin, childShapes, config))
      },
      onStart: (binId) => useProject.getState().setBakeStatus(binId, 'baking'),
      onDone: (binId, result) => {
        const { setBakeResult, setBakeStatus } = useProject.getState()
        setBakeResult(binId, { mesh: result, timestamp: Date.now(), warnings: result.warnings })
        setBakeStatus(binId, editsRef.current.isCurrent(binId) ? 'ready' : null)
      },
      onError: (binId, err) => {
        useProject.getState().setBakeStatus(binId, 'error')
        console.error(`[useBinBaker] bake failed for ${binId}:`, err)
      }
    })
    return () => {
      queueRef.current = null
    }
  }, [engine, bakePockets])

  // The last mesh of each bin is out of date once the layout or the settings change. Its
  // status goes until the bin is baked again (the mesh stays, for Preview to show), and a
  // bake already running when the change came is not ready when it ends.
  useEffect(() => {
    if (!engine) return
    editsRef.current.edit()
    const { bakeStatus } = useProject.getState()
    if (![...bakeStatus.values()].includes('ready')) return
    const next = new Map([...bakeStatus].filter(([, status]) => status !== 'ready'))
    useProject.setState({ bakeStatus: next })
  }, [tick, engine, gridfinity])

  useEffect(() => {
    if (!engine || !ready || !enabled) return

    const handle = setTimeout(() => {
      const queue = queueRef.current
      if (!queue) return
      const liveBinIds = new Set<string>()
      for (const group of engine.getAllGroups()) {
        if (!isBinGroup(group)) continue
        liveBinIds.add(group.id)
        queue.request(group.id)
      }

      // Drop bake state for bins that no longer exist
      const { setBakeResult, setBakeStatus } = useProject.getState()
      for (const id of lastSeenBinIdsRef.current) {
        if (!liveBinIds.has(id)) {
          queue.forget(id)
          editsRef.current.forget(id)
          setBakeResult(id, null)
          setBakeStatus(id, null)
        }
      }
      lastSeenBinIdsRef.current = liveBinIds
    }, DEBOUNCE_MS)

    return () => clearTimeout(handle)
  }, [tick, engine, ready, enabled, gridfinity])
}
