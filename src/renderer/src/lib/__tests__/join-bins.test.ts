/**
 * @vitest-environment jsdom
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
import { createLayoutEngine } from '@/layout-engine/create-engine'
import type { LayoutEngine } from '@/layout-engine'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup, LayoutPattern, LayoutShape } from '@/layout-engine/types'
import { describeChange } from '../describe-change'
import { joinBins, joinChoices, planJoin } from '../join-bins'
import type { JoinPlan } from '../join-bins'
import { notifyJoinDroppedPatterns } from '../project-notices'

vi.mock('../project-notices', () => ({ notifyJoinDroppedPatterns: vi.fn() }))

/** Two copies of `sourceId`, 12 apart along X. */
function pairOf(id: string, sourceId: string, groupId: string | null): LayoutPattern {
  return {
    id,
    sourceId,
    groupId,
    axes: [
      {
        direction: { x: 1, y: 0 },
        count: 2,
        spacing: { mode: 'pitch', value: 12, measure: 'center' }
      }
    ]
  }
}

const U = 42

/** A bin whose lower-left grid square is at `column`, `row` (rows count up the canvas). */
function bin(
  id: string,
  column: number,
  row: number,
  wide = 1,
  deep = 1,
  metadata: Partial<BinMetadata> = {}
): LayoutGroup {
  return {
    id,
    x: column * U,
    y: -row * U,
    width: wide * U,
    height: deep * U,
    rotation: 0,
    childIds: [],
    style: { fill: 'transparent', stroke: '#666666', strokeWidth: 1 },
    metadata: { widthUnits: wide, depthUnits: deep, heightUnits: 3, hasLip: true, ...metadata }
  }
}

function rect(id: string, x: number, y: number, rotation = 0): LayoutShape {
  return {
    id,
    type: 'rect',
    x,
    y,
    width: 10,
    height: 6,
    rotation,
    fill: '#bbb',
    stroke: '#000',
    strokeWidth: 1,
    groupId: null
  }
}

type Ready = Extract<JoinPlan, { kind: 'join' }>

