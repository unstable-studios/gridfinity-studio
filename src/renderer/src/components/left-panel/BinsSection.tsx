import { useId, useState } from 'react'
import { GridPicker } from '@/components/ui/grid-picker'
import { useProject } from '@/hooks/useProject'
import {
  addBinSection,
  addBinSectionOpen,
  chooseAddBinOpen,
  noteAddBinUsed
} from '@/lib/add-bin-section'
import { addBin, placeForNewBin } from '@/lib/new-bin'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'

/**
 * Bins: a row for each bin, under its group's row when it is in one, and under each bin a row for
 * every pocket, divider, pattern and group of pockets in it. Its heading is always there, with
 * the number of bins, and Add at its right, which shows and hides the sizes a bin is added from.
 */
export default function BinsSection({ outline }: { outline: OutlineState }): React.JSX.Element {
  const { engine, bins } = outline
  const { shown, count } = outline.outline.bins
  const project = useProject((s) => s.project)
  const baseUnit = project?.gridfinity.baseUnit ?? 42
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const titleId = useId()
  const sizesId = useId()

  const [addBinState, setAddBinSection] = useState(addBinSection)
  const adding = addBinSectionOpen(addBinState, count)

  const handleAddBin = (widthUnits: number, depthUnits: number): void => {
    if (!engine) return
    const { origin } = engine.getGridConfig()
    const place = placeForNewBin([...bins.values()], widthUnits, depthUnits, baseUnit, origin)
    addBin(engine, { ...place, widthUnits, depthUnits }, baseUnit, newBinDefaults(gridfinity))
    // Someone adding bins from the grid wants it to stay there for the next one.
    setAddBinSection(noteAddBinUsed())
  }

  return (
    <SidebarSection
      title={`${SECTION_NAMES.bins} (${count})`}
      titleId={titleId}
      action={
        <button
          type="button"
          // It reads "Add", and what it adds is the heading beside it.
          aria-label={COMMAND_NAMES.addBin}
          aria-expanded={adding}
          aria-controls={adding ? sizesId : undefined}
          onClick={() => setAddBinSection(chooseAddBinOpen(!adding))}
          className={`-my-1 rounded px-1.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            adding
              ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100'
              : 'text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200'
          }`}
        >
          Add
        </button>
      }
    >
      {adding && (
        <div id={sizesId} className="mb-2">
          <GridPicker onChange={handleAddBin} />
        </div>
      )}
      {shown.length > 0 && (
        <OutlineTree labelledBy={titleId} multiselectable>
          {outlineRows(outline, shown)}
        </OutlineTree>
      )}
    </SidebarSection>
  )
}
