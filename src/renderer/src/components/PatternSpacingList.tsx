import { useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@unstable-studios/ui'
import { XIcon } from 'lucide-react'
import { NumericInput } from '@/components/ui/numeric-input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  addListCopy,
  minListValue,
  removeListCopy,
  setListValue,
  switchListMeasure,
  type AxisSettings,
  type ListMeasure,
  type ListSpacing
} from '@/lib/pattern-settings'
import { typedReach } from '../../../shared/file-limits'

/** A row's height in px. Every row has it, so the rows in view follow from the scroll. */
const ROW = 26
/** The rows the table is tall enough for, and the extra ones kept ready above and below. */
const IN_VIEW = 6
const SPARE = 6

/**
 * The copies along one axis of a pattern, one row each: its offset from the source, or the gap
 * before it. The first row is the source itself. Only the rows in view are on the page: a
 * list can hold thousands.
 */
export default function PatternSpacingList({
  name,
  axis,
  list,
  length,
  onChange,
  onCommit
}: {
  /** The axis as shown: "X" or "Y". */
  name: string
  axis: AxisSettings
  list: ListSpacing
  /** The source's length along the axis, so a switch of measure keeps the copies in place. */
  length: number
  onChange: (axis: AxisSettings) => void
  /** An adjustment is finished: a value typed, or a scrub let go. */
  onCommit?: () => void
}): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const addRef = useRef<HTMLButtonElement>(null)
  // What to do once the list has this many rows. A change that is refused never gets there.
  const afterChange = useRef<{ rows: number; run: () => void } | null>(null)
  const rows = list.values.length
  const first = Math.max(0, Math.floor(scrollTop / ROW) - SPARE)
  const last = Math.min(rows, first + IN_VIEW + 2 * SPARE)
  const label = list.measure === 'offset' ? 'Offset' : 'Gap'

  useLayoutEffect(() => {
    const after = afterChange.current
    afterChange.current = null
    if (after?.rows === rows) after.run()
  }, [rows])

  const change = (next: AxisSettings): void => {
    onChange(next)
    onCommit?.()
  }

  const add = (): void => {
    const run = (): void => scrollRef.current?.scrollTo({ top: (rows + 1) * ROW })
    afterChange.current = { rows: rows + 1, run }
    change(addListCopy(axis, length))
  }

  const remove = (at: number): void => {
    // The next row takes the place of the one removed, and the keyboard with it. After the
    // last row, the keyboard goes to the row before, or to Add copy when only the source is left.
    const run = (): void => {
      const buttons = scrollRef.current?.querySelectorAll<HTMLElement>('[data-remove]')
      const last = buttons?.[buttons.length - 1] ?? addRef.current
      last?.focus()
    }
    afterChange.current = at === rows - 1 ? { rows: rows - 1, run } : null
    change(removeListCopy(axis, at))
  }

  return (
    <>
      <ToggleGroup
        type="single"
        aria-label={`Measure ${name}`}
        value={list.measure}
        onValueChange={(value) => {
          if (value) change(switchListMeasure(axis, value as ListMeasure, length))
        }}
      >
        <ToggleGroupItem value="offset" className="px-2 py-0.5">
          From source
        </ToggleGroupItem>
        <ToggleGroupItem value="gap" className="px-2 py-0.5">
          Gap
        </ToggleGroupItem>
      </ToggleGroup>
      <div className="flex gap-2 text-zinc-500" aria-hidden="true">
        <span className="w-10">Copy</span>
        <span>{label}</span>
      </div>
      <div
        ref={scrollRef}
        role="list"
        aria-label={`Copies ${name}`}
        className="panel-scroll"
        style={{ maxHeight: IN_VIEW * ROW }}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      >
        <div style={{ paddingTop: first * ROW, paddingBottom: (rows - last) * ROW }}>
          {list.values.slice(first, last).map((value, shown) => {
            const at = first + shown
            return (
              <div
                key={at}
                role="listitem"
                aria-setsize={rows}
                aria-posinset={at + 1}
                className="flex items-center gap-2"
                style={{ height: ROW }}
              >
                <span className="w-10 text-zinc-500">{at + 1}</span>
                <NumericInput
                  ariaLabel={`${label} ${name} ${at + 1}`}
                  value={value}
                  suffix="mm"
                  step={1}
                  fineStep={0.1}
                  precision={1}
                  min={at === 0 ? 0 : minListValue(list.measure)}
                  max={typedReach(value)}
                  // The source: it is where it is.
                  disabled={at === 0}
                  // The wheel scrolls the list.
                  wheelSteps={false}
                  onChange={(next) => onChange(setListValue(axis, at, next))}
                  onCommit={onCommit}
                />
                {at > 0 && (
                  <button
                    type="button"
                    data-remove
                    aria-label={`Remove copy ${at + 1} ${name}`}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    onClick={() => remove(at)}
                  >
                    <XIcon aria-hidden className="size-3" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <Button
        ref={addRef}
        size="sm"
        variant="outline"
        className="w-full text-xs"
        aria-label={`Add copy ${name}`}
        onClick={add}
      >
        Add copy
      </Button>
    </>
  )
}
