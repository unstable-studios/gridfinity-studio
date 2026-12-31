/**
 * @vitest-environment jsdom
 *
 * Cut, copy, paste and duplicate on a real engine, with the undo history recording: a pattern
 * goes with its source, alone or in its bin, and each command is one step (spec 015).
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
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import JoinBinsDialog from '@/components/JoinBinsDialog'
import { createLayoutEngine } from '@/layout-engine/create-engine'
import { LayoutEngineCtx } from '@/layout-engine/engine-context'
import type { LayoutEngine } from '@/layout-engine/interface'
import type { LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { useEngineUndoRedo } from '@/layout-engine/useEngineUndoRedo'
import { repairLayout } from '../../../../shared/validation/project-validator'
import { expandPattern } from '../../../../shared/patterns'
import { engineExpandOptions, enginePatternLayout, patternAdjuster } from '@/lib/pattern-edits'
import { useEditCommands, useEditShortcuts, type EditCommands } from '../useEditCommands'
import { useJoinCommand } from '../useJoinBins'
import { useProject } from '../useProject'
import { useUndoRedo } from '../useUndoRedo'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A 10 mm square, centered at x, y. */
function rect(id: string, x: number, y: number): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#cccccc',
    stroke: '#000000',
    strokeWidth: 1,
    groupId: null,
    metadata: { name: `Rectangle ${id}` }
  }
}

/** An 84 mm square bin, its left edge at `x`, from y 0 to 84. */
function bin(id: string, x: number): LayoutGroup {
  return {
    id,
    x,
    y: 84,
    width: 84,
    height: 84,
    rotation: 0,
    childIds: [],
    style: { fill: '#eeeeee', stroke: '#000000', strokeWidth: 1 },
    metadata: {
      type: 'bin',
      widthUnits: 2,
      depthUnits: 2,
      heightUnits: 3,
      hasLip: true,
      name: `Bin ${id}`
    }
  }
}

/** `count` copies along +X, 20 mm apart from center to center. */
function row(id: string, sourceId: string, count = 3): LayoutPattern {
  return {
    id,
    sourceId,
    groupId: null,
    axes: [
      { direction: { x: 1, y: 0 }, count, spacing: { mode: 'pitch', value: 20, measure: 'center' } }
    ]
  }
}

type Command = 'copy' | 'cut' | 'paste' | 'duplicate' | 'remove'

