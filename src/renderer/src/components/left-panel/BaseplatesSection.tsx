import { useMemo, useRef } from 'react'
import { useRenaming } from '@/hooks/useEditCommands'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { BASEPLATE_OVERLAP_TEXT, baseplateName, renameBaseplates } from '@/lib/baseplates'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import { selectionAfterClick } from '@/lib/list-selection'
import { overlappingBaseplates } from '../../../../shared/baseplates'
import EditContextMenu from '../EditContextMenu'
import NameField from '../NameField'
import { SidebarSection } from '../SidebarSection'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

/** Baseplates (spec 014): a row for each baseplate. Nothing with no baseplates. */
export default function BaseplatesSection(): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const { selectedIds } = useEngineState()
  const renamingId = useRenaming((state) => state.id)
  const anchorRef = useRef<string | null>(null)

  const plates = useBaseplates()
  const overlapping = useMemo(
    () => overlappingBaseplates(plates, engine?.getGridConfig().size ?? 1),
    [engine, plates]
  )

  // As in the lists of bins and shapes.
  const handleRowClick = (id: string, e: React.MouseEvent): void => {
    const next = selectionAfterClick({
      order: plates.map((plate) => plate.id),
      selected: selectedIds,
      clicked: id,
      anchor: anchorRef.current,
      shift: e.shiftKey,
      toggle: e.metaKey || e.ctrlKey
    })
    anchorRef.current = next.anchor
    engine?.select(next.selected)
  }

  if (plates.length === 0) return null
  return (
    <SidebarSection title={`${SECTION_NAMES.baseplates} (${plates.length})`}>
      <EditContextMenu>
        <div className="space-y-0.5">
          {plates.map((plate) => {
            if (renamingId === plate.id) {
              return (
                <NameField
                  key={plate.id}
                  autoFocus
                  aria-label="Baseplate name"
                  className={RENAME_ROW_CLASS}
                  value={baseplateName(plate)}
                  onRename={(name) => engine && renameBaseplates(engine, [plate.id], name)}
                  onDone={() => useRenaming.setState({ id: null })}
                />
              )
            }
            const isSelected = selectedIds.includes(plate.id)
            return (
              <button
                key={plate.id}
                type="button"
                // For `focusRow`: Fill drawer puts the keyboard on the row of what it added.
                data-row={plate.id}
                aria-pressed={isSelected}
                className={listRowClass(isSelected)}
                onClick={(e) => handleRowClick(plate.id, e)}
                onDoubleClick={() => useRenaming.setState({ id: plate.id })}
                onContextMenu={() => {
                  if (!isSelected) engine?.select([plate.id])
                }}
              >
                <span className="font-medium">{baseplateName(plate)}</span>
                {overlapping.has(plate.id) && (
                  <span
                    className={`float-right pl-2 ${isSelected ? 'text-white' : 'text-amber-700 dark:text-amber-400'}`}
                    title={BASEPLATE_OVERLAP_TEXT}
                  >
                    <span aria-hidden="true">⚠</span>
                    <span className="sr-only">, {BASEPLATE_OVERLAP_TEXT}</span>
                  </span>
                )}
                {/* The space keeps the name and the size apart for screen readers. */}{' '}
                <span className="ml-1 opacity-60">
                  {plate.widthUnits}×{plate.depthUnits}
                </span>
              </button>
            )
          })}
        </div>
      </EditContextMenu>
    </SidebarSection>
  )
}
