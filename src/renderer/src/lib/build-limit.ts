import { tooLargeToBuild } from '../../../shared/bin-limits'
import type { BinMetadata } from '@/layout-engine/types'
import { storedName } from './item-name'

/** Said in Preview and in Export when some of `bins` are too large to build, or null. */
export function tooLargeText(bins: ReadonlyArray<{ metadata: BinMetadata }>): string | null {
  const large = bins.filter((bin) => tooLargeToBuild(bin.metadata))
  if (large.length === 0) return null
  return large.length === 1
    ? `${storedName(large[0].metadata) ?? 'Bin'} is too large to build. Split it in Design, or make it smaller.`
    : `${large.length} bins are too large to build. Split them in Design, or make them smaller.`
}
