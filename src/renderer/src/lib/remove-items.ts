import type { LayoutEngine } from '@/layout-engine'
import { DRAWER_ID } from '../../../shared/baseplates'
import { patternRoot } from '../../../shared/patterns'
import { flushPendingCommits } from './pending-commits'

/**
 * Remove bins, shapes, patterns, baseplates and the drawer as one undo step. A bin goes with
 * everything in it: removing only the bin would leave its shapes lying on the canvas. A
 * pattern, at any level, goes with its root source and so with every pattern around it (spec
 * 015). What stands on a baseplate stays when it goes, and so do the baseplates when the drawer
 * does (spec 014).
 */
export function removeItems(engine: LayoutEngine, ids: string[]): void {
  const doomed = new Set(ids)
  if (doomed.size === 0) return
  engine.callOffDrag()
  // A change still in progress is a step of its own, and has to be recorded while its item is there.
  flushPendingCommits()
  const shapes = engine.getAllShapes()
  const layout = { shapes, groups: engine.getAllGroups(), patterns: engine.getPatterns() }
  for (const pattern of layout.patterns) {
    if (!doomed.has(pattern.id)) continue
    const root = patternRoot(pattern, layout)
    if (root) doomed.add(root.id)
  }
  engine.clearSelection()
  engine.batch(() => {
    for (const shape of shapes) {
      const inDoomedBin = shape.groupId !== null && doomed.has(shape.groupId)
      if (inDoomedBin || doomed.has(shape.id)) engine.removeShape(shape.id)
    }
    for (const id of doomed) {
      if (id === DRAWER_ID) engine.setDrawer(null)
      else if (engine.getGroup(id)) engine.removeGroup(id)
      else engine.removeBaseplate(id)
    }
  })
}
