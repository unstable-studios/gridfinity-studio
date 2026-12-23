import type {
  BakedMesh,
  CSGBinParams,
  WorkerRequest,
  WorkerResponse
} from '../../../shared/types/worker'

export interface BakePocketsResult extends BakedMesh {
  warnings: string[]
}

interface Build {
  id: string
  binParams: CSGBinParams
  resolve: (value: BakePocketsResult) => void
  reject: (reason: Error) => void
}

/**
 * Builds bins in the geometry worker, one at a time.
 *
 * A build that fails, for lack of memory above all, leaves the geometry module unable to build
 * anything after it, so the worker is replaced by a new one. Only the build that failed is
 * rejected. The ones waiting have not been sent yet, and go to the new worker.
 */
export class GeometryBuilds {
  private worker: Worker | null = null
  /** Whether `worker` has loaded the geometry module and can be sent a build. */
  private loaded = false
  private current: Build | null = null
  private waiting: Build[] = []
  private readonly createWorker: () => Worker
  /** Told once whether the module loads, and again only if a later worker can't load it. */
  private readonly onReady: (ready: boolean) => void

  constructor(createWorker: () => Worker, onReady: (ready: boolean) => void) {
    this.createWorker = createWorker
    this.onReady = onReady
    this.start()
  }

  /** Build a bin. The pockets' vertex arrays move to the worker: `binParams` is spent. */
  build(binParams: CSGBinParams): Promise<BakePocketsResult> {
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error('No geometry worker'))
      this.waiting.push({ id: crypto.randomUUID(), binParams, resolve, reject })
      this.next()
    })
  }

  dispose(): void {
    this.stop('Worker terminated')
  }

  private start(): void {
    const worker = this.createWorker()
    this.worker = worker
    this.loaded = false
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.receive(event.data)
    // The worker itself ended, with nothing said about the build it was on.
    worker.onerror = (event) => {
      const reason = event.message || 'The geometry worker stopped'
      if (this.loaded) this.fail(reason)
      else this.giveUp(reason)
    }
    worker.postMessage({ type: 'init' } satisfies WorkerRequest)
  }

  private receive(msg: WorkerResponse): void {
    if (msg.type === 'init') {
      if (!msg.success) return this.giveUp(msg.error ?? 'Failed to load the geometry module')
      this.loaded = true
      this.onReady(true)
      this.next()
      return
    }
    if (!this.current || msg.id !== this.current.id) return
    if (msg.type === 'error') return this.fail(msg.error)
    const { resolve } = this.current
    this.current = null
    const { positions, indices, normals, colors, solidVertices, warnings } = msg
    resolve({ positions, indices, normals, colors, solidVertices, warnings })
    this.next()
  }

  private next(): void {
    if (!this.worker || !this.loaded || this.current) return
    const build = this.waiting.shift()
    if (!build) return
    this.current = build
    const { id, binParams } = build
    // Moved to the worker, not copied: a pattern can add thousands of pockets. The params are
    // built for this build alone, and no one reads them after.
    const buffers = new Set(binParams.pockets.map((pocket) => pocket.vertices.buffer))
    this.worker.postMessage({ type: 'bake-pockets', id, binParams } satisfies WorkerRequest, {
      transfer: [...buffers]
    })
  }

  /** The build under way failed: go on with the rest in a new worker. */
  private fail(reason: string): void {
    const failed = this.current
    this.current = null
    this.worker?.terminate()
    this.start()
    failed?.reject(new Error(reason))
  }

  /** The module doesn't load, so another worker would do no better. */
  private giveUp(reason: string): void {
    this.stop(reason)
    this.onReady(false)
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
