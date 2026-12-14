import { useRef } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { MIN_SHAPE_SIZE, maxCornerRadius, shapeSize, sizeFields, sizePatch } from '@/lib/shape-size'
import type { SizeEdit } from '@/lib/shape-size'

/**
 * A pocket's size: W and H and a corner radius for a rectangle, a diameter for a circle, W
 * and H for an ellipse. The size is the shape's own, before it is turned. A resize keeps the
 * shape's center, so its X and Y stay as they are.
 */
export function ShapeSizeFields({
  shape,
  engine
}: {
  shape: LayoutShape
  engine: LayoutEngine
}): React.JSX.Element | null {
  // Each step of an adjustment is shown live. It is recorded once, when it ends, so it is a
  // single undo step.
  const adjustingRef = useRef<{ id: string; before: string } | null>(null)
  const size = shapeSize(shape)
  if (!size) return null

  const adjust = (edit: SizeEdit): void => {
    const current = engine.getShape(shape.id)
    const patch = current && sizePatch(current, edit)
    if (!current || !patch) return
    adjustingRef.current ??= { id: current.id, before: JSON.stringify(sizeFields(current)) }
    engine.updateShape(current.id, patch, { transient: true })
  }
  const commit = (): void => {
    const start = adjustingRef.current
    adjustingRef.current = null
    const current = start && engine.getShape(start.id)
    if (!start || !current) return
    const fields = sizeFields(current)
    // Ending where it began is not a change.
    if (JSON.stringify(fields) === start.before) return
    engine.updateShape(current.id, fields)
  }

  const field = (
    label: string,
    name: string,
    value: number,
    edit: (v: number) => SizeEdit,
    range: { min: number; max?: number } = { min: MIN_SHAPE_SIZE }
  ): React.JSX.Element => (
    <NumericInput
      label={label}
      ariaLabel={name}
      value={value}
      suffix="mm"
      step={1}
      fineStep={0.1}
      precision={1}
      min={range.min}
      max={range.max}
      onChange={(v) => adjust(edit(v))}
      onCommit={commit}
    />
  )

  if (size.kind === 'circle') {
    return field('Ø', 'Diameter', size.diameter, (diameter) => ({ diameter }))
  }
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-1">
        {field('W', 'Width', size.width, (width) => ({ width }))}
        {field('H', 'Height', size.height, (height) => ({ height }))}
      </div>
      {size.kind === 'rect' &&
        field('R', 'Corner radius', size.cornerRadius, (cornerRadius) => ({ cornerRadius }), {
          min: 0,
          max: maxCornerRadius(size)
        })}
    </div>
  )
}