describe('joining bins', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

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

  const ready = (ids: string[]): Ready => {
    const plan = planJoin(engine, ids, U)
    if (plan?.kind !== 'join') throw new Error(`expected a join, got ${JSON.stringify(plan)}`)
    return plan
  }

  it('makes no bin past the size limit', () => {
    engine.createGroup(bin('a', 0, 0))
    engine.createGroup(bin('b', 99, 0))
    engine.createGroup(bin('c', 0, 100))
    expect(planJoin(engine, ['a', 'b'], U)?.kind).toBe('join')
    expect(planJoin(engine, ['a', 'c'], U)).toEqual({ kind: 'tooLarge' })
  })

  it('covers the box around bins that are apart, filling the gap and corners', () => {
    // An L: a 2×1 at the origin and a 1×1 two squares up and three across.
    engine.createGroup(bin('a', 0, 0, 2, 1, { name: 'Bin 1' }))
    engine.createGroup(bin('b', 3, 2, 1, 1, { name: 'Bin 1', heightUnits: 6 }))
    const plan = ready(['a', 'b'])
    expect(plan).toMatchObject({
      x: 0,
      y: 0,
      width: 4 * U,
      height: 3 * U,
      widthUnits: 4,
      depthUnits: 3,
      heightUnits: 6,
      choices: []
    })

    const id = joinBins(engine, plan)!
    expect(engine.getAllGroups().map((g) => g.id)).toEqual([id])
    const joined = engine.getGroup(id)!
    expect(joined).toMatchObject({ x: 0, y: 0, width: 4 * U, height: 3 * U })
    expect(isBinGroup(joined) && joined.metadata).toMatchObject({
      widthUnits: 4,
      depthUnits: 3,
      heightUnits: 6,
      hasLip: true,
      name: 'Bin 1'
    })
    expect(engine.getSelectedIds()).toEqual([id])
  })

  it('needs two bins', () => {
    engine.createGroup(bin('a', 0, 0))
    engine.addShape(rect('s', 10, -10))
    expect(planJoin(engine, ['a'], U)).toBeNull()
    expect(planJoin(engine, ['a', 's'], U)).toBeNull()
  })

  it('refuses, naming it, when a bin that is not selected is in the box', () => {
    engine.createGroup(bin('a', 0, 0))
    engine.createGroup(bin('b', 2, 0))
    engine.createGroup(bin('c', 1, 0, 1, 1, { name: 'Drawer' }))
    expect(planJoin(engine, ['a', 'b'], U)).toEqual({ kind: 'blocked', blocker: 'Drawer' })
    // One just outside the box, touching it, is not in the way.
    engine.removeGroup('c')
    engine.createGroup(bin('d', 3, 0, 1, 1, { name: 'Beside' }))
    expect(planJoin(engine, ['a', 'b'], U)?.kind).toBe('join')
  })

  it('leaves pockets where they are on the canvas, in the joined bin', () => {
    engine.createGroup(bin('a', 0, 0))
    engine.createGroup(bin('b', 1, 1))
    engine.addShape(rect('in-a', 10, -12))
    engine.addToGroup('in-a', 'a')
    engine.addShape(rect('in-b', 60, -70, 30))
    engine.addToGroup('in-b', 'b')
    // Loose, in what was the gap between the two bins.
    engine.addShape(rect('loose', 60, -20))
    // Loose and outside the joined bin.
    engine.addShape(rect('away', 300, -20))
    const before = Object.fromEntries(
      ['in-a', 'in-b', 'loose', 'away'].map((id) => [id, engine.getShapeBounds(id)!])
    )

    const id = joinBins(engine, ready(['a', 'b']))!

    for (const [shapeId, box] of Object.entries(before)) {
      const after = engine.getShapeBounds(shapeId)!
      expect(after.minX, shapeId).toBeCloseTo(box.minX, 6)
      expect(after.minY, shapeId).toBeCloseTo(box.minY, 6)
      expect(after.maxX, shapeId).toBeCloseTo(box.maxX, 6)
      expect(after.maxY, shapeId).toBeCloseTo(box.maxY, 6)
    }
    const groupOf = (shapeId: string): string | null => engine.getShape(shapeId)!.groupId
    expect(groupOf('in-a')).toBe(id)
    expect(groupOf('in-b')).toBe(id)
    expect(groupOf('loose')).toBe(id)
    expect(groupOf('away')).toBeNull()
    expect(engine.getShape('in-b')!.rotation).toBe(30)
  })

  it('keeps the patterns of its pockets, in the joined bin, saying nothing', () => {
    vi.mocked(notifyJoinDroppedPatterns).mockClear()
    engine.createGroup(bin('a', 0, 0))
    engine.createGroup(bin('b', 1, 0))
    engine.addShape(rect('in-a', 10, -12))
    engine.addToGroup('in-a', 'a')
    expect(engine.addPattern(pairOf('p', 'in-a', 'a'))).toBe(true)
    expect(engine.addPattern(pairOf('outer', 'p', 'a'))).toBe(true)

    const id = joinBins(engine, ready(['a', 'b']))!

    expect(engine.getPatterns().map((p) => [p.id, p.groupId])).toEqual([
      ['p', id],
      ['outer', id]
    ])
    expect(notifyJoinDroppedPatterns).not.toHaveBeenCalled()
  })

  it('deletes the patterns of a joined bin, and says so', () => {
    vi.mocked(notifyJoinDroppedPatterns).mockClear()
    engine.createGroup(bin('a', 0, 0))
    engine.createGroup(bin('b', 1, 0))
    engine.createGroup(bin('far', 6, 0))
    expect(engine.addPattern(pairOf('bins', 'a', null))).toBe(true)
    expect(engine.addPattern(pairOf('bins-twice', 'bins', null))).toBe(true)
    expect(engine.addPattern(pairOf('kept', 'far', null))).toBe(true)

    joinBins(engine, ready(['a', 'b']))

    expect(engine.getPatterns().map((p) => p.id)).toEqual(['kept'])
    expect(notifyJoinDroppedPatterns).toHaveBeenCalledWith(2)
  })

  it('keeps the values picked for the settings the bins differ in', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Screws', hasLip: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Nuts', hasLip: false }))
    const plan = ready(['a', 'b'])
    expect(plan.choices.map((c) => c.key)).toEqual(['hasLip', 'name'])

    const id = joinBins(engine, plan, { hasLip: false, name: 'Nuts' })!
    expect(engine.getGroup(id)!.metadata).toMatchObject({ hasLip: false, name: 'Nuts' })
  })

  it('keeps the first bin’s value for a setting left out', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Screws', hasLip: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Nuts', hasLip: false }))
    const id = joinBins(engine, ready(['b', 'a']))!
    expect(engine.getGroup(id)!.metadata).toMatchObject({ hasLip: false, name: 'Nuts' })
  })

  it('is one undo step, named for the bins, that puts them back', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Bin 1' }))
    engine.createGroup(bin('b', 2, 0, 1, 1, { name: 'Bin 2' }))
    engine.addShape(rect('in-a', 10, -12))
    engine.addToGroup('in-a', 'a')
    const before = engine.toSnapshot()
    // What the undo history records: a snapshot each time the engine reports a change.
    const recorded = new Set<string>()
    const record = (): void => void recorded.add(JSON.stringify(engine.toSnapshot()))
    const events = [
      'shapeMoved',
      'shapeResized',
      'groupMoved',
      'groupResized',
      'shapeCreated',
      'shapeDeleted',
      'shapeUpdated',
      'groupChanged'
    ] as const
    for (const event of events) engine.on(event, record)

    joinBins(engine, ready(['a', 'b']))

    expect(recorded.size, 'every report sees the finished join').toBe(1)
    const after = engine.toSnapshot()
    expect(describeChange(before, after)).toBe('Join Bin 1 and Bin 2')
    engine.loadSnapshot(before)
    expect(engine.toSnapshot()).toEqual(before)
  })
})

