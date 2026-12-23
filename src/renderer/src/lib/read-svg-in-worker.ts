import type { SvgWorkerMessage } from '../workers/svg-import.worker'
import type { SvgReading } from './svg-drawing'

/** How long reading a file can take, from when the worker starts on it. */
export const READING_LIMIT_MS = 5_000

/**
 * Read an SVG file in a worker of its own, which ends with it. One that takes longer than
 * `READING_LIMIT_MS` is stopped and is too complex. Rejects when `signal` stops it, or when
 * something goes wrong that was not foreseen.
 */
export function readSvgInWorker(text: string, signal: AbortSignal): Promise<SvgReading> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason as Error)
    const worker = new Worker(new URL('../workers/svg-import.worker.ts', import.meta.url), {
      type: 'module'
    })
    let limit: ReturnType<typeof setTimeout> | undefined
    const end = (): void => {
      clearTimeout(limit)
      signal.removeEventListener('abort', stop)
      worker.terminate()
    }
    const stop = (): void => {
      end()
      reject(signal.reason as Error)
    }
    signal.addEventListener('abort', stop)
    worker.onmessage = ({ data }: MessageEvent<SvgWorkerMessage>) => {
      if (data.type === 'started') {
        limit = setTimeout(() => {
          end()
          resolve({ ok: false, problem: 'too-complex' })
        }, READING_LIMIT_MS)
      } else {
        end()
        resolve(data.reading)
      }
    }
    worker.onerror = (event) => {
      end()
      reject(new Error(event.message || 'The SVG reader could not be started'))
    }
    worker.postMessage(text)
  })
}
