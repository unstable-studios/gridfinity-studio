import { useId, useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import { FieldNote } from '@/components/FieldNote'
import { NumericInput } from '@/components/ui/numeric-input'
import type { AddSize } from '@/hooks/useAddRows'
import { COMMAND_NAMES } from '../../../../shared/names'

/**
 * Add, at the right of the title of Bins and of Baseplates: it shows and hides the row one is
 * added from (`AddBySize`). It reads "Add" and is described by the title beside it, which says
 * what it adds to; the button in the row carries the whole name, "Add bin".
 */
export function AddLink({
  ref,
  open,
  rowId,
  titleId,
  onToggle
}: {
  ref: React.Ref<HTMLButtonElement>
  open: boolean
  /** The id the row has while it shows. */
  rowId: string
  titleId: string
  onToggle: () => void
}): React.JSX.Element {
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={titleId}
      aria-expanded={open}
      aria-controls={open ? rowId : undefined}
      onClick={onToggle}
      className={`-my-1 rounded px-1.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        open
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100'
          : 'text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200'
      }`}
    >
      {COMMAND_NAMES.add}
    </button>
  )
}

type Side = keyof AddSize

/**
 * Why a field does not hold what was last typed in it: more than the most, less than 1, or not
 * a whole number (a fraction, other text, or nothing).
 */
type Refusal = 'most' | 'least' | 'whole'

/** Said when what was typed is not a whole number. A size is one for a bin and a baseplate alike. */
const WHOLE_NOTE = 'Width and depth are whole numbers of grid units.'

/** Text a field holds as it was typed: a whole number, which the limits are then asked about. */
const WHOLE = /^\s*[+-]?\d+(\.0*)?\s*$/

/**
 * The row Add opens under the title of Bins and of Baseplates: a width and a depth in grid
 * units, and a button that adds a bin or a baseplate of that size. The fields are the ones
 * Properties has for a size, with its limits.
 *
 * Enter in a field adds, as the button does, and the keyboard stays on that field. What is
 * added is what the fields show, and a press adds only when they hold what was typed. When a
 * field changed it in any way (to its limit, to a whole number, or back to what it held, for text
 * that is no number), that press adds nothing: the field shows what it holds, a note under the
 * row says why, and Enter or the button then adds that. A size dragged to was not typed, so
 * nothing of it is refused: it stays within the limits as it goes, and the next press adds it.
 *
 * Esc closes the row (`onClose`) from a field that is not typed in and from the button. In a
 * field that is typed in it only gives up what was typed, as in every number field. A key held
 * down does nothing more in the row: one press, one step.
 */
export default function AddBySize({
  id,
  command,
  start,
  most,
  notes,
  onAdd,
  onClose
}: {
  id: string
  /** What the button reads: "Add bin". */
  command: string
  /** What the fields hold when the row opens. */
  start: AddSize
  /** The most units each side can be. */
  most: AddSize
  /** What a size can be, said when a field is at its most, and when less than 1 was typed. */
  notes: { most: string; least: string }
  onAdd: (size: AddSize) => void
  onClose: () => void
}): React.JSX.Element {
  const [size, setSize] = useState(start)
  // Read by Enter and the button in the same press that changed it, before it is drawn.
  const sizeNow = useRef(size)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  // Whether the press under way made a field take another number than was typed.
  const refusedNow = useRef(false)
  const noteId = useId()

  const change = (side: Side, units: number): void => {
    sizeNow.current = { ...sizeNow.current, [side]: units }
    setSize(sizeNow.current)
    setRefusal(null)
  }
  const typedIn = (side: Side, text: string): void => {
    const typed = WHOLE.test(text) ? parseFloat(text) : NaN
    const why: Refusal | null = Number.isNaN(typed)
      ? 'whole'
      : typed > most[side]
        ? 'most'
        : typed < 1
          ? 'least'
          : null
    refusedNow.current = why !== null
    setRefusal(why)
  }
  const add = (): void => {
    // The press that entered the number is the one that showed what the field took.
    if (refusedNow.current) {
      refusedNow.current = false
      return
    }
    setRefusal(null)
    onAdd(sizeNow.current)
  }

  const atMost = size.widthUnits >= most.widthUnits || size.depthUnits >= most.depthUnits
  // The note of the last press that added nothing. Without one, a field at its most says so, as
  // in a bin's properties.
  const note =
    refusal === 'whole'
      ? WHOLE_NOTE
      : refusal === 'least'
        ? notes.least
        : refusal === 'most' || atMost
          ? notes.most
          : null

  const field = (label: string, name: string, side: Side): React.JSX.Element => (
    <div className="min-w-0 flex-1">
      <NumericInput
        label={label}
        ariaLabel={name}
        value={size[side]}
        suffix="u"
        step={1}
        min={1}
        max={most[side]}
        precision={0}
        fill
        describedBy={note ? noteId : undefined}
        onChange={(units) => change(side, units)}
        onTyped={(text) => typedIn(side, text)}
        onEnter={add}
      />
    </div>
  )
  // A press starts with nothing refused: what an earlier one left is not about this one.
  const startPress = (): void => {
    refusedNow.current = false
  }

  return (
    <div
      id={id}
      // No space under the row with nothing under it, as for the title's line.
      className="mb-2 last:mb-0"
      onPointerDownCapture={startPress}
      onKeyDownCapture={startPress}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return
        if (e.repeat) {
          // Held down, a key repeats. Enter on the button would add one for every repeat, and
          // Esc would go on from the field to the row, and from there to the canvas.
          e.preventDefault()
          return
        }
        if (e.key !== 'Escape') return
        // In a field that is typed in, Esc gave up what was typed, and that is all it does.
        if (e.target instanceof Element && e.target.matches('[data-numeric-edit]')) return
        // Taken here: it does not also end work on baseplates, or step out of a group.
        e.preventDefault()
        onClose()
      }}
    >
      <div className="flex items-center gap-1.5">
        {field('W', 'Width', 'widthUnits')}
        {field('D', 'Depth', 'depthUnits')}
        <Button size="sm" className="h-6 shrink-0 px-2 text-xs" onClick={add}>
          {command}
        </Button>
      </div>
      {/* Always there, with no height while it is empty, so that its text arriving is announced. */}
      <div role="status" className={note ? 'mt-1' : undefined}>
        {note && <FieldNote id={noteId}>{note}</FieldNote>}
      </div>
    </div>
  )
}
