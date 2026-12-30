import type { BakedMesh, WorkerRequest, WorkerResponse } from '../../../shared/types/worker'
import { BuildCrash } from './build-crash'

export interface BakeOutput extends BakedMesh {
  warnings: string[]
}

/** What to build: a bin or a baseplate. */
export type BuildJob =
  | Omit<Extract<WorkerRequest, { type: 'bake-pockets' }>, 'id'>
  | Omit<Extract<WorkerRequest, { type: 'bake-baseplate' }>, 'id'>

interface Build {
  id: string
  job: BuildJob
  resolve: (value: BakeOutput) => void
  reject: (reason: Error) => void
}

/**
 * Builds bins and baseplates in the geometry worker, one at a time.
 *
 * A build that fails, for lack of memory above all, leaves the geometry module unable to build
 * anything after it, so the worker is replaced by a new one. Only the build that failed is
 * rejected, with a `BuildCrash` when that is how it failed. The ones waiting have not been sent
 * yet, and go to the new worker. One that can't be sent is rejected too: the worker knows
 * nothing of it, and gets the next one.
 */
export class GeometryBuilds {
  private worker: Worker | null = null
  /** Whether `worker` has loaded the geometry module and can be sent a build. */
  private loaded = false
  /** Whether any worker has loaded it. Then a later one that doesn't is no reason to stop. */
  private hasLoaded = false
  private disposed = false
  private current: Build | null = null
  private waiting: Build[] = []
  private readonly createWorker: () => Worker
  /** Told whether the module loads. Never told `false` once it has. */
  private readonly onReady: (ready: boolean) => void

  constructor(createWorker: () => Worker, onReady: (ready: boolean) => void) {
    this.createWorker = createWorker
    this.onReady = onReady
    this.start()
  }

  /** Build one. A bin's vertex arrays move to the worker: its `binParams` are spent. */
  build(job: BuildJob): Promise<BakeOutput> {
    return new Promise((resolve, reject) => {
      if (this.disposed || (!this.worker && !this.hasLoaded)) {
        return reject(new Error('No geometry worker'))
      }
      if (!this.worker) this.start()
      this.waiting.push({ id: crypto.randomUUID(), job, resolve, reject })
      this.next()
    })
  }

  dispose(): void {
    this.disposed = true
    this.stop('Worker terminated')
  }

  private start(): void {
    const worker = this.createWorker()
    this.worker = worker
    this.loaded = false
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      if (worker === this.worker) this.receive(event.data)
    }
    // The worker itself ended, with nothing said about the build it was on.
    worker.onerror = (event) => {
      if (worker !== this.worker) return
      const reason = event.message || 'The geometry worker stopped'
      if (this.loaded) this.fail(new BuildCrash(reason))
      else this.giveUp(reason)
    }
    worker.postMessage({ type: 'init' } satisfies WorkerRequest)
  }

  private receive(msg: WorkerResponse): void {
    if (msg.type === 'init') {
      if (!msg.success) return this.giveUp(msg.error ?? 'Failed to load the geometry module')
      this.loaded = true
      this.hasLoaded = true
      this.onReady(true)
      this.next()
      return
    }
    if (!this.current || msg.id !== this.current.id) return
    if (msg.type === 'error') {
      return this.fail(msg.crashed ? new BuildCrash(msg.error) : new Error(msg.error))
    }
    const { resolve } = this.current
    this.current = null
    const { positions, indices, normals, colors, solidVertices, warnings } = msg
    resolve({ positions, indices, normals, colors, solidVertices, warnings })
    this.next()
  }

  private next(): void {
    while (this.worker && this.loaded && !this.current) {
      const build = this.waiting.shift()
      if (!build) return
      this.current = build
      try {
        this.send(this.worker, build)
      } catch (error) {
        this.current = null
        build.reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
  }

  private send(worker: Worker, { id, job }: Build): void {
    // Moved to the worker, not copied: a pattern can add thousands of pockets. The params are
    // built for this build alone, and no one reads them after.
    const pockets = job.type === 'bake-pockets' ? job.binParams.pockets : []
    const buffers = new Set(pockets.map((pocket) => pocket.vertices.buffer))
    worker.postMessage({ ...job, id } satisfies WorkerRequest, { transfer: [...buffers] })
  }

  /** The build under way failed: go on with the rest in a new worker. */
  private fail(reason: Error): void {
    const failed = this.current
    this.current = null
    this.worker?.terminate()
    this.start()
    failed?.reject(reason)
  }

  /**
   * The module doesn't load, so another worker would do no better now. If one has loaded it
   * before, as when memory is short only for the moment, the next build tries again.
   */
  private giveUp(reason: string): void {
    this.stop(reason)
    if (!this.hasLoaded) this.onReady(false)
  }

  private stop(reason: string): void {
    this.worker?.terminate()
    this.worker = null
    const left = this.current ? [this.current, ...this.waiting] : this.waiting
    this.current = null
    this.waiting = []
    for (const { reject } of left) reject(new Error(reason))
  }
}
