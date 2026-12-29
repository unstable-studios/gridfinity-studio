import { useMemo, useRef } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { GridPicker } from '@/components/ui/grid-picker'
import { useRenaming } from '@/hooks/useEditCommands'
import { useProject } from '@/hooks/useProject'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import {
  BASEPLATE_OVERLAP_TEXT,
  addBaseplate,
  baseplateName,
  placeForNewBaseplate,
  renameBaseplates
} from '@/lib/baseplates'
import { RENAME_ROW_CLASS, listRowClass } from '@/lib/list-row'
import { selectionAfterClick } from '@/lib/list-selection'
import { DEFAULT_BASEPLATE_SETTINGS, overlappingBaseplates } from '../../../shared/baseplates'
import DrawerSection from './DrawerSection'
import EditContextMenu from './EditContextMenu'
import NameField from './NameField'
import { SidebarSection } from './Sidebar'

/** The sidebar in baseplate mode (spec 014): the baseplates in place of the bins and shapes. */
export default function BaseplateSidebar(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const renamingId = useRenaming((state) => state.id)
  const { moveContents } = useProject((s) => s.project?.baseplates ?? DEFAULT_BASEPLATE_SETTINGS)
  const updateBaseplates = useProject((s) => s.updateBaseplates)
  const anchorRef = useRef<string | null>(null)

  // Read again on any change to the canvas (tick).
  const { plates, overlapping } = useMemo(() => {
    const all = engine?.getAllBaseplates() ?? []
    const unit = engine?.getGridConfig().size ?? 1
    return { plates: all, overlapping: overlappingBaseplates(all, unit) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, tick])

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

  return (
    <div className="space-y-4">
      <SidebarSection title="Add baseplate">
        <GridPicker
          onChange={(widthUnits, depthUnits) => {
            if (!engine) return
            const { size, origin } = engine.getGridConfig()
            const place = placeForNewBaseplate(plates, widthUnits, depthUnits, size, origin)
            addBaseplate(engine, { ...place, widthUnits, depthUnits })
          }}
        />
      </SidebarSection>

      <label className="flex select-none items-center gap-2 text-xs">
        <Checkbox
          checked={moveContents}
          onCheckedChange={(on) => updateBaseplates({ moveContents: on === true })}
        />
        Move contents with baseplate
      </label>

      {engine && <DrawerSection engine={engine} plates={plates} />}

      {plates.length > 0 && (
        <SidebarSection title={`Baseplates (${plates.length})`}>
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
      )}
    </div>
  )
}
