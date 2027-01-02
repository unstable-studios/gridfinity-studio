/**
 * The cuts being placed on a bin, drawn over the canvas. Each cut is a line on a grid line
 * of the bin that can be dragged to another; pieces still too big for the print bed are
 * shaded. Drawn in an overlay, never added to the engine, so nothing reaches the layout or
 * the undo history until the split is made.
 *
 * Mounted on top of the engine canvas in layout mode only.
 */
import { useEffect, useRef } from 'react'
import { useEngineState, useLayoutEngineContext, isBinGroup } from '@/layout-engine'
import { useProject } from '@/hooks/useProject'
import { usePrintBed } from '@/hooks/usePrintBed'
import { dropCuts, useEndCuts } from '@/hooks/usePlaceCuts'
import { useSplitMode } from '@/hooks/useSplitMode'
import { binTooBig } from '@/lib/print-bed'
import { canPlaceCuts, cutPieces, moveCut, validCuts } from '@/lib/split-cuts'
import type { CutAxis } from '@/lib/split-cuts'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../shared/types/project'

const CUT_COLOR = '#ef4444'
const TOO_BIG_FILL = 'rgba(245, 158, 11, 0.18)'
/** How wide, in screen pixels, the area that picks up a cut line is. */
const GRIP_WIDTH = 12

export default function SplitCutsLayer(): React.JSX.Element | null {
  const { engine } = useLayoutEngineContext()
  const { viewport, selectedIds } = useEngineState()
  const binId = useSplitMode((s) => s.binId)
  const cuts = useSplitMode((s) => s.cuts)
  const setCuts = useSplitMode((s) => s.setCuts)
  const end = useEndCuts()
  const gridfinity = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG
  const printBed = usePrintBed()
  const overlayRef = useRef<HTMLDivElement>(null)
  // The cut being dragged, by the grid line it is on now.
  const dragRef = useRef<{ axis: CutAxis; line: number } | null>(null)

  const group = binId ? engine?.getGroup(binId) : undefined
  const bin = group && isBinGroup(group) ? group : undefined
  const selected = selectedIds.length === 1 && selectedIds[0] === binId
  const cuttable = bin !== undefined && canPlaceCuts(bin.metadata)

  // The split is called off when its bin is no longer the selection, is gone or is made too
  // small to cut (the sidebar then has no controls for it). A bin that comes to fit the bed keeps
  // its cuts: they can be placed on any bin. Leaving the canvas ends them too
  // (`useCutsEndInPrint`).
  useEffect(() => {
    if (binId && (!bin || !selected || !cuttable)) dropCuts()
  }, [binId, bin, selected, cuttable])
  useEffect(() => {
    if (!binId) return
    const onKey = (e: KeyboardEvent): void => {
      // Esc in a field cancels only that edit, and a dialog or menu closes by itself.
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      // Not a step out of the bin's group or pattern as well (`LayoutViewport`).
      e.preventDefault()
      end()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [binId, end])
  // The wheel over a grip zooms the canvas, as it does everywhere else on it: the grip is
  // over the engine's container, which never sees the event. React's wheel listeners are
  // passive and cannot keep a trackpad pinch from zooming the whole window: listen natively.
  const shown = Boolean(engine && bin && selected)
  useEffect(() => {
    const overlay = overlayRef.current
    if (!engine || !overlay) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = overlay.getBoundingClientRect()
      engine.applyZoom(e.deltaY, e.clientX - rect.left, e.clientY - rect.top)
    }
    overlay.addEventListener('wheel', onWheel, { passive: false })
    return () => overlay.removeEventListener('wheel', onWheel)
  }, [engine, shown])

  if (!engine || !bin || !selected) return null

  const units = { widthUnits: bin.metadata.widthUnits, depthUnits: bin.metadata.depthUnits }
  // Grid lines are whole grid units in from the bin's corner, as `splitBin` cuts them.
  const unit = gridfinity.baseUnit
  const valid = validCuts(cuts, units)
  // Screen from world (y down), as the drawing tools do.
  const sx = (wx: number): number => wx * viewport.zoom - viewport.panX
  const sy = (wy: number): number => wy * viewport.zoom - viewport.panY
  const left = sx(bin.x)
  const right = sx(bin.x + bin.width)
  const top = sy(bin.y - bin.height)
  const bottom = sy(bin.y)
  /** A grid line `c` units in from the left or the bottom, on the screen. */
  const lineAt = (axis: CutAxis, c: number): number =>
    axis === 'x' ? sx(bin.x + c * unit) : sy(bin.y - c * unit)

  const onPointerMove = (e: React.PointerEvent): void => {
    const drag = dragRef.current
    const overlay = overlayRef.current
    if (!drag || !overlay) return
    const rect = overlay.getBoundingClientRect()
    const world = {
      x: (e.clientX - rect.left + viewport.panX) / viewport.zoom,
      y: (e.clientY - rect.top + viewport.panY) / viewport.zoom
    }
    const to = drag.axis === 'x' ? (world.x - bin.x) / unit : (bin.y - world.y) / unit
    const index = valid[drag.axis].indexOf(drag.line)
    const next = moveCut(valid, units, drag.axis, index, to)
    if (next === valid) return
    drag.line = next[drag.axis][index]
    setCuts(next)
  }
  const endDrag = (): void => {
    dragRef.current = null
  }
  const grip = (axis: CutAxis, index: number, c: number): React.JSX.Element => {
    // Keyed by place, not by line, so the line being dragged keeps its element as it moves.
    const at = lineAt(axis, c)
    const [x1, y1, x2, y2] = axis === 'x' ? [at, top, at, bottom] : [left, at, right, at]
    return (
      <g key={`${axis}-${index}`}>
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={CUT_COLOR}
          strokeWidth={2}
          strokeDasharray="6 4"
        />
        <line
          data-cut={`${axis}${c}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke="transparent"
          strokeWidth={GRIP_WIDTH}
          style={{ pointerEvents: 'stroke', cursor: axis === 'x' ? 'ew-resize' : 'ns-resize' }}
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            dragRef.current = { axis, line: c }
          }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
        />
      </g>
    )
  }

  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-20">
      {/* Pointer only: the sidebar's cut fields are the way to place cuts from the keyboard. */}
      <svg className="absolute inset-0" width="100%" height="100%" aria-hidden="true">
        {cutPieces(valid, units)
          .filter((piece) => binTooBig(piece, gridfinity, printBed))
          .map((piece) => (
            <rect
              key={`${piece.x}-${piece.y}`}
              x={lineAt('x', piece.x)}
              y={lineAt('y', piece.y + piece.depthUnits)}
              width={piece.widthUnits * unit * viewport.zoom}
              height={piece.depthUnits * unit * viewport.zoom}
              fill={TOO_BIG_FILL}
            />
          ))}
        {valid.x.map((c, i) => grip('x', i, c))}
        {valid.y.map((c, i) => grip('y', i, c))}
      </svg>
    </div>
  )
}
