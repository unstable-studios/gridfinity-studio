/**
 * Joining the selected bins into one bin that covers the box around them, gaps and corners
 * filled. Pockets stay where they are on the canvas. The joined bin is as tall as the tallest;
 * for every other setting the bins differ in, the person picks which bin's value to keep.
 */
import { checkGroupCollision } from '@/layout-engine/collision'
import { groupContainsPoint } from '@/layout-engine/containment'
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup } from '@/layout-engine/types'
import type { BinMetadata, LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { storedName } from './item-name'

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

/** Settings that are not asked about: the size comes from the box, the height is the tallest. */
const SIZE_KEYS = new Set(['widthUnits', 'depthUnits', 'heightUnits'])

const SETTING_LABELS: Record<string, string> = {
  name: 'Name',
  hasLip: 'Stacking lip'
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

/** The settings `bins` differ in, with each value they have. */
export function joinChoices(bins: Bin[]): JoinChoice[] {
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
      // An empty name is no name.
      const raw = bin.metadata[key]
      const value = key === 'name' ? storedName(bin.metadata) : raw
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

  const ids = new Set(bins.map((b) => b.id))
  const blockerId = checkGroupCollision(box, '', engine.getAllGroups(), ids)
  if (blockerId) {
    const blocker = engine.getGroup(blockerId)
    return { kind: 'blocked', blocker: storedName(blocker?.metadata) ?? 'Another bin' }
  }

  return {
    kind: 'join',
    binIds: bins.map((b) => b.id),
    ...box,
    widthUnits: Math.round(box.width / baseUnit),
    depthUnits: Math.round(box.height / baseUnit),
    heightUnits: Math.max(...bins.map((b) => b.metadata.heightUnits)),
    choices: joinChoices(bins)
  }
}

/**
 * Join the bins `plan` names into one, as one change, and select it. `picked` is the value to
 * keep for each setting in `plan.choices`, by key; a setting left out keeps the first bin's.
 * Loose shapes whose center is in the joined bin go in it, as they do when a bin is resized
 * over them. Returns the joined bin's id.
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

  // Every pocket on the canvas, where it is now: a pocket in a bin is stored from its center.
  const binIds = new Set(bins.map((b) => b.id))
  const pockets: LayoutShape[] = engine.getAllShapes().flatMap((shape) => {
    const bin = bins.find((b) => b.id === shape.groupId)
    if (!bin) return []
    const center = { x: bin.x + bin.width / 2, y: bin.y - bin.height / 2 }
    return [{ ...shape, x: center.x + shape.x, y: center.y + shape.y, groupId: null }]
  })
  const loose = engine.getAllShapes().filter((shape) => {
    if (shape.groupId !== null) return false
    const bounds = engine.getShapeBounds(shape.id)
    return (
      bounds !== undefined &&
      groupContainsPoint(joined, (bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2)
    )
  })

  engine.clearSelection()
  engine.batch(() => {
    for (const shape of pockets) engine.removeShape(shape.id)
    for (const id of binIds) engine.removeGroup(id)
    engine.createGroup(joined)
    for (const shape of pockets) {
      engine.addShape(shape)
      engine.addToGroup(shape.id, joined.id)
    }
    for (const shape of loose) engine.addToGroup(shape.id, joined.id)
  })
  engine.select([joined.id])
  return joined.id
}
