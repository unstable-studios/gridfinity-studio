import { tooLargeToBuild } from '../../../shared/bin-limits'
import { BASEPLATE_LEAST_UNIT } from '../../../shared/baseplates'
import type { ShapeAABB } from '@/layout-engine/containment'
import type { LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { itemLabel, itemNoun } from './export-items'
import type { ExportItem, ItemKind } from './export-items'
import { storedName } from './item-name'
import { boxFromPosition, copySourceId } from './pattern-pockets'
import { overlaps } from './pattern-warnings'
import { listed } from './pocket-floor'
import { clearanceOf, grownBox } from './pocket-reach'

/** Why a bin or baseplate is not sent to be built, or null when it can be. */
export function cannotBuild(
  kind: ItemKind,
  size: { widthUnits: number; depthUnits: number },
  baseUnit: number
): 'too-large' | 'small-unit' | null {
  if (tooLargeToBuild(size)) return 'too-large'
  return kind === 'baseplate' && baseUnit < BASEPLATE_LEAST_UNIT ? 'small-unit' : null
}

/**
 * The names of `items`, those with one first. Several without a name are only counted: "Bin and
 * Bin" says less.
 */
function whichItems(items: readonly ExportItem[]): string {
  const named = items.filter((item) => item.name !== undefined)
  const unnamed = items.filter((item) => item.name === undefined)
  if (unnamed.length < 2) return listed([...named, ...unnamed].map(itemLabel))
  if (named.length === 0) return `${items.length} ${itemNoun(items)}`
  return listed(named.map(itemLabel), unnamed.length)
}

/** Said in Preview and in Export when some of `items` can't be built, or null. It names them. */
export function cannotBuildText(items: readonly ExportItem[], baseUnit: number): string | null {
  const why = (item: ExportItem): string | null => cannotBuild(item.kind, item, baseUnit)
  const large = items.filter((item) => why(item) === 'too-large')
  const said: string[] = []
  if (large.length > 0) {
    const one = large.length === 1
    // Baseplates can't be split yet (spec 014, step 5).
    const splits = large.every((item) => item.kind === 'bin')
    const fix = splits
      ? `Split ${one ? 'it' : 'them'} in Design, or make ${one ? 'it' : 'them'} smaller.`
      : `Make ${one ? 'it' : 'them'} smaller in Design.`
    said.push(`${whichItems(large)} ${one ? 'is' : 'are'} too large to build. ${fix}`)
  }
  if (items.some((item) => why(item) === 'small-unit')) {
    said.push(`Baseplates need a base unit of at least ${BASEPLATE_LEAST_UNIT} mm.`)
  }
  return said.length > 0 ? said.join(' ') : null
}

/** A build that failed for a reason to say in Preview. Its message is that text. */
export class BuildFailure extends Error {}

/** A pattern with fewer copies than this in a bin is not why its build crashed. */
const MANY_COPIES = 500

/**
 * Said in Preview when the build of a bin with these pockets crashed, or null when no pattern
 * has so many copies on top of each other that they could be why. Names the pattern with the
 * most. It goes by the box around each cut, which can overlap where slanted ones don't touch,
 * so it says what can be the cause and not what is.
 */
export function manyCopiesText(
  bin: Pick<LayoutGroup, 'metadata'>,
  pockets: readonly LayoutShape[]
): string | null {
  const copies = new Map<string, LayoutShape[]>()
  for (const pocket of pockets) {
    const source = copySourceId(pocket.id)
    const others = copies.get(source)
    if (others) others.push(pocket)
    else copies.set(source, [pocket])
  }
  const piled = [...copies.values()]
    .filter((all) => all.length >= MANY_COPIES)
    .sort((a, b) => b.length - a.length)
    .find((all) => overlaps(cutBox(all[0]), all.map(({ x, y }) => ({ dx: x, dy: y })))) // prettier-ignore
  if (!piled) return null
  const binName = storedName(bin.metadata)
  // The source is not among them when it lies outside the bin.
  const source = piled.find(({ id }) => copySourceId(id) === id) ?? piled[0]
  const name = storedName(source.metadata) ?? 'one pocket'
  return `Couldn’t build ${binName ?? 'a bin'}. Too many overlapping copies of ${name} can cause this. Use fewer copies, or space them farther apart.`
}

/** The box around what a pocket cuts, its clearance included, from its position. */
const cutBox = (pocket: LayoutShape): ShapeAABB =>
  grownBox(boxFromPosition(pocket), clearanceOf(pocket))

/** Said in Preview and in Export about those of `chosen` that are not built, one text for each. */
export function buildProblems(
  chosen: readonly ExportItem[],
  baseUnit: number,
  bakeStatus: ReadonlyMap<string, 'baking' | 'ready' | 'error'>,
  bakeReasons: ReadonlyMap<string, string>
): string[] {
  const cannot = cannotBuildText(chosen, baseUnit)
  const failed = chosen.filter(
    (item) => bakeStatus.get(item.id) === 'error' && !cannotBuild(item.kind, item, baseUnit)
  )
  const reasons = failed.flatMap((item) => bakeReasons.get(item.id) ?? [])
  const unknown = failed.filter((item) => !bakeReasons.has(item.id))
  return [
    ...(cannot ? [cannot] : []),
    // Bins with no name, or the same one, can have the same reason.
    ...new Set(reasons),
    ...(unknown.length > 0
      ? [
          `Couldn’t build ${whichItems(unknown)}. Edit ${unknown.length === 1 ? 'it' : 'them'} in Design to try again.`
        ]
      : [])
  ]
}
