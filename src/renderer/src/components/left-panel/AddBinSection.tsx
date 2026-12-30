import { useMemo, useState } from 'react'
import { GridPicker } from '@/components/ui/grid-picker'
import { useProject } from '@/hooks/useProject'
import { isBinGroup, useEngineState, useLayoutEngine } from '@/layout-engine'
import {
  addBinSection,
  addBinSectionOpen,
  chooseAddBinOpen,
  noteAddBinUsed
} from '@/lib/add-bin-section'
import { addBin, placeForNewBin } from '@/lib/new-bin'
import { DEFAULT_GRIDFINITY_CONFIG, newBinDefaults } from '../../../../shared/types/project'
import { SidebarSection } from '../SidebarSection'
import { SECTION_NAMES } from '../../../../shared/names'

/** Add bin: the size grid that adds a bin where there is room for it. */
export default function AddBinSection(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { selectedIds, tick } = useEngineState()
  const project = useProject((s) => s.project)
  const baseUnit = project?.gridfinity.baseUnit ?? 42
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG

  // Read again on any change to the canvas (tick) or to what is selected.
  const binGroups = useMemo(
    () => (engine?.getAllGroups() ?? []).filter(isBinGroup),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, selectedIds, tick]
  )

  const [addBinState, setAddBinSection] = useState(addBinSection)

  const handleAddBin = (widthUnits: number, depthUnits: number): void => {
    if (!engine) return
    const { origin } = engine.getGridConfig()
    const place = placeForNewBin(binGroups, widthUnits, depthUnits, baseUnit, origin)
    addBin(engine, { ...place, widthUnits, depthUnits }, baseUnit, newBinDefaults(gridfinity))
    // Someone adding bins from the grid wants it to stay there for the next one.
    setAddBinSection(noteAddBinUsed())
  }

  return (
    <SidebarSection
      title={SECTION_NAMES.addBin}
      open={addBinSectionOpen(addBinState, binGroups.length)}
      onOpenChange={(open) => setAddBinSection(chooseAddBinOpen(open))}
    >
      <GridPicker onChange={handleAddBin} />
    </SidebarSection>
  )
}
