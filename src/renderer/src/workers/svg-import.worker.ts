/**
 * Reads one SVG file. It runs apart from the window, so a file that takes long can be stopped,
 * whatever is in it: see `lib/read-svg-in-worker.ts`. The XML parser is only in this bundle.
 */
import { cutOutWith } from '../lib/cut-out'
import { loadManifold } from '../lib/load-manifold'
import { readSvg, type SvgReading } from '../lib/svg-drawing'

export type SvgWorkerMessage = { type: 'started' } | { type: 'read'; reading: SvgReading }

const reply = (message: SvgWorkerMessage): void => postMessage(message)

async function read(text: string): Promise<void> {
  // Not part of the time a file can take.
  const cutOut = cutOutWith(await loadManifold())
  reply({ type: 'started' })
  reply({ type: 'read', reading: readSvg(text, cutOut) })
}

addEventListener('message', ({ data }: MessageEvent<string>) => {
  // Reported, anything thrown reaches the window as the worker's `error` event.
  read(data).catch(reportError)
})
