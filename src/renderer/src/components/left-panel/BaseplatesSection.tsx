import { useId, useRef } from 'react'
import { addRowOpen, useAddRows } from '@/hooks/useAddRows'
import type { AddSize } from '@/hooks/useAddRows'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { addBaseplate, placeForNewBaseplate } from '@/lib/baseplates'
import { BASEPLATE_LIMITS } from '../../../../shared/baseplates'
import { SidebarSection } from '../SidebarSection'
import AddBySize, { AddLink } from './AddBySize'
import OutlineTree from './OutlineTree'
import { outlineRows } from './outline-rows'
import type { OutlineState } from './useOutline'
import { COMMAND_NAMES, SECTION_NAMES } from '../../../../shared/names'

/** The most a baseplate's properties take for its width and its depth. */
const MOST = { widthUnits: BASEPLATE_LIMITS.cells, depthUnits: BASEPLATE_LIMITS.cells }

/** What a baseplate's size can be, in the words a bin's properties use for a bin. */
const SIZE_NOTES = {
  most: `A baseplate can be up to ${MOST.widthUnits} × ${MOST.depthUnits} units.`,
  least: 'A baseplate is at least 1 × 1 unit.'
}

/**
 * Baseplates (spec 014): a row for each baseplate. Its heading is always there, with the number
 * of baseplates, and Add at its right, which shows and hides the row a baseplate is added from:
 * a width, a depth and Add baseplate. The row is hidden until Add is clicked.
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
  const rowId = useId()
  const addLink = useRef<HTMLButtonElement>(null)

  const addRow = useAddRows((s) => s.rows.baseplate)
  const choose = useAddRows((s) => s.choose)
  const added = useAddRows((s) => s.added)
  const adding = addRowOpen('baseplate', addRow, count)

  const handleAdd = ({ widthUnits, depthUnits }: AddSize): void => {
    if (!engine) return
    const { size, origin } = engine.getGridConfig()
    const plates = [...outline.baseplates.values()]
    const place = placeForNewBaseplate(plates, widthUnits, depthUnits, size, origin)
    // It is selected, which starts work on baseplates, whatever was worked on.
    addBaseplate(engine, { ...place, widthUnits, depthUnits })
    selectToolForNew()
    // The row stays for the next one, at this size.
    added('baseplate', { widthUnits, depthUnits })
  }

  return (
    <SidebarSection
      title={`${SECTION_NAMES.baseplates} (${count})`}
      titleId={titleId}
      action={
        <AddLink
          ref={addLink}
          open={adding}
          rowId={rowId}
          titleId={titleId}
          onToggle={() => choose('baseplate', !adding)}
        />
      }
    >
      {adding && (
        <AddBySize
          id={rowId}
          command={COMMAND_NAMES.addBaseplate}
          start={addRow.size}
          most={MOST}
          notes={SIZE_NOTES}
          onAdd={handleAdd}
          onClose={() => {
            choose('baseplate', false)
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
