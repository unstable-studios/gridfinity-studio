import { useEffect, useId, useRef } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import type { NumericChange } from '@/components/ui/numeric-input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useExport } from '@/hooks/useExport'
import { useSplitMode } from '@/hooks/useSplitMode'
import { setBedChoice, useBedChoice } from '@/hooks/usePrintBed'
import { BED_SIDE_LIMITS, PRINTERS } from '@/lib/print-bed'
import type { BedChoice, PrintBed } from '@/lib/print-bed'
import { SidebarSection } from '../SidebarSection'
import { SECTION_NAMES } from '../../../../shared/names'
import TooBig from './TooBig'

/** The bed a new custom size starts from. */
const STARTING_CUSTOM_BED: PrintBed = { width: 220, depth: 220 }

/**
 * The printer and the size of its bed, with what is too big for it, first in Print's panel, and
 * there in an empty project too. It is the one place they are chosen. They are kept on this computer and not in the project
 * (`lib/print-bed.ts`).
 */
export default function PrinterSection(): React.JSX.Element {
  const choice = useBedChoice()
  const { setView } = useExport()
  const titleId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  /** What was chosen when the drag going on in W or D began. */
  const draggedFrom = useRef<BedChoice | null>(null)
  const bed = choice?.bed ?? null

  // Back from placing cuts: the keyboard goes to the button that started them, or to the printer
  // when a split took that away.
  useEffect(() => {
    const { returnTo } = useSplitMode.getState()
    if (returnTo === null) return
    useSplitMode.setState({ returnTo: null })
    const buttons = [...document.querySelectorAll<HTMLElement>('[data-place-cuts]')]
    const from = buttons.find((button) => button.dataset.placeCuts === returnTo)
    ;(from ?? trigger.current)?.focus()
  }, [])
  const picked = choice === null ? 'none' : (choice.printer ?? 'custom')

  const pick = (value: string): void => {
    if (value === 'none') {
      setBedChoice(null)
      // There are no plates to show without a bed.
      setView('layout')
    } else if (value === 'custom') {
      const { width, depth } = bed ?? STARTING_CUSTOM_BED
      setBedChoice({ bed: { width, depth }, printer: null })
    } else {
      const printer = PRINTERS.find((p) => p.id === value)
      if (printer) setBedChoice({ bed: printer.bed, printer: printer.id })
    }
  }

  /**
   * A size typed in is the person's own, whichever printer it started from, and so is one dragged
   * to. A drag that comes back to where it began, as with Esc, changes nothing: the printer is
   * chosen again, with the corner it keeps free.
   */
  const resize = (bed: PrintBed, how: NumericChange): void => {
    if (how === 'stepped') draggedFrom.current ??= choice
    const from = how === 'stepped' ? draggedFrom.current : null
    const back = from?.bed.width === bed.width && from.bed.depth === bed.depth
    setBedChoice(back ? from : { bed, printer: null })
  }

  const sideField = (
    label: string,
    side: 'width' | 'depth',
    { width, depth }: PrintBed
  ): React.JSX.Element => (
    <NumericInput
      label={label}
      ariaLabel={`Bed ${side}`}
      value={side === 'width' ? width : depth}
      suffix="mm"
      step={1}
      precision={0}
      min={BED_SIDE_LIMITS.min}
      max={BED_SIDE_LIMITS.max}
      onChange={(value, how) => resize({ width, depth, [side]: value }, how)}
      onCommit={() => {
        draggedFrom.current = null
      }}
    />
  )

  return (
    <SidebarSection title={SECTION_NAMES.printer} titleId={titleId}>
      <div className="space-y-2">
        <Select value={picked} onValueChange={pick}>
          <SelectTrigger ref={trigger} aria-labelledby={titleId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            {PRINTERS.map((printer) => (
              <SelectItem key={printer.id} value={printer.id}>
                {printer.name}
              </SelectItem>
            ))}
            <SelectItem value="custom">Custom size</SelectItem>
          </SelectContent>
        </Select>
        {bed && (
          <div className="grid grid-cols-2 gap-2">
            {sideField('W', 'width', bed)}
            {sideField('D', 'depth', bed)}
          </div>
        )}
        {bed?.excluded && (
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            The printer keeps {bed.excluded.width} × {bed.excluded.depth} mm free at the front left.
          </p>
        )}
        <TooBig focusAfter={trigger} />
      </div>
    </SidebarSection>
  )
}
