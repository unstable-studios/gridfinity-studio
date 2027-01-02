import { useId } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { NumericInput } from '@/components/ui/numeric-input'
import { useExport } from '@/hooks/useExport'
import { usePlaceCuts } from '@/hooks/usePlaceCuts'
import { setPlateSpacing, usePlateSpacing } from '@/hooks/usePlateSpacing'
import { usePrintBed } from '@/hooks/usePrintBed'
import { itemLabel, itemNoun } from '@/lib/export-items'
import { fitsBed, noPlateText } from '@/lib/print-bed'
import { PLATE_SPACING_LIMITS, platesCount } from '@/lib/print-plates'
import type { PlatePlan, PlateSpacing } from '@/lib/print-plates'
import { canPlaceCuts } from '@/lib/split-cuts'
import { SidebarSection } from './SidebarSection'
import { PRINT_VIEW_NAMES, SECTION_NAMES } from '../../../shared/names'

const LINK_STYLE =
  'rounded underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-blue-500'

/**
 * In Print's sidebar: the switch between the layout and the plates, and what is on each. Nothing
 * while the project has nothing to export. With no printer there is no bed to lay plates out on, so
 * Plates is dimmed, with its reason under the switch. It stays where the keyboard reaches it.
 */
export default function PlatesPanel(): React.JSX.Element | null {
  const { items, chosen, view, setView, plates } = useExport()
  const noBed = usePrintBed() === null
  const reasonId = useId()
  const spacing = usePlateSpacing()
  const names = new Map(items.map((item) => [item.id, itemLabel(item)]))

  const spacingField = (label: string, field: keyof PlateSpacing): React.JSX.Element => (
    <NumericInput
      label={label}
      ariaLabel={`Plate ${field}`}
      value={spacing[field]}
      suffix="mm"
      step={0.5}
      fineStep={0.1}
      coarseStep={5}
      min={PLATE_SPACING_LIMITS.min}
      max={PLATE_SPACING_LIMITS.max}
      onChange={(value) => setPlateSpacing({ [field]: value })}
    />
  )

  if (items.length === 0) return null
  return (
    <>
      <div className="space-y-1">
        <ToggleGroup
          type="single"
          aria-label="View"
          className="flex w-full"
          value={view}
          onValueChange={(value) => {
            if (value === 'layout' || (value === 'plates' && !noBed)) setView(value)
          }}
        >
          <ToggleGroupItem value="layout" className="flex-1 justify-center">
            {PRINT_VIEW_NAMES.layout}
          </ToggleGroupItem>
          <ToggleGroupItem
            value="plates"
            aria-disabled={noBed || undefined}
            aria-describedby={noBed ? reasonId : undefined}
            className="flex-1 justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            {PRINT_VIEW_NAMES.plates}
          </ToggleGroupItem>
        </ToggleGroup>
        {noBed && (
          <p id={reasonId} className="text-xs text-zinc-600 dark:text-zinc-400">
            Choose a printer to see plates.
          </p>
        )}
      </div>

      {view === 'plates' && plates && (
        <SidebarSection title={`${SECTION_NAMES.plates} (${plates.plates.length})`}>
          <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
            <div className="space-y-1">
              {spacingField('Margin', 'margin')}
              {spacingField('Gap', 'gap')}
            </div>
            {/* Says the new count when the spacing or what is checked change. */}
            <p role="status" className="sr-only">
              {platesCount(plates)}
            </p>
            {chosen.length === 0 && <p>No {itemNoun(items, 2)} checked.</p>}
            <NotOnPlates plan={plates} />
            <ol aria-label={SECTION_NAMES.plates} className="space-y-1">
              {plates.plates.map((plate, i) => (
                <li key={i} className="rounded-md bg-zinc-100/60 px-2 py-1.5 dark:bg-zinc-800/60">
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">Plate {i + 1}</p>
                  <ul className="text-[10px] break-words">
                    {plate.map(({ id, turned }) => (
                      <li key={id}>
                        {names.get(id)}
                        {turned && ', turned 90°'}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>
        </SidebarSection>
      )}
    </>
  )
}

/**
 * What is checked and on no plate, and why. In the panel, what is too big for the bed is said under
 * the printer instead (`TooBig`), and the rest gets a margin it fits with, or Place cuts.
 *
 * Export names everything, and only names it: what fixes it is in the panel beside it. Except in
 * Layout, where the panel says nothing about plates: there Export has the buttons too.
 */
export function NotOnPlates({
  plan,
  inExport = false
}: {
  plan: PlatePlan
  inExport?: boolean
}): React.JSX.Element | null {
  const { chosen, view } = useExport()
  const place = usePlaceCuts()
  const left = plan.unplaced.flatMap(({ id, fitsMargin }) => {
    const item = chosen.find((candidate) => candidate.id === id)
    return item && (inExport || fitsBed(item.footprint, plan.bed)) ? [{ item, fitsMargin }] : []
  })
  if (left.length === 0) return null

  return (
    <ul
      aria-label="Not on a plate"
      className="space-y-1 text-[10px] text-amber-700 dark:text-amber-500"
    >
      {left.map(({ item, fitsMargin }) => {
        const why =
          fitsMargin === null
            ? noPlateText(item.footprint, plan.bed)
            : fitsMargin === 0
              ? 'fits a plate only with no margin'
              : `fits a plate with a margin of ${fitsMargin} mm or less`
        // In Export too big for the bed has its buttons under the printer, whichever view shows.
        const named = inExport && (view === 'plates' || !fitsBed(item.footprint, plan.bed))
        return (
          <li key={item.id}>
            {itemLabel(item)} {why}.{' '}
            {named ? null : fitsMargin !== null ? (
              <button
                type="button"
                className={LINK_STYLE}
                onClick={() => setPlateSpacing({ margin: fitsMargin })}
              >
                Set margin to {fitsMargin} mm
              </button>
            ) : item.kind === 'bin' && canPlaceCuts(item) ? (
              <button
                type="button"
                className={LINK_STYLE}
                data-place-cuts={item.id}
                aria-label={`Place cuts in ${itemLabel(item)}`}
                onClick={() => place(item)}
              >
                Place cuts
              </button>
            ) : (
              // Baseplates can't be split yet (spec 014, step 5).
              'Make it smaller in Design.'
            )}
          </li>
        )
      })}
    </ul>
  )
}
