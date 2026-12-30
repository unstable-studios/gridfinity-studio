import { useId, useRef } from 'react'
import { FieldNote } from '@/components/FieldNote'
import { SplitControls } from '@/components/SplitControls'
import { DepthWarnings, WarningNote } from '@/components/WarningNote'
import { GridPicker } from '@/components/ui/grid-picker'
import { NumericInput } from '@/components/ui/numeric-input'
import type { NumericChange } from '@/components/ui/numeric-input'
import { Switch } from '@/components/ui/switch'
import { usePrintBed } from '@/hooks/usePrintBed'
import { useProject } from '@/hooks/useProject'
import { isBinGroup } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { updateBin } from '@/lib/bin-update'
import { hasRoomInside } from '@/lib/hollow-room'
import { binFloorWarnings } from '@/lib/pocket-floor'
import { bedSizeText, binFootprint, binTooBig, tooBigText } from '@/lib/print-bed'
import { editedValue, shared } from '@/lib/selection-fields'
import { canPlaceCuts } from '@/lib/split-cuts'
import {
  BIN_AREA_LIMIT_TEXT,
  BIN_HEIGHT_LIMIT_TEXT,
  BIN_LIMITS,
  limitBinUnits,
  type BinSizeKey
} from '../../../../shared/bin-limits'
import { cutsHole } from '../../../../shared/hole-parts'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'
import type { Bin } from './selection'
import { sentence } from '@/lib/sentence'

/** That one bin, or some, have no room inside, without the end of the sentence. */
function noRoomText(holes: string | null, one: boolean): string {
  if (!holes) return one ? 'The bin has no room inside' : 'Some bins have no room inside'
  return one
    ? `The bin is too low for a floor over its ${holes}`
    : `Some bins are too low for a floor over their ${holes}`
}

/**
 * Why Hollow can't be changed for the selected bins, or null when it can: some have pockets,
 * which a hollow bin can't have; some have dividers, which a solid bin can't have; or some
 * are too low to have room inside, over their `holes` if any are cut.
 */
function hollowLockReason(
  count: number,
  withPockets: Bin[],
  withDividers: Bin[],
  tooLow: Bin[],
  holes: string | null
): string | null {
  const one = count === 1
  if (withPockets.length > 0 && withDividers.length > 0) {
    return 'Remove the pockets and dividers from the bins that have them to change Hollow.'
  }
  if (withPockets.length > 0) {
    return one
      ? 'Remove the bin’s pockets to make it hollow.'
      : 'Remove the pockets from the bins that have them to make them hollow.'
  }
  if (withDividers.length > 0) {
    return one
      ? 'Remove the bin’s dividers to make it solid.'
      : 'Remove the dividers from the bins that have them to make them solid.'
  }
  if (tooLow.length > 0) {
    const why = noRoomText(holes, one)
    return one
      ? `${why}. Make it taller to make it hollow.`
      : `${why}. Make them taller to make them hollow.`
  }
  return null
}

/**
 * What the selected bins have: their size in units, a stacking lip, Hollow, and for one bin
 * the size picker, its warnings and where it is split. All of it is `disabled` when shapes or
 * patterns are selected with them.
 */
