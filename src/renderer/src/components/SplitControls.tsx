import { useEffect, useId, useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { NumericInput } from '@/components/ui/numeric-input'
import { ReasonedButton } from '@/components/ui/reasoned-button'
import type { LayoutEngine } from '@/layout-engine'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { useEndCuts, usePlaceCuts } from '@/hooks/usePlaceCuts'
import { useSplitMode } from '@/hooks/useSplitMode'
import { binTooBig, tooBigPiecesText } from '@/lib/print-bed'
import type { PrintBed } from '@/lib/print-bed'
import { autoCuts, piecesOf, splitAndSelect } from '@/lib/split-bin'
import { addCut, canPlaceCuts, cutPieces, moveCut, removeCut, validCuts } from '@/lib/split-cuts'
import type { CutAxis } from '@/lib/split-cuts'
import type { GridfinityConfig } from '../../../shared/types/project'
import { FieldNote } from './FieldNote'
import { WarningNote } from './WarningNote'

const AXIS_NAME: Record<CutAxis, string> = { x: 'Vertical', y: 'Horizontal' }

/**
 * What turns an Add button back on, once no grid line is left for its cuts: the bin is one unit
 * that way, or each of its lines has a cut.
 */
const NO_LINE_TEXT: Record<CutAxis, string> = {
  x: 'Make the bin wider to add a vertical cut.',
  y: 'Make the bin deeper to add a horizontal cut.'
}

/** The name of cut `index` on `axis`, counted from 1: "Vertical cut 1". */
const cutName = (axis: CutAxis, index: number): string => `${AXIS_NAME[axis]} cut ${index + 1}`

/**
 * Splitting a bin. A bin too big for the print bed can be split at once, along the cuts that
 * give the fewest pieces that fit. Any bin at least 2 units in one direction can be split
 * along cuts placed by hand, starting from the cuts that fit when it is too big, and otherwise
 * from one cut across the middle of its longer side. With no bed, no piece is too big. Cuts started
 * in Print go back there once split or canceled.
 *
 * The buttons are stacked full width: the sidebar's columns are too narrow for two labels
 * like "Add horizontal cut" side by side.
 */
export function SplitControls({
  engine,
  bin,
  gridfinity,
  bed
}: {
  engine: LayoutEngine
  bin: LayoutGroup & { metadata: BinMetadata }
  gridfinity: GridfinityConfig
  bed: PrintBed | null
}): React.JSX.Element | null {
  const placingFor = useSplitMode((s) => s.binId)
  const placed = useSplitMode((s) => s.cuts)
  const place = usePlaceCuts()
  const setCuts = useSplitMode((s) => s.setCuts)
  const end = useEndCuts()
  const rootRef = useRef<HTMLDivElement>(null)
  const noteIds = useId()
  // Where focus goes once the change just made has rendered, as a selector inside the
  // controls: the control that was clicked may be gone or disabled by then.
  // Cuts started in Print are there when this is first drawn.
  const focusNext = useRef<string | null>(placingFor === bin.id ? '[data-focus="heading"]' : null)

  useEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    const root = rootRef.current
    // The heading when no control matches, as when the one meant to take focus is gone.
    const control =
      root?.querySelector<HTMLElement>(target) ??
      root?.querySelector<HTMLElement>('[data-focus="heading"]')
    control?.focus()
  })

  const units = { widthUnits: bin.metadata.widthUnits, depthUnits: bin.metadata.depthUnits }
  const split = (cuts: { x: number[]; y: number[] }): void => {
    // A refused split, past the pocket limit, keeps the cuts placed so far.
    if (splitAndSelect(engine, bin.id, cuts, gridfinity)) end()
  }

  if (placingFor !== bin.id) {
    const auto =
      bed && binTooBig(bin.metadata, gridfinity, bed)
        ? autoCuts(bin.metadata, gridfinity, bed)
        : null
    if (!auto && !canPlaceCuts(units)) return null
    return (
      <div ref={rootRef} className="grid grid-cols-1 gap-1">
        {auto && (
          <Button
            size="sm"
            variant="outline"
            className="w-full text-xs"
            onClick={() => split(auto)}
          >
            Split into {piecesOf(auto)} pieces that fit
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="place"
          onClick={() => {
            focusNext.current = '[data-focus="heading"]'
            place({ id: bin.id, ...units })
          }}
        >
          Place cuts
        </Button>
      </div>
    )
  }

  const cuts = validCuts(placed, units)
  const pieces = cutPieces(cuts, units)
  const tooBig = bed && tooBigPiecesText(pieces, gridfinity, bed)
  const rows = [
    ...cuts.x.map((c, i) => ({ axis: 'x' as const, c, i })),
    ...cuts.y.map((c, i) => ({ axis: 'y' as const, c, i }))
  ]

  const remove = (axis: CutAxis, index: number, row: number): void => {
    // The next cut's Remove takes focus, or the one before it, or the first Add that is not
    // dimmed when none are left.
    const left = rows.length - 1
    focusNext.current =
      left > 0
        ? `[data-remove="${Math.min(row, left - 1)}"]`
        : '[data-focus^="add-"]:not([aria-disabled="true"])'
    setCuts(removeCut(cuts, axis, index))
  }
  const add = (axis: CutAxis, next: { x: number[]; y: number[] }): void => {
    // The new cut's field takes focus, so it can be typed at once.
    const added = next[axis].findIndex((c, i) => c !== cuts[axis][i])
    const row = axis === 'x' ? added : next.x.length + added
    focusNext.current = `[data-row="${row}"] button`
    setCuts(next)
  }
  const withVertical = addCut(cuts, units, 'x')
  const withHorizontal = addCut(cuts, units, 'y')

  return (
    <div ref={rootRef} className="space-y-1" role="group" aria-labelledby="split-cuts-heading">
      <div id="split-cuts-heading" data-focus="heading" tabIndex={-1} className="outline-none">
        Cuts
      </div>
      <div className="text-zinc-500">In grid units from the bin&rsquo;s lower-left corner</div>
      {rows.map(({ axis, c, i }, row) => (
        <div
          key={`${axis}-${i}`}
          data-row={row}
          className="flex items-center justify-between gap-1"
        >
          <NumericInput
            label={axis === 'x' ? 'X' : 'Y'}
            ariaLabel={cutName(axis, i)}
            value={c}
            suffix="u"
            step={1}
            precision={0}
            min={1}
            max={(axis === 'x' ? units.widthUnits : units.depthUnits) - 1}
            onChange={(v) => setCuts(moveCut(cuts, units, axis, i, v))}
          />
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            data-remove={row}
            aria-label={`Remove ${cutName(axis, i).toLowerCase()}`}
            onClick={() => remove(axis, i, row)}
          >
            Remove
          </Button>
        </div>
      ))}
      {/* Each on a row of its own, so one that can't run has its line under it. */}
      <div className="grid grid-cols-1 gap-1">
        <ReasonedButton
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="add-x"
          reasonId={withVertical ? null : `${noteIds}-x`}
          onClick={() => withVertical && add('x', withVertical)}
        >
          Add vertical cut
        </ReasonedButton>
        {!withVertical && <FieldNote id={`${noteIds}-x`}>{NO_LINE_TEXT.x}</FieldNote>}
        <ReasonedButton
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="add-y"
          reasonId={withHorizontal ? null : `${noteIds}-y`}
          onClick={() => withHorizontal && add('y', withHorizontal)}
        >
          Add horizontal cut
        </ReasonedButton>
        {!withHorizontal && <FieldNote id={`${noteIds}-y`}>{NO_LINE_TEXT.y}</FieldNote>}
      </div>
      {tooBig && <WarningNote>{tooBig}</WarningNote>}
      <div className="grid grid-cols-1 gap-1">
        <ReasonedButton
          size="sm"
          className="w-full text-xs"
          // With no cut it can't run, and its own words say what turns it back on.
          reasonIsLabel={rows.length === 0}
          onClick={() => split(cuts)}
        >
          {rows.length === 0 ? 'Add a cut to split' : `Split into ${pieces.length} pieces`}
        </ReasonedButton>
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          onClick={() => {
            focusNext.current = '[data-focus="place"]'
            end()
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
