/**
 * Joining the selected bins into one bin that covers the box around them, gaps and corners
 * filled. Pockets stay where they are on the canvas. The joined bin is as tall as the tallest;
 * for every other setting the bins differ in, the person picks which bin's value to keep. A
 * joined bin with pockets is solid: a hollow bin holds none. One with dividers is hollow, so
 * bins with dividers and bins with pockets are not joined.
 */
import { boundsOf } from '@/layout-engine/arrange'
import { checkGroupCollision } from '@/layout-engine/collision'
import { isHollowBin } from '@/layout-engine/bin-contents'
import { boxCenter, groupContainsPoint } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup, isDivider } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { storedName } from './item-name'
import { wholeShapeBounds } from './pattern-bounds'
import { notifyJoinDroppedPatterns } from './project-notices'
import { BIN_LIMITS } from '../../../shared/bin-limits'

type Bin = LayoutGroup & { metadata: BinMetadata }

/** One value a setting can take, and the bins that have it. */
export interface JoinOption {
  /** The value as stored; `undefined` when the bins have none. */
  value: unknown
  /** The value as shown: "On", "Off", a name. */
  label: string
  /** Names of the bins with this value, in the order they were selected. */
  bins: string[]
}

/** A setting the selected bins differ in. */
export interface JoinChoice {
  /** The metadata key it is stored under. */
  key: string
  /** What the setting is called in the sidebar. */
  label: string
  /** Each value it has, in the order of the first bin to have it. */
  options: JoinOption[]
}

export type JoinPlan =
  | {
      kind: 'join'
      /** The bins, in the order they were selected. */
      binIds: string[]
      /** The joined bin's box: lower-left corner, as `LayoutGroup` stores it. */
      x: number
      y: number
      width: number
      height: number
      widthUnits: number
      depthUnits: number
      heightUnits: number
      /** The settings to ask about. Empty when the bins agree on all of them. */
      choices: JoinChoice[]
    }
  /** A bin that isn't selected is in the box. `blocker` is its name, or "Another bin". */
  | { kind: 'blocked'; blocker: string }
  /**
   * Some bins have dividers and others pockets, which no bin can hold together. Each is the
   * name of the first such bin, or "a bin".
   */
  | { kind: 'mixed'; divided: string; pocketed: string }
  /** The joined bin would be past the size limit. */
  | { kind: 'tooLarge' }

/** Settings that are not asked about: the size comes from the box, the height is the tallest. */
const SIZE_KEYS = new Set(['widthUnits', 'depthUnits', 'heightUnits'])

const SETTING_LABELS: Record<string, string> = {
  name: 'Name',
  hasLip: 'Stacking lip',
  hollow: 'Hollow'
}

/** A setting's value as it counts: an empty name is no name, and a bin with no `hollow` is solid. */
function settingValue(bin: Bin, key: string): unknown {
  if (key === 'name') return storedName(bin.metadata)
  if (key === 'hollow') return bin.metadata.hollow === true
  return bin.metadata[key]
}