export function BinFields({
  engine,
  bins,
  disabled
}: {
  engine: LayoutEngine
  bins: Bin[]
  disabled: boolean
}): React.JSX.Element {
  const project = useProject((s) => s.project)
  const gridfinity = project?.gridfinity ?? DEFAULT_GRIDFINITY_CONFIG
  const baseUnit = gridfinity.baseUnit
  const printBed = usePrintBed()
  const single = bins.length === 1 && !disabled ? bins[0] : null

  // A typed number of units goes to every bin; a step adds to or takes from each the same,
  // counted from where each was when the scrub or burst began, so a bin that can't grow
  // doesn't make the others grow again on every step. Each step is its own change, as a bin
  // has no step-by-step resize.
  const unitsStart = useRef<{ key: BinSizeKey; units: Map<string, number> } | null>(null)
  const editUnits = (key: BinSizeKey, value: number, how: NumericChange): void => {
    if (unitsStart.current?.key !== key) {
      unitsStart.current = { key, units: new Map(bins.map((bin) => [bin.id, bin.metadata[key]])) }
    }
    const starts = unitsStart.current.units
    const first = starts.get(bins[0].id) ?? bins[0].metadata[key]
    engine.batch(() => {
      for (const bin of bins) {
        const current = engine.getGroup(bin.id)
        if (!current || !isBinGroup(current)) continue
        const own = starts.get(bin.id) ?? current.metadata[key]
        const wanted = Math.max(1, Math.round(editedValue(how, value, own, first)))
        const units = limitBinUnits(key, wanted, current.metadata[key])
        if (units !== current.metadata[key]) updateBin(engine, bin.id, { [key]: units }, baseUnit)
      }
    })
    if (how === 'typed') unitsStart.current = null
  }
  // Said once a bin is as large as it gets, as after a larger number was typed.
  const atLimit = (key: BinSizeKey): boolean =>
    bins.some((bin) => bin.metadata[key] >= BIN_LIMITS[key])
  const limitNoteId = useId()
  const unitsField = (
    label: string,
    name: string,
    key: BinSizeKey,
    describedBy?: string
  ): React.JSX.Element => {
    const units = shared(bins.map((bin) => bin.metadata[key]))
    return (
      <NumericInput
        label={label}
        ariaLabel={name}
        value={units.value}
        mixed={units.mixed}
        disabled={disabled}
        suffix="u"
        step={1}
        min={1}
        max={Math.max(BIN_LIMITS[key], ...bins.map((bin) => bin.metadata[key]))}
        precision={0}
        describedBy={
          [describedBy, atLimit(key) && limitNoteId].filter(Boolean).join(' ') || undefined
        }
        onChange={(v, how) => editUnits(key, v, how)}
        onCommit={() => {
          unitsStart.current = null
        }}
      />
    )
  }
  const lip = shared(bins.map((bin) => bin.metadata.hasLip))
  const hollow = shared(bins.map((bin) => bin.metadata.hollow === true))
  // A hollow bin has no pockets, so a bin with pockets can't be made hollow. Its dividers
  // are part of a hollow bin, so a bin with dividers can't be made solid.
  const withPockets = bins.filter((bin) => bin.metadata.hollow !== true && bin.childIds.length > 0)
  const withDividers = bins.filter((bin) => bin.metadata.hollow === true && bin.childIds.length > 0)
  // A bin too low for its floor, and for the holes under it, has no room inside to be hollow.
  const tooLow = bins.filter(
    (bin) =>
      bin.metadata.hollow !== true &&
      !hasRoomInside({ ...gridfinity, heightUnits: bin.metadata.heightUnits })
  )
  // The deeper holes are the ones the floor is raised over.
  const { magnetHoles, screwHoles } = gridfinity
  const deeper =
    cutsHole(screwHoles) && (!cutsHole(magnetHoles) || screwHoles.depth >= magnetHoles.depth)
      ? 'screw holes'
      : 'magnet holes'
  const holes = cutsHole(magnetHoles) || cutsHole(screwHoles) ? deeper : null
  const hollowNote = hollowLockReason(bins.length, withPockets, withDividers, tooLow, holes)
  const hollowNoteId = useId()
  const tooDeepId = useId()
  // A set depth is kept when the bin is made lower.
  const tooDeep = disabled
    ? []
    : bins.flatMap((bin) => {
        const shapes = bin.childIds.flatMap((id) => engine.getShape(id) ?? [])
        return binFloorWarnings(bin, shapes, gridfinity, bins.length > 1)
      })

  return (
    <div className="space-y-2">
      {single && (
        <GridPicker
          width={single.metadata.widthUnits}
          depth={single.metadata.depthUnits}
          onChange={(w, d) =>
            updateBin(engine, single.id, { widthUnits: w, depthUnits: d }, baseUnit)
          }
        />
      )}
      <div className="grid grid-cols-3 gap-1">
        {unitsField('W', 'Width', 'widthUnits')}
        {unitsField('D', 'Depth', 'depthUnits')}
        {unitsField('H', 'Height', 'heightUnits', tooDeep.length > 0 ? tooDeepId : undefined)}
      </div>
      {(['widthUnits', 'depthUnits', 'heightUnits'] as const).some(atLimit) && (
        <FieldNote id={limitNoteId}>
          A bin can be up to {BIN_AREA_LIMIT_TEXT}, {BIN_HEIGHT_LIMIT_TEXT} high.
        </FieldNote>
      )}
      {tooDeep.length > 0 && <DepthWarnings id={tooDeepId} warnings={tooDeep} />}
      <label className="flex items-center justify-between">
        <span className="text-zinc-400">Stacking lip</span>
        <span className="flex items-center gap-2">
          {lip.mixed && <span className="text-zinc-500">Mixed</span>}
          <Switch
            // Several bins, some with a lip: turning it on gives every one a lip.
            checked={lip.value && !lip.mixed}
            onCheckedChange={(v) =>
              engine.batch(() => {
                for (const bin of bins) {
                  if (bin.metadata.hasLip !== (v === true)) {
                    updateBin(engine, bin.id, { hasLip: v === true }, baseUnit)
                  }
                }
              })
            }
          />
        </span>
      </label>
      <label className="flex items-center justify-between">
        <span className="text-zinc-400">Hollow</span>
        <span className="flex items-center gap-2">
          {hollow.mixed && <span className="text-zinc-500">Mixed</span>}
          <Switch
            // Several bins, some hollow: turning it on makes every one hollow.
            checked={hollow.value && !hollow.mixed}
            // Kept in the tab order with its reason, which a disabled switch is not.
            aria-disabled={hollowNote ? true : undefined}
            aria-describedby={hollowNote ? hollowNoteId : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onCheckedChange={(v) => {
              if (hollowNote) return
              engine.batch(() => {
                for (const bin of bins) {
                  if ((bin.metadata.hollow === true) !== (v === true)) {
                    updateBin(engine, bin.id, { hollow: v === true }, baseUnit)
                  }
                }
              })
            }}
          />
        </span>
      </label>
      {hollowNote && <FieldNote id={hollowNoteId}>{hollowNote}</FieldNote>}
      {single &&
        single.metadata.hollow === true &&
        !hasRoomInside({ ...gridfinity, heightUnits: single.metadata.heightUnits }) && (
          <WarningNote>
            {noRoomText(holes, true)}, so it is printed solid. Make it taller to print it hollow.
          </WarningNote>
        )}
      {single && binTooBig(single.metadata, gridfinity, printBed) && printBed && (
        <WarningNote>
          {sentence(tooBigText(binFootprint(single.metadata, gridfinity), printBed))} The bed is{' '}
          {bedSizeText(printBed)}.
        </WarningNote>
      )}
      {single && canPlaceCuts(single.metadata) && (
        <SplitControls engine={engine} bin={single} gridfinity={gridfinity} bed={printBed} />
      )}
    </div>
  )
}