describe('joining hollow bins', () => {
  let engine: LayoutEngine
  let container: HTMLDivElement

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

  const hollowChoice = (plan: JoinPlan | null): unknown =>
    plan?.kind === 'join' ? plan.choices.find((c) => c.key === 'hollow') : 'not a join'

  it('asks whether to keep Hollow when the bins have no pockets', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Tray' }))
    const plan = planJoin(engine, ['a', 'b'], U)
    expect(hollowChoice(plan)).toMatchObject({
      label: 'Hollow',
      options: [
        { value: true, label: 'On' },
        { value: false, label: 'Off' }
      ]
    })
    const id = joinBins(engine, plan as Extract<JoinPlan, { kind: 'join' }>, { hollow: true })!
    expect(engine.getGroup(id)!.metadata).toMatchObject({ hollow: true })
  })

  it('makes the joined bin solid, without asking, when it will have pockets', () => {
    // The first bin is hollow; the second has a pocket.
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Tray' }))
    engine.addShape(rect('in-b', 60, -20))
    engine.addToGroup('in-b', 'b')
    const plan = planJoin(engine, ['a', 'b'], U)
    expect(plan).toMatchObject({ kind: 'join', choices: [] })

    const id = joinBins(engine, plan as Extract<JoinPlan, { kind: 'join' }>)!
    expect(engine.getGroup(id)!.metadata?.hollow ?? false).toBe(false)
    expect(engine.getShape('in-b')!.groupId).toBe(id)
  })

  it('does the same when a loose shape would be taken in', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 2, 0, 1, 1, { name: 'Tray' }))
    // In the gap between them.
    engine.addShape(rect('loose', 60, -20))
    const plan = planJoin(engine, ['a', 'b'], U)
    expect(plan).toMatchObject({ kind: 'join', choices: [] })
    const id = joinBins(engine, plan as Extract<JoinPlan, { kind: 'join' }>)!
    expect(engine.getGroup(id)!.metadata?.hollow ?? false).toBe(false)
    expect(engine.getShape('loose')!.groupId).toBe(id)
  })

  /** A divider along x, centered on (x, y) on the canvas. */
  const divider = (id: string, x: number, y: number): LayoutShape => ({
    ...rect(id, x, y),
    type: 'divider',
    length: 20,
    thickness: 1
  })

  it('makes the joined bin hollow, without asking, when it will have dividers', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Tray' }))
    engine.addShape(divider('d', 21, -21))
    engine.addToGroup('d', 'a')
    const plan = planJoin(engine, ['a', 'b'], U)
    expect(plan).toMatchObject({ kind: 'join', choices: [] })

    const id = joinBins(engine, plan as Extract<JoinPlan, { kind: 'join' }>)!
    expect(engine.getGroup(id)!.metadata).toMatchObject({ hollow: true })
    expect(engine.getShape('d')).toMatchObject({ groupId: id, type: 'divider', length: 20 })
    // Where it was on the canvas: the joined bin's center is at (42, -21).
    expect(engine.getShape('d')!.x).toBeCloseTo(-21)
  })

  it('refuses bins with dividers and bins with pockets, naming one of each', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 1, 0, 1, 1, { name: 'Box' }))
    engine.addShape(divider('d', 21, -21))
    engine.addToGroup('d', 'a')
    engine.addShape(rect('p', 63, -21))
    engine.addToGroup('p', 'b')
    expect(planJoin(engine, ['a', 'b'], U)).toEqual({
      kind: 'mixed',
      divided: 'Tray',
      pocketed: 'Box'
    })
  })

  it('joins hollow bins into a hollow bin, which leaves loose shapes out and says so', () => {
    engine.createGroup(bin('a', 0, 0, 1, 1, { name: 'Tray', hollow: true }))
    engine.createGroup(bin('b', 2, 0, 1, 1, { name: 'Tray', hollow: true }))
    // In the gap between them.
    engine.addShape(rect('loose', 60, -20))
    const refused: { groupId: string | null; shapeIds: string[]; moved: boolean }[] = []
    engine.on('shapesRefused', (e) => refused.push(e))

    const plan = planJoin(engine, ['a', 'b'], U)
    expect(plan).toMatchObject({ kind: 'join', choices: [] })
    const id = joinBins(engine, plan as Extract<JoinPlan, { kind: 'join' }>)!
    expect(engine.getGroup(id)!.metadata).toMatchObject({ hollow: true })
    expect(engine.getShape('loose')!.groupId).toBeNull()
    expect(refused).toEqual([{ groupId: id, shapeIds: ['loose'], moved: false }])
  })
})

