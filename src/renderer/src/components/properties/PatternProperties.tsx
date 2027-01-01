import { PatternFields } from '@/components/PatternFields'
import type { LayoutEngine } from '@/layout-engine'
import type { LayoutPattern } from '@/layout-engine/types'
import { enginePatternWarnings } from '@/lib/pattern-edits'
import { SECTION_NAMES } from '../../../../shared/names'
import { HeadedFields } from './HeadedFields'

/** A selected pattern's settings, with the warnings about its copies. */
export default function PatternProperties({
  engine,
  pattern
}: {
  engine: LayoutEngine
  pattern: LayoutPattern
}): React.JSX.Element {
  return (
    <HeadedFields title={SECTION_NAMES.patternProperties}>
      <PatternFields
        pattern={pattern}
        engine={engine}
        warnings={enginePatternWarnings(engine).get(pattern.id) ?? []}
      />
    </HeadedFields>
  )
}
