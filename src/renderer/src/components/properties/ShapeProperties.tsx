import { FieldNote } from '@/components/FieldNote'
import { SidebarSection } from '@/components/SidebarSection'
import type { LayoutEngine } from '@/layout-engine'
import { isDivider } from '@/layout-engine/types'
import { LOOSE_PATTERNS_NOTE, PATTERNS_NOTE, selectionTitle } from '@/lib/selection-fields'
import { FieldGroup } from './FieldGroup'
import { NameRow } from './NameRow'
import { ShapeFields } from './ShapeFields'
import type { Selection } from './selection'
import { usePlaced } from './usePlaced'
import { SECTION_NAMES } from '../../../../shared/names'

/**
 * The properties of one shape, a pocket or a divider, or of several. Patterns selected with them
 * keep what they have, and a note says so.
 */
export default function ShapeProperties({
  engine,
  selection
}: {
  engine: LayoutEngine
  selection: Selection
}): React.JSX.Element {
  const { shapes, patterns } = selection
  const { placed, movesPatterns } = usePlaced(engine, selection)
  const count = shapes.length + patterns
  const title =
    count > 1
      ? `${selectionTitle(0, count)} selected`
      : shapes.some(isDivider)
        ? SECTION_NAMES.dividerProperties
        : SECTION_NAMES.shapeProperties
  return (
    <SidebarSection title={title}>
      <div className="space-y-3 text-xs">
        {patterns === 0 && <NameRow engine={engine} bins={[]} shapes={shapes} />}
        {patterns > 0 && (
          <FieldNote>{movesPatterns ? PATTERNS_NOTE : LOOSE_PATTERNS_NOTE}</FieldNote>
        )}
        <FieldGroup>
          <ShapeFields engine={engine} shapes={shapes} placed={placed} disabled={false} />
        </FieldGroup>
      </div>
    </SidebarSection>
  )
}
