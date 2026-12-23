/** Reads a path shape's data once: the box around it is asked for on each move. */
import { parsePath, type PathCommand } from '../../../shared/svg-path'

const pathsByData = new Map<string, readonly PathCommand[]>()

/** At most this many paths are kept. */
const MAX_PATHS_KEPT = 1000

/** Empty when the data can't be read. */
export function readPath(data: string): readonly PathCommand[] {
  let path = pathsByData.get(data)
  if (path === undefined) {
    path = parsePath(data) ?? []
    if (pathsByData.size >= MAX_PATHS_KEPT) pathsByData.clear()
    pathsByData.set(data, path)
  }
  return path
}
