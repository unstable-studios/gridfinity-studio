import { useId, useState } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine, LayoutShape } from '@/layout-engine'
import { MAX_OUTLINE_SIZE, MIN_SHAPE_SIZE, maxCornerRadius, shapeSize } from '@/lib/shape-size'
import { sizeAdjuster, sizeValue, staysEllipse } from '@/lib/size-adjuster'
import type { SizeKey } from '@/lib/size-adjuster'
import { typedReach } from '../../../shared/file-limits'
import { CORNER_RADIUS_NOTE, SIZE_NOTE, shared } from '@/lib/selection-fields'
import { FieldNote } from './FieldNote'

/**
 * The size of one pocket or several: W and H and a corner radius for a rectangle, a diameter
 * for a circle, W and H for an ellipse, polygon or path. The size is the shape's own, before it
 * is turned. A resize keeps each shape's center, so its X and Y stay as they are.
 *
 * Several shapes share W and H, and a circle among them shows its diameter as both. Only
 * circles share a diameter, and only rectangles a corner radius: with other shapes selected
 * too, R is shown disabled, as W and H are when something with no size of its own is selected:
 * a mesh, or an outline that is only a line. The fields are keyed by the selection.
 */
export function ShapeSizeFields({
  shapes,
  engine,
  disabled = false
}: {
  shapes: LayoutShape[]
  engine: LayoutEngine
  disabled?: boolean
}): React.JSX.Element | null {
  const [adjuster] = useState(() => sizeAdjuster(engine))
  const sizeNoteId = useId()
  const radiusNoteId = useId()
  // Which shapes are ellipses is decided for the selection: once one has been, typing W equal
  // to H does not swap W and H for a diameter mid-edit.
  const [ellipses, setEllipses] = useState<ReadonlySet<string>>(() => new Set())
  const newEllipses = shapes.filter(
    (shape) => !ellipses.has(shape.id) && staysEllipse(false, shape)
  )
  if (newEllipses.length > 0) {
    setEllipses(new Set([...ellipses, ...newEllipses.map((shape) => shape.id)]))
  }

  const sizes = shapes.map((shape) => shapeSize(shape, ellipses.has(shape.id)))
  const sized = shapes.filter((_, i) => sizes[i] !== null)
  if (sized.length === 0) return null
  const kinds = new Set(sizes.filter((size) => size !== null).map((size) => size.kind))
  // The fields would be for all of the selection, so with some that have none they can't be used.
  const sizeDisabled = disabled || sized.length < shapes.length
  const showSizeNote = !disabled && sized.length < shapes.length

  const field = (
    label: string,
    name: string,
    key: SizeKey,
    options: {
      min?: number
      max?: number
      disabled?: boolean
      of?: LayoutShape[]
      describedBy?: string
    } = {}
  ): React.JSX.Element => {
    const of = options.of ?? sized
    const value = shared(of.map((shape) => sizeValue(shape, key)))
    return (
      <NumericInput
        label={label}
        ariaLabel={name}
        describedBy={options.describedBy ?? (showSizeNote ? sizeNoteId : undefined)}
        value={value.value}
        mixed={value.mixed}
        disabled={options.disabled ?? sizeDisabled}
        suffix="mm"
        step={1}
        fineStep={0.1}
        precision={1}
        min={options.min ?? MIN_SHAPE_SIZE}
        max={options.max ?? (kinds.has('outline') ? MAX_OUTLINE_SIZE : typedReach(value.value))}
        onChange={(v, how) =>
          adjuster.adjust(
            of.map((shape) => shape.id),
            key,
            v,
            how
          )
        }
        onCommit={() => adjuster.commit(key)}
      />
    )
  }

  const sizeNote = showSizeNote && <FieldNote id={sizeNoteId}>{SIZE_NOTE}</FieldNote>
  if (kinds.size === 1 && kinds.has('circle')) {
    return (
      <div className="space-y-1">
        {sizeNote}
        {field('Ø', 'Diameter', 'diameter')}
      </div>
    )
  }

  const rects = sized.filter((shape) => shape.type === 'rect')
  const onlyRects = rects.length === sized.length
  const showRadiusNote = !sizeDisabled && !onlyRects
  // One rectangle's R goes up to half its shorter side. For several, each is kept within its
  // own limit as it changes.
  const radiusMax =
    rects.length === 1 && rects[0].type === 'rect' ? maxCornerRadius(rects[0]) : undefined
  return (
    <div className="space-y-1">
      {sizeNote}
      <div className="grid grid-cols-2 gap-1">
        {field('W', 'Width', 'width')}
        {field('H', 'Height', 'height')}
      </div>
      {rects.length > 0 && (
        <>
          {showRadiusNote && <FieldNote id={radiusNoteId}>{CORNER_RADIUS_NOTE}</FieldNote>}
          {field('R', 'Corner radius', 'cornerRadius', {
            describedBy: showRadiusNote ? radiusNoteId : undefined,
            min: 0,
            max: radiusMax,
            disabled: sizeDisabled || !onlyRects,
            of: rects
          })}
        </>
      )}
    </div>
  )
}
