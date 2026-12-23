/**
 * @vitest-environment jsdom
 *
 * Putting an SVG file's outlines on the canvas, through the real canvas engine.
 */
import 'vitest-canvas-mock'

globalThis.ResizeObserver = class ResizeObserver {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { importSvg, outlineNames } from '../import-svg'
import { addBin } from '../new-bin'
import { notifyImported, notifyPocketsRefused, notifySvgNotImported } from '../project-notices'
import { createEmptyProject, DEFAULT_NEW_BIN } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'

vi.mock('../project-notices', () => ({
  notifyImported: vi.fn(),
  notifyPocketLimit: vi.fn(),
  notifyPocketsRefused: vi.fn(),
  notifySvgNotImported: vi.fn()
}))

const U = 42
const VIEW = { x: 300, y: 200 }

const file = (body: string): { path: string; text: string } => ({
  path: '/drawings/wrench.svg',
  text: `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${body}</svg>`
})

/** Two squares 10 wide, centers 30 apart. */
const PAIR = '<rect width="10" height="10"/><rect x="30" width="10" height="10"/>'

describe('importSvg', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement

  beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it('adds the outlines loose in the middle of the view, as one change, and selects them', () => {
    const batches = vi.spyOn(engine, 'batch')
    expect(importSvg(engine, file(PAIR), VIEW)).toBe(true)
    const shapes = engine.getAllShapes()
    expect(shapes.map(({ x, y }) => [x, y])).toEqual([
      [285, 200],
      [315, 200]
    ])
    expect(shapes.every((shape) => shape.type === 'svgPath' && shape.groupId === null)).toBe(true)
    expect(shapes.map((shape) => shape.metadata)).toEqual([
      { name: 'wrench 1' },
      { name: 'wrench 2' }
    ])
    expect(engine.getSelectedIds()).toEqual(shapes.map((shape) => shape.id))
    expect(batches).toHaveBeenCalledTimes(1)
    expect(notifyImported).toHaveBeenCalledWith(
      'wrench.svg',
      expect.objectContaining({ width: 40, height: 10 })
    )
  })

  it('puts them in the middle of the bin selected, as pockets', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    engine.select([binId])
    expect(importSvg(engine, file(PAIR), VIEW)).toBe(true)
    const shapes = engine.getAllShapes()
    // Measured from the center of the bin.
    expect(shapes.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [-15, 0],
      [15, 0]
    ])
    expect(shapes.every((shape) => shape.groupId === binId)).toBe(true)
    expect(shapes[0].metadata).toEqual({ name: 'wrench 1', pocket: { clearance: 0.25 } })
  })

  it('adds nothing when any of it would be in a hollow bin', () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    const { metadata } = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...metadata, hollow: true, name: 'Tray' } })
    engine.select([binId])
    expect(importSvg(engine, file(PAIR), VIEW)).toBe(false)
    expect(engine.getAllShapes()).toEqual([])
    expect(notifyPocketsRefused).toHaveBeenCalledWith('Tray', false)
    expect(notifyImported).not.toHaveBeenCalled()
  })

  it('says why when there is nothing to add', () => {
    expect(importSvg(engine, file('<text>Hi</text>'), VIEW)).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith(
      'wrench.svg',
      'no-outlines',
      expect.objectContaining({ leftOut: { text: 1 } })
    )
    expect(importSvg(engine, { path: 'C:\\a\\b.svg', text: 'no' }, VIEW)).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith('b.svg', 'not-svg')
  })

  it('says so when something goes wrong that was not foreseen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(engine, 'batch').mockImplementation(() => {
      throw new RangeError('Maximum call stack size exceeded')
    })
    expect(importSvg(engine, file(PAIR), VIEW)).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith('wrench.svg', 'unexpected')
    expect(notifyImported).not.toHaveBeenCalled()
  })

  it('comes back the same from a saved project, resized and turned', () => {
    importSvg(
      engine,
      file('<path fill-rule="evenodd" d="M0 0h40v40h-40zM20 10a10 10 0 1 0 .1 0z"/>'),
      VIEW
    )
    const [shape] = engine.getAllShapes()
    const { id } = shape
    // As its handles leave it.
    engine.removeShape(id)
    engine.addShape({ ...shape, rotation: 30, scaleX: 2, scaleY: 0.5 })
    const project = { ...createEmptyProject(), layoutSnapshot: engine.toSnapshot() }
    const saved = JSON.parse(JSON.stringify(project)) as typeof project
    expect(validateProject(saved)).toEqual({ valid: true, errors: [] })

    const bounds = engine.getShapeBounds(id)
    engine.loadSnapshot(saved.layoutSnapshot)
    expect(engine.toSnapshot().shapes).toEqual(project.layoutSnapshot.shapes)
    expect(engine.getShape(id)).toMatchObject({ fillRule: 'evenodd', scaleX: 2, scaleY: 0.5 })
    expect(engine.getShapeBounds(id)).toEqual(bounds)
  })
})

describe('outlineNames', () => {
  it('names one outline after the file, and numbers several', () => {
    expect(outlineNames('/a/hex key.SVG', 1)).toEqual(['hex key'])
    expect(outlineNames('/a/hex key.svg', 2)).toEqual(['hex key 1', 'hex key 2'])
    expect(outlineNames('/a/.svg', 1)).toEqual(['Path'])
  })

  it('keeps within the longest name, the number included', () => {
    const names = outlineNames(`/a/${'x'.repeat(100)}.svg`, 12)
    expect(names[11]).toHaveLength(60)
    expect(names[11].endsWith('x 12')).toBe(true)
  })
})
