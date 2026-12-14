import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { REFERENCE_POINTS } from '@/layout-engine/position-frame'
import type { ReferencePoint } from '@/layout-engine/position-frame'

const POINT_NAMES: Record<ReferencePoint, string> = {
  'top-left': 'Top left',
  top: 'Top',
  'top-right': 'Top right',
  left: 'Left',
  center: 'Center',
  right: 'Right',
  'bottom-left': 'Bottom left',
  bottom: 'Bottom',
  'bottom-right': 'Bottom right'
}

/** Nine points of a box, laid out as the box: which one a shape's X and Y are. */
export function ReferencePointPicker({
  value,
  onChange
}: {
  value: ReferencePoint
  onChange: (point: ReferencePoint) => void
}): React.JSX.Element {
  return (
    <ToggleGroup
      type="single"
      aria-label="Reference point"
      className="grid w-fit shrink-0 grid-cols-3 gap-0.5 rounded-md p-0.5"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as ReferencePoint)
      }}
    >
      {REFERENCE_POINTS.map((point) => (
        <ToggleGroupItem
          key={point}
          value={point}
          aria-label={POINT_NAMES[point]}
          title={POINT_NAMES[point]}
          className="group size-4 justify-center rounded-sm p-0"
        >
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-zinc-400 group-data-[state=on]:bg-blue-600 dark:bg-zinc-500 dark:group-data-[state=on]:bg-blue-400"
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
