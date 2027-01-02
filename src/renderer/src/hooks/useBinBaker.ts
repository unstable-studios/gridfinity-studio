/**
 * Bake loop: watches the LayoutEngine for changes, converts each bin + its
 * child shapes, pattern copies included, and each baseplate into CSG params, sends them to the
 * geometry worker, and stores the resulting mesh in `useProject.bakeResults` keyed by the id of
 * the bin or baseplate. The Print canvas reads from `bakeResults` and renders.
 *
 * Mounted once at the App level inside LayoutEngineProvider.
 *
 * - Debounced: small edits in rapid succession only trigger one bake per bin.
 * - Per-bin in-flight tracking with explicit `bakeStatus` (idle/baking/ready/
 *   error) so the UI can distinguish "stale-but-rebaking" from "ready".
 * - If a mutation lands during a bake, the in-flight bake completes and a
 *   follow-up bake starts as soon as it settles, whether it succeeded or
 *   failed (no edits dropped). `BakeQueue` owns that bookkeeping.
 * - On bake failure, status becomes 'error', with the reason when it is known, so UI can surface
 *   it and disable export. It is not tried again until the next edit.
 * - An edit drops every 'ready' status at once, in Design too, and a bake running at the
 *   time ends not ready, so Export waits for a bake of the layout as it is.
 * - A bin or baseplate that can't be built (`build-limit.ts`) is not sent, and is an error from
 *   the start.
 * - Cleans up results when bins and baseplates are deleted, and ignores a bake that was
 *   still running for a deleted one.
 * - `enabled` gates new bakes — caller passes `mode === 'review'` so we don't
 *   burn CPU baking while the user is editing in Layout mode.
 */
import { useEffect, useRef } from 'react'
import { useLayoutEngine, useEngineState } from '@/layout-engine'
import { isBinGroup } from '@/layout-engine/types'
import { useGeometryWorker } from './useGeometryWorker'
import type { BakeOutput } from '@/lib/geometry-builds'
import { BakeEdits, BakeQueue } from '@/lib/bake-queue'
import { buildBinParams } from '@/lib/bin-params'
import { buildBaseplateParams } from '@/lib/baseplate-params'
import { BuildCrash } from '@/lib/build-crash'
import { BuildFailure, cannotBuild, manyCopiesText } from '@/lib/build-limit'
import { binPocketShapes, uncutCopyWarnings } from '@/lib/pattern-pockets'
import { engineExpandOptions } from '@/lib/pattern-edits'
import { useProject } from './useProject'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'

const DEBOUNCE_MS = 200

/**
 * Mounts the bake loop. Returns nothing — it's a side-effect hook.
 */
export function useBinBaker(enabled: boolean): void {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  const { ready, bakePockets, bakeBaseplate } = useGeometryWorker()
  const gridfinity = useProject((s) => s.project?.gridfinity)

  // The ids we've previously baked, to detect deletions.
  const lastSeenIdsRef = useRef<Set<string>>(new Set())
  const queueRef = useRef<BakeQueue<BakeOutput> | null>(null)
  const editsRef = useRef(new BakeEdits())

  useEffect(() => {
    if (!engine) return
    queueRef.current = new BakeQueue<BakeOutput>({
      // Reads the engine and settings when the bake starts: a queued bake can
      // start long after the edit that requested it.
      bake: (id) => {
        const config = useProject.getState().project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
        const plate = engine.getBaseplate(id)
        const bin = engine.getGroup(id)
        const size = plate ?? (bin && isBinGroup(bin) ? bin.metadata : null)
        if (!size) return null
        if (cannotBuild(plate ? 'baseplate' : 'bin', size, config.baseUnit)) {
          const { setBakeResult, setBakeStatus } = useProject.getState()
          setBakeResult(id, null)
          setBakeStatus(id, 'error')
          return null
        }
        if (plate) {
          editsRef.current.start(id)
          return bakeBaseplate(buildBaseplateParams(plate, config.baseUnit))
        }
        if (!bin || !isBinGroup(bin)) return null
        editsRef.current.start(id)
        // Every copy of a pocket pattern is cut as a pocket of its own (spec 015), from the
        // layout as it is saved: a preview in the Pattern dialog is not cut.
        const [layout, options] = [engine.toSnapshot(), engineExpandOptions(engine)]
        const childShapes = binPocketShapes(id, layout, options)
        const uncut = uncutCopyWarnings(id, layout, options)
        return bakePockets(buildBinParams(bin, childShapes, config)).then(
          (output) => ({ ...output, warnings: [...uncut, ...output.warnings] }),
          (cause: unknown) => {
            // Any other failure, or one of another bin, says nothing about the copies.
            const text = cause instanceof BuildCrash ? manyCopiesText(bin, childShapes) : null
            throw text ? new BuildFailure(text, { cause }) : cause
          }
        )
      },
      onStart: (binId) => useProject.getState().setBakeStatus(binId, 'baking'),
      onDone: (binId, result) => {
        const { setBakeResult, setBakeStatus } = useProject.getState()
        setBakeResult(binId, { mesh: result, timestamp: Date.now(), warnings: result.warnings })
        setBakeStatus(binId, editsRef.current.isCurrent(binId) ? 'ready' : null)
      },
      onError: (binId, err) => {
        const reason = err instanceof BuildFailure ? err.message : undefined
        // One that failed before the last edit says nothing about the bin as it is now.
        if (editsRef.current.isCurrent(binId))
          useProject.getState().setBakeStatus(binId, 'error', reason)
        else useProject.getState().setBakeStatus(binId, null)
        console.error(`[useBinBaker] bake failed for ${binId}:`, err)
      }
    })
    return () => {
      queueRef.current = null
    }
  }, [engine, bakePockets, bakeBaseplate])

  // The last mesh of each is out of date once the layout or the settings change, and so is a
  // failure. Its status goes until it is baked again (the mesh stays, for Print to show), and a
  // bake already running when the change came is not ready when it ends.
  useEffect(() => {
    if (!engine) return
    editsRef.current.edit()
    const { bakeStatus } = useProject.getState()
    const next = new Map([...bakeStatus].filter(([, status]) => status === 'baking'))
    if (next.size === bakeStatus.size) return
    useProject.setState({ bakeStatus: next, bakeReasons: new Map() })
  }, [tick, engine, gridfinity])

  useEffect(() => {
    if (!engine || !ready || !enabled) return

    const handle = setTimeout(() => {
      const queue = queueRef.current
      if (!queue) return
      const liveIds = new Set<string>()
      for (const group of engine.getAllGroups()) {
        if (!isBinGroup(group)) continue
        liveIds.add(group.id)
        queue.request(group.id)
      }
      for (const { id } of engine.getAllBaseplates()) {
        liveIds.add(id)
        queue.request(id)
      }

      // Drop bake state for what no longer exists
      const { setBakeResult, setBakeStatus } = useProject.getState()
      for (const id of lastSeenIdsRef.current) {
        if (!liveIds.has(id)) {
          queue.forget(id)
          editsRef.current.forget(id)
          setBakeResult(id, null)
          setBakeStatus(id, null)
        }
      }
      lastSeenIdsRef.current = liveIds
    }, DEBOUNCE_MS)

    return () => clearTimeout(handle)
  }, [tick, engine, ready, enabled, gridfinity])
}
