import { useId } from 'react'
import { SidebarSection } from '../SidebarSection'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * Not in a bin: the pockets in no bin, which aren't cut, and every group with a pocket in no bin,
 * listed whole with its pockets that are in one. Its heading carries the number of pockets in no
 * bin, which is one or more whenever there is a row. Nothing when it has no rows.
 */
export default function NotInABinSection({
  outline
}: {
  outline: OutlineState
}): React.JSX.Element | null {
  const { rows, shown, count } = outline.outline.notInBin
  const titleId = useId()

  if (rows.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.notInBin} (${count})`} titleId={titleId}>
      <OutlineTree labelledBy={titleId} multiselectable>
        {outlineRows(outline, shown)}
      </OutlineTree>
    </SidebarSection>
  )
}
