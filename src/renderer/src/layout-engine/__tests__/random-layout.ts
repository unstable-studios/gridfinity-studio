/**
 * Random layouts of bins, pockets, patterns and item groups (spec 016), for tests that check the
 * same rules in many of them. Each comes from a number, so one that fails can be made again.
 */
import { SHAPE_STYLE } from '@/lib/shape-style'
import type { ShapeAABB } from '../containment'
import type { LayoutEngine } from '../interface'
import type { LayoutGroup, LayoutPattern } from '../types'

const U = 42
/** Places nearer than this are the same: positions are rounded. */
const NEAR = 1e-6

export interface Point {
  x: number
  y: number
}

/** Where the bins and pockets are, a pattern by its pocket, and the bin of each pocket. */
export interface State {
  at: Map<string, Point>
  binOf: Map<string, string | null>
}

/** Everything in a layout, its bins as they were then. */
export interface Everything extends State {
  bins: LayoutGroup[]
}

/** A change of some pockets of a group. */
export interface GroupMove {
  /** The pockets it moves. */
  goes: ReadonlySet<string>
  /** Whether a group moved as a whole goes by its middle. */
  byCenter: boolean
}

/** A move on the canvas, or by a command. */
export interface Drop extends GroupMove {
  by: Point
  /** The pockets of a pattern moved by themselves, not as the whole pattern. */
  alone: ReadonlySet<string>
}

/** Whether two bins are on top of each other, more than touching. */
export function overlap(a: LayoutGroup, b: LayoutGroup): boolean {
  return (
    a.x < b.x + b.width - NEAR &&
    b.x < a.x + a.width - NEAR &&
    a.y - a.height < b.y - NEAR &&
    b.y - b.height < a.y - NEAR
  )
}

/** The grid line nearest to a place along one axis. */
const onGrid = (value: number): number => Math.round(value / U) * U

/** Random numbers from 0 to 1, the same ones for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface RandomChoices {
  between(low: number, high: number): number
  oneIn(n: number): boolean
  pick<T>(items: readonly T[]): T
  /** From one to `most` of these, in any order. */
  some<T>(items: readonly T[], most: number): T[]
}

export function randomChoices(seed: number): RandomChoices {
  const random = randomFrom(seed)
  const between = (low: number, high: number): number => low + random() * (high - low)
  const oneIn = (n: number): boolean => random() < 1 / n
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]
  const some = <T>(items: readonly T[], most: number): T[] => {
    const count = 1 + Math.floor(random() * most)
    return [...items].sort(() => random() - 0.5).slice(0, count)
  }

  return { between, oneIn, pick, some }
}

