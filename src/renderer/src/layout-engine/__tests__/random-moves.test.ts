/**
 * @vitest-environment jsdom
 *
 * Random moves in random layouts of bins, pockets, patterns and item groups (spec 016): where
 * everything lands, which bin it is in then, and what is refused. Between them bins are resized
 * and made hollow or solid, also ones that are selected. Drags are Konva's own, driven by the
 * mouse. Each layout comes from its number, so one that fails can be run again on its own.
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
import Konva from 'konva'
import { KonvaEngine } from '../konva-engine'
import type { KonvaPatternRenderer } from '../konva-pattern-renderer'
import type { KonvaGroupRenderer } from '../konva-group-renderer'
import { overlap, randomChoices, randomLayout } from './random-layout'
import type { Drop, Everything, Point, RandomChoices, RandomLayout, State } from './random-layout'

const U = 42
const LAYOUTS = 100
const MOVES = 9

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  rendererMap: Map<string, KonvaGroupRenderer>
  patternRenderer: KonvaPatternRenderer
  transformer: Konva.Transformer
}

const STAYS = { x: 0, y: 0 }

/** How far something has gone. */
function gone(before: State, after: State, id: string): Point {
  const [from, to] = [before.at.get(id)!, after.at.get(id)!]
  return { x: to.x - from.x, y: to.y - from.y }
}

function wentBy(before: State, after: State, id: string, far: Point, why: string): void {
  const { x, y } = gone(before, after, id)
  expect(Math.hypot(x - far.x, y - far.y), `${id} ${why}: ${x}, ${y}`).toBeLessThan(1e-6)
}

