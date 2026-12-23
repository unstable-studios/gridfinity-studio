import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SvgWorkerMessage } from '../../workers/svg-import.worker'
import { READING_LIMIT_MS, readSvgInWorker } from '../read-svg-in-worker'
import type { SvgReading } from '../svg-drawing'

/** A worker that does only what a test has it do. */
class FakeWorker {
  static latest: FakeWorker
  onmessage: ((event: { data: SvgWorkerMessage }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  readonly postMessage = vi.fn()
  readonly terminate = vi.fn()

  constructor() {
    FakeWorker.latest = this
  }

  sends(data: SvgWorkerMessage): void {
    this.onmessage?.({ data })
  }
}

const READING: SvgReading = { ok: false, problem: 'not-svg' }

describe('readSvgInWorker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Starts reading: the worker, and what has come of it so far. */
  function start(controller = new AbortController()): { worker: FakeWorker; settled: unknown[] } {
    const settled: unknown[] = []
    readSvgInWorker('<svg/>', controller.signal).then(
      (reading) => settled.push(reading),
      (error: unknown) => settled.push(error)
    )
    return { worker: FakeWorker.latest, settled }
  }

  it('ends a worker that never finishes, and says the file is too complex', async () => {
    const { worker, settled } = start()
    worker.sends({ type: 'started' })
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS - 1)
    expect(settled).toEqual([])
    expect(worker.terminate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toEqual([{ ok: false, problem: 'too-complex' }])
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('counts from when the worker starts on the file', async () => {
    const { worker, settled } = start()
    expect(worker.postMessage).toHaveBeenCalledWith('<svg/>')
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS * 3)
    worker.sends({ type: 'started' })
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS - 1)
    expect(settled).toEqual([])
    worker.sends({ type: 'read', reading: READING })
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toEqual([READING])
  })

  it('ends the worker once it has read the file, and leaves no timer', async () => {
    const { worker, settled } = start()
    worker.sends({ type: 'started' })
    worker.sends({ type: 'read', reading: READING })
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toEqual([READING])
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ends the worker when it is canceled, whether or not it has started', async () => {
    for (const started of [false, true]) {
      const controller = new AbortController()
      const { worker, settled } = start(controller)
      if (started) worker.sends({ type: 'started' })
      controller.abort()
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toEqual([controller.signal.reason])
      expect(worker.terminate).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('starts no worker for an import that is already canceled', async () => {
    const before = FakeWorker.latest
    const controller = new AbortController()
    controller.abort()
    await expect(readSvgInWorker('<svg/>', controller.signal)).rejects.toBe(
      controller.signal.reason
    )
    expect(FakeWorker.latest).toBe(before)
  })

  it('fails, and ends the worker, when something in it goes wrong', async () => {
    const { worker, settled } = start()
    worker.sends({ type: 'started' })
    worker.onerror?.({ message: 'Uncaught RangeError: Invalid array length' })
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toEqual([new Error('Uncaught RangeError: Invalid array length')])
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
