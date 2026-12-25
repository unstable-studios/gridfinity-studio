import { useEffect, useRef } from 'react'
import { Button } from '@unstable-studios/ui'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine } from '@/layout-engine'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { useSplitMode } from '@/hooks/useSplitMode'
import { binFootprint, binTooBig, tooBigText } from '@/lib/print-bed'
import type { PrintBed } from '@/lib/print-bed'
import { autoCuts, splitBin } from '@/lib/split-bin'
import {
  addCut,
  canPlaceCuts,
  cutPieces,
  moveCut,
  removeCut,
  startCuts,
  validCuts
} from '@/lib/split-cuts'
import type { CutAxis } from '@/lib/split-cuts'
import type { GridfinityConfig } from '../../../shared/types/project'

const AXIS_NAME: Record<CutAxis, string> = { x: 'Vertical', y: 'Horizontal' }

/** The name of cut `index` on `axis`, counted from 1: "Vertical cut 1". */
const cutName = (axis: CutAxis, index: number): string => `${AXIS_NAME[axis]} cut ${index + 1}`

/**
 * Splitting a bin. A bin too big for the print bed can be split at once, along the cuts that
 * give the fewest pieces that fit. Any bin at least 2 units in one direction can be split
 * along cuts placed by hand, starting from the cuts that fit when it is too big, and otherwise
 * from one cut across the middle of its longer side. With no bed, no piece is too big.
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
  const start = useSplitMode((s) => s.start)
  const setCuts = useSplitMode((s) => s.setCuts)
  const stop = useSplitMode((s) => s.stop)
  const rootRef = useRef<HTMLDivElement>(null)
  // Where focus goes once the change just made has rendered, as a selector inside the
  // controls: the control that was clicked may be gone or disabled by then.
  const focusNext = useRef<string | null>(null)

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
    const ids = splitBin(engine, bin.id, cuts, gridfinity)
    // A refused split, past the pocket limit, keeps the cuts placed so far.
    if (ids.length === 0) return
    stop()
    engine.select(ids)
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
            Split into {(auto.x.length + 1) * (auto.y.length + 1)} pieces that fit
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="place"
          onClick={() => {
            focusNext.current = '[data-focus="heading"]'
            start(bin.id, auto ?? startCuts(units))
          }}
        >
          Place cuts
        </Button>
      </div>
    )
  }

  const cuts = validCuts(placed, units)
  const pieces = cutPieces(cuts, units)
  const tooBig = pieces.filter((piece) => binTooBig(piece, gridfinity, bed))
  // The largest of them says why.
  const largest = tooBig.reduce<(typeof tooBig)[number] | null>(
    (most, piece) =>
      !most || piece.widthUnits * piece.depthUnits > most.widthUnits * most.depthUnits
        ? piece
        : most,
    null
  )
  const rows = [
    ...cuts.x.map((c, i) => ({ axis: 'x' as const, c, i })),
    ...cuts.y.map((c, i) => ({ axis: 'y' as const, c, i }))
  ]

  const remove = (axis: CutAxis, index: number, row: number): void => {
    // The next cut's Remove takes focus, or the one before it, or the first Add that is
    // enabled when none are left.
    const left = rows.length - 1
    focusNext.current =
      left > 0 ? `[data-remove="${Math.min(row, left - 1)}"]` : '[data-focus^="add-"]:enabled'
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
      <div className="grid grid-cols-1 gap-1">
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="add-x"
          disabled={!withVertical}
          onClick={() => withVertical && add('x', withVertical)}
        >
          Add vertical cut
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          data-focus="add-y"
          disabled={!withHorizontal}
          onClick={() => withHorizontal && add('y', withHorizontal)}
        >
          Add horizontal cut
        </Button>
      </div>
      {largest && bed && (
        <div className="flex items-start gap-1 text-amber-700 dark:text-amber-400 text-[10px] leading-tight">
          <span aria-hidden="true">⚠</span>
          <span>
            {tooBig.length === 1 ? '1 piece is' : `${tooBig.length} pieces are`}{' '}
            {tooBigText(binFootprint(largest, gridfinity), bed)}.
          </span>
        </div>
      )}
      <div className="grid grid-cols-1 gap-1">
        <Button
          size="sm"
          className="w-full text-xs"
          disabled={rows.length === 0}
          onClick={() => split(cuts)}
        >
          {rows.length === 0 ? 'Add a cut to split' : `Split into ${pieces.length} pieces`}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs"
          onClick={() => {
            focusNext.current = '[data-focus="place"]'
            stop()
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
