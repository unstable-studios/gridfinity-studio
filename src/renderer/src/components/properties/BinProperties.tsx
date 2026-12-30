import { SidebarSection } from '@/components/SidebarSection'
import type { LayoutEngine } from '@/layout-engine'
import { selectionTitle } from '@/lib/selection-fields'
import { BinFields } from './BinFields'
import { FieldGroup } from './FieldGroup'
import { NameRow } from './NameRow'
import type { Bin } from './selection'
import { SECTION_NAMES } from '../../../../shared/names'

/** The properties of one bin, or of several: each field is changed for all of them at once. */
export default function BinProperties({
  engine,
  bins
}: {
  engine: LayoutEngine
  bins: Bin[]
}): React.JSX.Element {
  const title =
    bins.length > 1 ? `${selectionTitle(bins.length, 0)} selected` : SECTION_NAMES.binProperties
  return (
    <SidebarSection title={title}>
      <div className="space-y-3 text-xs">
        <NameRow engine={engine} bins={bins} shapes={[]} />
        <FieldGroup>
          <BinFields engine={engine} bins={bins} disabled={false} />
        </FieldGroup>
      </div>
    </SidebarSection>
  )
}
