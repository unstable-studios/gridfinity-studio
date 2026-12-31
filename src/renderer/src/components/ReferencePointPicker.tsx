import { ReasonedButton } from '@/components/ui/reasoned-button'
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

/**
 * A point's place in the picker, in pixels, as the classes below draw it: from one point to the
 * next (`size-5` and `gap-0.5`), the picker's edge (`p-0.5` inside the group's 1px border), and
 * from the picker to a name.
 */
const PITCH = 22
const EDGE = 3
const NAME_GAP = 4

/** How far each arrow key moves through the points, laid out three to a row. */
const ARROW_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -3,
  ArrowDown: 3
}

/**
 * Nine points of a box, laid out as the box: which one a shape's X and Y are. The arrow keys
 * move through them as a grid, a row at a time up and down; Space or Enter picks one.
 */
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
      // Radix moves through the items in a line; up and down move a row here instead.
      onKeyDownCapture={(e) => {
        const step = ARROW_STEPS[e.key]
        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-point]')
        )
        const from = items.indexOf(e.target as HTMLButtonElement)
        if (step === undefined || from === -1) return
        // Arrows with a modifier are shortcuts, such as the align ones: left alone, as Radix does.
        if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
        const to = from + step
        // A step off the grid, or past the end of a row, goes nowhere.
        const offRow = Math.abs(step) === 1 && Math.floor(to / 3) !== Math.floor(from / 3)
        e.preventDefault()
        e.stopPropagation()
        if (to < 0 || to >= items.length || offRow) return
        items[to].focus()
      }}
      onValueChange={(next) => {
        if (next) onChange(next as ReferencePoint)
      }}
    >
      {REFERENCE_POINTS.map((point, index) => (
        <ToggleGroupItem
          key={point}
          value={point}
          data-point={point}
          className="group size-5 justify-center rounded-sm p-0"
          asChild
        >
          {/* The name shows left of the whole picker, level with its point: over no point. */}
          <ReasonedButton
            plain
            iconOnly
            name={POINT_NAMES[point]}
            side="left"
            sideOffset={(index % 3) * PITCH + EDGE + NAME_GAP}
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-zinc-400 group-data-[state=on]:bg-blue-600 dark:bg-zinc-500 dark:group-data-[state=on]:bg-blue-400"
            />
          </ReasonedButton>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
