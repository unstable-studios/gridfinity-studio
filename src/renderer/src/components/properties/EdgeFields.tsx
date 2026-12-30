import { useState } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { EDGE_SIZE } from '@/lib/fit-edges'
import { edgeAdjuster, storedPocketEdge, type EdgeStyle } from '@/lib/pocket-edge'
import { fieldReach, shared } from '@/lib/selection-fields'

/**
 * The edge around the top of a pocket: sharp, or a chamfer or fillet of a size. Shown for
 * pockets in a bin, like the depth, whose note says why it is disabled when some are in none.
 */
export function EdgeFields({
  engine,
  shapes,
  disabled,
  noteId
}: {
  engine: LayoutEngine
  shapes: LayoutShape[]
  disabled: boolean
  noteId: string
}): React.JSX.Element | null {
  const [edges] = useState(() => edgeAdjuster(engine))
  const pockets = shapes.filter((shape) => shape.groupId !== null)
  const reach = fieldReach(pockets.length, shapes.length)
  if (reach === 'none') return null
  const off = disabled || reach === 'some'
  // The note is the one above the depth.
  const describedBy = !disabled && reach === 'some' ? noteId : undefined

  const stored = pockets.map((shape) => storedPocketEdge(shape.metadata))
  const style = shared(stored.map((edge): EdgeStyle => edge?.style ?? 'sharp'))
  const size = shared(stored.map((edge) => edge?.size ?? 0))
  const ids = pockets.map((shape) => shape.id)

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-zinc-500">Top edge</span>
        {style.mixed && <span className="text-zinc-400">Mixed</span>}
      </div>
      <ToggleGroup
        type="single"
        aria-label="Top edge"
        aria-describedby={describedBy}
        className="flex"
        disabled={off}
        value={style.mixed ? '' : style.value}
        onValueChange={(value) => {
          if (value) edges.setStyle(ids, value as EdgeStyle)
        }}
      >
        {EDGE_STYLES.map(({ value, label }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            className="flex-1 justify-center px-2 py-0.5 disabled:opacity-50"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {stored.every((edge) => edge !== null) && (
        <NumericInput
          suffix="mm"
          ariaLabel="Edge size"
          describedBy={describedBy}
          value={size.value}
          mixed={size.mixed}
          disabled={off}
          step={0.5}
          fineStep={0.1}
          precision={1}
          min={EDGE_SIZE.min}
          max={EDGE_SIZE.max}
          onChange={(v, how) => edges.adjustSize(ids, v, how)}
          onCommit={edges.commit}
        />
      )}
    </div>
  )
}

const EDGE_STYLES: ReadonlyArray<{ value: EdgeStyle; label: string }> = [
  { value: 'sharp', label: 'Sharp' },
  { value: 'chamfer', label: 'Chamfer' },
  { value: 'fillet', label: 'Fillet' }
]
