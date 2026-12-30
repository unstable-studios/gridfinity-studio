import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CSGBinParams, WorkerRequest, WorkerResponse } from '../../../../shared/types/worker'
import { BuildCrash } from '../build-crash'
import { GeometryBuilds } from '../geometry-builds'

/** Stands in for the geometry worker: keeps what it was sent, and answers when told to. */
class FakeWorker {
  onmessage: ((event: { data: WorkerResponse }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  sent: WorkerRequest[] = []
  /** The bins it can't be sent, as when there is no memory for the message. */
  static refused = new Set<string>()
  ended = false
  postMessage(message: WorkerRequest): void {
    if (message.type === 'bake-pockets' && FakeWorker.refused.has(message.binParams.name ?? '')) {
      throw new Error('Data cannot be cloned, out of memory.')
    }
    this.sent.push(message)
  }
  terminate(): void {
    this.ended = true
  }
  say(data: WorkerResponse): void {
    this.onmessage?.({ data })
  }
  load(success = true): void {
    this.say({ type: 'init', success })
  }
  /** The names of the bins it was asked to build. */
  names(): Array<string | undefined> {
    return this.sent.flatMap((m) => (m.type === 'bake-pockets' ? [m.binParams.name] : []))
  }
  private lastId(): string {
    const last = this.sent.at(-1)
    return last?.type === 'bake-pockets' ? last.id : ''
  }
  finish(): void {
    const none = new Float32Array(0)
    const indices = new Uint32Array(0)
    const mesh = { positions: none, normals: none, colors: none, indices, solidVertices: indices }
    this.say({ type: 'baked', id: this.lastId(), warnings: [], ...mesh })
  }
  failBuild(crashed = true): void {
    this.say({ type: 'error', id: this.lastId(), error: 'memory access out of bounds', crashed })
  }
}

const bin = (name: string): CSGBinParams => ({ name, pockets: [] }) as unknown as CSGBinParams

describe('GeometryBuilds', () => {
  let workers: FakeWorker[]
  let builds: GeometryBuilds
  const ready = vi.fn()
  const results: string[] = []
  /** Those whose own build crashed. */
  const crashed: string[] = []
  const build = (name: string): void => {
    void builds.build({ type: 'bake-pockets', binParams: bin(name) }).then(
      () => results.push(`${name} built`),
      (reason: unknown) => {
        results.push(`${name} failed`)
        if (reason instanceof BuildCrash) crashed.push(name)
      }
    )
  }
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

  beforeEach(() => {
    workers = []
    FakeWorker.refused.clear()
    results.length = 0
    crashed.length = 0
    ready.mockClear()
    builds = new GeometryBuilds(() => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker as unknown as Worker
    }, ready)
  })
  afterEach(() => builds.dispose())

  it('sends one bin at a time, in order', () => {
    build('a')
    build('b')
    expect(workers[0].names()).toEqual([])
    workers[0].load()
    expect(workers[0].names()).toEqual(['a'])
    workers[0].finish()
    expect(workers[0].names()).toEqual(['a', 'b'])
    expect(workers).toHaveLength(1)
  })

  it.each([
    ['a build that fails', (worker: FakeWorker) => worker.failBuild()],
    ['a worker that stops', (worker: FakeWorker) => worker.onerror?.({ message: '' })]
  ])('goes on with the next bin in a new worker after %s', async (_, breakIt) => {
    workers[0].load()
    for (const name of ['a', 'b', 'c']) build(name)
    breakIt(workers[0])
    expect(workers[0].ended).toBe(true)
    expect(workers).toHaveLength(2)

    workers[1].load()
    workers[1].finish()
    workers[1].finish()
    await settle()
    expect(results).toEqual(['a failed', 'b built', 'c built'])
    expect(workers[1].names(), 'the bin that failed is not tried again').toEqual(['b', 'c'])
    expect(workers).toHaveLength(2)
    // Bins are asked for again whenever this changes, the one that failed too.
    expect(ready.mock.calls.every(([isReady]) => isReady === true)).toBe(true)
  })

  it('fails a build that can’t be sent, and goes on with the next in the same worker', async () => {
    for (const name of ['b', 'c', 'e']) FakeWorker.refused.add(name)
    // Sent when it is asked for, and when the one before it is done.
    workers[0].load()
    for (const name of ['a', 'b', 'c', 'd']) build(name)
    workers[0].finish()
    await settle()
    expect(results).toEqual(['a built', 'b failed', 'c failed'])
    expect(workers[0].names()).toEqual(['a', 'd'])
    workers[0].finish()
    build('e')
    build('f')
    workers[0].finish()
    await settle()
    expect(results.slice(3)).toEqual(['d built', 'e failed', 'f built'])
    expect(workers).toHaveLength(1)
    expect(crashed, 'nothing is said of its copies').toEqual([])
  })

  it('tries a new worker at the next build when a replacement does not load', async () => {
    workers[0].load()
    for (const name of ['a', 'b']) build(name)
    workers[0].failBuild()
    workers[1].load(false)
    await settle()
    expect(results).toEqual(['a failed', 'b failed'])
    expect(crashed, 'the other was never tried').toEqual(['a'])
    expect(workers, 'not before').toHaveLength(2)
    expect(ready).not.toHaveBeenCalledWith(false)

    build('b')
    workers[2].load()
    workers[2].finish()
    await settle()
    expect(results.at(-1)).toBe('b built')
  })

  it('says whether a build crashed or was called off', async () => {
    workers[0].load()
    for (const name of ['a', 'b', 'c']) build(name)
    workers[0].failBuild(false)
    workers[1].load()
    workers[1].failBuild()
    workers[2].load()
    workers[2].onerror?.({ message: '' })
    await settle()
    expect(results).toEqual(['a failed', 'b failed', 'c failed'])
    expect(crashed).toEqual(['b', 'c'])
  })

  it('takes nothing from a worker that was replaced', async () => {
    workers[0].load()
    for (const name of ['a', 'b']) build(name)
    workers[0].failBuild()
    workers[0].onerror?.({ message: 'late' })
    workers[0].load(false)
    expect(workers).toHaveLength(2)
    workers[1].load()
    workers[1].finish()
    await settle()
    expect(results).toEqual(['a failed', 'b built'])
  })

  it('fails what is left when the app is done with it', async () => {
    workers[0].load()
    for (const name of ['a', 'b']) build(name)
    builds.dispose()
    build('c')
    await settle()
    expect(results).toEqual(['a failed', 'b failed', 'c failed'])
    expect(workers).toHaveLength(1)
  })

  it('stops when the module does not load, instead of starting workers for ever', async () => {
    build('a')
    workers[0].load(false)
    build('b')
    await settle()
    expect(results).toEqual(['a failed', 'b failed'])
    expect(workers).toHaveLength(1)
    expect(ready).toHaveBeenLastCalledWith(false)
  })
})
