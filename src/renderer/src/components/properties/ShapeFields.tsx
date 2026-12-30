import { useId, useMemo } from 'react'
import { DividerFields } from '@/components/DividerFields'
import { ShapeSizeFields } from '@/components/ShapeSizeFields'
import { WarningNote } from '@/components/WarningNote'
import { useProject } from '@/hooks/useProject'
import { isBinGroup } from '@/layout-engine'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import { isDivider } from '@/layout-engine/types'
import { looseInItsGroup } from '@/lib/item-group-commands'
import { looseSelectionText } from '@/lib/loose-pockets'
import { shared } from '@/lib/selection-fields'
import { shapeTypeLabel } from '@/lib/shape-labels'
import { shapeWallIssue, wallIssueText } from '@/lib/wall-clearance'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { DepthFields } from './DepthFields'
import { EdgeFields } from './EdgeFields'
import { PositionFields } from './PositionFields'
import { sentence } from '@/lib/sentence'

/**
 * What the selected shapes have: their type and place, a size, depth and top edge for pockets,
 * and a length, angle and thickness for dividers. All of it is `disabled` when bins are selected
 * with them.
 */
export function ShapeFields({
  engine,
  shapes,
  placed,
  disabled
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  /** What X and Y are for. Empty for a group, which has them in its own properties. */
  placed: ItemBlock[]
  disabled: boolean
}): React.JSX.Element {
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const single = shapes.length === 1 ? shapes[0] : null
  const type = shared(shapes.map((shape) => shapeTypeLabel(shape.type)))

  // Why the depth and top edge are disabled when only some of the shapes have them.
  const depthNoteId = useId()
  // A divider has a length, an angle and a thickness instead of a size and a depth.
  const dividers = shapes.filter(isDivider)
  const pockets = shapes.filter((shape) => !isDivider(shape))
  const loose = looseSelectionText(
    pockets,
    single && single.groupId === null ? looseInItsGroup(engine) : undefined
  )

  const wallIssue = useMemo(() => {
    const bin = single?.groupId ? engine.getGroup(single.groupId) : undefined
    return single && bin && isBinGroup(bin) ? shapeWallIssue(bin, single, gridfinity) : null
  }, [engine, single, gridfinity])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Type</span>
        <span className="text-zinc-700 dark:text-zinc-300">
          {type.mixed ? 'Mixed' : type.value}
        </span>
      </div>
      {placed.length > 0 && <PositionFields engine={engine} blocks={placed} disabled={disabled} />}
      {pockets.length > 0 && (
        <>
          <ShapeSizeFields shapes={pockets} engine={engine} disabled={disabled} />
          <DepthFields engine={engine} shapes={pockets} disabled={disabled} noteId={depthNoteId} />
          <EdgeFields engine={engine} shapes={pockets} disabled={disabled} noteId={depthNoteId} />
        </>
      )}
      {dividers.length > 0 && (
        <DividerFields engine={engine} dividers={dividers} disabled={disabled} />
      )}
      {(loose || wallIssue) && (
        <WarningNote>{loose ?? (wallIssue && sentence(wallIssueText(wallIssue)))}</WarningNote>
      )}
    </div>
  )
}
