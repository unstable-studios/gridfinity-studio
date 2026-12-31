import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { NumericInput } from '@/components/ui/numeric-input'
import { useAppMode } from '@/hooks/useAppMode'
import { useExport } from '@/hooks/useExport'
import { setPlateSpacing, usePlateSpacing } from '@/hooks/usePlateSpacing'
import { useBedChoice } from '@/hooks/usePrintBed'
import { useLayoutEngine } from '@/layout-engine'
import { itemLabel, itemNoun } from '@/lib/export-items'
import { PRINTERS, bedSizeText, noPlateText } from '@/lib/print-bed'
import { NO_BED_TEXT, PLATE_SPACING_LIMITS, platesCount } from '@/lib/print-plates'
import type { PlatePlan, PlateSpacing } from '@/lib/print-plates'
import { SidebarSection } from './SidebarSection'
import { PREVIEW_VIEW_NAMES, SECTION_NAMES } from '../../../shared/names'

const LINK_STYLE =
  'rounded underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-blue-500'

/**
 * In Preview's sidebar: the switch between the layout and the plates, and what is on each. Nothing
 * while the project has nothing to export.
 */
export default function PlatesPanel(): React.JSX.Element | null {
  const { items, chosen, view, setView, plates } = useExport()
  const bed = useBedChoice()
  const spacing = usePlateSpacing()
  const names = new Map(items.map((item) => [item.id, itemLabel(item)]))
  const printer = PRINTERS.find(({ id }) => id === bed?.printer)?.name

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
      // The wheel scrolls the sidebar here.
      wheelSteps={false}
      onChange={(value) => setPlateSpacing({ [field]: value })}
    />
  )

  if (items.length === 0) return null
  return (
    <>
      <ToggleGroup
        type="single"
        aria-label="View"
        className="flex w-full"
        value={view}
        onValueChange={(value) => {
          if (value === 'layout' || value === 'plates') setView(value)
        }}
      >
        <ToggleGroupItem value="layout" className="flex-1 justify-center">
          {PREVIEW_VIEW_NAMES.layout}
        </ToggleGroupItem>
        <ToggleGroupItem value="plates" className="flex-1 justify-center">
          {PREVIEW_VIEW_NAMES.plates}
        </ToggleGroupItem>
      </ToggleGroup>

      {view === 'plates' && !plates && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{NO_BED_TEXT}</p>
      )}

      {view === 'plates' && plates && bed && (
        <SidebarSection title={`${SECTION_NAMES.plates} (${plates.plates.length})`}>
          <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
            <p>{(printer ? `${printer}, ` : '') + bedSizeText(bed.bed)}</p>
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
 * What is checked and on no plate: why, and a margin it fits with or, for a bin, the way to
 * split it.
 */
export function NotOnPlates({ plan }: { plan: PlatePlan }): React.JSX.Element | null {
  const engine = useLayoutEngine()
  const { setMode } = useAppMode()
  const { chosen } = useExport()
  if (plan.unplaced.length === 0) return null

  return (
    <ul
      aria-label="Not on a plate"
      className="space-y-1 text-[10px] text-amber-700 dark:text-amber-500"
    >
      {plan.unplaced.map(({ id, fitsMargin }) => {
        const item = chosen.find((candidate) => candidate.id === id)
        if (!item) return null
        const name = itemLabel(item)
        const why =
          fitsMargin === null
            ? noPlateText(item.footprint, plan.bed)
            : fitsMargin === 0
              ? 'fits a plate only with no margin'
              : `fits a plate with a margin of ${fitsMargin} mm or less`
        return (
          <li key={id}>
            {name} {why}.{' '}
            {fitsMargin !== null ? (
              <button
                type="button"
                className={LINK_STYLE}
                onClick={() => setPlateSpacing({ margin: fitsMargin })}
              >
                Set margin to {fitsMargin} mm
              </button>
            ) : item.kind === 'bin' ? (
              <button
                type="button"
                aria-label={`Split ${name} in Design`}
                className={LINK_STYLE}
                onClick={() => {
                  engine?.select([id])
                  setMode('layout')
                }}
              >
                Split in Design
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
