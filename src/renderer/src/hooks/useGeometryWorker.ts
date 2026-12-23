import { useCallback, useEffect, useRef, useState } from 'react'
import { GeometryBuilds, type BakeOutput, type BuildJob } from '@/lib/geometry-builds'
import type { CSGBaseplateParams, CSGBinParams } from '../../../shared/types/worker'

export interface UseGeometryWorkerResult {
  /** Whether anything can be built. Stays true while a worker that failed is replaced. */
  ready: boolean
  /** Bakes a bin. The pockets' vertex arrays move to the worker: `binParams` is spent. */
  bakePockets: (binParams: CSGBinParams) => Promise<BakeOutput>
  bakeBaseplate: (plate: CSGBaseplateParams) => Promise<BakeOutput>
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

  const build = useCallback(
    (job: BuildJob): Promise<BakeOutput> =>
      buildsRef.current?.build(job) ?? Promise.reject(new Error('Worker not initialized')),
    []
  )
  const bakePockets = useCallback(
    (binParams: CSGBinParams) => build({ type: 'bake-pockets', binParams }),
    [build]
  )
  const bakeBaseplate = useCallback(
    (plate: CSGBaseplateParams) => build({ type: 'bake-baseplate', plate }),
    [build]
  )

  return { ready, bakePockets, bakeBaseplate }
}
