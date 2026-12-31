import { useId, useRef } from 'react'
import { addRowOpen, useAddRows } from '@/hooks/useAddRows'
import type { AddSize } from '@/hooks/useAddRows'
import { useProject } from '@/hooks/useProject'
import { addBin, placeForNewBin } from '@/lib/new-bin'
import { BIN_AREA_LIMIT_TEXT, BIN_LIMITS } from '../../../../shared/bin-limits'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import AddBySize, { AddLink } from './AddBySize'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'

/** What a bin's size can be, in the words its properties use. */
const SIZE_NOTES = {
  most: `A bin can be up to ${BIN_AREA_LIMIT_TEXT}.`,
  least: 'A bin is at least 1 × 1 unit.'
}

/**
 * Bins: a row for each bin, under its group's row when it is in one, and under each bin a row for
 * every pocket, divider, pattern and group of pockets in it. Its heading is always there, with
 * the number of bins, and Add at its right, which shows and hides the row a bin is added from:
 * a width, a depth and Add bin.
 */
export default function BinsSection({ outline }: { outline: OutlineState }): React.JSX.Element {
  const { engine, bins } = outline
  const { shown, count } = outline.outline.bins
  const project = useProject((s) => s.project)
  const baseUnit = project?.gridfinity.baseUnit ?? 42
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const titleId = useId()
  const rowId = useId()
  const addLink = useRef<HTMLButtonElement>(null)

  const addRow = useAddRows((s) => s.rows.bin)
  const choose = useAddRows((s) => s.choose)
  const added = useAddRows((s) => s.added)
  const adding = addRowOpen('bin', addRow, count)

  const handleAddBin = ({ widthUnits, depthUnits }: AddSize): void => {
    if (!engine) return
    const { origin } = engine.getGridConfig()
    const place = placeForNewBin([...bins.values()], widthUnits, depthUnits, baseUnit, origin)
    addBin(engine, { ...place, widthUnits, depthUnits }, baseUnit, newBinDefaults(gridfinity))
    // Someone adding bins from the row wants it to stay there for the next one, at this size.
    added('bin', { widthUnits, depthUnits })
  }

  return (
    <SidebarSection
      title={`${SECTION_NAMES.bins} (${count})`}
      titleId={titleId}
      action={
        <AddLink
          ref={addLink}
          open={adding}
          rowId={rowId}
          titleId={titleId}
          onToggle={() => choose('bin', !adding)}
        />
      }
    >
      {adding && (
        <AddBySize
          id={rowId}
          command={COMMAND_NAMES.addBin}
          start={addRow.size}
          most={{ widthUnits: BIN_LIMITS.widthUnits, depthUnits: BIN_LIMITS.depthUnits }}
          notes={SIZE_NOTES}
          onAdd={handleAddBin}
          onClose={() => {
            choose('bin', false)
            addLink.current?.focus()
          }}
        />
      )}
      {shown.length > 0 && (
        <OutlineTree labelledBy={titleId} multiselectable>
          {outlineRows(outline, shown)}
        </OutlineTree>
      )}
    </SidebarSection>
  )
}