describe('random moves', () => {
  let engine: KonvaEngine
  let container: HTMLDivElement
  let random: RandomChoices
  let layout: RandomLayout

  const internals = (): EngineInternals => engine as unknown as EngineInternals
  const node = (id: string): Konva.Node =>
    internals().konvaMap.get(id) ??
    internals().rendererMap.get(id)?.konvaGroup ??
    internals().patternRenderer.node(id)!

  /** Drag `grabbed` on the canvas, and return how far it had gone when it was let go of. */
  const drag = (grabbed: string, by: Point): Point => {
    const stage = Konva.stages.at(-1)!
    const start = node(grabbed).getAbsolutePosition()
    const mouse = (type: string, share: number): void => {
      const clientX = start.x + by.x * share * stage.scaleX()
      const clientY = start.y + by.y * share * stage.scaleY()
      window.dispatchEvent(new MouseEvent(type, { clientX, clientY }))
    }
    stage.setPointersPositions({ clientX: start.x, clientY: start.y })
    node(grabbed).startDrag()
    mouse('mousemove', 0.4)
    mouse('mousemove', 1)
    const end = node(grabbed).getAbsolutePosition()
    mouse('mouseup', 1)
    return { x: (end.x - start.x) / stage.scaleX(), y: (end.y - start.y) / stage.scaleY() }
  }

  /** What was selected, and which pockets of it have been in a bin selected with them. */
  interface Selection {
    ids: string[]
    inBins: Set<string>
    /** Whether it is of single members, in a group that was entered. */
    entered: boolean
  }

  /** The bin or pocket an id is of, a pattern's by its pocket. */
  const itemOf = (id: string): string =>
    layout.pockets.find((pocket) => layout.whole(pocket) === id) ?? id

  /** Select something. */
  const choose = (): Selection => {
    const { oneIn, pick, some } = random
    const { bins, pockets, whole, itemGroupOf, pocketsIn } = layout
    const groupedPockets = pockets.filter((id) => itemGroupOf(id) !== null)
    if (groupedPockets.length > 0 && oneIn(4)) {
      const entered = whole(pick(groupedPockets))
      engine.selectIds(engine.selectionFor(entered))
      engine.stepIn(entered)
      const chosen = some(pocketsIn(itemGroupOf(entered)), 3)
      const ids = chosen.map(whole)
      engine.select(ids)
      return { ids, inBins: new Set(), entered: true }
    }
    engine.clearSelection()
    const all = [...bins, ...pockets]
    const bin = pick(bins)
    const chosen = oneIn(4)
      ? all
      : oneIn(2)
        ? // As the selection box does around one bin.
          [bin, ...pockets.filter((id) => engine.getShape(id)!.groupId === bin)]
        : some(all, 5)
    // A pocket of a pattern can be selected too, in the sidebar.
    const ids = chosen.map((id) => (oneIn(5) ? id : whole(id)))
    engine.select(ids)
    const selection = { ids, inBins: new Set<string>(), entered: false }
    noteInBins(selection)
    return selection
  }

  const isInBinOf = ({ ids }: Selection, id: string): boolean =>
    ids.includes(engine.getShape(itemOf(id))?.groupId ?? '')
  const noteInBins = (selection: Selection): void => {
    for (const id of selection.ids) if (isInBinOf(selection, id)) selection.inBins.add(id)
  }

  /**
   * The bins and pockets a drag of `grabbed` takes along: what is selected, and the rest of its
   * groups. The handles are not on a pocket in a selected bin: it goes only while it is in one.
   */
  const takenAlong = (grabbed: string, selection: Selection): Set<string> => {
    const { bins, pockets, itemGroupOf } = layout
    const { ids, inBins, entered } = selection
    const selected = engine.getSelectedIds()
    for (const id of ids) if (!selected.includes(id)) expect([...inBins]).toContain(id)
    const going = ids.filter((id) => selected.includes(id) || isInBinOf(selection, id)).map(itemOf)
    const together = going.includes(itemOf(grabbed)) ? going : [itemOf(grabbed)]
    if (entered) return new Set(together)
    const all = [...bins, ...pockets]
    return new Set(
      together.flatMap((id) => {
        const itemGroup = itemGroupOf(id)
        return itemGroup === null ? [id] : all.filter((other) => itemGroupOf(other) === itemGroup)
      })
    )
  }

  /** Drag something selected, and say what went along, how far, and what may refuse it. */
  const dragOne = (before: Everything, selection: Selection): Omit<Move, 'refused'> => {
    const { pockets, patternOf } = layout
    const grabbed = random.pick(selection.ids)
    const goes = takenAlong(grabbed, selection)
    const selected = engine.getSelectedIds()
    const { between } = random
    const by = drag(grabbed, { x: between(-130, 130), y: between(-60, 60) })
    const alone = new Set(pockets.filter((id) => patternOf.has(id) && selected.includes(id)))
    const move = { goes, by, byCenter: true, alone }
    return { ...move, refusals: layout.refusals(before, move) }
  }

  /**
   * Resize a bin, or make it hollow or solid: nothing moves, and each pocket's bin follows. Often
   * one that is selected.
   */
  const changeBin = (before: Everything, selection: Selection | null): void => {
    const { bins, pockets, patternOf, itemGroupOf, pocketsIn, binAt, isHollow } = layout
    const { oneIn, pick } = random
    const selected = bins.filter((id) => selection?.ids.includes(id))
    const bin = engine.getGroup(pick(selected.length > 0 && !oneIn(3) ? selected : bins))!
    const others = before.bins.filter(({ id }) => id !== bin.id)
    let expected = before.binOf
    if (oneIn(3)) {
      const metadata = { ...bin.metadata!, hollow: !isHollow(bin) }
      const isHolding = [...before.binOf.values()].includes(bin.id)
      expect(engine.updateGroup(bin.id, { metadata })).toBe(isHollow(bin) || !isHolding)
    } else {
      const [widthUnits, depthUnits] = [pick([1, 2, 3]), pick([1, 2, 3])]
      const size = { width: widthUnits * U, height: depthUnits * U }
      const sized = { ...bin, ...size }
      const fits = !others.some((other) => overlap(sized, other))
      const metadata = { ...bin.metadata!, widthUnits, depthUnits }
      expect(engine.updateGroup(bin.id, { ...size, metadata }), 'has room').toBe(fits)
      // As the app does for a new size.
      if (oneIn(2)) engine.setGroupDecorations(bin.id, [])
      const isSame = bin.width === size.width && bin.height === size.height
      if (fits && !isSame) {
        // What it lets go of and what it takes in, each by its own center.
        const isInside = (id: string): boolean => binAt(before.at.get(id)!, [sized]) !== undefined
        const goes = new Set(
          pockets.filter((id) => {
            const was = before.binOf.get(id)
            return was === bin.id ? !isInside(id) : !was && !isHollow(bin) && isInside(id)
          })
        )
        expected = new Map(
          pockets.map((id) => {
            if (!goes.has(id)) return [id, before.binOf.get(id)!]
            const under = binAt(before.at.get(id)!, [sized, ...others])
            return [id, under && !isHollow(under) ? under.id : null]
          })
        )
        const after = layout.read()
        for (const { id } of engine.getItemGroups()) {
          const members = pocketsIn(id)
          if (!members.some((pocket) => goes.has(pocket))) continue
          const inBins = layout.expectedBins(members, before, after, { goes, byCenter: false })
          members.forEach((pocket, i) => expected.set(pocket, inBins[i]))
        }
      }
    }
    const after = layout.read()
    for (const id of [...bins, ...pockets]) wentBy(before, after, id, STAYS, 'was not moved')
    for (const id of pockets) {
      // One on its own goes by its copies, which has tests of its own.
      if (patternOf.has(id) && itemGroupOf(id) === null) continue
      expect(after.binOf.get(id), `the bin of ${id}`).toBe(expected.get(id))
    }
  }

  /** What was moved, and whether that was refused, and should have been. */
  interface Move extends Drop {
    refused: boolean
    refusals: Set<boolean>
  }

  const check = (before: State, move: Move): void => {
    const { bins, pockets, patternOf, itemGroupOf, pocketsIn, binAt, isHollow } = layout
    const { goes, by, refused, refusals } = move
    const after = layout.read()
    expect([...refusals], 'whether it is refused').toContain(refused)
    const went = (id: string, far: Point, why: string): void => wentBy(before, after, id, far, why)
    if (refused) {
      for (const id of [...bins, ...pockets]) went(id, STAYS, 'was put back')
      expect(after.binOf).toEqual(before.binOf)
      return
    }
    const goingBins = bins.filter((id) => goes.has(id))
    const byBins = goingBins.length > 0 ? gone(before, after, goingBins[0]) : STAYS
    for (const id of bins) went(id, goes.has(id) ? byBins : STAYS, 'keeps its distance')

    const movedGroups = new Set<string>()
    for (const id of pockets) {
      const [was, is] = [before.binOf.get(id)!, after.binOf.get(id)!]
      const itemGroup = itemGroupOf(id)
      const groupsBins = pocketsIn(itemGroup).map((other) => before.binOf.get(other)!)
      const withGroupsBin = groupsBins.some((bin) => goes.has(bin ?? ''))
      if (goes.has(was ?? '') || (goes.has(id) && withGroupsBin)) {
        went(id, byBins, 'goes with its bin')
        expect(is, `${id} is as it was in its bin`).toBe(was)
      } else if (goes.has(id)) {
        went(id, by, 'lands where it was let go of')
        if (itemGroup !== null) movedGroups.add(itemGroup)
        else if (!patternOf.has(id)) {
          const under = binAt(after.at.get(id)!)
          expect(is, `${id} is in the bin it is over`).toBe(
            under && !isHollow(under) ? under.id : null
          )
        }
      } else {
        went(id, STAYS, 'was not moved')
        // One in a group can go in another bin with it, below.
        if (itemGroup === null) expect(is, `${id} was not moved`).toBe(was)
      }
    }
    for (const { id } of engine.getItemGroups()) {
      const members = pocketsIn(id)
      const is = members.map((pocket) => after.binOf.get(pocket))
      const isMoved = movedGroups.has(id)
      expect(is, `the bins of ${members}`).toEqual(
        isMoved
          ? layout.expectedBins(members, before, after, move)
          : members.map((pocket) => before.binOf.get(pocket))
      )
    }
  }

  /** Move the pockets selected as a command does, or with the handles. */
  const command = (before: Everything): Omit<Move, 'refused'> => {
    const { between, oneIn, some } = random
    const { pockets, patternOf, itemGroupOf, pocketsIn } = layout
    const chosen = some(pockets, 3)
    const goes = new Set(
      chosen.flatMap((id) => (itemGroupOf(id) === null ? [id] : pocketsIn(itemGroupOf(id))))
    )
    const by = { x: between(-90, 90), y: between(-50, 50) }
    const ids = [...goes]
    const move = { goes, by, byCenter: false, alone: goes }
    const moved = { ...move, refusals: layout.refusals(before, move) }
    if (ids.some((id) => patternOf.has(id)) || oneIn(2)) {
      engine.translateShapes(ids.map((id) => ({ id, dx: by.x, dy: by.y })))
      return moved
    }
    engine.select(ids)
    const { transformer } = internals()
    transformer.fire('transformstart')
    for (const id of ids) node(id).position({ x: node(id).x() + by.x, y: node(id).y() + by.y })
    transformer.fire('transformend')
    return moved
  }

  beforeEach(() => {
    container = document.createElement('div')
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    document.body.appendChild(container)
    engine = new KonvaEngine()
    engine.mount(container)
  })

  afterEach(() => {
    engine.dispose()
    container.remove()
  })

  it.each(Array.from({ length: LAYOUTS }, (_, i) => i))('keep every rule in layout %i', (seed) => {
    random = randomChoices(seed)
    const { oneIn } = random
    // Without groups, everything goes by its own place.
    layout = randomLayout(engine, random, !oneIn(4))
    let refused = false
    for (const event of ['shapesRefused', 'collisionRejected', 'pocketLimitRefused'] as const) {
      engine.on(event, () => (refused = true))
    }
    let selection: Selection | null = null
    for (let i = 0; i < MOVES; i++) {
      const before = layout.read()
      if (oneIn(3)) {
        changeBin(before, selection)
        if (selection) noteInBins(selection)
        continue
      }
      refused = false
      if (oneIn(3)) {
        const moved = command(before)
        selection = null
        check(before, { ...moved, refused })
        continue
      }
      // Often what was selected before the bins changed.
      if (!selection || oneIn(3)) selection = choose()
      const moved = dragOne(before, selection)
      noteInBins(selection)
      check(before, { ...moved, refused })
    }
  })
})
