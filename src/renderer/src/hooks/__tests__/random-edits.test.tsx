/**
 * @vitest-environment jsdom
 *
 * Cut, copy, paste and duplicate in random layouts (spec 016): what is pasted, where, and which
 * bin it is in. Each layout comes from its number, so one that fails can be run again on its own.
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

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import { randomChoices, randomLayout } from '@/layout-engine/__tests__/random-layout'
import type { Point, RandomLayout, State } from '@/layout-engine/__tests__/random-layout'
import { PASTE_OFFSET } from '@/lib/clipboard'
import { useEditCommands } from '../useEditCommands'
import type { EditCommands } from '../useEditCommands'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LAYOUTS = 60

describe('random edits', () => {
  let engine: LayoutEngine
  let root: Root
  let commands: EditCommands

  function Editor(): null {
    commands = useEditCommands()
    return null
  }

  beforeEach(async () => {
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    root = createRoot(document.createElement('div'))
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Editor />
        </LayoutEngineCtx.Provider>
      )
    )
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
  })

  it.each(Array.from({ length: LAYOUTS }, (_, i) => i))(
    'keep every rule in layout %i',
    async (seed) => {
      const random = randomChoices(seed)
      const { between, oneIn, pick, some } = random
      let layout!: RandomLayout
      await act(async () => void (layout = randomLayout(engine, random, true)))
      const { bins, pockets, patternOf, whole, itemGroupOf, pocketsIn, binAt, isHollow } = layout

      const all = [...bins, ...pockets]
      const chosen = new Set(oneIn(8) ? all : some(oneIn(2) ? pockets : all, 5))
      if (!oneIn(4)) {
        for (const id of [...chosen]) {
          const group = itemGroupOf(id)
          if (group) all.filter((each) => itemGroupOf(each) === group).forEach((i) => chosen.add(i))
        }
      }
      await act(async () => engine.select([...chosen].map(whole)))
      const was = layout.read()
      const groupWas = new Map(pockets.map((id) => [id, itemGroupOf(id)]))
      const membersWere = new Map(engine.getItemGroups().map(({ id }) => [id, pocketsIn(id)]))
      const how = pick(['cut', 'copy', 'duplicate'] as const)
      /** Whether a bin was changed after the copy. */
      let isChanged = false
      const everything = (): string => JSON.stringify(engine.toSnapshot())

      const pocketsWith = (id: string): string[] => membersWere.get(groupWas.get(id) ?? '') ?? []
      /** Whether all of a pocket's group was copied, but not its bin. */
      const inWholeGroup = (id: string): boolean => {
        const members = pocketsWith(id)
        const bin = members.map((member) => was.binOf.get(member)).find((each) => each)
        return members.length > 0 && !chosen.has(bin ?? '') && members.every((m) => chosen.has(m))
      }

      /** Run a paste, and check what it added. `by` is how far what is pasted alone moves. */
      const paste = async (run: () => void, by: Point | null): Promise<void> => {
        const before = everything()
        const there = new Set(
          [...engine.getAllShapes(), ...engine.getAllGroups()].map(({ id }) => id)
        )
        await act(async () => run())
        const added = engine.getAllShapes().filter(({ id }) => !there.has(id))
        if (engine.getAllShapes().length + engine.getAllGroups().length === there.size) {
          expect(everything()).toBe(before)
          // A group that was cut in its bin goes back there, whatever is under its middle.
          const wasCut = (id: string): boolean =>
            inWholeGroup(id) && pocketsWith(id).some((member) => was.binOf.get(member) !== null)
          const goesBack = by?.x === 0 && !isChanged && [...chosen].every(wasCut)
          expect(goesBack, 'refused though it was cut there').toBe(false)
          return
        }
        // By the names, which copies share.
        const nameOf = (metadata: Record<string, unknown> | undefined): string =>
          String(metadata!.name).replace(/ copy$/, '')
        const newId = new Map(added.map(({ id, metadata }) => [nameOf(metadata), id]))
        const newBin = new Map(
          engine
            .getAllGroups()
            .filter(({ id }) => !there.has(id))
            .map(({ id, metadata }) => [nameOf(metadata), id])
        )
        const taken = pockets.filter((id) => chosen.has(id) || chosen.has(was.binOf.get(id) ?? ''))
        expect([...newId.keys()].sort()).toEqual([...taken].sort())

        // Where the copies are, and the bins the originals were in, by the ids of the copies.
        const now: State = { at: new Map(), binOf: new Map() }
        const then: State = { at: was.at, binOf: new Map() }
        for (const id of taken) {
          const copy = newId.get(id)!
          const { minX, maxX, minY, maxY } = engine.getShapeBounds(copy)!
          now.at.set(copy, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 })
          now.binOf.set(copy, engine.getShape(copy)!.groupId)
          then.binOf.set(copy, was.binOf.get(id)!)
        }
        const binNow = (id: string): string | null => now.binOf.get(newId.get(id)!)!
        for (const id of taken) {
          const bin = was.binOf.get(id) ?? null
          if (bin !== null && chosen.has(bin)) {
            expect(binNow(id), `${id} is in the copy of its bin`).toBe(newBin.get(bin))
            continue
          }
          const isLooseWithBins = newBin.size > 0 && bin === null
          const at = now.at.get(newId.get(id)!)!
          if (!isLooseWithBins && by) {
            expect(at.x - was.at.get(id)!.x, `${id} across`).toBeCloseTo(by.x)
            expect(at.y - was.at.get(id)!.y, `${id} down`).toBeCloseTo(by.y)
          }
          if (inWholeGroup(id) || isLooseWithBins || patternOf.has(id)) continue
          const under = binAt(at)
          expect(binNow(id), `${id} is in the bin it is over`).toBe(under?.id ?? null)
        }
        for (const members of membersWere.values()) {
          if (!inWholeGroup(members[0]) || newBin.size > 0) continue
          const copies = members.map((id) => newId.get(id)!)
          const inPlace = by?.x === 0
          // One whose bin was changed since isn't in it because it was.
          for (const id of copies) {
            const bin = engine.getGroup(then.binOf.get(id) ?? '')
            if (!bin || isHollow(bin) || !layout.isIn(bin, id, now.at.get(id)!)) {
              then.binOf.set(id, null)
            }
          }
          const goes = new Set(inPlace ? [] : copies)
          const expected = layout.expectedBins(copies, then, now, { goes, byCenter: by === null })
          const is = copies.map((id) => now.binOf.get(id))
          expect(is, `the bins of ${members}`).toEqual(expected)
          if (inPlace && !isChanged) {
            const stayed = members.some((id) => was.binOf.get(id) !== null)
            if (stayed) expect(is).toEqual(members.map((id) => was.binOf.get(id)))
          }
          expect(new Set(copies.map((id) => engine.getItemGroupOf(id))).size).toBe(1)
          expect(engine.getItemGroupOf(copies[0])).not.toBeNull()
        }
      }

      if (how === 'duplicate') {
        await paste(() => commands.duplicate(), { x: PASTE_OFFSET, y: PASTE_OFFSET })
        return
      }
      await act(async () => commands[how]())
      if (oneIn(3)) {
        isChanged = true
        const bin = engine.getGroup(pick(bins))
        await act(async () => {
          if (bin && oneIn(2)) engine.removeGroup(bin.id)
          else if (bin) engine.updateGroup(bin.id, { y: bin.y + 42 })
        })
      }
      if (oneIn(4)) {
        const point = { x: between(-20, 380), y: between(-20, 140) }
        if (commands.canPasteAt(point)) await paste(() => commands.pasteAt(point), null)
        return
      }
      for (let i = how === 'cut' ? 0 : 1; i < 3; i++) {
        await paste(() => commands.paste(), { x: i * PASTE_OFFSET, y: i * PASTE_OFFSET })
      }
    }
  )
})
