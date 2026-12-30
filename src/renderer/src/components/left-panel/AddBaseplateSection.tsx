import { GridPicker } from '@/components/ui/grid-picker'
import { useSelectToolForNewBaseplates } from '@/hooks/useBaseplateWork'
import { useLayoutEngine } from '@/layout-engine'
import { addBaseplate, placeForNewBaseplate } from '@/lib/baseplates'
import { SidebarSection } from '../SidebarSection'
import { useBaseplates } from './useBaseplates'
import { SECTION_NAMES } from '../../../../shared/names'

/** Add baseplate (spec 014): the size grid that adds a baseplate where there is room for it. */
export default function AddBaseplateSection(): React.JSX.Element {
  const engine = useLayoutEngine()
  const plates = useBaseplates()
  const selectToolForNew = useSelectToolForNewBaseplates()

  return (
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
  )
}
