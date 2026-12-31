import { useState } from 'react'
import { ReferencePointPicker } from '@/components/ReferencePointPicker'
import { NumericInput } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePositionFrame } from '@/hooks/usePositionFrame'
import type { LayoutEngine } from '@/layout-engine'
import type { ItemBlock } from '@/layout-engine/item-blocks'
import type { PositionFrame } from '@/layout-engine/position-frame'
import { positionAdjuster, shownPositions } from '@/lib/position-adjuster'
import { shared } from '@/lib/selection-fields'
import { typedReach } from '../../../../shared/file-limits'

/**
 * X and Y of the selected shapes and groups. They are shown on the canvas unless the person asks
 * for them relative to the bin. On the canvas the numbers keep their meaning when a shape moves
 * into or out of a bin. Shown with the origin at the lower left and Y increasing upward, of the
 * chosen point of each shape's bounding box, as it is turned, or of the box around a group.
 */
export function PositionFields({
  engine,
  blocks,
  disabled = false
}: {
  engine: LayoutEngine
  blocks: ItemBlock[]
  disabled?: boolean
}): React.JSX.Element {
  const positionFrame = usePositionFrame((s) => s.frame)
  const setPositionFrame = usePositionFrame((s) => s.setFrame)
  const referencePoint = usePositionFrame((s) => s.point)
  const setReferencePoint = usePositionFrame((s) => s.setPoint)
  const view = { frame: positionFrame, point: referencePoint }
  const [positions] = useState(() => positionAdjuster(engine, () => usePositionFrame.getState()))
  const shown = shownPositions(engine, blocks, view)
  const x = shared(shown.map((position) => position.shown.x))
  const y = shared(shown.map((position) => position.shown.y))
  // One shape relative to its bin stays inside it. Several are each kept inside their own.
  const limits = shown.length === 1 ? shown[0].limits : null
  const isInBin = blocks.some(({ shapeIds }) => shapeIds.some((id) => engine.getShape(id)?.groupId))

  return (
    <>
      {isInBin && (
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Relative to</span>
          <ToggleGroup
            type="single"
            aria-label="Relative to"
            value={positionFrame}
            onValueChange={(value) => {
              if (value) setPositionFrame(value as PositionFrame)
            }}
          >
            <ToggleGroupItem value="canvas" className="px-2 py-0.5">
              Canvas
            </ToggleGroupItem>
            <ToggleGroupItem value="bin" className="px-2 py-0.5">
              Bin
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      <div className="flex items-center gap-2">
        <ReferencePointPicker value={referencePoint} onChange={setReferencePoint} />
        <div className="min-w-0 flex-1 space-y-1">
          <NumericInput
            label="X"
            ariaLabel="X"
            value={x.value}
            mixed={x.mixed}
            disabled={disabled}
            step={1}
            precision={1}
            min={limits?.min.x ?? -typedReach(x.value)}
            max={limits?.max.x ?? typedReach(x.value)}
            onChange={(v, how) => positions.adjust(blocks, 'x', v, how)}
            onCommit={() => positions.commit('x')}
          />
          <NumericInput
            label="Y"
            ariaLabel="Y"
            value={y.value}
            mixed={y.mixed}
            disabled={disabled}
            step={1}
            precision={1}
            min={limits?.min.y ?? -typedReach(y.value)}
            max={limits?.max.y ?? typedReach(y.value)}
            onChange={(v, how) => positions.adjust(blocks, 'y', v, how)}
            onCommit={() => positions.commit('y')}
          />
        </div>
      </div>
    </>
  )
}
