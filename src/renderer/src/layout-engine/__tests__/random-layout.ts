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

/** A change of some pockets of a group. */
export interface GroupMove {
  /** The pockets it moves. */
  goes: ReadonlySet<string>
  /** Whether a group moved as a whole goes by its middle. */
  byCenter: boolean
}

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
  const binAt = ({ x, y }: Point): LayoutGroup | undefined => {
    const toCenter = (b: LayoutGroup): number =>
      Math.round(Math.hypot(x - b.x - b.width / 2, y - b.y + b.height / 2) / NEAR)
    return engine
      .getAllGroups()
      .filter((b) => isOver({ x, y }, b))
      .sort((a, b) => toCenter(a) - toCenter(b))[0]
  }

  const read = (): State => {
    const at = new Map<string, Point>()
    const binOf = new Map<string, string | null>()
    for (const id of bins) at.set(id, engine.getGroup(id)!)
    for (const id of pockets) {
      const { minX, maxX, minY, maxY } = engine.getShapeBounds(id)!
      at.set(id, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 })
      binOf.set(id, engine.getShape(id)!.groupId)
    }
    return { at: new Map([...at].map(([id, { x, y }]) => [id, { x, y }])), binOf }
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
  /** Whether a member of a group is where this bin holds it. */
  const isIn = (bin: LayoutGroup, id: string, at: Point): boolean => {
    if (!isPatterned(id)) return isOver(at, bin)
    return copiesOf(id, at).some(
      ({ minX, maxX, minY, maxY }) =>
        minX < bin.x + bin.width - NEAR &&
        maxX > bin.x + NEAR &&
        minY < bin.y - NEAR &&
        maxY > bin.y - bin.height + NEAR
    )
  }

  /** The bin each member of a group should be in after a move of some of its pockets (rule 1 to 3). */
  const expectedBins = (
    members: string[],
    before: State,
    after: State,
    move: GroupMove
  ): Array<string | null> => {
    const at = (id: string): Point => after.at.get(id)!
    const was = (id: string): string | null => before.binOf.get(id)!
    const isWhole = members.every((id) => move.goes.has(id))
    const keeper = members.find((id) => {
      const bin = was(id) && engine.getGroup(was(id)!)
      return bin && (!move.goes.has(id) || (!(isWhole && move.byCenter) && isIn(bin, id, at(id))))
    })
    if (keeper) {
      const bin = engine.getGroup(was(keeper)!)!
      return members.map((id) => {
        if (!move.goes.has(id)) return was(id)
        return isIn(bin, id, at(id)) ? bin.id : null
      })
    }
    const boxes = members.flatMap((id) => copiesOf(id, at(id)))
    const middle = (low: keyof ShapeAABB, high: keyof ShapeAABB): number =>
      (Math.min(...boxes.map((box) => box[low])) + Math.max(...boxes.map((box) => box[high]))) / 2
    const bin = binAt({ x: middle('minX', 'maxX'), y: middle('minY', 'maxY') })
    return members.map((id) => (bin && !isHollow(bin) && isIn(bin, id, at(id)) ? bin.id : null))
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
    isIn,
    expectedBins
  }
}

export type RandomLayout = ReturnType<typeof randomLayout>
