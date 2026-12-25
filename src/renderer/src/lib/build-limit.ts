import { tooLargeToBuild } from '../../../shared/bin-limits'
import { BASEPLATE_LEAST_UNIT } from '../../../shared/baseplates'
import type { LayoutGroup, LayoutShape } from '@/layout-engine/types'
import { itemLabel, itemNoun } from './export-items'
import type { ExportItem, ItemKind } from './export-items'
import { storedName } from './item-name'
import { copySourceId } from './pattern-pockets'

/** Why a bin or baseplate is not sent to be built, or null when it can be. */
export function cannotBuild(
  kind: ItemKind,
  size: { widthUnits: number; depthUnits: number },
  baseUnit: number
): 'too-large' | 'small-unit' | null {
  if (tooLargeToBuild(size)) return 'too-large'
  return kind === 'baseplate' && baseUnit < BASEPLATE_LEAST_UNIT ? 'small-unit' : null
}

/** Said in Preview and in Export when some of `items` can't be built, or null. */
export function cannotBuildText(items: readonly ExportItem[], baseUnit: number): string | null {
  const why = (item: ExportItem): string | null => cannotBuild(item.kind, item, baseUnit)
  const large = items.filter((item) => why(item) === 'too-large')
  const said: string[] = []
  if (large.length > 0) {
    const one = large.length === 1
    const who = one ? itemLabel(large[0]) : `${large.length} ${itemNoun(large)}`
    // Baseplates can't be split yet (spec 014, step 5).
    const splits = large.every((item) => item.kind === 'bin')
    const fix = splits
      ? `Split ${one ? 'it' : 'them'} in Design, or make ${one ? 'it' : 'them'} smaller.`
      : `Make ${one ? 'it' : 'them'} smaller in Design.`
    said.push(`${who} ${one ? 'is' : 'are'} too large to build. ${fix}`)
  }
  if (items.some((item) => why(item) === 'small-unit')) {
    said.push(`Baseplates need a base unit of at least ${BASEPLATE_LEAST_UNIT} mm.`)
  }
  return said.length > 0 ? said.join(' ') : null
}

/** A build that failed for a reason to say in Preview. Its message is that text. */
export class BuildFailure extends Error {}

/** A pattern with fewer copies than this in a bin is not why the bin can't be built. */
const MANY_COPIES = 500

/**
 * Said in Preview when a bin with these pockets can't be built, or null when no pattern has so
 * many copies that they could be why. Names the pattern with the most.
 */
export function manyCopiesText(
  bin: Pick<LayoutGroup, 'metadata'>,
  pockets: ReadonlyArray<Pick<LayoutShape, 'id' | 'metadata'>>
): string | null {
  const counts = new Map<string, number>()
  for (const { id } of pockets) {
    const source = copySourceId(id)
    counts.set(source, (counts.get(source) ?? 0) + 1)
  }
  const [source, count] = [...counts].reduce((most, next) => (next[1] > most[1] ? next : most), ['', 0]) // prettier-ignore
  if (count < MANY_COPIES) return null
  const binName = storedName(bin.metadata)
  // The source is not among them when it lies outside the bin.
  const one = pockets.find(({ id }) => id === source) ?? pockets.find(({ id }) => copySourceId(id) === source) // prettier-ignore
  const name = storedName(one?.metadata) ?? 'A pattern'
  return `${binName ? `${binName}: ` : ''}${name} has too many copies to build. Use fewer copies, or space them so they don’t overlap.`
}
