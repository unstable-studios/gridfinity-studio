import { useCallback, useEffect, useRef, useState } from 'react'
import { GeometryBuilds, type BakePocketsResult } from '@/lib/geometry-builds'
import type { CSGBinParams } from '../../../shared/types/worker'

export interface UseGeometryWorkerResult {
  /** Whether bins can be built. Stays true while a worker that failed is replaced. */
  ready: boolean
  /** Bakes a bin. The pockets' vertex arrays move to the worker: `binParams` is spent. */
  bakePockets: (binParams: CSGBinParams) => Promise<BakePocketsResult>
}

export function useGeometryWorker(): UseGeometryWorkerResult {
  const [ready, setReady] = useState(false)
  const buildsRef = useRef<GeometryBuilds | null>(null)

  useEffect(() => {
    const builds = new GeometryBuilds(
      () =>
        new Worker(new URL('../workers/geometry.worker.ts', import.meta.url), { type: 'module' }),
      setReady
    )
    buildsRef.current = builds
    return () => {
      buildsRef.current = null
      builds.dispose()
    }
  }, [])

  const bakePockets = useCallback(
    (binParams: CSGBinParams): Promise<BakePocketsResult> =>
      buildsRef.current?.build(binParams) ?? Promise.reject(new Error('Worker not initialized')),
    []
  )

  return { ready, bakePockets }
}
