import type { LayoutSnapshotData, ProjectData } from '../../../shared/types/project'

/** The parts of a layout that every project has from the start. */
const SETUP: ReadonlySet<string> = new Set<keyof LayoutSnapshotData>(['version', 'gridConfig'])

/**
 * Whether there is anything in a layout. Every part but its setup counts, so a new kind of
 * item does without being named here.
 */
export function layoutHasItems(layout: LayoutSnapshotData): boolean {
  return Object.entries(layout).some(
    ([part, value]) =>
      !SETUP.has(part) && (Array.isArray(value) ? value.length > 0 : value !== undefined)
  )
}

/**
 * Whether closing or replacing the project would lose work. One that has never been saved and
 * has nothing in it has nothing to lose, even though it counts as unsaved.
 */
export function hasUnsavedWork(state: {
  project: ProjectData | null
  filePath: string | null
  isModified: boolean
}): boolean {
  const { project, filePath, isModified } = state
  if (!project || !isModified) return false
  return filePath !== null || layoutHasItems(project.layoutSnapshot)
}
