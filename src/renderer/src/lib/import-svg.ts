/**
 * Puts the outlines read from an SVG file on the canvas, as path shapes. Each is a pocket in
 * the bin its center is in, as one dropped there would be.
 */
import { canHoldPockets } from '@/layout-engine/bin-contents'
import { findContainingBinGroup } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup } from '@/layout-engine/types'
import type { LayoutGroup, SvgPathShape } from '@/layout-engine/types'
import type { SvgFile } from '../../../shared/types/import'
import { DEFAULT_CLEARANCE } from './bin-params'
import { fileName } from './file-errors'
import { MAX_NAME_LENGTH, nameToStore, storedName } from './item-name'
import { refusesNewPockets } from './pattern-edits'
import { finishFields } from './pending-commits'
import {
  dismissImporting,
  notifyImported,
  notifyImporting,
  notifyPocketsRefused,
  notifySvgNotImported
} from './project-notices'
import { readSvgInWorker } from './read-svg-in-worker'
import { shapeTypeLabel } from './shape-labels'
import { SHAPE_STYLE } from './shape-style'
import type { SvgDrawing, SvgReading } from './svg-drawing'

interface Point {
  x: number
  y: number
}

/** "wrench" for the only outline of wrench.svg, "wrench 1" and so on for several. */
export function outlineNames(path: string, count: number): string[] {
  const name =
    nameToStore(fileName(path).replace(/\.svg$/i, ''), undefined) ?? shapeTypeLabel('svgPath')
  if (count === 1) return [name]
  return Array.from({ length: count }, (_, i) => {
    const suffix = ` ${i + 1}`
    const short = Array.from(name).slice(0, MAX_NAME_LENGTH - suffix.length)
    return short.join('').trimEnd() + suffix
  })
}

/** A file read sooner than this comes in without a notice that it is being read. */
const NOTICE_AFTER_MS = 300

/**
 * Read `file` and add its outlines, arranged as they are drawn, with the middle of the drawing
 * at the center of the one bin selected, or else at `viewCenter`. They are one step to undo.
 * Says what came of it. False when nothing was added.
 *
 * The window can be used meanwhile. `controller` stops the import, as Cancel in its notice does.
 */
export async function importSvg(
  engine: LayoutEngine,
  file: SvgFile,
  viewCenter: Point,
  controller: AbortController
): Promise<boolean> {
  const name = fileName(file.path)
  const notice = setTimeout(() => notifyImporting(name, () => controller.abort()), NOTICE_AFTER_MS)
  try {
    const reading = await readSvgInWorker(file.text, controller.signal)
    if (controller.signal.aborted) return false
    return place(engine, reading, file.path, viewCenter)
  } catch (error) {
    if (controller.signal.aborted) return false
    console.error(error)
    notifySvgNotImported(name, 'unexpected')
    return false
  } finally {
    clearTimeout(notice)
    dismissImporting()
  }
}

function place(
  engine: LayoutEngine,
  reading: SvgReading,
  path: string,
  viewCenter: Point
): boolean {
  const name = fileName(path)
  if (!reading.ok) {
    notifySvgNotImported(name, reading.problem)
    return false
  }
  const { drawing } = reading
  if (drawing.outlines.length === 0) {
    notifySvgNotImported(name, 'no-outlines', drawing)
    return false
  }
  if (!placeDrawing(engine, drawing, path, viewCenter)) return false
  notifyImported(name, drawing)
  return true
}

/** The center of the bin that is selected, when only that is. */
function selectedBinCenter(engine: LayoutEngine): Point | null {
  const ids = engine.getSelectedIds()
  const bin = ids.length === 1 ? engine.getGroup(ids[0]) : undefined
  // A bin's x and y are its lower-left corner, and y grows downward.
  return bin && isBinGroup(bin) ? { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 } : null
}

interface PlacedOutline {
  shape: SvgPathShape
  bin: LayoutGroup | null
}

/**
 * The outlines as they would be added to the layout as it is now. Null, with a notice, when a bin
 * or the pocket limit refuses any of them.
 */
function placeOutlines(
  engine: LayoutEngine,
  drawing: SvgDrawing,
  path: string,
  viewCenter: Point
): PlacedOutline[] | null {
  const center = selectedBinCenter(engine) ?? viewCenter
  const names = outlineNames(path, drawing.outlines.length)
  const placed: PlacedOutline[] = []
  for (const [i, { pathData, fillRule, x, y }] of drawing.outlines.entries()) {
    const at = { x: center.x + x, y: center.y + y }
    const bin = findContainingBinGroup(engine.getAllGroups(), at.x, at.y)
    if (bin && !canHoldPockets(bin)) {
      notifyPocketsRefused(storedName(bin.metadata) ?? 'the bin', false)
      return null
    }
    const shape: SvgPathShape = {
      ...SHAPE_STYLE,
      ...at,
      id: crypto.randomUUID(),
      type: 'svgPath',
      pathData,
      ...(fillRule && { fillRule }),
      groupId: null,
      metadata: { name: names[i], ...(bin && { pocket: { clearance: DEFAULT_CLEARANCE } }) }
    }
    placed.push({ shape, bin })
  }
  const added = placed.map(({ shape, bin }) => ({ id: shape.id, groupId: bin?.id ?? null }))
  return refusesNewPockets(engine, added) ? null : placed
}

/** False, with a notice, when any of it is refused: then none is added. */
function placeDrawing(
  engine: LayoutEngine,
  drawing: SvgDrawing,
  path: string,
  viewCenter: Point
): boolean {
  // The file was being read. Something can have been picked up since, or typed in a field. The
  // field goes away when the outlines are selected, so the edit is finished before they are added.
  // An import that is refused selects nothing, and leaves the field to be typed in.
  engine.callOffDrag()
  if (!placeOutlines(engine, drawing, path, viewCenter)) return false
  finishFields({ inDialogs: false })
  // The edit can have moved the bin, or taken away the room.
  const placed = placeOutlines(engine, drawing, path, viewCenter)
  if (!placed) return false

  // The outlines are selected once they are in, which they can't be in baseplate mode.
  engine.setBaseplateMode(false)
  engine.batch(() => {
    for (const { shape, bin } of placed) {
      // Added loose at its place on the canvas: `addToGroup` measures it from its bin.
      engine.addShape(shape)
      if (bin) engine.addToGroup(shape.id, bin.id)
    }
  })
  engine.select(placed.map(({ shape }) => shape.id))
  return true
}
