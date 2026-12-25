import type { ManifoldModule } from './bin-csg-builder'
// Imported as a URL so Vite emits a hashed asset (manifold-XXXX.wasm) and
// returns its URL — works in both dev (HTTP) and Electron production
// (file:// protocol). A bare `/manifold.wasm` fails in production because
// `self.location.origin` is empty under file://, leaving the path resolved
// against filesystem root.
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url'

/** Manifold, ready to use. Only for workers: it is large, and what it does takes a while. */
export async function loadManifold(): Promise<ManifoldModule> {
  const Module = (await import('manifold-3d')).default
  const M = await Module({ locateFile: () => manifoldWasmUrl })
  M.setup()
  return M
}
