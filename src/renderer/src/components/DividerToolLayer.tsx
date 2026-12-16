/**
 * The Divider tool: drag from one end of a divider to the other inside a hollow bin. The bin
 * is the hollow one under the pointer when the drag starts, or else the selected hollow bin.
 * Each end snaps to the walls and to the other dividers; Ctrl or Cmd puts it on the fine grid,
 * and Shift keeps the divider at a multiple of 45°.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppMode } from '@/hooks/useAppMode'
import { useEngineState } from '@/layout-engine'
import type { LayoutEngine } from '@/layout-engine'
import { notifyDividersRefused } from '@/lib/project-notices'
import { isHollowBin } from '@/layout-engine/bin-contents'
import { reachesCanvas } from '@/lib/canvas-keys'
import {
  DIVIDER_STROKE,
  addDivider,
  binCenter,
  dividerBin,
  placeEnd,
  type Bin
} from '@/lib/draw-divider'
import { DEFAULT_DIVIDER_THICKNESS } from '../../../shared/dividers'
import type { Point } from '../../../shared/dividers'

interface Drag {
  bin: Bin
  start: Point
  end: Point
}

export default function DividerToolLayer({ engine }: { engine: LayoutEngine }): React.JSX.Element {
  const { setActiveTool } = useAppMode()
  const { viewport } = useEngineState()
  const overlayRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // Where the pointer last was, so a key pressed mid-drag can redraw the divider.
  const pointerRef = useRef<Point | null>(null)

  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = overlayRef.current!.getBoundingClientRect()
      const vp = engine.getViewport()
      return {
        x: (clientX - rect.left + vp.panX) / vp.zoom,
        y: (clientY - rect.top + vp.panY) / vp.zoom
      }
    },
    [engine]
  )

  const cancel = useCallback(() => {
    setDrag(null)
    pointerRef.current = null
  }, [])

  // Esc calls the drag off. Shift, Ctrl and Cmd change the divider straight away.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (e.type === 'keydown' && reachesCanvas(e)) cancel()
        return
      }
      if (!['Shift', 'Control', 'Meta'].includes(e.key) || e.repeat) return
      const pointer = pointerRef.current
      setDrag((d) =>
        d && pointer ? { ...d, end: placeEnd(engine, d.bin, pointer, e, d.start) } : d
      )
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [dragging, engine, cancel])

  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    const world = toWorld(e.clientX, e.clientY)
    const bin = dividerBin(engine, world)
    if (!bin) {
      notifyDividersRefused(false, engine.getAllGroups().some(isHollowBin))
      return
    }
    const start = placeEnd(engine, bin, world, e)
    pointerRef.current = world
    setDrag({ bin, start, end: start })
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    if (!drag) return
    const world = toWorld(e.clientX, e.clientY)
    pointerRef.current = world
    setDrag({ ...drag, end: placeEnd(engine, drag.bin, world, e, drag.start) })
  }

  const onPointerUp = (e: React.PointerEvent): void => {
    if (!drag) return
    const end = placeEnd(engine, drag.bin, toWorld(e.clientX, e.clientY), e, drag.start)
    cancel()
    if (addDivider(engine, drag.bin, drag.start, end)) setActiveTool('select')
  }

  return (
    <div
      ref={overlayRef}
      className="absolute inset-0 z-20"
      style={{ cursor: 'crosshair' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      {drag && <DividerPreview drag={drag} viewport={viewport} />}
    </div>
  )
}

/** The divider being drawn, as it will be: its thickness, with rounded ends. */
function DividerPreview({
  drag,
  viewport
}: {
  drag: Drag
  viewport: { panX: number; panY: number; zoom: number }
}): React.JSX.Element {
  const center = binCenter(drag.bin)
  const sx = (x: number): number => (center.x + x) * viewport.zoom - viewport.panX
  const sy = (y: number): number => (center.y + y) * viewport.zoom - viewport.panY
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
      <line
        data-testid="divider-preview"
        x1={sx(drag.start.x)}
        y1={sy(drag.start.y)}
        x2={sx(drag.end.x)}
        y2={sy(drag.end.y)}
        stroke={DIVIDER_STROKE}
        strokeOpacity={0.85}
        strokeWidth={Math.max(2, DEFAULT_DIVIDER_THICKNESS * viewport.zoom)}
        strokeLinecap="round"
      />
    </svg>
  )
}