describe('joinChoices', () => {
  const meta = (metadata: Partial<BinMetadata>): LayoutGroup & { metadata: BinMetadata } =>
    bin('x', 0, 0, 1, 1, metadata) as LayoutGroup & { metadata: BinMetadata }

  it('asks about nothing when the bins differ only in size and height', () => {
    expect(
      joinChoices([meta({ name: 'A', heightUnits: 3 }), meta({ name: 'A', heightUnits: 6 })])
    ).toEqual([])
  })

  it('lists each value with the bins that have it, in the order selected', () => {
    const choices = joinChoices([
      meta({ name: 'Screws', hasLip: true }),
      meta({ name: 'Nuts', hasLip: false }),
      meta({ name: 'Bolts', hasLip: true })
    ])
    expect(choices).toEqual([
      {
        key: 'hasLip',
        label: 'Stacking lip',
        options: [
          { value: true, label: 'On', bins: ['Screws', 'Bolts'] },
          { value: false, label: 'Off', bins: ['Nuts'] }
        ]
      },
      {
        key: 'name',
        label: 'Name',
        options: [
          { value: 'Screws', label: 'Screws', bins: ['Screws'] },
          { value: 'Nuts', label: 'Nuts', bins: ['Nuts'] },
          { value: 'Bolts', label: 'Bolts', bins: ['Bolts'] }
        ]
      }
    ])
  })

  it('counts a bin with no Hollow setting as solid', () => {
    expect(joinChoices([meta({ hollow: false }), meta({})])).toEqual([])
    const [hollow] = joinChoices([meta({}), meta({ hollow: true })])
    expect(hollow.options.map((o) => [o.value, o.label])).toEqual([
      [false, 'Off'],
      [true, 'On']
    ])
    // A joined bin with pockets stays solid: Hollow is not offered.
    expect(joinChoices([meta({}), meta({ hollow: true })], { holdsShapes: true })).toEqual([])
  })

  it('counts a missing or empty name as no name', () => {
    const [name] = joinChoices([meta({ name: '' }), meta({}), meta({ name: 'Tray' })])
    expect(name.options.map((o) => [o.value, o.label])).toEqual([
      [undefined, 'No name'],
      ['Tray', 'Tray']
    ])
  })
})
