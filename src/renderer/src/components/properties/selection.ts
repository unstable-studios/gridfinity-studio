/**
 * What is selected, as the properties panel reads it. `PropertiesSidebar` shows a component from
 * this folder for each kind of selection it is.
 */
import type { LayoutEngine } from '@/layout-engine/interface'
import { isBinGroup } from '@/layout-engine/types'
import type {
  BinMetadata,
  LayoutBaseplate,
  LayoutGroup,
  LayoutItemGroup,
  LayoutPattern,
  LayoutShape
} from '@/layout-engine/types'
import { selectedItemGroup } from '@/lib/item-group-commands'
import { DRAWER_ID } from '../../../../shared/baseplates'
import type { DrawerData } from '../../../../shared/baseplates'

export type Bin = LayoutGroup & { metadata: BinMetadata }

export interface Selection {
  /** What is selected, in the order it was selected. */
  ids: string[]
  /** The item group that is entered, or null. */
  enteredGroup: string | null
  /** The pattern, when it is all that is selected. Nothing else is set then. */
  pattern: LayoutPattern | undefined
  /**
   * The drawer, when it is what is selected (`DRAWER_ID`): the engine selects it alone. Nothing
   * else is set then.
   */
  drawer: DrawerData | null
  /** The selected baseplates. Nothing else is set when there are any. */
  baseplates: LayoutBaseplate[]
  /** The group the selected items are, when they are all of its members and nothing else. */
  itemGroup: LayoutItemGroup | null
  bins: Bin[]
  shapes: LayoutShape[]
  /**
   * How many of the selected items are patterns. A pattern stands for the pocket it repeats,
   * which isn't among `shapes` and isn't changed here.
   */
  patterns: number
}

/** What is selected, or null when none of it has properties: nothing, or patterns in no group. */
export function readSelection(
  engine: LayoutEngine,
  ids: string[],
  enteredGroup: string | null
): Selection | null {
  const picked = {
    bins: [] as Bin[],
    shapes: [] as LayoutShape[],
    // Selected only in baseplate mode, where nothing else can be.
    baseplates: [] as LayoutBaseplate[]
  }
  for (const id of ids) {
    const group = engine.getGroup(id)
    if (group && isBinGroup(group)) picked.bins.push(group)
    const shape = engine.getShape(id)
    if (shape) picked.shapes.push(shape)
    const plate = engine.getBaseplate(id)
    if (plate) picked.baseplates.push(plate)
  }
  const none = {
    ids,
    enteredGroup,
    pattern: undefined,
    drawer: null,
    baseplates: [],
    itemGroup: null,
    bins: [],
    shapes: [],
    patterns: 0
  }
  // A pattern has properties of its own when it is all that is selected.
  const pattern = ids.length === 1 ? engine.getPattern(ids[0]) : undefined
  if (pattern) return { ...none, pattern }
  // The drawer has no id of its own in the layout: it is selected by a fixed one.
  const drawer = ids.includes(DRAWER_ID) ? engine.getDrawer() : null
  if (drawer) return { ...none, drawer }
  if (picked.baseplates.length > 0) return { ...none, baseplates: picked.baseplates }

  const { bins, shapes } = picked
  const itemGroup = selectedItemGroup(engine, ids)
  if (bins.length + shapes.length === 0 && itemGroup === null) return null
  const patterns = ids.filter((id) => engine.getPattern(id)).length
  return { ...none, itemGroup, bins, shapes, patterns }
}

/**
 * Which kind the selected bins and shapes are: only bins, only shapes (patterns can be among
 * them), or bins with shapes or patterns, whose fields are shown but can't be changed together.
 * Null when there are none: one pattern, the drawer, baseplates, or a group of patterns only.
 */
export function itemsKind({
  bins,
  shapes,
  patterns
}: Pick<Selection, 'bins' | 'shapes' | 'patterns'>): 'bins' | 'shapes' | 'mixed' | null {
  if (bins.length + shapes.length === 0) return null
  if (bins.length === 0) return 'shapes'
  return shapes.length + patterns === 0 ? 'bins' : 'mixed'
}
