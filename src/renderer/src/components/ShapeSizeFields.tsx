import { useState } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { MIN_SHAPE_SIZE, maxCornerRadius, shapeSize } from '@/lib/shape-size'
import { sizeAdjuster, staysEllipse } from '@/lib/size-adjuster'
import type { SizeKey } from '@/lib/size-adjuster'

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
  const [adjuster] = useState(() => sizeAdjuster(engine))
  // Whether this is an ellipse is decided for the selection (the fields are keyed by shape):
  // once it has been one, typing W equal to H does not swap W and H for a diameter mid-edit.
  const [asEllipse, setAsEllipse] = useState(() => staysEllipse(false, shape))
  if (!asEllipse && staysEllipse(false, shape)) setAsEllipse(true)
  const size = shapeSize(shape, asEllipse)
  if (!size) return null

  const field = (
    label: string,
    name: string,
    key: SizeKey,
    value: number,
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
      onChange={(v) => adjuster.adjust(shape.id, key, v)}
      onCommit={() => adjuster.commit(key)}
    />
  )

  if (size.kind === 'circle') {
    return field('Ø', 'Diameter', 'diameter', size.diameter)
  }
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-1">
        {field('W', 'Width', 'width', size.width)}
        {field('H', 'Height', 'height', size.height)}
      </div>
      {size.kind === 'rect' &&
        field('R', 'Corner radius', 'cornerRadius', size.cornerRadius, {
          min: 0,
          max: maxCornerRadius(size)
        })}
    </div>
  )
}
