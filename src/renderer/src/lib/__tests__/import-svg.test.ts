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

import Konva from 'konva'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KonvaEngine } from '@/layout-engine/konva-engine'
import { importSvg, outlineNames } from '../import-svg'
import { addBin } from '../new-bin'
import { refusesNewPockets } from '../pattern-edits'
import { addPendingCommit, flushPendingCommits } from '../pending-commits'
import {
  dismissImporting,
  notifyImported,
  notifyImporting,
  notifyPocketsRefused,
  notifySvgNotImported
} from '../project-notices'
import { readSvgInWorker } from '../read-svg-in-worker'
import type { SvgReading } from '../svg-drawing'
import { readSvg } from './read-svg'
import type { SvgFile } from '../../../../shared/types/import'
import { createEmptyProject, DEFAULT_NEW_BIN } from '../../../../shared/types/project'
import { validateProject } from '../../../../shared/validation/project-validator'

vi.mock('../read-svg-in-worker', () => ({ readSvgInWorker: vi.fn() }))
vi.mock('../pattern-edits', async (original) => {
  const actual = await original<typeof import('../pattern-edits')>()
  return { ...actual, refusesNewPockets: vi.fn(actual.refusesNewPockets) }
})
vi.mock('../project-notices', () => ({
  dismissImporting: vi.fn(),
  notifyImported: vi.fn(),
  notifyImporting: vi.fn(),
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
    vi.mocked(readSvgInWorker).mockImplementation((text) => Promise.resolve(readSvg(text)))
    container = document.createElement('div')
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  const importFile = (svg: SvgFile, controller = new AbortController()): Promise<boolean> =>
    importSvg(engine, svg, VIEW, controller)

  it('adds the outlines loose in the middle of the view, as one change, and selects them', async () => {
    const batches = vi.spyOn(engine, 'batch')
    expect(await importFile(file(PAIR))).toBe(true)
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

  it('goes in the bin where it was before a drag that started while the file was read', async () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    engine.select([binId])
    const before = engine.getGroup(binId)!
    const importing = importFile(file(PAIR))
    const node = Konva.stages.at(-1)!.findOne((each: Konva.Node) => each.id() === binId)!
    node.startDrag()
    node.x(node.x() + 100)
    expect(await importing).toBe(true)
    expect(engine.getGroup(binId)).toMatchObject({ x: before.x, y: before.y })
    expect(engine.getAllShapes().map(({ x, y }) => [Math.round(x), Math.round(y) + 0])).toEqual([
      [-15, 0],
      [15, 0]
    ])
  })

  it('finishes a field changed while the file was read first, as a step of its own', async () => {
    const importing = importFile(file(PAIR))
    const count = (): number => engine.getAllShapes().length
    const done: Array<[string, number]> = []
    // One being typed in, which takes its text when it loses the keyboard, and one stepped.
    const input = container.appendChild(document.createElement('input'))
    input.addEventListener('blur', () => done.push(['typed', count()]))
    input.focus()
    addPendingCommit(() => done.push(['stepped', count()]))
    expect(await importing).toBe(true)
    expect(done).toEqual([
      ['typed', 0],
      ['stepped', 0]
    ])
    expect(count()).toBe(2)
  })

  it.each(['a hollow bin', 'the pocket limit'])(
    'leaves a field and its text alone when it is refused by %s',
    async (refusal) => {
      if (refusal === 'a hollow bin') {
        const id = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
        engine.updateGroup(id, { metadata: { ...engine.getGroup(id)!.metadata, hollow: true } })
        engine.select([id])
      } else {
        vi.mocked(refusesNewPockets).mockReturnValueOnce(true)
      }
      const importing = importFile(file(PAIR))
      const input = container.appendChild(document.createElement('input'))
      input.value = '1'
      const ended = vi.fn()
      input.addEventListener('blur', ended)
      input.focus()
      addPendingCommit(ended)
      expect(await importing).toBe(false)
      expect(ended).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(input)
      expect(input.value).toBe('1')
      flushPendingCommits()
    }
  )

  it('goes in the bin where the field finished first puts it', async () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    engine.select([binId])
    const { x } = engine.getGroup(binId)!
    const importing = importFile(file(PAIR))
    addPendingCommit(() => engine.updateGroup(binId, { x: x + 2 * U }))
    expect(await importing).toBe(true)
    const shapes = engine.getAllShapes()
    // Measured from the center of the bin.
    expect(shapes.map((shape) => [Math.round(shape.x), shape.groupId])).toEqual([
      [-15, binId],
      [15, binId]
    ])
  })

  it('adds nothing when the field finished first leaves no room for it', async () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    engine.select([binId])
    const { metadata } = engine.getGroup(binId)!
    const importing = importFile(file(PAIR))
    addPendingCommit(() =>
      engine.updateGroup(binId, { metadata: { ...metadata, hollow: true, name: 'Tray' } })
    )
    expect(await importing).toBe(false)
    expect(notifyPocketsRefused).toHaveBeenCalledWith('Tray', false)
    expect(engine.getAllShapes()).toEqual([])
  })

  it('leaves the keyboard in the field of a dialog opened while the file was read', async () => {
    const importing = importFile(file(PAIR))
    const dialog = container.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    const input = dialog.appendChild(document.createElement('input'))
    input.focus()
    expect(await importing).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('leaves baseplate mode to select the outlines, but only once there are some', async () => {
    engine.setBaseplateMode(true)
    const switched = vi.fn()
    engine.on('baseplateModeChanged', switched)
    expect(await importFile(file('<text>M20</text>'))).toBe(false)
    expect(switched).not.toHaveBeenCalled()
    expect(engine.getBaseplateMode()).toBe(true)
    expect(await importFile(file(PAIR))).toBe(true)
    // By selecting them: `select` is what ends the work, so the import asks for nothing else.
    expect(switched.mock.calls).toEqual([[{ on: false }]])
    expect(engine.getBaseplateMode()).toBe(false)
    expect(engine.getSelectedIds()).toEqual(engine.getAllShapes().map((shape) => shape.id))
  })

  it('puts them in the middle of the bin selected, as pockets', async () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    engine.select([binId])
    expect(await importFile(file(PAIR))).toBe(true)
    const shapes = engine.getAllShapes()
    // Measured from the center of the bin.
    expect(shapes.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [-15, 0],
      [15, 0]
    ])
    expect(shapes.every((shape) => shape.groupId === binId)).toBe(true)
    expect(shapes[0].metadata).toEqual({ name: 'wrench 1', pocket: { clearance: 0.25 } })
  })

  it('adds nothing when any of it would be in a hollow bin', async () => {
    const binId = addBin(engine, { x: 0, y: 0, widthUnits: 2, depthUnits: 1 }, U, DEFAULT_NEW_BIN)
    const { metadata } = engine.getGroup(binId)!
    engine.updateGroup(binId, { metadata: { ...metadata, hollow: true, name: 'Tray' } })
    engine.select([binId])
    expect(await importFile(file(PAIR))).toBe(false)
    expect(engine.getAllShapes()).toEqual([])
    expect(notifyPocketsRefused).toHaveBeenCalledWith('Tray', false)
    expect(notifyImported).not.toHaveBeenCalled()
  })

  it('says why when there is nothing to add', async () => {
    expect(await importFile(file('<text>Hi</text>'))).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith(
      'wrench.svg',
      'no-outlines',
      expect.objectContaining({ leftOut: { text: 1 } })
    )
    expect(await importFile({ path: 'C:\\a\\b.svg', text: 'no' })).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith('b.svg', 'not-svg')
  })

  it('says so when something goes wrong that was not foreseen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(engine, 'batch').mockImplementation(() => {
      throw new RangeError('Maximum call stack size exceeded')
    })
    expect(await importFile(file(PAIR))).toBe(false)
    expect(notifySvgNotImported).toHaveBeenCalledWith('wrench.svg', 'unexpected')
    expect(notifyImported).not.toHaveBeenCalled()
  })

  describe('while it is being read', () => {
    /** An import whose file is not read until `finish` is called. */
    function start(): {
      controller: AbortController
      finish: (reading: SvgReading) => void
      imported: Promise<boolean>
    } {
      let finish!: (reading: SvgReading) => void
      vi.mocked(readSvgInWorker).mockReturnValue(new Promise((resolve) => (finish = resolve)))
      const controller = new AbortController()
      return { controller, finish, imported: importFile(file(PAIR), controller) }
    }

    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('says so once it takes a while, and stops saying so when it is done', async () => {
      const { finish, imported } = start()
      await vi.advanceTimersByTimeAsync(299)
      expect(notifyImporting).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(notifyImporting).toHaveBeenCalledWith('wrench.svg', expect.any(Function))
      expect(dismissImporting).not.toHaveBeenCalled()
      finish(readSvg(file(PAIR).text))
      expect(await imported).toBe(true)
      expect(dismissImporting).toHaveBeenCalledTimes(1)
    })

    it('says nothing of one that is quick', async () => {
      const { finish, imported } = start()
      finish(readSvg(file(PAIR).text))
      expect(await imported).toBe(true)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(notifyImporting).not.toHaveBeenCalled()
    })

    it('adds nothing and says nothing more when it is canceled', async () => {
      const { controller, finish, imported } = start()
      await vi.advanceTimersByTimeAsync(300)
      const [, cancel] = vi.mocked(notifyImporting).mock.calls[0]
      cancel()
      expect(controller.signal.aborted).toBe(true)
      // Even when it was read by then.
      finish(readSvg(file(PAIR).text))
      expect(await imported).toBe(false)
      expect(engine.getAllShapes()).toEqual([])
      expect(dismissImporting).toHaveBeenCalledTimes(1)
      expect(notifyImported).not.toHaveBeenCalled()
      expect(notifySvgNotImported).not.toHaveBeenCalled()
    })

    it('says why when it is stopped for taking too long', async () => {
      const { finish, imported } = start()
      finish({ ok: false, problem: 'too-complex' })
      expect(await imported).toBe(false)
      expect(notifySvgNotImported).toHaveBeenCalledWith('wrench.svg', 'too-complex')
    })
  })

  it('comes back the same from a saved project, resized and turned', async () => {
    await importFile(
      file('<path fill-rule="evenodd" d="M0 0h40v40h-40zM20 10a10 10 0 1 0 .1 0z"/>')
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