describe('edit commands with patterns', () => {
  let engine: LayoutEngine
  let root: Root
  let commands: EditCommands
  let join: () => void

  function Editor(): null {
    useEditShortcuts()
    commands = useEditCommands()
    join = useJoinCommand().join
    useEngineUndoRedo(engine)
    return null
  }

  beforeEach(async () => {
    const container = document.body.appendChild(document.createElement('div'))
    Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(container, 'clientHeight', { value: 600, configurable: true })
    engine = createLayoutEngine()
    engine.mount(container)
    root = createRoot(document.createElement('div'))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    engine.dispose()
    document.body.replaceChildren()
    useProject.setState({ project: null })
  })

  /** Mount the commands over the layout as it is now, which becomes the start of the history. */
  async function start(): Promise<void> {
    await act(async () =>
      root.render(
        <LayoutEngineCtx.Provider value={{ engine } as never}>
          <Editor />
          <JoinBinsDialog />
        </LayoutEngineCtx.Provider>
      )
    )
  }

  async function run(ids: string[], ...names: Command[]): Promise<void> {
    if (ids.length > 0) engine.select(ids)
    for (const name of names) await act(async () => commands[name]())
  }

  const steps = (): string[] => useUndoRedo.getState().history.labels
  const undo = async (): Promise<void> => act(async () => useUndoRedo.getState().undo())
  /** What is there that was not: the layout's shapes and patterns with other ids than these. */
  const added = (...ids: string[]): { shapes: LayoutShape[]; patterns: LayoutPattern[] } => ({
    shapes: engine.getAllShapes().filter((s) => !ids.includes(s.id)),
    patterns: engine.getPatterns().filter((p) => !ids.includes(p.id))
  })

  describe('in the middle of a drag, with no key pressed', () => {
    /** Start dragging what is selected, by `id`, and leave it 30 mm on. */
    function dragHalfWay(id: string): void {
      const nodes = Konva.stages
        .at(-1)!
        .find((n: Konva.Node) => engine.getSelectedIds().includes(n.id()))
      nodes.find((n) => n.id() === id)!.startDrag()
      for (const n of nodes) {
        n.startDrag()
        n.x(n.x() + 30)
      }
    }
    const letGo = (): void => void window.dispatchEvent(new MouseEvent('mouseup'))

    beforeEach(() => {
      engine.createGroup({ ...bin('a', 0), metadata: { ...bin('a', 0).metadata, name: 'Bin' } })
      engine.createGroup({ ...bin('b', 126), metadata: { ...bin('b', 126).metadata, name: 'Bin' } })
      engine.addShape(rect('between', 105, 40))
      engine.addShape(rect('beside', 300, 40))
    })

    const expectJoined = (): void => {
      const [joined, ...others] = engine.getAllGroups()
      expect(others).toEqual([])
      expect(joined).toMatchObject({ x: 0, y: 84, width: 210, childIds: ['between'] })
      expect(engine.getShapeBounds('between')!.minX).toBeCloseTo(100, 6)
    }

    it('joins bins where they were', async () => {
      await start()
      engine.select(['a', 'b', 'between'])
      dragHalfWay('a')
      await act(async () => join())
      letGo()
      expectJoined()
    })

    it('joins bins where they were, from the dialog', async () => {
      engine.updateGroup('b', { metadata: { ...engine.getGroup('b')!.metadata, name: 'Other' } })
      await start()
      engine.select(['a', 'b', 'between'])
      await act(async () => join())
      dragHalfWay('a')
      const button = [...document.querySelectorAll('button')].find((b) =>
        /^Join/.test(b.textContent!)
      )
      await act(async () => button!.click())
      letGo()
      expectJoined()
    })

    it('cuts a shape from where it was', async () => {
      await start()
      engine.select(['beside'])
      dragHalfWay('beside')
      await run([], 'cut')
      letGo()
      expect(engine.getShape('beside')).toBeUndefined()
      await run([], 'paste')
      expect(added('between').shapes).toMatchObject([{ x: 300, y: 40, groupId: null }])
    })
  })

  it('makes no copy of a bin past the size limit, but moves one', async () => {
    const large = bin('a', 0)
    Object.assign(large, { width: 150 * 42 })
    Object.assign(large.metadata!, { widthUnits: 150 })
    engine.createGroup(large)
    await start()
    const ids = (): string[] => engine.getAllGroups().map((group) => group.id)

    await run(['a'], 'duplicate', 'copy', 'paste')
    await act(async () => commands.pasteAt({ x: 0, y: 5000 }))
    expect(ids()).toEqual(['a'])
    expect(steps().slice(1)).toEqual([])

    await run(['a'], 'cut')
    expect(ids()).toEqual([])
    await run([], 'paste')
    expect(ids()).toHaveLength(1)
    expect(engine.getAllGroups()[0].metadata).toMatchObject({ widthUnits: 150 })
    await run([], 'paste')
    expect(ids()).toHaveLength(1)
  })

  it('pastes a bin past the size limit only while it is not in the layout', async () => {
    const large = bin('a', 0)
    Object.assign(large, { width: 150 * 42 })
    Object.assign(large.metadata!, { widthUnits: 150 })
    engine.createGroup(large)
    await start()
    const count = (): number => engine.getAllGroups().length

    // The cut is undone, so the bin is back: a paste would make a second one.
    await run(['a'], 'cut')
    await undo()
    await run([], 'paste')
    expect(count()).toBe(1)

    // The paste is undone, so the bin is gone: it can be pasted again, once.
    await run(['a'], 'cut', 'paste')
    expect(count()).toBe(1)
    await undo()
    expect(count()).toBe(0)
    await run([], 'paste', 'paste')
    expect(count()).toBe(1)
    await undo()
    await act(async () => commands.pasteAt({ x: 5000, y: 5000 }))
    expect(count()).toBe(1)

    // Copying the pasted bin doesn't make it another bin: the undone cut brings the first back.
    await run([engine.getAllGroups()[0].id], 'copy')
    await undo()
    await undo()
    expect(engine.getAllGroups().map((group) => group.id)).toEqual(['a'])
    await run([], 'paste')
    expect(count()).toBe(1)
  })

  it('duplicates a pattern beside itself, as one step', async () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('s', 20, 40))
    engine.addToGroup('s', 'a')
    engine.addPattern(row('p', 's'))
    await start()
    const before = JSON.stringify(engine.toSnapshot())

    await run(['p'], 'duplicate')

    const { shapes, patterns } = added('s', 'p')
    expect(shapes).toHaveLength(1)
    expect(shapes[0]).toMatchObject({ groupId: 'a', metadata: { name: 'Rectangle s copy' } })
    expect(patterns).toHaveLength(1)
    expect(patterns[0]).toMatchObject({ sourceId: shapes[0].id, groupId: 'a' })
    expect(patterns[0].axes).toEqual(row('p', 's').axes)
    expect(engine.getSelectedIds()).toEqual([patterns[0].id])
    const saved = engine.toSnapshot()
    expect(repairLayout(saved), 'nothing to put right on open').toBe(saved)

    expect(steps().slice(1)).toEqual(['Add pattern'])
    await undo()
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('pastes a bin with a pattern of its own', async () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('s', 20, 40))
    engine.addToGroup('s', 'a')
    engine.addPattern(row('inner', 's'))
    engine.addPattern(row('outer', 'inner', 2))
    await start()

    await run(['a'], 'copy', 'paste')

    const { shapes, patterns } = added('s', 'inner', 'outer')
    const copy = engine.getAllGroups().find((g) => g.id !== 'a')!
    expect(engine.getSelectedIds()).toEqual([copy.id])
    expect(shapes).toHaveLength(1)
    const inner = patterns.find((p) => p.sourceId === shapes[0].id)!
    const outer = patterns.find((p) => p.sourceId === inner.id)!
    expect([shapes[0], inner, outer].map((item) => item.groupId)).toEqual(Array(3).fill(copy.id))
    // A change to the new source leaves the first alone.
    engine.updateShape(shapes[0].id, { width: 12 } as Partial<LayoutShape>)
    expect(engine.getShape('s')).toMatchObject({ width: 10 })

    await undo()
    await undo()
    expect(engine.getPatterns().map((p) => p.id)).toEqual(['inner', 'outer'])
    expect(engine.getAllGroups()).toHaveLength(1)
  })

  it('puts a cut pattern back where it was, under its own name', async () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('s', 20, 40))
    engine.addToGroup('s', 'a')
    engine.addPattern({ ...row('p', 's'), name: 'Sockets' })
    const { x, y } = engine.getShape('s')!
    await start()

    await run(['p'], 'cut')
    expect(engine.getAllShapes()).toEqual([])
    expect(engine.getPatterns()).toEqual([])
    await run([], 'paste')

    const [shape] = engine.getAllShapes()
    expect(shape).toMatchObject({ groupId: 'a', metadata: { name: 'Rectangle s' } })
    expect(shape.x).toBeCloseTo(x)
    expect(shape.y).toBeCloseTo(y)
    expect(engine.getPatterns()).toMatchObject([{ name: 'Sockets', sourceId: shape.id }])
    expect(steps().slice(1)).toEqual(['Delete pattern', 'Add pattern'])
  })

  it('puts a pattern in the bin under the middle of its copies', async () => {
    // The source is over bin a. The middle of its five copies is over bin b.
    engine.createGroup(bin('a', 0))
    engine.createGroup(bin('b', 84))
    engine.addShape(rect('s', 60, 200))
    engine.addPattern(row('p', 's', 5))
    await start()

    await run(['p'], 'copy')
    await act(async () => commands.pasteAt({ x: 100, y: 40 }))

    const { shapes, patterns } = added('s', 'p')
    expect(engine.getShapeBounds(shapes[0].id)).toMatchObject({ minX: 55, maxX: 65 })
    expect(patterns[0].groupId).toBe('b')
  })

  it('never puts a pattern in a bin that none of its copies are over', async () => {
    // Two copies 110 mm apart. Pasted, they are at 35 and 145: the first is over bin a, the
    // second over no bin, and their middle, 90, is over bin b, between them.
    engine.createGroup(bin('a', 0))
    engine.createGroup({ ...bin('b', 84), width: 42 })
    engine.addShape(rect('s', 35, 200))
    engine.addPattern({
      ...row('p', 's', 2),
      axes: [
        {
          direction: { x: 1, y: 0 },
          count: 2,
          spacing: { mode: 'pitch', value: 110, measure: 'center' }
        }
      ]
    })
    await start()

    await run(['p'], 'copy')
    await act(async () => commands.pasteAt({ x: 90, y: 40 }))

    const { shapes, patterns } = added('s', 'p')
    expect(engine.getShapeBounds(shapes[0].id)!.minX).toBeCloseTo(30)
    expect(shapes[0].groupId).toBe('a')
    expect(patterns[0].groupId).toBe('a')
  })

  it('pastes across a hollow bin that no copy is over', async () => {
    // As above, with the bin under the middle hollow: nothing is pasted in it, so it is no
    // reason to refuse.
    engine.createGroup(bin('a', 0))
    const between = { ...bin('b', 84), width: 42 }
    engine.createGroup({ ...between, metadata: { ...between.metadata, hollow: true } })
    engine.addShape(rect('s', 35, 200))
    const [axis] = row('p', 's', 2).axes
    engine.addPattern({
      ...row('p', 's', 2),
      axes: [{ ...axis, spacing: { mode: 'pitch', value: 110, measure: 'center' } }]
    })
    await start()

    await run(['p'], 'copy')
    await act(async () => commands.pasteAt({ x: 90, y: 40 }))

    expect(added('s', 'p').shapes).toMatchObject([{ groupId: 'a' }])
  })

  it('never pastes a pattern into a bin its copies miss, wherever it is pasted', async () => {
    let seed = 1
    const random = (below: number): number => (seed = (seed * 48271) % 2147483647) % below
    await start()
    const empty = engine.toSnapshot()
    let inBins = 0
    for (let round = 0; round < 10; round++) {
      engine.loadSnapshot(empty)
      engine.createGroup(bin('a', 0))
      engine.createGroup({ ...bin('b', 84), width: 42 })
      engine.createGroup(bin('c', 168))
      engine.addShape(rect('s', 0, 300))
      // Two copies far apart, pasted around the narrow bin: often, neither is over it.
      const value = 50 + random(100)
      engine.addPattern({
        ...row('p', 's'),
        axes: [
          {
            direction: { x: random(2) ? 1 : -1, y: 0 },
            count: 2,
            spacing: { mode: 'pitch', value, measure: random(2) ? 'center' : 'gap' }
          }
        ]
      })
      await run(['p'], 'copy')
      await act(async () => commands.pasteAt({ x: 60 + random(90), y: 20 + random(40) }))
      const [pasted] = added('s', 'p').patterns
      const holder = pasted.groupId && engine.getGroup(pasted.groupId)
      if (!holder) continue
      inBins++
      const box = engine.getShapeBounds(pasted.sourceId)!
      const over = expandPattern(
        pasted,
        enginePatternLayout(engine),
        engineExpandOptions(engine)
      ).some(({ dx }) => box.maxX + dx > holder.x && box.minX + dx < holder.x + holder.width)
      expect(over, `round ${round}`).toBe(true)
    }
    expect(inBins, 'the check ran').toBeGreaterThan(5)
  })

  it('names the step by the change, not by the pocket going to another bin with it', async () => {
    // Copies at -10, 20 and 50: the source is over bin b, and the others cut bin a.
    engine.createGroup(bin('a', 0))
    engine.createGroup(bin('b', -84))
    engine.addShape(rect('s', -10, 40))
    engine.addToGroup('s', 'a')
    const spaced = (value: number): LayoutPattern['axes'] => [
      { ...row('p', 's').axes[0], spacing: { mode: 'pitch', value, measure: 'center' } }
    ]
    engine.addPattern({ ...row('p', 's'), axes: spaced(30) })
    await start()
    const before = JSON.stringify(engine.toSnapshot())

    const adjuster = patternAdjuster(engine)
    await act(async () => void adjuster.change('p', { axes: spaced(120) }))
    expect(engine.getShape('s')!.groupId).toBe('b')
    expect(steps().slice(1)).toEqual(['Change pattern'])
    await undo()
    expect(JSON.stringify(engine.toSnapshot())).toBe(before)
  })

  it('names a rename and a new depth as such for a pocket saved in the wrong bin', async () => {
    engine.createGroup(bin('a', 0))
    engine.createGroup(bin('b', -84))
    engine.addShape(rect('s', -30, 40))
    engine.addPattern(row('p', 's', 2))
    engine.addToGroup('s', 'a')
    await start()

    const rename = { metadata: { name: 'Socket' } }
    await act(async () => engine.updateShape('s', rename))
    await act(async () =>
      engine.updateShape('s', { metadata: { name: 'Socket', pocket: { depth: 5 } } })
    )
    await act(async () => void patternAdjuster(engine).change('p', { name: 'Row' }))
    expect(engine.getShape('s')!.groupId).toBe('a')
    expect(steps().slice(1)).toEqual(['Rename Socket', 'Change Socket', 'Change pattern'])
  })

  it('leaves the only bin its handles after Select all, whatever is in it', async () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('s', 20, 40))
    engine.addPattern(row('p', 's', 2))
    engine.addToGroup('s', 'a')
    await start()

    const handles = (): Record<string, unknown> => {
      // Baseplates have one of their own.
      const all = Konva.stages.at(-1)!.find<Konva.Transformer>('Transformer')
      const transformer = all.find((one) => one.nodes().length > 0)!
      return {
        resizeEnabled: transformer.resizeEnabled(),
        rotateEnabled: transformer.rotateEnabled(),
        flipEnabled: transformer.flipEnabled(),
        keepRatio: transformer.keepRatio()
      }
    }
    await act(async () => engine.select(['a']))
    const clicked = handles()
    expect(clicked.resizeEnabled).toBe(true)
    await act(async () => engine.clearSelection())
    await act(async () => commands.selectAll())
    expect(engine.getSelectedIds()).toEqual(['a'])
    expect(handles()).toEqual(clicked)
  })

  it.each<Command[]>([['remove'], ['copy', 'paste'], ['cut', 'paste'], ['duplicate']])(
    'does the same after Select all as after a selection box: %s %s',
    async (...names) => {
      engine.createGroup(bin('a', 0))
      engine.createGroup(bin('b', 126))
      for (const shape of [rect('s', 20, 40), rect('t', 60, 40), rect('u', 146, 40)]) {
        engine.addShape(shape)
      }
      engine.addShape(rect('loose', 300, 40))
      engine.addPattern(row('p', 'u', 2))
      for (const [id, binId] of [
        ['s', 'a'],
        ['t', 'a'],
        ['u', 'b']
      ]) {
        engine.addToGroup(id, binId)
      }
      await start()

      /** What is there and what is selected, by place: what is pasted gets ids of its own. */
      const result = (): Record<'shapes' | 'groups' | 'patterns' | 'selected', unknown[]> => {
        const place = ({ x, y }: { x: number; y: number }): string => `${x},${y}`
        const { shapes, groups, patterns } = engine.toSnapshot()
        const at = new Map([...shapes, ...groups].map((item) => [item.id, place(item)]))
        for (const { id, sourceId } of patterns) at.set(id, `pattern of ${at.get(sourceId)}`)
        return {
          shapes: shapes.map((s) => `${place(s)} in ${s.groupId && at.get(s.groupId)}`).sort(),
          groups: groups.map(place).sort(),
          patterns: patterns.map(({ id }) => at.get(id)).sort(),
          selected: engine
            .getSelectedIds()
            .map((id) => at.get(id))
            .sort()
        }
      }
      const resultOf = async (select: () => void): Promise<Array<ReturnType<typeof result>>> => {
        await act(async () => select())
        const selected = result()
        await run([], ...names)
        const changed = result()
        while (useUndoRedo.getState().canUndo) await undo()
        return [selected, changed]
      }

      const everything = { x: -50, y: -50, width: 500, height: 200 }
      const boxed = await resultOf(() =>
        engine.selectIds(engine.objectsInRect(everything).map(({ id }) => id))
      )
      expect(boxed[0].selected).toHaveLength(3)
      expect(boxed[1]).not.toEqual(boxed[0])
      expect(await resultOf(() => commands.selectAll())).toEqual(boxed)
    }
  )

  it('keeps a loose pattern loose on the copy of the bin it lies on', async () => {
    engine.createGroup(bin('a', 0))
    engine.addShape(rect('s', 20, 40))
    engine.addPattern(row('p', 's'))
    await start()

    await act(async () => commands.selectAll())
    expect(engine.getSelectedIds()).toEqual(['a', 'p'])
    await run([], 'copy', 'paste')

    const { shapes, patterns } = added('s', 'p')
    expect(shapes[0]).toMatchObject({ groupId: null, metadata: { name: 'Rectangle s' } })
    expect(shapes[0].x - 20).toBe(126)
    expect(patterns).toMatchObject([{ sourceId: shapes[0].id, groupId: null }])
  })

  it('refuses a paste past the layout’s pocket limit, every copy counted', async () => {
    // A bin of 5 pockets, patterned 9,994 times, is 49,970. Patterned bins aren't drawn yet.
    engine.createGroup(bin('a', 0))
    for (let i = 0; i < 5; i++) {
      engine.addShape(rect(`s${i}`, 12 + i * 15, 40))
      engine.addToGroup(`s${i}`, 'a')
    }
    engine.addPattern(row('bins', 'a', 9_994))
    engine.addShape(rect('s', 0, 300))
    engine.addPattern(row('p', 's', 10))
    await start()

    // 49,980 with the pattern of ten: two more fit, and a third does not.
    await run(['p'], 'copy', 'paste', 'paste')
    expect(engine.getPatterns()).toHaveLength(4)
    await run([], 'paste')
    expect(engine.getPatterns()).toHaveLength(4)
    expect(engine.getAllShapes()).toHaveLength(8)
  })

  it('has nothing to paste in another project, as with a pocket', async () => {
    const open = (createdAt: string): void =>
      useProject.setState({
        project: { settings: { createdAt }, gridfinity: { baseUnit: 42 } } as never
      })
    open('2030-01-01T00:00:00.000Z')
    engine.addShape(rect('s', 0, 0))
    engine.addPattern(row('p', 's'))
    await start()

    await run(['p'], 'copy')
    expect(commands.canPaste).toBe(true)
    await act(async () => open('2030-01-02T00:00:00.000Z'))
    expect(commands.canPaste).toBe(false)
  })

  describe('with item groups', () => {
    /** Two pockets in bin a and one outside it, and what the first two are grouped with. */
    function pockets(...others: string[]): string {
      engine.createGroup(bin('a', 0))
      engine.addShape(rect('s', 20, 40))
      engine.addShape(rect('t', 50, 40))
      engine.addShape(rect('out', 40, 300))
      for (const id of ['s', 't']) engine.addToGroup(id, 'a')
      return engine.groupItems(['s', 't', ...others])!
    }
    /** The group that is not `id`, and its members. */
    const other = (id: string): { name: string; members: string[] } => {
      const [group, ...more] = engine.getItemGroups().filter((each) => each.id !== id)
      expect(more).toEqual([])
      return { name: group.name!, members: engine.getItemGroupMembers(group.id) }
    }

    it('makes a duplicate of all of a group a group of its own, as one step', async () => {
      const id = pockets()
      await start()
      const before = JSON.stringify(engine.toSnapshot())
      await run(['s', 't'], 'duplicate')

      const { shapes } = added('s', 't', 'out')
      const copy = other(id)
      expect(copy.name).toBe('Group 1 copy')
      expect(copy.members.sort()).toEqual(shapes.map((shape) => shape.id).sort())
      expect(engine.getSelectedIds().sort()).toEqual(copy.members)
      expect(shapes.map((shape) => shape.groupId)).toEqual(['a', 'a'])
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['s', 't'])
      const saved = engine.toSnapshot()
      expect(repairLayout(saved), 'nothing to put right on open').toBe(saved)
      expect(steps()).toHaveLength(2)
      await undo()
      expect(JSON.stringify(engine.toSnapshot())).toBe(before)
    })

    const bins = (...ids: string[]): Array<string | null> =>
      added(...ids).shapes.map((shape) => shape.groupId)

    it('puts a cut group back as it was, with its name and its bin', async () => {
      // The middle of the three is far below the bin.
      const id = pockets('out')
      engine.renameItemGroup(id, 'Sockets')
      await start()
      await run(['s', 't', 'out'], 'cut')
      expect(engine.getItemGroups()).toEqual([])
      await run([], 'paste')
      expect(other(id).name).toBe('Sockets')
      expect(engine.getAllShapes().map((shape) => shape.groupId)).toEqual(['a', 'a', null])
      expect(engine.getShapeBounds(engine.getAllShapes()[2].id)).toMatchObject({ minX: 35 })
    })

    it.each([{}, { hollow: true }])(
      'leaves a pasted group in its bin while one of its pockets lands there, with %o below it',
      async (settings) => {
        pockets('out')
        // Under the middle of the three, which is at 170.
        const below = { ...bin('below', 0), y: 210 }
        engine.createGroup({ ...below, metadata: { ...below.metadata, ...settings } })
        await start()
        await run(['s', 't', 'out'], 'duplicate')
        expect(bins('s', 't', 'out')).toEqual(['a', 'a', null])
        await undo()
        await run(['s', 't', 'out'], 'cut')
        // In place, and then 10 mm further each time: the fifth puts t at 90, out of the bin.
        for (const t of ['a', 'a', 'a', 'a', null]) {
          const there = engine.getAllShapes().map(({ id }) => id)
          await run([], 'paste')
          expect(bins(...there)).toEqual(['a', t, null])
        }
      }
    )

    it('leaves a pocket that was outside there when the group goes back in place', async () => {
      pockets('out')
      // The bin was moved over it by itself, so it is loose in the bin.
      engine.updateShape('out', { x: 60, y: 70 })
      expect(engine.getShape('out')!.groupId).toBeNull()
      await start()
      await run(['s', 't', 'out'], 'cut')
      await run([], 'paste')
      expect(bins()).toEqual(['a', 'a', null])
      await run([], 'paste')
      expect(bins().slice(3)).toEqual(['a', 'a', 'a'])
    })

    it('pastes a group by its middle when its bin is gone or was made hollow', async () => {
      const makeHollow = async (): Promise<void> => {
        const { metadata } = engine.getGroup('a')!
        await act(async () => engine.updateGroup('a', { metadata: { ...metadata, hollow: true } }))
      }
      pockets('out')
      await start()
      await run(['s', 't', 'out'], 'cut')
      await makeHollow()
      await run([], 'paste')
      expect(bins()).toEqual([null, null, null])
      await undo()
      await undo()
      await undo()

      await act(async () => engine.ungroupItems(['s']))
      await act(async () => void engine.groupItems(['s', 't']))
      await run(['s', 't'], 'cut')
      await makeHollow()
      await run([], 'paste')
      expect(bins('out')).toEqual([])
      await act(async () => {
        engine.removeGroup('a')
        engine.createGroup(bin('b', 0))
      })
      // 10 mm on: the refused paste counts as the one in place.
      await run([], 'paste')
      expect(bins('out')).toEqual(['b', 'b'])
    })

    it('leaves a pasted group in no bin when its bin was moved away since', async () => {
      pockets()
      await start()
      await run(['s', 't'], 'cut')
      await act(async () => engine.updateGroup('a', { x: 420 }))
      await run([], 'paste')
      expect(bins('out')).toEqual([null, null])
    })

    it('leaves a member loose that lay loose on a bin copied with it', async () => {
      pockets()
      engine.ungroupItems(['s'])
      engine.updateShape('t', { x: 80 })
      engine.updateShape('out', { x: 230, y: 40 })
      engine.createGroup(bin('c', 84))
      engine.createGroup(bin('b', 210))
      engine.groupItems(['s', 't', 'out'])
      await start()
      // Its copy of t is over c, and stays out of it.
      await run(['s', 't', 'out', 'b'], 'duplicate')
      expect(bins('s', 't', 'out')).toEqual(['a', null, null])
      await undo()

      // In no bin, it goes by its middle, which is over the bin's copy. The one on it stays loose.
      await act(async () => {
        engine.ungroupItems(['s'])
        engine.addShape(rect('far', 320, 40))
        engine.groupItems(['out', 'far'])
      })
      await run(['out', 'far', 'b'], 'duplicate')
      const [, onIt] = engine.getAllGroups().filter(({ id }) => !['a', 'c'].includes(id))
      const copies = engine
        .getAllShapes()
        .filter(({ id }) => !['s', 't', 'out', 'far'].includes(id))
      const isOnIt = copies.filter(({ x }) => x > onIt.x && x < onIt.x + onIt.width)
      expect(isOnIt.some(({ metadata }) => String(metadata?.name).includes('out'))).toBe(true)
      expect(
        copies.find(({ metadata }) => String(metadata?.name).includes('out'))!.groupId
      ).toBeNull()
    })

    it('goes by the middle for Paste here, wherever its bin is', async () => {
      pockets('out')
      await start()
      await run(['s', 't', 'out'], 'copy')
      // One row lower than it was: s and t are over the bin, and the middle isn't.
      await act(async () => commands.pasteAt({ x: 35, y: 171 }))
      expect(bins('s', 't', 'out')).toEqual([null, null, null])
    })

    it('puts copies of some of the members in no group', async () => {
      const id = pockets('out')
      await start()
      await run(['s', 't'], 'duplicate')
      expect(engine.getItemGroups()).toHaveLength(1)
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['out', 's', 't'])
      expect(added('s', 't', 'out').shapes.map((shape) => shape.itemGroupId ?? null)).toEqual([
        null,
        null
      ])
    })

    it('copies a bin with the groups in it, and a member outside only when selected', async () => {
      const id = pockets('out')
      await start()
      await run(['a'], 'duplicate')
      expect(other(id)).toMatchObject({ name: 'Group 1', members: { length: 2 } })
      await undo()

      await run(['a', 'out'], 'duplicate')
      const { members } = other(id)
      expect(members).toHaveLength(3)
      // The one outside is as far from the copy of the bin as from the bin.
      const copy = engine.getAllGroups().find((group) => group.id !== 'a')!
      const out = members.map((each) => engine.getShape(each)!).find((s) => s.groupId === null)!
      expect(engine.getShapeBounds(out.id)!.minX - copy.x).toBeCloseTo(35)
    })

    it('copies it with its bin also when its middle comes over a hollow one', async () => {
      const id = pockets('out')
      const hollow = bin('c', 126)
      engine.createGroup({ ...hollow, metadata: { ...hollow.metadata, hollow: true } })
      // The copy of the bin is at 252, so the middle of the copied three is in the hollow one.
      engine.translateShapes([{ id: 'out', dx: -258, dy: -260 }])
      await start()
      await run(['a', 'out'], 'duplicate')
      expect(other(id).members).toHaveLength(3)
    })

    it('takes no group along with one of its members in the bin', async () => {
      engine.createGroup(bin('a', 0))
      engine.addShape(rect('s', 20, 40))
      engine.addToGroup('s', 'a')
      engine.addShape(rect('out', 40, 300))
      engine.groupItems(['s', 'out'])
      await start()
      await run(['a'], 'duplicate')
      expect(engine.getItemGroups()).toHaveLength(1)
      expect(added('s', 'out').shapes).toHaveLength(1)
    })

    it('copies a pattern in a group with its source', async () => {
      const id = pockets()
      engine.addPattern(row('p', 's', 2))
      expect(engine.getItemGroupMembers(id).sort()).toEqual(['p', 't'])
      await start()
      await run(['p', 't'], 'duplicate')
      const { shapes, patterns } = added('s', 't', 'out', 'p')
      expect(shapes).toHaveLength(2)
      expect(patterns).toHaveLength(1)
      expect(other(id).members).toContain(patterns[0].id)
      expect(other(id).members).toHaveLength(2)
    })

    it('pastes a group in the bin under its middle, and not over a hollow one', async () => {
      pockets()
      engine.createGroup(bin('b', 126))
      const hollow = bin('c', 252)
      engine.createGroup({ ...hollow, metadata: { ...hollow.metadata, hollow: true } })
      await start()
      await run(['s', 't'], 'copy')
      // At 115 and 145 with the middle at 130, in bin b: the first is outside it.
      await act(async () => commands.pasteAt({ x: 130, y: 40 }))
      expect(added('s', 't', 'out').shapes.map((shape) => shape.groupId)).toEqual([null, 'b'])
      const count = engine.getAllShapes().length
      await act(async () => commands.pasteAt({ x: 260, y: 40 }))
      expect(engine.getAllShapes()).toHaveLength(count)
      // With the middle beside the hollow bin, the one over it is in no bin.
      await act(async () => commands.pasteAt({ x: 240, y: 40 }))
      expect(engine.getAllShapes().slice(count)).toMatchObject([
        { groupId: null },
        { groupId: null }
      ])
    })

    it('groups copied bins with their names and pockets', async () => {
      pockets()
      engine.createGroup(bin('b', 126))
      const id = engine.groupItems(['a', 'b'])!
      const [inside] = engine.getItemGroups().filter((each) => each.id !== id)
      await start()
      await run(['a', 'b'], 'duplicate')
      const added = engine.getItemGroups().filter((each) => ![id, inside.id].includes(each.id))
      expect(added.map(({ name, kind }) => [name, kind]).sort()).toEqual([
        ['Group 1', 'pockets'],
        ['Group 2 copy', 'bins']
      ])
    })
  })
})
