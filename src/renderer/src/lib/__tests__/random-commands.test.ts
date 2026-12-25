/**
 * @vitest-environment jsdom
 *
 * Align, center, distribute, arrange in rows, X and Y, Move to bin, Take out of bin and Put in a
 * bin in random layouts (spec 016): which bin each pocket is in after them. Each layout comes from
 * its number, so one that fails can be run again on its own.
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { randomChoices, randomLayout } from '@/layout-engine/__tests__/random-layout'
import type { RandomChoices, RandomLayout, State } from '@/layout-engine/__tests__/random-layout'
import { arrangeTarget } from '@/layout-engine/arrange-target'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine/interface'
import { wholeBlocks } from '@/layout-engine/item-blocks'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { arrangeCommands, canRun, runArrangeCommand } from '../arrange-commands'
import { arrangeBinPockets } from '../arrange-pockets'
import { moveIntoBin, takeOutOfBins } from '../menu-actions'
import { positionAdjuster } from '../position-adjuster'
import { wrapSelection } from '../wrap-in-bins'

const LAYOUTS = 60
const COMMANDS = 6
const TOLERANCE = 0.25

describe('random commands', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement
  let random: RandomChoices
  let layout: RandomLayout

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = createLayoutEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  /** The pockets that aren't where they were. */
  const moved = (before: State, after: State): Set<string> =>
    new Set(
      layout.pockets.filter((id) => {
        const [from, to] = [before.at.get(id)!, after.at.get(id)!]
        return from.x !== to.x || from.y !== to.y
      })
    )

  /** What holds after every command that names no bin. */
  const checkBins = (before: State, what: string): void => {
    const { pockets, patternOf, itemGroupOf, pocketsIn, binAt, isHollow, isIn } = layout
    const after = layout.read()
    const goes = moved(before, after)
    for (const id of pockets) {
      if (itemGroupOf(id) !== null || patternOf.has(id)) continue
      const under = binAt(after.at.get(id)!)
      const goesTo = under && !isHollow(under) ? under.id : null
      expect(after.binOf.get(id), `${what}: ${id}`).toBe(
        goes.has(id) ? goesTo : before.binOf.get(id)
      )
    }
    for (const { id: itemGroup } of engine.getItemGroups()) {
      const members = pocketsIn(itemGroup)
      if (members.length === 0) continue
      const was = members.map((id) => before.binOf.get(id)!)
      const is = members.map((id) => after.binOf.get(id)!)
      const why = `${what}: the bins of ${members}`
      if (!members.some((id) => goes.has(id))) {
        expect(is, why).toEqual(was)
        continue
      }
      expect(is, why).toEqual(
        layout.expectedBins(members, before, after, { goes, byCenter: false })
      )
      // The same, in the words of the rule.
      const bin = engine.getGroup(was.find((id) => id !== null) ?? '')
      if (!bin) continue
      const stillIn = members.filter((id, i) => was[i] && isIn(bin, id, after.at.get(id)!))
      for (const id of stillIn) expect(after.binOf.get(id), `${why}, ${id}`).toBe(bin.id)
      if (stillIn.length > 0) expect([bin.id, null], why).toEqual(expect.arrayContaining(is))
    }
  }

  /** Select a bin, or pockets: whole groups, some of their members, or in one that is entered. */
  const choose = (): void => {
    const { bins, pockets, whole, itemGroupOf } = layout
    const { oneIn, pick, some } = random
    engine.clearSelection()
    if (oneIn(3)) {
      engine.select([pick(bins)])
      return
    }
    const grouped = pockets.filter((id) => itemGroupOf(id) !== null)
    if (grouped.length > 0 && oneIn(4)) {
      const entered = whole(pick(grouped))
      const members = engine.selectionFor(entered)
      engine.selectIds(members)
      engine.stepIn(entered)
      engine.selectIds(some(members, 4))
      return
    }
    const ids = some(pockets, 5).map(whole)
    engine.selectIds(oneIn(3) ? ids : [...new Set(ids.flatMap((id) => engine.selectionFor(id)))])
  }

  const arrange = (before: State): void => {
    const selected = engine.getSelectedIds()
    const target = arrangeTarget(engine, selected, TOLERANCE)
    const offered = arrangeCommands(target).filter(canRun)
    if (offered.length === 0) return
    const { id } = random.pick(offered)
    runArrangeCommand(engine, selected, id, TOLERANCE)
    checkBins(before, id)
    // Center is off when something would leave the bin.
    if (id.startsWith('align-center')) {
      for (const item of target!.cut?.items ?? []) {
        expect(engine.getShape(item.id)!.groupId, `${id} keeps ${item.id}`).toBe(
          target!.cut!.bin.id
        )
      }
    }
  }

  const inRows = (binId: string): void => {
    if (!arrangeBinPockets(engine, binId, random.oneIn(2), TOLERANCE)) return
    for (const { id: itemGroup } of engine.getItemGroups()) {
      const is = new Set(layout.pocketsIn(itemGroup).map((id) => engine.getShape(id)!.groupId))
      if (is.has(binId)) expect([...is], `all of ${itemGroup} is in the rows`).toEqual([binId])
    }
  }

  const typePosition = (before: State): void => {
    const { between, oneIn, pick } = random
    const blocks = wholeBlocks(engine, engine.getSelectedIds())
    if (blocks.length === 0) return
    const frame = pick(['canvas', 'bin'] as const)
    const adjuster = positionAdjuster(engine, () => ({ frame, point: 'center' }))
    const axis = pick(['x', 'y'] as const)
    // As when it is scrubbed: over other bins on the way.
    for (let i = 0; i < 3; i++) {
      adjuster.adjust(blocks, axis, between(-100, 380), oneIn(2) ? 'typed' : 'stepped')
    }
    adjuster.commit(axis)
    checkBins(before, `${axis} in the ${frame}`)
  }

  const toBin = (): void => {
    const { isHollow, isIn } = layout
    const blocks = wholeBlocks(engine, engine.getSelectedIds())
    const named = random.pick(engine.getAllGroups().filter((bin) => !isHollow(bin)))
    moveIntoBin(engine, blocks, named)
    const { at, binOf } = layout.read()
    for (const { shapeIds, isGroup } of blocks) {
      for (const id of shapeIds) {
        const goesTo = !isGroup || isIn(named, id, at.get(id)!) ? named.id : null
        expect(binOf.get(id), `${id} goes to ${named.id}`).toBe(goesTo)
      }
    }
  }

  const outOfBins = (): void => {
    const blocks = wholeBlocks(engine, engine.getSelectedIds())
    takeOutOfBins(engine, blocks, engine.getAllGroups())
    for (const id of blocks.flatMap(({ shapeIds }) => shapeIds)) {
      expect(engine.getShape(id)!.groupId, `${id} is out`).toBeNull()
    }
  }

  const inNewBins = (): void => {
    const there = new Set(engine.getAllGroups().map(({ id }) => id))
    const plan = wrapSelection(engine, engine.getSelectedIds(), DEFAULT_GRIDFINITY_CONFIG)
    for (const { members } of plan?.bins ?? []) {
      for (const { shapeIds } of members.map((member) => plan!.blocks[member])) {
        const is = new Set(shapeIds.map((id) => engine.getShape(id)!.groupId))
        expect(is.size, `${shapeIds} are in one bin`).toBe(1)
        expect(there.has([...is][0] ?? ''), `${shapeIds} are in a new bin`).toBe(false)
        expect([...is][0]).not.toBeNull()
      }
    }
  }

  it.each(Array.from({ length: LAYOUTS }, (_, i) => i))('keep every rule in layout %i', (seed) => {
    random = randomChoices(seed)
    layout = randomLayout(engine, random, !random.oneIn(4))
    let refused = false
    engine.on('shapesRefused', () => (refused = true))
    for (let i = 0; i < COMMANDS; i++) {
      choose()
      const before = layout.read()
      const selected = engine.getSelectedIds()
      const isBin = selected.length === 1 && engine.getGroup(selected[0]) !== undefined
      refused = false
      const run = isBin
        ? random.pick([arrange, () => inRows(selected[0])])
        : random.pick([arrange, arrange, typePosition, typePosition, toBin, outOfBins, inNewBins])
      try {
        run(before)
      } catch (error) {
        if (!refused) throw error
        // A hollow bin took nothing, and everything is where it was.
        expect(layout.read()).toEqual(before)
      }
    }
  })
})
