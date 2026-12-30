import { useId, useState } from 'react'
import { GridPicker } from '@/components/ui/grid-picker'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { addBaseplate, placeForNewBaseplate } from '@/lib/baseplates'
import { SidebarSection } from '../SidebarSection'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'

/**
 * Baseplates (spec 014): a row for each baseplate. Its heading is always there, with the number
 * of baseplates, and Add at its right, which shows and hides the sizes a baseplate is added
 * from. The sizes are hidden until Add is clicked.
 */
export default function BaseplatesSection({
  outline
}: {
  outline: OutlineState
}): React.JSX.Element {
  const { engine } = outline
  const { shown, count } = outline.outline.baseplates
  const selectToolForNew = useSelectToolForNewBaseplates()
  const titleId = useId()
  const sizesId = useId()
  const [adding, setAdding] = useState(false)

  const handleAdd = (widthUnits: number, depthUnits: number): void => {
    if (!engine) return
    const { size, origin } = engine.getGridConfig()
    const plates = [...outline.baseplates.values()]
    const place = placeForNewBaseplate(plates, widthUnits, depthUnits, size, origin)
    // It is selected, which starts work on baseplates, whatever was worked on.
    addBaseplate(engine, { ...place, widthUnits, depthUnits })
    selectToolForNew()
  }

  return (
    <SidebarSection
      title={`${SECTION_NAMES.baseplates} (${count})`}
      titleId={titleId}
      action={
        <button
          type="button"
          // It reads "Add", and what it adds is the heading beside it.
          aria-label={COMMAND_NAMES.addBaseplate}
          aria-expanded={adding}
          aria-controls={adding ? sizesId : undefined}
          onClick={() => setAdding(!adding)}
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
          <GridPicker onChange={handleAdd} />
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
