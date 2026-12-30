import { useId, useMemo, useRef } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { BASEPLATE_OVERLAP_TEXT, baseplateName, renameBaseplates } from '@/lib/baseplates'
import { pressModifiers, selectionAfterClick } from '@/lib/list-selection'
import type { RowPress } from '@/lib/list-selection'
import { overlappingBaseplates } from '../../../../shared/baseplates'
import { SidebarSection } from '../SidebarSection'
import OutlineRow from './OutlineRow'
import OutlineTree from './OutlineTree'
import { renamingProps } from './outline-rows'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

/** Baseplates (spec 014): a row for each baseplate. Nothing with no baseplates. */
export default function BaseplatesSection(): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const { selectedIds } = useEngineState()
  const renamingId = useRenaming((state) => state.id)
  const anchorRef = useRef<string | null>(null)
  const titleId = useId()

  const plates = useBaseplates()
  const overlapping = useMemo(
    () => overlappingBaseplates(plates, engine?.getGridConfig().size ?? 1),
    [engine, plates]
  )

  // As in the outline's rows (`useOutline`), in a list with no row under another.
  const handleRowClick = (id: string, press: RowPress): void => {
    const next = selectionAfterClick({
      order: plates.map((plate) => plate.id),
      selected: selectedIds,
      clicked: id,
      anchor: anchorRef.current,
      ...pressModifiers(press)
    })
    anchorRef.current = next.anchor
    engine?.select(next.selected)
  }

  if (plates.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.baseplates} (${plates.length})`} titleId={titleId}>
      <OutlineTree labelledBy={titleId} multiselectable>
        {plates.map((plate) => {
          const isSelected = selectedIds.includes(plate.id)
          return (
            <OutlineRow
              key={plate.id}
              // `id` is also for `focusRow`: Fill drawer puts the keyboard on the row it added.
              id={plate.id}
              depth={0}
              name={baseplateName(plate)}
              kind={`${plate.widthUnits}×${plate.depthUnits}`}
              selected={isSelected}
              warning={overlapping.has(plate.id) ? BASEPLATE_OVERLAP_TEXT : undefined}
              {...renamingProps(
                renamingId,
                plate.id,
                'Baseplate name',
                baseplateName(plate),
                (name) => engine && renameBaseplates(engine, [plate.id], name)
              )}
              onClick={(e) => handleRowClick(plate.id, e)}
              onContextMenu={() => {
                if (!isSelected) engine?.select([plate.id])
              }}
            />
          )
        })}
      </OutlineTree>
    </SidebarSection>
  )
}
