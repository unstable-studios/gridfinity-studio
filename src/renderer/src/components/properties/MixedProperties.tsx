import { SidebarSection } from '@/components/SidebarSection'
import type { LayoutEngine } from '@/layout-engine'
import { BINS_ONLY_NOTE, SHAPES_ONLY_NOTE, selectionTitle } from '@/lib/selection-fields'
import { BinFields } from './BinFields'
import { FieldGroup } from './FieldGroup'
import { NameRow } from './NameRow'
import { ShapeFields } from './ShapeFields'
import type { Selection } from './selection'
import { usePlaced } from './usePlaced'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * The properties of bins selected with shapes or patterns. Only the name is for all of them: the
 * fields of the bins and of the shapes are shown disabled, each with a note that says why.
 */
export default function MixedProperties({
  engine,
  selection
}: {
  engine: LayoutEngine
  selection: Selection
}): React.JSX.Element {
  const { bins, shapes, patterns } = selection
  const { placed } = usePlaced(engine, selection)
  return (
    <SidebarSection title={`${selectionTitle(bins.length, shapes.length + patterns)} selected`}>
      <div className="space-y-3 text-xs">
        {patterns === 0 && <NameRow engine={engine} bins={bins} shapes={shapes} />}
        <FieldGroup title={SECTION_NAMES.bins} note={BINS_ONLY_NOTE}>
          <BinFields engine={engine} bins={bins} disabled />
        </FieldGroup>
        {shapes.length > 0 && (
          <FieldGroup title={SECTION_NAMES.shapes} note={SHAPES_ONLY_NOTE}>
            <ShapeFields engine={engine} shapes={shapes} placed={placed} disabled />
          </FieldGroup>
        )}
      </div>
    </SidebarSection>
  )
}