/** Put a random layout on an empty canvas. Without groups when not `grouped`. */
export function randomLayout(
  engine: LayoutEngine,
  { between, oneIn, pick, some }: RandomChoices,
  grouped: boolean
) {
  const bins: string[] = []
  const pockets: string[] = []
  /** The outermost pattern of each patterned pocket. */
  const patternOf = new Map<string, string>()
  const whole = (id: string): string => patternOf.get(id) ?? id

  const isHollow = (bin: LayoutGroup): boolean => bin.metadata?.hollow === true
  const isOver = ({ x, y }: Point, b: LayoutGroup): boolean =>
    x >= b.x - NEAR && x <= b.x + b.width + NEAR && y <= b.y + NEAR && y >= b.y - b.height - NEAR
  /** The bin at a point: of two that share an edge it is on, the one with the nearer center. */
  const binAt = ({ x, y }: Point, all = engine.getAllGroups()): LayoutGroup | undefined => {
    const toCenter = (b: LayoutGroup): number =>
      Math.round(Math.hypot(x - b.x - b.width / 2, y - b.y + b.height / 2) / NEAR)
    return all.filter((b) => isOver({ x, y }, b)).sort((a, b) => toCenter(a) - toCenter(b))[0]
  }

  const read = (): Everything => {
    const at = new Map<string, Point>()
    const binOf = new Map<string, string | null>()
    for (const id of bins) at.set(id, engine.getGroup(id)!)
    for (const id of pockets) {
      const { minX, maxX, minY, maxY } = engine.getShapeBounds(id)!
      at.set(id, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 })
      binOf.set(id, engine.getShape(id)!.groupId)
    }
    return {
      at: new Map([...at].map(([id, { x, y }]) => [id, { x, y }])),
      binOf,
      bins: engine.getAllGroups()
    }
  }

  const itemGroupOf = (id: string): string | null => engine.getItemGroupOf(id)
  /** The pockets of a group, a pattern's by its source. */
  const pocketsIn = (itemGroup: string | null): string[] =>
    itemGroup === null ? [] : pockets.filter((id) => itemGroupOf(id) === itemGroup)

  const isPatterned = (id: string): boolean =>
    engine.getPatterns().some(({ sourceId }) => sourceId === id)
  /** The box around each copy of a pocket. */
  const copiesOf = (id: string, { x, y }: Point): ShapeAABB[] => {
    let at = [{ x, y }]
    let source = id
    for (;;) {
      const pattern = engine.getPatterns().find(({ sourceId }) => sourceId === source)
      if (!pattern) break
      const [{ direction, count, spacing }] = pattern.axes
      const pitch = spacing.mode === 'pitch' ? spacing.value : 0
      at = at.flatMap((from) =>
        Array.from({ length: count }, (_, i) => ({
          x: from.x + i * pitch * direction.x,
          // Up is up in a pattern, and down on the canvas.
          y: from.y - i * pitch * direction.y
        }))
      )
      source = pattern.id
    }
    return at.map((c) => ({ minX: c.x - 5, maxX: c.x + 5, minY: c.y - 5, maxY: c.y + 5 }))
  }
  /** Whether one of these copies is over a bin. */
  const reaches = (copies: ShapeAABB[], bin: LayoutGroup): boolean =>
    copies.some(
      ({ minX, maxX, minY, maxY }) =>
        minX < bin.x + bin.width - NEAR &&
        maxX > bin.x + NEAR &&
        minY < bin.y - NEAR &&
        maxY > bin.y - bin.height + NEAR
    )
  const middleOf = (boxes: ShapeAABB[]): Point => {
    const middle = (low: 'minX' | 'minY', high: 'maxX' | 'maxY'): number =>
      (Math.min(...boxes.map((box) => box[low])) + Math.max(...boxes.map((box) => box[high]))) / 2
    return { x: middle('minX', 'maxX'), y: middle('minY', 'maxY') }
  }
  /** Whether a member of a group is where this bin holds it. */
  const isIn = (bin: LayoutGroup, id: string, at: Point): boolean =>
    isPatterned(id) ? reaches(copiesOf(id, at), bin) : isOver(at, bin)

  /** The bin a group keeps when some of its pockets have moved to `at`, if any (rule 1). */
  const binKept = (
    members: string[],
    { goes, byCenter }: GroupMove,
    was: State['binOf'],
    at: (id: string) => Point,
    all: LayoutGroup[]
  ): LayoutGroup | undefined => {
    const isPut = byCenter && members.every((id) => goes.has(id))
    return members.flatMap((id) => {
      const bin = all.find((b) => b.id === was.get(id))
      return bin && (!goes.has(id) || (!isPut && isIn(bin, id, at(id)))) ? bin : []
    })[0]
  }

  /** The bin each member of a group should be in after a move of some of its pockets (rule 1 to 3). */
  const expectedBins = (
    members: string[],
    before: State,
    after: State,
    move: GroupMove
  ): Array<string | null> => {
    const at = (id: string): Point => after.at.get(id)!
    const kept = binKept(members, move, before.binOf, at, engine.getAllGroups())
    if (kept) {
      return members.map((id) => {
        if (!move.goes.has(id)) return before.binOf.get(id)!
        return isIn(kept, id, at(id)) ? kept.id : null
      })
    }
    const bin = binAt(middleOf(members.flatMap((id) => copiesOf(id, at(id)))))
    return members.map((id) => (bin && !isHollow(bin) && isIn(bin, id, at(id)) ? bin.id : null))
  }

  /** The bin a pocket or pattern in no group is over, that can refuse it. */
  const binFor = (id: string, at: Point, all: LayoutGroup[], alone: boolean) => {
    const own = binAt(at, all)
    if (!isPatterned(id)) return own
    const copies = copiesOf(id, at)
    const under = binAt(middleOf(copies), all)
    const middle = under && reaches(copies, under) ? under : undefined
    if (!alone) return middle ?? own
    // The pocket itself is moved: a hollow bin its center is not in is no reason to refuse it.
    return middle && !isHollow(middle) ? middle : own
  }

  /**
   * Whether a drop should be refused: a bin on one that stays, or a pocket, or the middle of a
   * group, over a hollow bin it was not over before. The bins snap as the first of them does, and
   * which that is depends on the order they were selected in: both answers when it matters.
   */
  const refusals = (before: Everything, move: Drop): Set<boolean> => {
    const { goes, by, alone } = move
    const going = before.bins.filter(({ id }) => goes.has(id))
    const shifts = going.map(({ x, y }) => ({ x: onGrid(x + by.x) - x, y: onGrid(y + by.y) - y }))
    const inGoing = (id: string): boolean => goes.has(before.binOf.get(id) ?? '')
    const dropped = pockets.filter(
      (id) => goes.has(id) && !inGoing(id) && !pocketsIn(itemGroupOf(id)).some(inGoing)
    )
    const was = (id: string): Point => before.at.get(id)!
    const at = (id: string): Point => {
      const { x, y } = was(id)
      return goes.has(id) ? { x: x + by.x, y: y + by.y } : { x, y }
    }
    const isRefused = (shift: Point): boolean => {
      const all = before.bins.map((b) =>
        goes.has(b.id) ? { ...b, x: b.x + shift.x, y: b.y + shift.y } : b
      )
      const [moved, stayed] = [true, false].map((is) => all.filter((b) => goes.has(b.id) === is))
      if (moved.some((bin) => stayed.some((other) => overlap(bin, other)))) return true
      return dropped.some((id) => {
        const itemGroup = itemGroupOf(id)
        if (itemGroup === null) {
          const under = binFor(id, at(id), all, alone.has(id))
          return (
            under &&
            isHollow(under) &&
            under.id !== binFor(id, was(id), before.bins, alone.has(id))?.id
          )
        }
        const members = pocketsIn(itemGroup)
        if (binKept(members, move, before.binOf, at, all)) return false
        const under = binAt(middleOf(members.flatMap((m) => copiesOf(m, at(m)))), all)
        const start = binAt(middleOf(members.flatMap((m) => copiesOf(m, was(m)))), before.bins)
        return under && isHollow(under) && under.id !== start?.id
      })
    }
    return new Set((shifts.length > 0 ? shifts : [{ x: 0, y: 0 }]).map(isRefused))
  }

  const columns = 3
  for (let i = 0; i < columns; i++) {
    // Bins can be off the grid, as after it was moved.
    const off = oneIn(3) ? between(0, 30) : 0
    const isHollow = i > 0 && oneIn(5)
    const bin: LayoutGroup = {
      id: `bin${i}`,
      x: i * 3 * U + off,
      y: 2 * U + pick([-U, 0, 0, U]),
      width: 2 * U,
      height: 2 * U,
      rotation: 0,
      childIds: [],
      style: { fill: 'transparent', stroke: '#60a5fa', strokeWidth: 1 },
      metadata: {
        widthUnits: 2,
        depthUnits: 2,
        heightUnits: 3,
        hasLip: true,
        name: `bin${i}`,
        ...(isHollow ? { hollow: true } : {})
      }
    }
    engine.createGroup(bin)
    bins.push(bin.id)
  }
  for (let i = 0; i < 9; i++) {
    const id = `s${i}`
    const at = { x: between(-60, columns * 3 * U), y: between(-60, 3 * U + 20) }
    engine.addShape({
      ...SHAPE_STYLE,
      id,
      type: 'rect',
      ...at,
      width: 10,
      height: 10,
      groupId: null,
      metadata: { name: id }
    })
    pockets.push(id)
    const under = binAt(at)
    // The others stay loose over it.
    if (under && !isHollow(under) && !oneIn(4)) engine.addToGroup(id, under.id)
  }
  for (const id of pockets.slice(0, 3)) {
    if (oneIn(3)) continue
    let source = id
    for (let level = 0; level < (oneIn(4) ? 2 : 1); level++) {
      const pattern: LayoutPattern = {
        id: `p${level}-${id}`,
        sourceId: source,
        groupId: null,
        axes: [
          {
            direction: level === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 },
            count: pick([2, 3]),
            spacing: { mode: 'pitch', value: between(12, 40), measure: 'center' }
          }
        ]
      }
      engine.addPattern(pattern)
      source = pattern.id
    }
    patternOf.set(id, source)
  }
  if (grouped) {
    // Null for those that can't be grouped, as with members in two bins.
    for (let i = 0; i < 4; i++) {
      const bin = pick(bins)
      const inIt = pockets.filter((id) => [bin, null].includes(engine.getShape(id)!.groupId))
      if (inIt.length > 1) engine.groupItems(some(inIt, 4).map(whole))
    }
    if (oneIn(3)) engine.groupItems(some(bins, 3))
  }

  return {
    bins,
    pockets,
    patternOf,
    whole,
    isHollow,
    binAt,
    read,
    itemGroupOf,
    pocketsIn,
    copiesOf,
    isIn,
    expectedBins,
    refusals
  }
}

export type RandomLayout = ReturnType<typeof randomLayout>
