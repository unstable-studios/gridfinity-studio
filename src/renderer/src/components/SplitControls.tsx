import { Button } from '@unstable-studios/ui'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine } from '@/layout-engine'
import type { BinMetadata, LayoutGroup } from '@/layout-engine/types'
import { useSplitMode } from '@/hooks/useSplitMode'
import { TOO_BIG_TEXT, binTooBig } from '@/lib/print-bed'
import type { PrintBed } from '@/lib/print-bed'
import { autoCuts, splitBin } from '@/lib/split-bin'
import { addCut, cutPieces, moveCut, removeCut, validCuts } from '@/lib/split-cuts'
import type { CutAxis } from '@/lib/split-cuts'
import type { GridfinityConfig } from '../../../shared/types/project'

/**
 * Splitting a bin too big for the print bed: at once, along the cuts that give the fewest
 * pieces that fit, or along cuts placed by hand, starting from those.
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
  bed: PrintBed
}): React.JSX.Element | null {
  const placingFor = useSplitMode((s) => s.binId)
  const placed = useSplitMode((s) => s.cuts)
  const start = useSplitMode((s) => s.start)
  const setCuts = useSplitMode((s) => s.setCuts)
  const stop = useSplitMode((s) => s.stop)

  const units = { widthUnits: bin.metadata.widthUnits, depthUnits: bin.metadata.depthUnits }
  const split = (cuts: { x: number[]; y: number[] }): void => {
    stop()
    const ids = splitBin(engine, bin.id, cuts, gridfinity.baseUnit)
    if (ids.length > 0) engine.select(ids)
  }

  if (placingFor !== bin.id) {
    const auto = autoCuts(bin.metadata, gridfinity, bed)
    if (!auto) return null
    const pieces = (auto.x.length + 1) * (auto.y.length + 1)
    return (
      <div className="grid grid-cols-2 gap-1">
        <Button size="sm" variant="outline" className="text-xs" onClick={() => split(auto)}>
          Split into {pieces} pieces that fit
        </Button>
        <Button size="sm" variant="outline" className="text-xs" onClick={() => start(bin.id, auto)}>
          Place cuts
        </Button>
      </div>
    )
  }

  const cuts = validCuts(placed, units)
  const pieces = cutPieces(cuts, units)
  const tooBig = pieces.filter((piece) => binTooBig(piece, gridfinity, bed)).length
  const cutCount = cuts.x.length + cuts.y.length

  const row = (axis: CutAxis, c: number, index: number): React.JSX.Element => (
    <div key={`${axis}-${index}`} className="flex items-center justify-between gap-1">
      <NumericInput
        label={axis === 'x' ? 'X' : 'Y'}
        value={c}
        suffix="u"
        step={1}
        precision={0}
        min={1}
        max={(axis === 'x' ? units.widthUnits : units.depthUnits) - 1}
        onChange={(v) => setCuts(moveCut(cuts, units, axis, index, v))}
      />
      <Button
        size="sm"
        variant="ghost"
        className="h-6 px-2 text-xs"
        aria-label={`Remove the ${axis === 'x' ? 'vertical' : 'horizontal'} cut at ${c}`}
        onClick={() => setCuts(removeCut(cuts, axis, index))}
      >
        Remove
      </Button>
    </div>
  )
  const add = (axis: CutAxis): (() => void) | undefined => {
    const next = addCut(cuts, units, axis)
    return next ? () => setCuts(next) : undefined
  }
  const addVertical = add('x')
  const addHorizontal = add('y')

  return (
    <div className="space-y-1" role="group" aria-label="Cuts">
      <div className="text-zinc-500">
        Cuts, in grid units from the bin&rsquo;s lower-left corner
      </div>
      {cuts.x.map((c, i) => row('x', c, i))}
      {cuts.y.map((c, i) => row('y', c, i))}
      <div className="grid grid-cols-2 gap-1">
        <Button
          size="sm"
          variant="outline"
          className="text-xs"
          disabled={!addVertical}
          onClick={addVertical}
        >
          Add vertical cut
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="text-xs"
          disabled={!addHorizontal}
          onClick={addHorizontal}
        >
          Add horizontal cut
        </Button>
      </div>
      {tooBig > 0 && (
        <div className="flex items-start gap-1 text-amber-700 dark:text-amber-400 text-[10px] leading-tight">
          <span aria-hidden="true">⚠</span>
          <span>
            {tooBig === 1 ? '1 piece is' : `${tooBig} pieces are`} {TOO_BIG_TEXT}.
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-1">
        <Button size="sm" className="text-xs" disabled={cutCount === 0} onClick={() => split(cuts)}>
          Split into {pieces.length} pieces
        </Button>
        <Button size="sm" variant="outline" className="text-xs" onClick={stop}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
