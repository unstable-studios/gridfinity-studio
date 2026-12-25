/**
 * @vitest-environment jsdom
 *
 * Random moves in random layouts of bins, pockets, patterns and item groups (spec 016): where
 * everything lands, and which bin it is in then. Drags are Konva's own, driven by the mouse.
 * Each layout comes from its number, so one that fails can be run again on its own.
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
import { randomChoices, randomLayout } from './random-layout'
import type { GroupMove, Point, RandomChoices, RandomLayout, State } from './random-layout'

const LAYOUTS = 60
const MOVES = 6

interface EngineInternals {
  konvaMap: Map<string, Konva.Shape>
  rendererMap: Map<string, KonvaGroupRenderer>
  patternRenderer: KonvaPatternRenderer
  transformer: Konva.Transformer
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

  /** Select something, and say what a drag of it takes along, bins and pockets. */
  const choose = (): { grabbed: string; goes: Set<string> } => {
    const { oneIn, pick, some } = random
    const { bins, pockets, whole, itemGroupOf, pocketsIn } = layout
    const groupedPockets = pockets.filter((id) => itemGroupOf(id) !== null)
    if (groupedPockets.length > 0 && oneIn(4)) {
      const entered = whole(pick(groupedPockets))
      engine.selectIds(engine.selectionFor(entered))
      engine.stepIn(entered)
      const chosen = some(pocketsIn(itemGroupOf(entered)), 3)
      engine.select(chosen.map(whole))
      return { grabbed: whole(pick(chosen)), goes: new Set(chosen) }
    }
    engine.clearSelection()
    const all = [...bins, ...pockets]
    const chosen = oneIn(4) ? all : some(all, 5)
    // A pocket of a pattern can be selected too, in the sidebar.
    const ids = chosen.map((id) => (oneIn(5) ? id : whole(id)))
    engine.select(ids)
    const goes = new Set(
      chosen.flatMap((id) => {
        const itemGroup = itemGroupOf(id)
        return itemGroup === null ? [id] : all.filter((other) => itemGroupOf(other) === itemGroup)
      })
    )
    return { grabbed: pick(ids), goes }
  }

  /** What was moved, bins and pockets, how far, and whether that was refused. */
  interface Move extends GroupMove {
    by: Point
    refused: boolean
  }

  const check = (before: State, move: Move): void => {
    const { bins, pockets, patternOf, itemGroupOf, pocketsIn, binAt, isHollow } = layout
    const { goes, by, refused } = move
    const after = layout.read()
    const gone = (id: string): Point => {
      const [from, to] = [before.at.get(id)!, after.at.get(id)!]
      return { x: to.x - from.x, y: to.y - from.y }
    }
    const wentBy = (id: string, far: Point, why: string): void => {
      const { x, y } = gone(id)
      expect(Math.hypot(x - far.x, y - far.y), `${id} ${why}: ${x}, ${y}`).toBeLessThan(1e-6)
    }
    const stays = { x: 0, y: 0 }
    if (refused) {
      for (const id of [...bins, ...pockets]) wentBy(id, stays, 'was put back')
      expect(after.binOf).toEqual(before.binOf)
      return
    }
    const goingBins = bins.filter((id) => goes.has(id))
    const byBins = goingBins.length > 0 ? gone(goingBins[0]) : stays
    for (const id of bins) wentBy(id, goes.has(id) ? byBins : stays, 'keeps its distance')

    const movedGroups = new Set<string>()
    for (const id of pockets) {
      const [was, is] = [before.binOf.get(id)!, after.binOf.get(id)!]
      const itemGroup = itemGroupOf(id)
      const groupsBins = pocketsIn(itemGroup).map((other) => before.binOf.get(other)!)
      const withGroupsBin = groupsBins.some((bin) => goes.has(bin ?? ''))
      if (goes.has(was ?? '') || (goes.has(id) && withGroupsBin)) {
        wentBy(id, byBins, 'goes with its bin')
        expect(is, `${id} is as it was in its bin`).toBe(was)
      } else if (goes.has(id)) {
        wentBy(id, by, 'lands where it was let go of')
        if (itemGroup !== null) movedGroups.add(itemGroup)
        else if (!patternOf.has(id)) {
          const under = binAt(after.at.get(id)!)
          expect(is, `${id} is in the bin it is over`).toBe(
            under && !isHollow(under) ? under.id : null
          )
        }
      } else {
        wentBy(id, stays, 'was not moved')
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
  const command = (): Omit<Move, 'refused'> => {
    const { between, oneIn, some } = random
    const { pockets, patternOf, itemGroupOf, pocketsIn } = layout
    const chosen = some(pockets, 3)
    const goes = new Set(
      chosen.flatMap((id) => (itemGroupOf(id) === null ? [id] : pocketsIn(itemGroupOf(id))))
    )
    const by = { x: between(-90, 90), y: between(-50, 50) }
    const ids = [...goes]
    if (ids.some((id) => patternOf.has(id)) || oneIn(2)) {
      engine.translateShapes(ids.map((id) => ({ id, dx: by.x, dy: by.y })))
      return { goes, by, byCenter: false }
    }
    engine.select(ids)
    const { transformer } = internals()
    transformer.fire('transformstart')
    for (const id of ids) node(id).position({ x: node(id).x() + by.x, y: node(id).y() + by.y })
    transformer.fire('transformend')
    return { goes, by, byCenter: false }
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
    const { between, oneIn } = random
    // Without groups, everything goes by its own place.
    layout = randomLayout(engine, random, !oneIn(4))
    let refused = false
    for (const event of ['shapesRefused', 'collisionRejected', 'pocketLimitRefused'] as const) {
      engine.on(event, () => (refused = true))
    }
    for (let i = 0; i < MOVES; i++) {
      const before = layout.read()
      refused = false
      if (oneIn(3)) {
        const moved = command()
        check(before, { ...moved, refused })
        continue
      }
      const { grabbed, goes } = choose()
      const by = drag(grabbed, { x: between(-130, 130), y: between(-60, 60) })
      check(before, { goes, by, byCenter: true, refused })
    }
  })
})
