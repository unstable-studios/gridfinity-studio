import { Checkbox } from '@/components/ui/checkbox'
import { GridPicker } from '@/components/ui/grid-picker'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { useProject } from '@/hooks/useProject'
import { useLayoutEngine } from '@/layout-engine'
import { addBaseplate, placeForNewBaseplate } from '@/lib/baseplates'
import { DEFAULT_BASEPLATE_SETTINGS } from '../../../../shared/baseplates'
import { SidebarSection } from '../SidebarSection'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * Add baseplate (spec 014): the size grid that adds a baseplate where there is room for it, and
 * under it whether a baseplate takes what stands on it along when it moves.
 */
export default function AddBaseplateSection(): React.JSX.Element {
  const engine = useLayoutEngine()
  const plates = useBaseplates()
  const { moveContents } = useProject((s) => s.project?.baseplates ?? DEFAULT_BASEPLATE_SETTINGS)
  const updateBaseplates = useProject((s) => s.updateBaseplates)
  const selectToolForNew = useSelectToolForNewBaseplates()

  return (
    <>
      <SidebarSection title={SECTION_NAMES.addBaseplate}>
        <GridPicker
          onChange={(widthUnits, depthUnits) => {
            if (!engine) return
            const { size, origin } = engine.getGridConfig()
            const place = placeForNewBaseplate(plates, widthUnits, depthUnits, size, origin)
            addBaseplate(engine, { ...place, widthUnits, depthUnits })
            selectToolForNew()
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
    </>
  )
}
