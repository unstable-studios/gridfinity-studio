import { useId, useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { useExport } from '@/hooks/useExport'
import { usePrintBed } from '@/hooks/usePrintBed'
import { usePlaceCuts } from '@/hooks/usePlaceCuts'
import { useProject } from '@/hooks/useProject'
import { useLayoutEngine } from '@/layout-engine'
import { itemLabel } from '@/lib/export-items'
import type { ExportItem } from '@/lib/export-items'
import { fitsBed, tooBigText } from '@/lib/print-bed'
import { autoCuts, piecesOf, splitAndSelect } from '@/lib/split-bin'
import type { SplitCuts } from '@/lib/split-bin'
import { canPlaceCuts } from '@/lib/split-cuts'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import { WarningNote } from '../WarningNote'

/** A key held down presses a button once. */
function ignoreRepeats(event: React.KeyboardEvent): void {
  if (event.repeat) event.preventDefault()
}

/**
 * Under the printer, in Layout and in Plates: each checked bin and baseplate that is too big for
 * its bed, and for a bin the button that splits it into pieces that fit. The split is the one in
 * the bin's properties, and Print stays. Place cuts goes to Design and comes back
 * (`usePlaceCuts`). What fits the bed but no plate is said with the plates (`NotOnPlates`).
 * Nothing with no printer, or with nothing too big.
 */
export default function TooBig({
  focusAfter
}: {
  /** Gets the keyboard when a split leaves no other to make: its button is gone by then. */
  focusAfter: React.RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const bed = usePrintBed()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const { chosen } = useExport()
  const place = usePlaceCuts()
  const list = useRef<HTMLUListElement>(null)
  const ids = useId()
  const tooBig = bed ? chosen.filter(({ footprint }) => !fitsBed(footprint, bed)) : []
  if (!engine || !bed || tooBig.length === 0) return null

  const split = (item: ExportItem, cuts: SplitCuts): void => {
    const others = [...(list.current?.querySelectorAll<HTMLElement>('[data-split]') ?? [])]
    const at = others.findIndex((button) => button === document.activeElement)
    // Refused, past the pocket limit, it says so itself and the button stays.
    if (!splitAndSelect(engine, item.id, cuts, gridfinity)) return
    const next = others[at + 1] ?? others[at - 1] ?? focusAfter.current
    next?.focus()
  }

  return (
    <ul ref={list} aria-label="Too big for the print bed" className="space-y-2">
      {tooBig.map((item) => {
        const cuts = item.kind === 'bin' ? autoCuts(item, gridfinity, bed) : null
        // Baseplates can't be split yet (spec 014, step 5), nor can a bin one unit each way.
        const canCut = item.kind === 'bin' && canPlaceCuts(item)
        const noteId = `${ids}-${item.id}`
        return (
          <li key={item.id} className="space-y-1.5">
            <WarningNote id={noteId}>
              {itemLabel(item)} is {tooBigText(item.footprint, bed)}.
              {!canCut && ' Make it smaller in Design.'}
            </WarningNote>
            {cuts && (
              <Button
                size="sm"
                variant="outline"
                className="w-full text-xs"
                data-split
                aria-describedby={noteId}
                // The next bin's button takes this one's place, and the keyboard: a double click, or Enter
                // held down, splits one bin.
                onKeyDown={ignoreRepeats}
                onClick={(event) => {
                  if (event.detail < 2) split(item, cuts)
                }}
              >
                Split into {piecesOf(cuts)} pieces that fit
              </Button>
            )}
            {canCut && (
              <Button
                size="sm"
                variant="outline"
                className="w-full text-xs"
                data-place-cuts={item.id}
                // Enter held down on Cancel comes back to this button.
                onKeyDown={ignoreRepeats}
                aria-describedby={noteId}
                onClick={() => place(item)}
              >
                Place cuts
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