function valueLabel(key: string, value: unknown): string {
  if (key === 'name') return typeof value === 'string' && value !== '' ? value : 'No name'
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  if (value === undefined) return 'None'
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : JSON.stringify(value)
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * The settings `bins` differ in, with each value they have. With `holdsShapes`, the joined bin
 * will have pockets, so Hollow is not offered: it stays off. With `holdsDividers`, it will
 * have dividers, so Hollow stays on.
 */
export function joinChoices(
  bins: Bin[],
  { holdsShapes = false, holdsDividers = false } = {}
): JoinChoice[] {
  const keys: string[] = []
  for (const bin of bins) {
    for (const key of Object.keys(bin.metadata)) {
      if (!SIZE_KEYS.has(key) && !keys.includes(key)) keys.push(key)
    }
  }
  const choices: JoinChoice[] = []
  for (const key of keys) {
    const options: JoinOption[] = []
    for (const bin of bins) {
      const value = settingValue(bin, key)
      if (key === 'hollow' && holdsShapes && value === true) continue
      if (key === 'hollow' && holdsDividers && value === false) continue
      // As the sidebar lists a bin with no name.
      const binLabel = storedName(bin.metadata) ?? 'Bin'
      const option = options.find((o) => same(o.value, value))
      if (option) option.bins.push(binLabel)
      else options.push({ value, label: valueLabel(key, value), bins: [binLabel] })
    }
    if (options.length > 1) choices.push({ key, label: SETTING_LABELS[key] ?? key, options })
  }
  return choices
}

/** The selected bins, in the order they were selected. */
function selectedBins(engine: LayoutEngine, selectedIds: string[]): Bin[] {
  return selectedIds.flatMap((id) => {
    const group = engine.getGroup(id)
    return group && isBinGroup(group) ? [group] : []
  })
}

/** Whether `selectedIds` holds two or more bins to join. */
export function canJoin(engine: LayoutEngine, selectedIds: string[]): boolean {
  return selectedBins(engine, selectedIds).length >= 2
}

/**
 * What joining the bins among `selectedIds` would make, or null when fewer than two bins are
 * selected. `baseUnit` is the grid unit, in mm.
 */
export function planJoin(
  engine: LayoutEngine,
  selectedIds: string[],
  baseUnit: number
): JoinPlan | null {
  const bins = selectedBins(engine, selectedIds)
  if (bins.length < 2) return null
  // Bin x/y is the lower-left corner, with y increasing downward.
  const left = Math.min(...bins.map((b) => b.x))
  const right = Math.max(...bins.map((b) => b.x + b.width))
  const top = Math.min(...bins.map((b) => b.y - b.height))
  const bottom = Math.max(...bins.map((b) => b.y))
  const box = { x: left, y: bottom, width: right - left, height: bottom - top }
  const widthUnits = Math.round(box.width / baseUnit)
  const depthUnits = Math.round(box.height / baseUnit)
  if (widthUnits > BIN_LIMITS.widthUnits || depthUnits > BIN_LIMITS.depthUnits) {
    return { kind: 'tooLarge' }
  }

  const ids = new Set(bins.map((b) => b.id))
  const blockerId = checkGroupCollision(box, '', engine.getAllGroups(), ids)
  if (blockerId) {
    const blocker = engine.getGroup(blockerId)
    return { kind: 'blocked', blocker: storedName(blocker?.metadata) ?? 'Another bin' }
  }
  const held = contents(engine, bins, box)
  const dividedBin = bins.find((bin) => held.some((item) => holds(bin, item, true)))
  const pocketedBin = bins.find((bin) => held.some((item) => holds(bin, item, false)))
  if (dividedBin && pocketedBin) {
    return {
      kind: 'mixed',
      divided: storedName(dividedBin.metadata) ?? 'a bin',
      pocketed: storedName(pocketedBin.metadata) ?? 'a bin'
    }
  }
  const holdsDividers = dividedBin !== undefined
  // Loose shapes taken in are pockets, unless the joined bin is hollow and leaves them out.
  const holdsShapes = !holdsDividers && held.length > 0

  return {
    kind: 'join',
    binIds: bins.map((b) => b.id),
    ...box,
    widthUnits,
    depthUnits,
    heightUnits: Math.max(...bins.map((b) => b.metadata.heightUnits)),
    choices: joinChoices(bins, { holdsShapes, holdsDividers })
  }
}

/** Whether `item` is a divider in `bin` (`divider`), or a pocket in it. */
function holds(bin: Bin, item: { shape: LayoutShape; loose: boolean }, divider: boolean): boolean {
  return !item.loose && isDivider(item.shape) === divider && bin.childIds.includes(item.shape.id)
}

/**
 * Whether the joined bin can take a loose shape: not one of a group of pockets (spec 016) that
 * is in a bin which isn't joined, or in none and with its middle outside `box`.
 */
function looseFinder(
  engine: LayoutEngine,
  bins: Bin[],
  box: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>
): (shape: LayoutShape) => boolean {
  if (engine.getItemGroups().length === 0) return () => true
  const known = new Map<string, boolean>()
  const takes = (itemGroup: string): boolean => {
    const members = engine
      .getAllShapes()
      .filter(({ id }) => engine.getItemGroupOf(id) === itemGroup)
    const binId = members.find(({ groupId }) => groupId !== null)?.groupId
    if (binId) return bins.some(({ id }) => id === binId)
    const boxes = wholeShapeBounds(
      engine,
      members.map(({ id }) => id)
    )
    const middle = boxCenter(boundsOf([...boxes.values()]))
    return groupContainsPoint(box, middle.x, middle.y)
  }
  return ({ id }) => {
    const itemGroup = engine.getItemGroupOf(id)
    if (itemGroup === null) return true
    if (!known.has(itemGroup)) known.set(itemGroup, takes(itemGroup))
    return known.get(itemGroup)!
  }
}

/**
 * What the joined bin will hold: every pocket of `bins`, placed on the canvas where it is now
 * (a pocket in a bin is stored from its center), and the loose shapes whose box center is in
 * `box`, as when a bin is resized over them.
 */
function contents(
  engine: LayoutEngine,
  bins: Bin[],
  box: Pick<LayoutGroup, 'x' | 'y' | 'width' | 'height'>
): { shape: LayoutShape; loose: boolean }[] {
  const canTake = looseFinder(engine, bins, box)
  return engine.getAllShapes().flatMap((shape): { shape: LayoutShape; loose: boolean }[] => {
    const bin = bins.find((b) => b.id === shape.groupId)
    if (bin) {
      const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
      const placed: LayoutShape = {
        ...shape,
        x: center.x + shape.x,
        y: center.y + shape.y,
        groupId: null
      }
      return [{ shape: placed, loose: false }]
    }
    if (shape.groupId !== null) return []
    const bounds = engine.getShapeBounds(shape.id)
    const center = bounds && boxCenter(bounds)
    const inside = center !== undefined && groupContainsPoint(box, center.x, center.y)
    return inside && canTake(shape) ? [{ shape, loose: true }] : []
  })
}

/**
 * Join the bins `plan` names into one, as one change, and select it. `picked` is the value to
 * keep for each setting in `plan.choices`, by key; a setting left out keeps the first bin's.
 * Loose shapes whose center is in the joined bin go in it, as they do when a bin is resized
 * over them. Hollow bins join into a hollow bin, which leaves them loose and says so with
 * `shapesRefused`, as a hollow bin resized over them does. Returns the joined bin's id.
 */
export function joinBins(
  engine: LayoutEngine,
  plan: Extract<JoinPlan, { kind: 'join' }>,
  picked: Record<string, unknown> = {},
  newId: () => string = () => crypto.randomUUID()
): string | null {
  const bins = plan.binIds.flatMap((id) => {
    const group = engine.getGroup(id)
    return group && isBinGroup(group) ? [group] : []
  })
  if (bins.length < 2) return null
  const [first] = bins

  const metadata: BinMetadata = {
    ...first.metadata,
    widthUnits: plan.widthUnits,
    depthUnits: plan.depthUnits,
    heightUnits: plan.heightUnits
  }
  for (const choice of plan.choices) {
    if (!(choice.key in picked)) continue
    const value = picked[choice.key]
    if (value === undefined) delete metadata[choice.key]
    else metadata[choice.key] = value
  }
  const held = contents(engine, bins, plan)
  // A bin with pockets is solid, even when the first bin was hollow. Hollow bins stay hollow,
  // and one with dividers is hollow.
  if (held.some((item) => !item.loose && isDivider(item.shape))) metadata.hollow = true
  else if (held.length > 0 && !bins.every(isHollowBin)) delete metadata.hollow
  const joined: LayoutGroup = {
    ...first,
    id: newId(),
    x: plan.x,
    y: plan.y,
    width: plan.width,
    height: plan.height,
    childIds: [],
    metadata
  }
  // In place of the bins that were in a group (spec 016), in the first one's.
  const [itemGroupId] = bins.flatMap((bin) => engine.getItemGroupOf(bin.id) ?? [])
  if (itemGroupId) joined.itemGroupId = itemGroupId

  const binIds = new Set(bins.map((b) => b.id))
  const pockets = held.filter((item) => !item.loose).map((item) => item.shape)
  const loose = held.filter((item) => item.loose).map((item) => item.shape)

  // Pockets are put back under their own ids, so patterns of them stay. Patterns of a bin
  // can't: the joined bin is a new one.
  const patterns = engine.getPatterns().map((pattern) => pattern.id)
  engine.clearSelection()
  engine.batch(() => {
    // Where they were: that a pocket goes in the joined bin is no move of its group.
    engine.batch(
      () => {
        for (const shape of pockets) engine.removeShape(shape.id)
        for (const id of binIds) engine.removeGroup(id)
        engine.createGroup(joined)
        for (const shape of pockets) {
          engine.addShape(shape)
          engine.addToGroup(shape.id, joined.id)
        }
      },
      { binsSettled: true }
    )
    // A hollow bin refuses them, and the engine says so.
    for (const shape of loose) engine.addToGroup(shape.id, joined.id)
  })
  const dropped = patterns.filter((id) => !engine.getPattern(id)).length
  if (dropped > 0) notifyJoinDroppedPatterns(dropped)
  engine.select([joined.id])
  return joined.id
}
