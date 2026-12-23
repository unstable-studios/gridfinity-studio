/**
 * Reads one SVG file. It runs apart from the window, so a file that takes long can be stopped,
 * whatever is in it: see `lib/read-svg-in-worker.ts`. The XML parser is only in this bundle.
 */
import { readSvg, type SvgReading } from '../lib/svg-drawing'

export type SvgWorkerMessage = { type: 'started' } | { type: 'read'; reading: SvgReading }

const reply = (message: SvgWorkerMessage): void => postMessage(message)

addEventListener('message', ({ data }: MessageEvent<string>) => {
  reply({ type: 'started' })
  // Anything thrown reaches the window as the worker's `error` event.
  reply({ type: 'read', reading: readSvg(data) })
})
