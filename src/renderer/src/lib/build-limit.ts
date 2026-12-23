import { tooLargeToBuild } from '../../../shared/bin-limits'
import { BASEPLATE_LEAST_UNIT } from '../../../shared/baseplates'
import { itemLabel, itemNoun } from './export-items'
import type { ExportItem, ItemKind } from './export-items'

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
