/**
 * Changing a bin's size, height or lip, from the sidebar or the right-click menu.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { storedName } from './item-name'
import { notifyBinMoved, notifyResizeBlocked } from './project-notices'
import { planResize } from './resize-plan'
import { BIN_LIMITS, limitBinUnits, type BinSizeKey } from '../../../shared/bin-limits'

/** What became of a change to a bin. */
export type BinChange =
  /** Nothing changed: there is no such bin, or it can't take the change. */
  | { kind: 'same' }
  /** The bin has the change, where it stood. */
  | { kind: 'changed' }
  /** The bin has the change, and went elsewhere to have room for its new size. `bin` is its name. */
  | { kind: 'moved'; bin: string }
  /** Nothing changed: no room nearby for the new size. `blocker` is the bin in the way. */
  | { kind: 'refused'; blocker: string }

/**
 * Apply `patch` to a bin, and say what became of it. No notice is shown: see `updateBin`.
 *
 * A change of width or depth resizes the bin on the canvas. Its lower-left corner stays
 * put, so it grows to the right and upward, unless another bin is in the way there: then it
 * goes to the nearest place the new size fits (see `planResize`), with its pockets. With no
 * room nearby nothing changes. Either way it is one change, so one step to undo.
 *
 * A size past the limit is brought back to it (`limitBinUnits`).
 */
export function changeBin(
  engine: LayoutEngine,
  binId: string,
  patch: Partial<BinMetadata>,
  baseUnit: number
): BinChange {
  const group = engine.getGroup(binId)
  if (!group || !isBinGroup(group)) return { kind: 'same' }

  const metadata: BinMetadata = { ...group.metadata, ...patch }
  for (const key of Object.keys(BIN_LIMITS) as BinSizeKey[]) {
    metadata[key] = limitBinUnits(key, metadata[key], group.metadata[key])
  }
  const groupPatch: Partial<LayoutGroup> = { metadata }
  let moved = false
  if (patch.widthUnits !== undefined || patch.depthUnits !== undefined) {
    const width = metadata.widthUnits * baseUnit
    const height = metadata.depthUnits * baseUnit
    const plan = planResize(group, width, height, engine.getAllGroups(), baseUnit)
    if (!plan.ok) {
      return { kind: 'refused', blocker: storedName(plan.blockedBy.metadata) ?? 'Another bin' }
    }
    Object.assign(groupPatch, { width, height })
    if (plan.moved) Object.assign(groupPatch, { x: plan.x, y: plan.y })
    moved = plan.moved
  }
  // The plan was made with the engine's own test for bins overlapping, so a resize goes through.
  // What the engine does refuse changes nothing, such as making a bin with pockets hollow.
  if (!engine.updateGroup(binId, groupPatch)) return { kind: 'same' }
  return moved ? { kind: 'moved', bin: storedName(metadata) ?? 'The bin' } : { kind: 'changed' }
}

/**
 * Apply `patch` to a bin as `changeBin` does, and say so if it had to move or could not be
 * done: a notice says the bin moved, or names the bin in the way.
 */
export function updateBin(
  engine: LayoutEngine,
  binId: string,
  patch: Partial<BinMetadata>,
  baseUnit: number
): void {
  const change = changeBin(engine, binId, patch, baseUnit)
  if (change.kind === 'moved') notifyBinMoved(change.bin)
  if (change.kind === 'refused') notifyResizeBlocked(change.blocker)
}
